/**
 * Approval challenge tokens: HMAC-SHA256 bound to session + call + tool + args digest
 * + expiry. The plaintext token is emitted exactly once over SSE; only its SHA-256
 * is persisted (ADR-024).
 */

import { createHmac } from 'node:crypto';
import { randomHex, safeEqualHex, sha256Hex } from './hash.js';

export const APPROVAL_TTL_MS = 300_000;
const SIG_LENGTH = 32;

/** 运行时注入的已解析密钥（桌面端/env/磁盘持久化，见 approval-secret.ts）。 */
let resolvedSecret: string | null = null;

/**
 * 注入解析后的主密钥（runtime 启动时调用）。空串表示清除注入，回退到 env / 临时密钥
 * 路径，保证既有单测（直接调用 issue/verify）行为不变。
 */
export function setApprovalSecret(value: string): void {
  resolvedSecret = value.length > 0 ? value : null;
}

export interface ApprovalTokenPayload {
  sessionId: string;
  toolCallId: string;
  toolName: string;
  argsDigestValue: string;
  expiresAt: number;
}

export interface IssuedToken {
  token: string;
  tokenHash: string;
  expiresAt: number;
}

/**
 * 进程内临时密钥。**刻意不写进 process.env**：
 * `sys.exec` / MCP 子进程默认继承父进程环境，写进 env 等于把审批 HMAC 主密钥
 * 交给被执行代码及其回流的输出（模型上下文/日志都能看到子进程 env）。
 * 缓存的唯一收益是同进程内跨调用复用，模块级变量足够。
 */
let ephemeralSecret: string | null = null;

function secret(): string {
  if (resolvedSecret) return resolvedSecret;
  const value = process.env.AGENT_APPROVAL_SECRET;
  if (value && value.length > 0) return value;
  // Ephemeral dev/test secret: pending approvals do not survive a restart (runtime 会注入持久化密钥).
  if (ephemeralSecret === null) ephemeralSecret = randomHex(32);
  return ephemeralSecret;
}

/** 清掉进程内临时密钥（测试用：避免用例之间共享同一把隐式密钥）。 */
export function resetEphemeralApprovalSecret(): void {
  ephemeralSecret = null;
}

function sign(plainPayload: string, key: string): string {
  return createHmac('sha256', key).update(plainPayload).digest('base64url').slice(0, SIG_LENGTH);
}

/**
 * Field-level escaping for the '|' payload delimiter: '%' -> '%25', '|' -> '%7C'.
 * Fields without '%' or '|' are byte-identical to the unescaped form, so tokens
 * issued before this escaping still verify.
 */
function encodeBindingField(value: string): string {
  return value.replace(/%/g, '%25').replace(/\|/g, '%7C');
}

function decodeBindingField(value: string): string {
  return value.replace(/%(25|7C)/gi, (_match, hex: string) => (hex.toUpperCase() === '25' ? '%' : '|'));
}

function toPlainPayload(p: ApprovalTokenPayload): string {
  return [
    encodeBindingField(p.sessionId),
    encodeBindingField(p.toolCallId),
    encodeBindingField(p.toolName),
    encodeBindingField(p.argsDigestValue),
    p.expiresAt,
  ].join('|');
}

/** Issues a token bound to the supplied payload with a 5 minute expiry. */
/** 绑定字段：非空字符串（空白同样非法，否则 `a|b` 之类的分隔歧义会重新出现）。 */
const BINDING_FIELDS = ['sessionId', 'toolCallId', 'toolName', 'argsDigestValue'] as const;

/**
 * 运行期形状校验。
 *
 * 为什么类型层不够：令牌在 HTTP / MCP 边界两侧流转，入参可能来自 JSON 反序列化，
 * 编译期类型在那里不存在。此前缺字段时抛的是
 * `TypeError: Cannot read properties of undefined (reading 'replace')`（实测），
 * 既没点名缺哪个字段，也无法被上层按 invalid_args 归因。这里改成**点名式**抛错，
 * 让「令牌签发失败」在回执里可读、可归类。
 */
function assertApprovalPayload(p: ApprovalTokenPayload): void {
  if (p === null || typeof p !== 'object') {
    throw new TypeError('approval payload 必须是对象');
  }
  const record = p as unknown as Record<string, unknown>;
  for (const field of BINDING_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError(`approval payload 缺少合法字段 ${field}（需非空字符串）`);
    }
  }
  if (p.expiresAt !== undefined && !Number.isFinite(p.expiresAt)) {
    throw new TypeError('approval payload 的 expiresAt 必须是有限数字');
  }
}

export function issueApprovalToken(p: ApprovalTokenPayload): IssuedToken {
  assertApprovalPayload(p);
  const expiresAt = p.expiresAt > 0 ? p.expiresAt : Date.now() + APPROVAL_TTL_MS;
  const plain = toPlainPayload({ ...p, expiresAt });
  const key = secret();
  const token = `t_${Buffer.from(plain, 'utf8').toString('base64url')}.${sign(plain, key)}`;
  return { token, tokenHash: sha256Hex(token), expiresAt };
}

export type VerifyFailure = 'MALFORMED' | 'SIGNATURE_MISMATCH' | 'EXPIRED' | 'BINDING_MISMATCH';

export type VerifyResult =
  | { ok: true; payload: ApprovalTokenPayload }
  | { ok: false; reason: VerifyFailure };

function constantTimeEqualSig(expected: string, actual: string): boolean {
  // Both are exactly SIG_LENGTH base64url characters in the happy path; fall back to
  // hash equality so arbitrary lengths never reach timingSafeEqual directly.
  return safeEqualHex(sha256Hex(expected), sha256Hex(actual));
}

/**
 * Verifies a presented token against the challenge it claims to belong to.
 * Signature check first (cheap, no DB), then binding and expiry.
 */
export function verifyApprovalToken(
  token: string,
  expected: Omit<ApprovalTokenPayload, 'expiresAt'>,
): VerifyResult {
  if (!token.startsWith('t_')) return { ok: false, reason: 'MALFORMED' };
  const dot = token.lastIndexOf('.');
  if (dot <= 2) return { ok: false, reason: 'MALFORMED' };
  const encoded = token.slice(2, dot);
  const providedSig = token.slice(dot + 1);
  let plain: string;
  try {
    plain = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return { ok: false, reason: 'MALFORMED' };
  }
  if (!constantTimeEqualSig(sign(plain, secret()), providedSig)) {
    return { ok: false, reason: 'SIGNATURE_MISMATCH' };
  }
  const parts = plain.split('|');
  if (parts.length !== 5) return { ok: false, reason: 'MALFORMED' };
  const [rawSessionId, rawToolCallId, rawToolName, rawArgsDigestValue, expiresRaw] = parts as [
    string, string, string, string, string,
  ];
  const sessionId = decodeBindingField(rawSessionId);
  const toolCallId = decodeBindingField(rawToolCallId);
  const toolName = decodeBindingField(rawToolName);
  const argsDigestValue = decodeBindingField(rawArgsDigestValue);
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt)) return { ok: false, reason: 'MALFORMED' };
  if (
    sessionId !== expected.sessionId ||
    toolCallId !== expected.toolCallId ||
    toolName !== expected.toolName ||
    argsDigestValue !== expected.argsDigestValue
  ) {
    return { ok: false, reason: 'BINDING_MISMATCH' };
  }
  if (Date.now() > expiresAt) return { ok: false, reason: 'EXPIRED' };
  return {
    ok: true,
    payload: { sessionId, toolCallId, toolName, argsDigestValue, expiresAt },
  };
}
/*
 * ── 测试运行备注（RSI 审查 NEW2 增补）──────────────────────────────────────
 * 测试目的：审批令牌的签/验（签名 → 绑定 → 过期三段判定）在任何一路失败时都返回
 *           结构化 reason（MALFORMED / SIGNATURE_MISMATCH / BINDING_MISMATCH / EXPIRED），
 *           且临时密钥**不写进 process.env**（子进程 env 里看不到）。
 * 运行方式（仓库根）：cd server && node node_modules/vitest/vitest.mjs run \
 *           tests/hmac-token.test.ts
 * 预期结果：8/8 通过。用例间如共用临时密钥，先调 `resetEphemeralApprovalSecret()`。
 * 安全断言（建议补）：`process.env.__CODELENS_APPROVAL_SECRET__` 应为 undefined。
 */