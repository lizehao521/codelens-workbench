/**
 * 会话设备归属校验（AUDIT-018 口径的共享实现）。
 *
 * 原先 sessions / artifacts / plan 各自复制了一份 `assertOwned`；D6/D21 需要把
 * 同一套规则扩到 runs / traces / checkpoints，再复制三份会让「空哈希是否放行」
 * 这类策略在 D22 收紧时漏改。这里收敛为纯函数，调用方只传会话仓储与请求。
 */

import type { Request, RequestHandler } from 'express';
import { AppError } from '../../utils/errors.js';
import { sha256Hex } from '../../utils/hash.js';
import { managementGuard } from '../../middlewares/management-guard.js';
import type { ManagementGuardOptions } from '../../middlewares/management-guard.js';
import type { SessionRepository, SessionRow } from '../../repositories/session.repository.js';

/**
 * 设备令牌签发格式（与 sessions.controller.create 共用单一来源）。
 * 仅用于「设备主体准入」判定，不作为设备归属校验的哈希前置条件：
 * 既有受保护测试用 `dt_device_a` 这类非 hex 令牌，哈希比对路径必须继续兼容。
 */
export const DEVICE_TOKEN_RE = /^dt_[0-9a-f]{16,64}$/;

const MAX_DEVICE_TOKENS = 32;

/** 单测里的 mock req 可能没有 header()；安全地退回「无令牌」。 */
function readHeader(req: Request, name: string): string | undefined {
  return typeof req.header === 'function' ? req.header(name) : undefined;
}

/** 解析 `X-Device-Tokens`：JSON 字符串数组或逗号分隔；非空、去重、上限 32。 */
function parseDeviceTokens(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  let entries: string[];
  if (trimmed.includes('[') || trimmed.includes(']')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === 'string')) return [];
    entries = parsed as string[];
  } else {
    entries = trimmed.split(',');
  }
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const token = entry.trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
    if (tokens.length >= MAX_DEVICE_TOKENS) break;
  }
  return tokens;
}

/** 请求头 `X-Device-Token` 的哈希；缺失/空白返回 null。 */
export function deviceTokenHashOf(req: Request): string | null {
  const token = readHeader(req, 'X-Device-Token')?.trim();
  return token ? sha256Hex(token) : null;
}

/**
 * 当前请求声明的全部设备令牌哈希（单次查询多令牌一次取并集用）。
 * 优先 `X-Device-Tokens`（JSON 数组或逗号分隔），否则回落单个 `X-Device-Token`；
 * 格式不合法 / 全空一律返回 []（fail-closed）。不做 DEVICE_TOKEN_RE 校验以兼容历史令牌。
 */
export function deviceTokenHashesOf(req: Request): string[] {
  const multi = readHeader(req, 'X-Device-Tokens');
  if (multi !== undefined) {
    return parseDeviceTokens(multi).map((token) => sha256Hex(token));
  }
  const token = readHeader(req, 'X-Device-Token')?.trim();
  return token ? [sha256Hex(token)] : [];
}

/**
 * F-07 统一授权模型：有效设备令牌 ∨ 有效管理令牌/回环。
 *
 * 合法 `dt_` + hex 单令牌（`X-Device-Token`）优先；否则在 `X-Device-Tokens`
 * （JSON 数组或逗号分隔、去重、上限 32）中取首个匹配 `DEVICE_TOKEN_RE` 的令牌，
 * 写入 `res.locals.deviceTokenHash` 放行；其余请求委托 `managementGuard`
 * （ADMIN_TOKEN / channelTokens 或 loopback），拒绝行为即 403 MANAGEMENT_FORBIDDEN。
 * 非回环且无有效凭据一律 fail-closed。
 */
export function deviceScope(
  options: Pick<ManagementGuardOptions, 'adminToken' | 'channelTokens' | 'isLoopback'> = {},
): RequestHandler {
  const fallback = managementGuard(options);
  return (req, res, next) => {
    const token = readHeader(req, 'X-Device-Token')?.trim();
    if (token && DEVICE_TOKEN_RE.test(token)) {
      res.locals.deviceTokenHash = sha256Hex(token);
      next();
      return;
    }
    const multi = readHeader(req, 'X-Device-Tokens');
    const matched = multi ? parseDeviceTokens(multi).find((t) => DEVICE_TOKEN_RE.test(t)) : undefined;
    if (matched) {
      res.locals.deviceTokenHash = sha256Hex(matched);
      next();
      return;
    }
    fallback(req, res, next);
  };
}

/**
 * 会话存在且属于当前设备。
 *
 * - 会话不存在 → 403（fail-closed）：孤儿 run/轨迹不应成为可枚举的越权数据面。
 * - 历史空哈希（早于设备绑定机制）→ 403：自 D22 起不再匿名放行，
 *   必须先用恢复码走 `POST /api/v1/sessions/recover` 认领（recover 会重绑设备令牌）。
 * - 设备令牌不匹配 → 403。
 */
export function assertSessionOwned(session: SessionRow | undefined, req: Request): SessionRow {
  if (!session) {
    throw new AppError('SESSION_ACCESS_DENIED', '无权访问该会话', 403);
  }
  if (!session.device_token_hash) {
    throw new AppError(
      'SESSION_ACCESS_DENIED',
      '该会话尚未绑定设备令牌，请使用恢复码认领后再访问',
      403,
    );
  }
  if (deviceTokenHashOf(req) !== session.device_token_hash) {
    throw new AppError('SESSION_ACCESS_DENIED', '无权访问该会话', 403);
  }
  return session;
}

/**
 * 当前设备名下的会话 id 集合。
 * 无设备令牌 = 空集：列表/枚举面必须 fail-closed，不能靠调用方自觉过滤。
 */
export function ownedSessionIds(sessions: SessionRepository, req: Request): Set<string> {
  const hash = deviceTokenHashOf(req);
  return new Set(hash ? sessions.listIdsByDeviceTokenHash(hash) : []);
}
