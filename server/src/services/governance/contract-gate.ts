/**
 * Gateway 契约叠加校验 —— 把权限契约作为「执行前总闸」的额外一层，最小侵入接入 runGateway。
 *
 * 设计（向后兼容红线）：
 *  - applyContractGate(base, ctx?) 无 ctx 时原样返回 base → 现有全部调用与测试行为不变。
 *  - 有 ctx 时按 fail-closed 顺序校验：验签 → isActive(temporal/depth/能力) → 撤销登记簿 → decide。
 *  - 任一失败返回 { ok:false, code:'CONTRACT_DENIED', message }（结构化，供调用方报告，不静默重试）。
 *  - 纯函数：不碰 DB/网络/文件，registry 通过 ctx 可选注入（装配层持有）。
 */
import {
  canonicalPayload, isActive, verify, type PermissionContract, type SignPort, type HashPort,
} from './permission-contract.js';
import { decide, isDecisionError, type AccessRequest, type Decision } from './decision-audit.js';
import type { RevocationRegistry } from './revocation-registry.js';

export interface ContractGateContext {
  contract: PermissionContract;
  signature: string;
  sign: SignPort;
  hash: HashPort;
  audience: string;
  now: number;
  request: AccessRequest;
  /** 契约摘要（通常由装配层 canonicalPayload+hash 产出）；缺省时内部计算。 */
  contractDigest?: string;
  /** 撤销登记簿（可选）：提供时先查是否已撤销。 */
  registry?: RevocationRegistry;
}

export type GateBase =
  | { ok: true; code?: string; verdict?: { approvalMode?: string; reason?: string } }
  | { ok: false; code: string; message?: string };
export type GateResult = GateBase | { ok: false; code: 'CONTRACT_DENIED'; message: string; reason?: string };

/**
 * 对既有网关结果叠加契约校验。
 * @param base runGateway 的原始结果（ok/deny 均可）
 * @param ctx 契约上下文；未提供则原样返回 base（向后兼容）
 */
export function applyContractGate<B extends GateBase>(base: B, ctx?: ContractGateContext): B | GateResult {
  if (!ctx) return base; // 无契约 → 完全走原逻辑
  const deny = (message: string, reason?: string): GateResult => ({ ok: false, code: 'CONTRACT_DENIED', message, reason });
  if (!ctx.contract || typeof ctx.signature !== 'string' || !ctx.sign || !ctx.hash) {
    return deny('契约上下文不完整');
  }
  // 1. 验签
  if (!verify(ctx.contract, ctx.signature, ctx.sign)) return deny('契约验签失败', 'signature_invalid');
  // 2. temporal / 能力 / 深度 / 撤销位
  if (!isActive(ctx.contract, ctx.now)) return deny('契约已过期或失效', 'inactive');
  // 3. 撤销登记簿（可选）
  if (ctx.registry && ctx.registry.isRevoked(ctx.contract.id, ctx.contract.revokeVersion, ctx.sign)) {
    return deny('契约已被撤销', 'revoked');
  }
  // 4. 统一决策点
  const digest = ctx.contractDigest ?? ctx.hash.hash(canonicalPayload(ctx.contract));
  const decision = decide(ctx.contract, ctx.request, digest, ctx.audience);
  if (isDecisionError(decision)) return deny(decision.message, decision.code);
  const d = decision as Decision;
  if (d.kind === 'deny') return deny(d.message, d.code);
  if (d.kind === 'ask') {
    // R32-C1 ask 语义对齐：契约 ask = 「必须人工审批」。gateway 的 approvalMode 是审批档唯一权威：
    //  - 已是 hard / two_step → 现有人工审批流就满足契约 ask → 原样放行；
    //  - 仍是 none / soft（可逆默认放行）→ 把 verdict 升级为 hard（交现有审批流去问人），不静默放行也不直接拒；
    //  - 无 verdict 的纯 base（如单测直调的网关结果）→ 无法升级，保持 fail-closed deny。
    const b = base as { ok?: boolean; verdict?: { approvalMode?: string; reason?: string } };
    const mode = b.ok === true ? b.verdict?.approvalMode : undefined;
    if (mode === 'hard' || mode === 'two_step') return base;
    if (mode === 'none' || mode === 'soft') {
      const verdict = b.verdict ?? {};
      const escalated = {
        ...(base as Record<string, unknown>),
        verdict: {
          ...verdict,
          approvalMode: 'hard',
          reason: `${verdict.reason ?? '该操作需人工审批'}（治理契约要求人工审批）`,
        },
      };
      return escalated as unknown as B | GateResult;
    }
    return deny('该操作需人工审批后再执行', d.code); // ask 不静默放行
  }
  return base; // allow → 继续走原有 gateway/schema/sandbox 检查
}
