// API HTTP 核心：BASE / 查询串 / 错误体解析 / 脱敏 / get / send。
// 从 api.ts 抽出（api.ts 只保留业务端点），公开导出面不变。
// 网络错误类型与重试辅助在 api-network.ts，这里 re-export 保持既有导入路径可用。

import {
  NetworkError,
  discardBody,
  isOffline,
  resolveRetryPolicy,
  resolveTimeoutMs,
  shouldRetryNetworkError,
  shouldRetryResponse,
  sleep,
  toNetworkError,
  type RetryOptions,
} from './api-network';
import { ADMIN_TOKEN_HEADER, getAdminToken } from './admin-token';

export { NetworkError } from './api-network';
export type { NetworkErrorCode, RetryOptions } from './api-network';
export const BASE = '/api/v1';
/**
 * 拼查询串：跳过 undefined 与空串，返回带 `?` 的后缀（无参数时原样返回 path）。
 *
 * 此前每个带参数的端点都手写一遍「建 qs → set → toString → 判断有无 ?」，
 * 四份几乎一模一样；而漏掉空值判断就会发出 `?limit=undefined` 这类请求 ——
 * 服务端要额外做一次解析容错才能不报错。空串同样跳过：`?q=` 与不带 q 语义不同。
 */
export function withQuery(
  path: string,
  params: Record<string, string | number | undefined>,
): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const text = String(value);
    if (text.length === 0) continue;
    qs.set(key, text);
  }
  const suffix = qs.toString();
  return suffix ? `${path}?${suffix}` : path;
}
export class ApiError extends Error {
  code: string;
  status: number;
  /** 422 时携带被拒目录及原因（沙箱权限），便于前端高亮。 */
  rejected?: Array<{ dir: string; error: string }>;
  /**
   * 服务端 `error.details` 的扁平上下文（NEW23 B-17）。
   *
   * 服务端 `AppError` 一直有 `details` 字段，但旧 `error-handler` 只序列化
   * code/message，于是它永远到不了这里。现在两端打通：服务端只放行扁平标量
   * 与标量数组（嵌套对象与密钥形态的键在出网前被丢弃），客户端原样收下。
   */
  details?: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    status: number,
    rejected?: Array<{ dir: string; error: string }>,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.rejected = rejected;
    this.details = details;
  }
}

// F-15：字段级脱敏清单的客户端镜像（服务端单一来源：redaction-patterns.ts 的 SENSITIVE_FIELD_RE）。
// 客户端无跨包 alias 不能 import，故保留同语义字面量；redaction-parity.test.ts 钉住两端 source/flags 逐字一致。
const SECRET_FIELD_BASE = [
  'api[_-]?key', 'access[_-]?token', 'refresh[_-]?token', 'id[_-]?token',
  'device[_-]?token', 'recovery[_-]?code', 'client[_-]?secret', 'private[_-]?key',
  'token', 'secret', 'password', 'passwd',
  'authorization', 'credential', 'signature', 'sig',
  'auth',
].join('|');
// 语义（与服务端逐字一致）：整名锚定 + 排除式前缀（分页游标词头除外）+ 可选凭据后缀。
export const SECRET_FIELD_RE = new RegExp(
  `^(?!(?:page|next|prev|continuation|cursor)[_-]?)(?:[a-z0-9]+[_-]?)?(?:${SECRET_FIELD_BASE})(?:[_-]?(?:key|hash|id|token|secret))?$`,
  'i',
);

// 文本掩码：占位符 `***REDACTED***` vs 服务端 `***` 是设计选择；键名 = 服务端 7 个 + 更严的 passwd/credential/private_key。
const SECRET_TEXT_KEYS = [
  'api[_-]?key', 'access[_-]?token', 'refresh[_-]?token', 'token',
  'secret', 'password', 'authorization', 'passwd', 'credential', 'private[_-]?key',
].join('|');
export const SECRET_TEXT_RE = new RegExp(
  `(["']?\\b(?:${SECRET_TEXT_KEYS})\\b["']?\\s*[:=]\\s*)(["'][^"']*["']|[^\\s,}]+)`,
  'gi',
);
/** 裸形态 Bearer 令牌 / sk- 密钥：服务端会掩码，客户端同范围覆盖（保留 `Bearer ` 与 `sk-` 前缀）。 */
export const SECRET_BARE_TOKEN_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+|\b(sk-)[A-Za-z0-9_-]{8,}/g;

/**
 * 递归打码疑似密钥字段：字段名匹配 apiKey/token/secret/password/authorization 时值置为脱敏占位。
 * 用于任何可能进入日志 / UI 的接口载荷，避免 API Key 经错误响应泄露（F-02）。
 */
export function redactSecrets<T>(value: T): T {
  if (typeof value === 'string') {
    const masked = value.replace(SECRET_TEXT_RE, '$1***REDACTED***');
    return masked.replace(SECRET_BARE_TOKEN_RE, '$1$2***REDACTED***') as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = Array.isArray(value)
      ? ([] as unknown as Record<string, unknown>)
      : {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // 密钥字段无论值是字符串、对象、数组还是数字/布尔，整体替换：
      // 旧实现只打码字符串，{ apiKey: { value } } 与数字型字段都会漏。
      if (SECRET_FIELD_RE.test(k)) out[k] = '***REDACTED***';
      else out[k] = redactSecrets(v);
    }
    return out as T;
  }
  return value;
}
export async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    const raw = (await res.json()) as {
      error?: { code?: string; message?: string; details?: Record<string, unknown> } | string;
      message?: string;
      rejected?: Array<{ dir: string; error: string }>;
    };
    // 服务端错误体可能回显含密钥的上下文，先整体脱敏再取值。
    const data = redactSecrets(raw);
    if (data && typeof data.error === 'object' && data.error !== null) {
      const code = data.error.code ?? `HTTP_${res.status}`;
      const message = data.error.message ?? `请求失败（HTTP ${res.status}）`;
      // NEW23 B-18：`rejected` 有两个来源 —— 旧端点的顶层字段（sandbox-permissions
      // 手写 422 体）与新端点的 `error.details.rejected`（走统一错误壳）。两者都认，
      // 这样服务端把形状 B 收敛掉时前端不需要同步改。
      const details = data.error.details;
      const rejected = data.rejected ?? (Array.isArray(details?.rejected) ? (details.rejected as Array<{ dir: string; error: string }>) : undefined);
      return new ApiError(code, message, res.status, rejected, details);
    }
    const code = typeof data.error === 'string' ? data.error : `HTTP_${res.status}`;
    const message = data.message ?? `请求失败（HTTP ${res.status}）`;
    return new ApiError(code, message, res.status, data.rejected);
  } catch {
    return new ApiError(`HTTP_${res.status}`, `请求失败（HTTP ${res.status}）`, res.status);
  }
}
/** D5：fetch 无超时会让 UI 在挂起请求上永久等待；统一 60s 上限（导出类慢请求可按需外提）。 */
export const REQUEST_TIMEOUT_MS = 60_000;

/**
 * 读成功响应体；**空体返回 undefined**。
 *
 * `DELETE /api/v1/sessions/:id` 的正常回执是 204 No Content。旧实现无条件
 * `res.json()`，空体直接抛 `SyntaxError: Unexpected end of JSON input`：
 * 删除在服务端已经成功，客户端却在 `await` 处中断，`removeOnServer` 的后续
 * （本地列表退场、切到下一个会话）一行都不执行 —— 表现为「删了还在，刷新才消失」。
 * 空体必须走「没有载荷」分支，不能与「载荷坏了」共用异常。
 */
async function readJsonBody<T>(res: Response): Promise<T> {
  if (res.status === 204 || res.status === 205) return undefined as T;
  // NEW23 F-02（= NEW22 G-08 的落盘修复）：本函数从 `res.json()` 改成 `res.text()`
  // 之后，所有只实现 `json()` 的测试替身都失效了 —— 调用 `res.text()` 直接抛
  // `TypeError: res.text is not a function`，`get()` 把它当请求失败，组件进错误态。
  // 真实 `Response` 一定有 `text()`，所以这里只在替身上退回 `json()`，语义等价。
  if (typeof res.text !== 'function') {
    return (await (res as unknown as { json: () => Promise<T> }).json()) as T;
  }
  const text = await res.text();
  if (text.trim().length === 0) return undefined as T;
  return JSON.parse(text) as T;
}

export interface RequestOptions {
  /** 默认 `'GET'`（大小写不敏感）。 */
  method?: string;
  /** 非 `undefined` 时 `JSON.stringify` 为请求体，并（缺省时）带 `Content-Type: application/json`。 */
  body?: unknown;
  /** 真值时带 `X-Device-Token`（空串不发，与旧 `send` 一致）。 */
  deviceToken?: string | null;
  /** 多设备令牌：单次请求带 `X-Device-Tokens`（去重、最多 32 个，不覆盖显式同名头）。 */
  deviceTokens?: readonly string[];
  /**
   * 管理面令牌覆盖：不传时取 getAdminToken()（sessionStorage/内存）；
   * 传 null/'' 表示本次不带；传字符串表示本次覆盖。
   */
  adminToken?: string | null;
  /** 默认 `REQUEST_TIMEOUT_MS`（60s）。 */
  timeoutMs?: number;
  /**
   * 不传时：GET/HEAD/OPTIONS 默认 `{ max: 2, baseDelayMs: 300 }`；POST/PUT/PATCH/DELETE 等默认不重试。
   * 只传 `baseDelayMs` 不传 `max` 时，`max` 仍按方法取默认值（写方法仍是 0，不会因传了对象就退回 2 次）。
   */
  retry?: RetryOptions;
  /** 额外请求头；`Content-Type` / `X-Device-Token` 缺省时才由本函数补齐。 */
  headers?: Record<string, string>;
  /** 透传给 fetch 的 cache 模式（如 `'no-store'`）；不传则不设置该字段。 */
  cache?: RequestCache;
  /** 成功响应体解析方式：默认 `'json'`；`'text'` 用于 Markdown 导出等非 JSON 响应；`'blob'` 用于文件下载。 */
  responseType?: 'json' | 'text' | 'blob';
}

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * 构建本次尝试的请求头：设备令牌 / Content-Type / 管理员令牌统一附加。
 * 每次尝试重读令牌并重建：退避期间清除/更换令牌立即生效，也避免大小写重复头被合并成 "旧, 新"。
 */
function buildAttemptHeaders(opts?: RequestOptions): Record<string, string> {
  const headers: Record<string, string> = { ...(opts?.headers ?? {}) };
  const hasHeader = (name: string) => Object.keys(headers).some((k) => k.toLowerCase() === name);
  if (opts?.deviceToken && !hasHeader('x-device-token')) headers['X-Device-Token'] = opts.deviceToken;
  // 去重后截断到 32，与服务端 MAX_DEVICE_TOKENS 对齐，防止第 33 个会话静默丢失
  const multiTokens = [...new Set(opts?.deviceTokens?.filter(Boolean) ?? [])].slice(0, 32);
  if (multiTokens.length > 0 && !hasHeader('x-device-tokens')) headers['X-Device-Tokens'] = JSON.stringify(multiTokens);
  if (opts?.body !== undefined && !hasHeader('content-type')) headers['Content-Type'] = 'application/json';
  const adminHeaderKey = ADMIN_TOKEN_HEADER.toLowerCase();
  for (const key of Object.keys(headers)) if (key.toLowerCase() === adminHeaderKey) delete headers[key];
  const token = opts?.adminToken === undefined ? getAdminToken() : (opts.adminToken ?? '').trim();
  if (token) headers[ADMIN_TOKEN_HEADER] = token;
  return headers;
}

/**
 * 统一请求入口：拼 `BASE`、超时、错误归一（`ApiError` / `NetworkError`）、幂等重试。
 * - 非 2xx 一律抛 `ApiError`（原样沿用 `parseErrorResponse`，不吞不转）；`fetch` 抛 `TypeError`
 *   → `NetworkError('NETWORK_ERROR')`（含「无法连接后端服务」）；超时中止 → `'NETWORK_TIMEOUT'`（含「请求超时」）。
 * - 仅 GET/HEAD/OPTIONS 默认重试 2 次（指数退避 300ms），5xx/429 与网络错误可重试，4xx（除 429）不重试；
 *   POST/PUT/PATCH/DELETE 默认 0 次（防重复创建会话/重复审批），仅调用方显式 `retry` 时才按其配置重试。
 * - **超时（`NETWORK_TIMEOUT`）不参与默认重试**：单次请求最坏仍是 `timeoutMs`（默认 60s），不会悄悄变成
 *   3×60s 拖死 UI。只有显式传 `retry` 时才允许重试超时（由调用方自行承担总耗时）。
 */
export async function request<T>(path: string, opts?: RequestOptions): Promise<T> {
  const method = (opts?.method ?? 'GET').toUpperCase();
  const timeoutMs = resolveTimeoutMs(opts?.timeoutMs, REQUEST_TIMEOUT_MS);
  const safeToRetry = SAFE_METHODS.has(method);
  // 离线快速失败：只拦幂等方法（不阻断离线队列可能依赖的写请求），且不发 fetch。
  if (safeToRetry && isOffline()) {
    throw new NetworkError('NETWORK_ERROR', '当前离线，无法连接后端服务（请恢复网络后重试）。', false);
  }
  const { explicit: explicitRetry, maxRetries, baseDelayMs } = resolveRetryPolicy(safeToRetry, opts?.retry);

  for (let attempt = 0; ; attempt += 1) {
    const attemptHeaders = buildAttemptHeaders(opts);
    // GET 为 fetch 默认方法，init 省略 method 字段（与旧 get() 形状一致，既有断言 `{ signal }` 不破）。
    const init: RequestInit = { signal: AbortSignal.timeout(timeoutMs) };
    if (method !== 'GET') init.method = method;
    if (opts?.cache) init.cache = opts.cache;
    if (Object.keys(attemptHeaders).length > 0) init.headers = attemptHeaders;
    if (opts?.body !== undefined) init.body = JSON.stringify(opts.body);

    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, init);
    } catch (err) {
      const netErr = toNetworkError(err, timeoutMs);
      if (shouldRetryNetworkError(netErr, explicitRetry, attempt, maxRetries)) {
        await sleep(baseDelayMs * 2 ** attempt);
        continue;
      }
      throw netErr;
    }
    if (res.ok) {
      if (opts?.responseType === 'text') return (await res.text()) as T;
      if (opts?.responseType === 'blob') return (await res.blob()) as T;
      return readJsonBody<T>(res);
    }
    if (shouldRetryResponse(res.status, attempt, maxRetries)) {
      discardBody(res);
      await sleep(baseDelayMs * 2 ** attempt);
      continue;
    }
    throw await parseErrorResponse(res);
  }
}

export async function get<T>(path: string, opts?: { timeoutMs?: number; deviceToken?: string | null; deviceTokens?: readonly string[] }): Promise<T> {
  return request<T>(path, { method: 'GET', timeoutMs: opts?.timeoutMs, deviceToken: opts?.deviceToken, deviceTokens: opts?.deviceTokens });
}

export async function send<T>(path: string, body?: unknown, method = 'POST', deviceToken?: string | null, opts?: { timeoutMs?: number }): Promise<T> {
  // 与旧 send 一致：无论有无请求体都带 Content-Type；方法原样传递（默认 POST，默认不重试）。
  return request<T>(path, {
    method,
    body,
    deviceToken,
    timeoutMs: opts?.timeoutMs,
    headers: { 'Content-Type': 'application/json' },
  });
}
/*
 * 测试运行备注（C1 回归面）：成功响应的**空体**必须按 `undefined` 返回，不能抛异常。
 * 端到端不变量：DELETE /api/v1/sessions/:id（204）之后 `removeOnServer` 必须继续执行到本地列表退场。
 * 运行（仓库根）：1) cd client && npm test；2) cd client && npx tsc --noEmit；
 *   3) cd server && npx vitest run tests/sessions.test.ts（确认 204 不被改成 200/空 JSON）。
 * 预期：删除后本地会话立即少一项且活动会话切到下一个；`send<void>` / `get<void>` 拿 204 → resolve(undefined)；
 *   删掉 readJsonBody 的 204 分支时第 1 条必须转红（否则用例只是装饰）。
 * 已知边界：200 + 空 body 同样返回 undefined；200 + 非法 JSON 仍抛 SyntaxError（服务端契约破坏，应暴露）。
 */