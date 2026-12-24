/**
 * 判据 · 治理层最小可行启用（R32-C1 · 增强/接线 · D-02 结算）。
 *
 * 诊断（轮 32 · 双循环互审 → 实测）：
 *  - `issueRoot` / `issueBudget` / `delegateFor` 无生产调用点 → `gateFor()` 恒 undefined → 契约闸默认休眠；
 *  - `BUILTIN_CAPABILITY` 30 个内置工具只映射 14 个，其余 16 个 → `'other'` → `UNKNOWN_CAPABILITY` 全拒（启用 blocker）；
 *  - `applyContractGate` 把契约 `ask` 一律 → deny，与既有审批语义（approvalMode hard/two_step 才前置审批）冲突；
 *  - 契约 24h 过期后 `gateFor` 仍产出 ctx → 整会话 deny('inactive')，无续签入口。
 *
 * 本文件钉住「最小可行启用」的五件事：
 *  1. 30 工具 → 能力分类全覆盖（新增 `compute` 给纯计算工具）；未知工具仍 fail-closed；
 *  2. `compute` 授予即允许（不查路径约束）；未授予 deny；未知能力仍 UNKNOWN_CAPABILITY；
 *  3. `ContractAuthority.ensureRoot`：首次签发 / 有效复用 / 过期重签 / 已撤销不复活；
 *  4. `applyContractGate` ask 对齐四形态：hard·two_step 透传 / none·soft 升 hard / 无 verdict 保持 deny；
 *  5. 启用接线：`GOVERNANCE_GATE_ENABLED` 默认 false（保守），开 → prepareRun 为会话签发根契约。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-enablement.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_TOOLS } from '../src/tools/builtin/index.js';
import { ContractAuthority, toolToCapability } from '../src/services/governance/contract-authority.js';
import {
  KNOWN_CAPABILITIES,
  canonicalPayload,
  type Capability,
  type PermissionContract,
} from '../src/services/governance/permission-contract.js';
import {
  decide,
  hmacSignPort,
  isDecisionError,
  sha256Like,
  type Decision,
  type DecisionError,
} from '../src/services/governance/decision-audit.js';
import { applyContractGate, type ContractGateContext } from '../src/services/governance/contract-gate.js';
import { ensureSessionGovernance } from '../src/services/governance/session-governance.js';
import { prepareRun } from '../src/services/agent/run-assembly.js';
import { createBudget } from '../src/services/agent/loop-budget.js';
import { config } from '../src/config/env.js';

const NOW = 1_000_000;
const sign = hmacSignPort('gov-enablement-test-key');
const hash = sha256Like();

function mkContract(over: Partial<PermissionContract> = {}): PermissionContract {
  return {
    id: 'c-enable',
    capabilities: [...KNOWN_CAPABILITIES],
    constraints: {
      allowPaths: ['**'], denyPaths: [], allowHosts: ['**'], denyHosts: [],
      allowCmds: ['**'], denyCmds: [],
    },
    audience: 'sess:1',
    issuedAt: 0,
    expiresAt: NOW + 10_000,
    onBehalfOf: 'user:u1',
    depth: 0,
    revokeVersion: 0,
    ...over,
  };
}

const kindOf = (d: Decision | DecisionError): string =>
  (isDecisionError(d) ? `err:${d.code}` : d.kind);

describe('R32-C1 · 30 个内置工具的能力分类（启用 blocker）', () => {
  it('BUILTIN_TOOLS 全体（30）都映射到 KNOWN_CAPABILITIES，不再落 other', () => {
    const names = BUILTIN_TOOLS.map((t) => t.name);
    expect(names.length).toBe(30);
    for (const n of names) {
      const cap = toolToCapability(n);
      expect(cap, `工具 ${n} 未映射（仍是 other）`).not.toBe('other');
      expect(KNOWN_CAPABILITIES).toContain(cap);
    }
    // 分类抽样：纯计算 → compute；只读 → fs.read；落盘 → fs.write
    expect(toolToCapability('calc.evaluate')).toBe('compute');
    expect(toolToCapability('time.now')).toBe('compute');
    expect(toolToCapability('json.format')).toBe('compute');
    expect(toolToCapability('code.review')).toBe('fs.read');
    expect(toolToCapability('page.design')).toBe('fs.read');
    expect(toolToCapability('merge.adapt')).toBe('fs.write');
    expect(toolToCapability('tool.forge')).toBe('fs.write');
    // 未登记工具仍 fail-closed
    expect(toolToCapability('unknown.tool')).toBe('other');
  });

  it('compute：授予即允许（不看 allowPaths）；未授予 deny；未知能力仍 UNKNOWN_CAPABILITY', () => {
    const full = mkContract({ capabilities: [...KNOWN_CAPABILITIES] });
    const req = (capability: string, resource: string) => ({
      capability: capability as Capability, resource, window: { now: NOW },
    });
    expect(kindOf(decide(full, req('compute', 'calc.evaluate'), 'd', full.audience))).toBe('allow');

    const narrow = mkContract({
      capabilities: [...KNOWN_CAPABILITIES],
      constraints: {
        allowPaths: ['src.**'], denyPaths: [], allowHosts: [], denyHosts: [], allowCmds: [], denyCmds: [],
      },
    });
    // 纯计算无资源可约束：allowPaths 收窄到 src.** 也不拒
    expect(kindOf(decide(narrow, req('compute', 'time.now'), 'd', narrow.audience))).toBe('allow');

    const noCompute = mkContract({ capabilities: ['fs.read'] });
    expect(kindOf(decide(noCompute, req('compute', 'time.now'), 'd', noCompute.audience))).toBe('deny');
    expect(kindOf(decide(full, req('other', 'a'), 'd', full.audience))).toBe('err:UNKNOWN_CAPABILITY');
  });
});

describe('R32-C1 · ContractAuthority.ensureRoot（签发入口 / 续签 / 撤销不复活）', () => {
  it('无契约 → 签发（renewed=false）；仍有效 → 复用同一契约；过期 → 重签（renewed=true）', () => {
    const ca = new ContractAuthority({ signer: sign });
    expect(ca.hasContract('s1')).toBe(false);
    const first = ca.ensureRoot('s1');
    expect(first).not.toBeNull();
    expect(first!.renewed).toBe(false);
    expect(ca.hasContract('s1')).toBe(true);
    const again = ca.ensureRoot('s1');
    expect(again).not.toBeNull();
    expect(again!.renewed).toBe(false);
    expect(again!.contract.expiresAt).toBe(first!.contract.expiresAt);

    const ca2 = new ContractAuthority({ signer: sign });
    ca2.issueRoot('s2', { expiresAt: Date.now() - 1 }); // 已过期根契约
    const renewed = ca2.ensureRoot('s2');
    expect(renewed).not.toBeNull();
    expect(renewed!.renewed).toBe(true);
    expect(renewed!.contract.expiresAt).toBeGreaterThan(Date.now());
  });

  it('已撤销 → ensureRoot 返回 null（不得静默复活）；gateFor 仍产出 ctx（由契约闸拒绝 revoked）', () => {
    const ca = new ContractAuthority({ signer: sign });
    ca.issueRoot('s3');
    expect(ca.revokeSession('s3')).toBe(true);
    expect(ca.ensureRoot('s3')).toBeNull();
    expect(ca.hasContract('s3')).toBe(true); // 不发新契约
    expect(ca.gateFor('s3', 'fs.read', { path: 'a' }, NOW)).toBeTruthy();
  });
});

describe('R32-C1 · applyContractGate ask 语义对齐（契约 ask ↔ 现有审批档）', () => {
  const contract = mkContract({ capabilities: [...KNOWN_CAPABILITIES] });
  const signature = sign.sign(canonicalPayload(contract))!;
  const askCtx = (): ContractGateContext => ({
    contract, signature, sign, hash, audience: contract.audience, now: NOW,
    request: { capability: 'shell.exec', resource: 'git status', window: { now: NOW } },
  });
  const verdictBase = (approvalMode: 'none' | 'soft' | 'hard' | 'two_step') => ({
    ok: true as const,
    verdict: { risk: 'high' as const, approvalMode, reason: '原始理由' },
    args: {},
  });

  it('hard / two_step：契约 ask 已由现有审批流满足 → 原样放行（同一对象）', () => {
    const hard = verdictBase('hard');
    expect(applyContractGate(hard, askCtx())).toBe(hard);
    const two = verdictBase('two_step');
    expect(applyContractGate(two, askCtx())).toBe(two);
  });

  it('none / soft：升级为 hard 交现有审批流（不静默放行、不直接拒绝）', () => {
    for (const mode of ['none', 'soft'] as const) {
      const out = applyContractGate(verdictBase(mode), askCtx()) as {
        ok: boolean; verdict?: { approvalMode?: string; reason?: string; risk?: string };
      };
      expect(out.ok).toBe(true);
      expect(out.verdict?.approvalMode).toBe('hard');
      expect(out.verdict?.risk).toBe('high');
      expect(String(out.verdict?.reason)).toContain('治理契约');
    }
  });

  it('无 verdict 的纯 base：保持 fail-closed deny（不静默放行）', () => {
    const plain = { ok: true as const };
    const out = applyContractGate(plain, askCtx()) as { ok: boolean; code?: string };
    expect(out.ok).toBe(false);
    expect(out.code).toBe('CONTRACT_DENIED');
  });
});

describe('R32-C1 · 启用接线（prepareRun → ensureRoot；开关默认保守）', () => {
  it('GOVERNANCE_GATE_ENABLED 缺省为 false（保守默认）', () => {
    expect(config.governanceGateEnabled).toBe(false);
  });

  it('ensureSessionGovernance：无权威 / 开关关 → false；开关开 → 签发', () => {
    const ca = new ContractAuthority({ signer: sign });
    expect(ensureSessionGovernance(undefined, 's1', true)).toBe(false);
    expect(ensureSessionGovernance(ca, 's1', false)).toBe(false);
    expect(ca.hasContract('s1')).toBe(false);
    expect(ensureSessionGovernance(ca, 's1', true)).toBe(true);
    expect(ca.hasContract('s1')).toBe(true);
  });

  it('prepareRun：开关关不签发（默认休眠）；开关开为会话签发根契约', () => {
    const ca = new ContractAuthority({ signer: sign });
    const deps = {
      toolCalls: {}, toolResults: {}, registry: { list: () => [] },
      messages: {}, adapter: {}, sandboxRoot: process.cwd(), contractAuthority: ca,
    } as never;
    const p = {
      approvals: {}, channelRouter: {}, sse: {}, req: { model: 'fake' },
      budget: createBudget(), runId: 'run-r32', turnSignal: new AbortController().signal,
      reviewCtx: {}, baseUrl: 'http://127.0.0.1', apiKey: 'k', allowedDirs: [], sessionId: 'sess-r32',
    } as never;
    const prev = config.governanceGateEnabled;
    try {
      config.governanceGateEnabled = false;
      prepareRun(deps, p);
      expect(ca.hasContract('sess-r32')).toBe(false);
      config.governanceGateEnabled = true;
      prepareRun(deps, p);
      expect(ca.hasContract('sess-r32')).toBe(true);
    } finally {
      config.governanceGateEnabled = prev;
    }
  });
});
