// API HTTP 核心：BASE / 查询串 / 错误体解析 / 脱敏 / get / send。
// 从 api.ts 抽出（api.ts 只保留业务端点），公开导出面不变。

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

// D6：与服务端 C1 清单对齐（补 credential/passwd/private_key）。
// 字段级判定：`.*` 允许驼峰前缀（myApiKey/clientSecret/accessToken），但锚定结尾，
// 因此 tokenCount/promptTokens/tokens 这类统计字段不会命中。
const SECRET_FIELD_RE = /^.*(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|credential|private[_-]?key)$/i;

/** 文本里的密钥片段：兼容 `apiKey=sk`、`"apiKey":"sk"`、`token: 'a b'` 三种常见回显。 */
const SECRET_TEXT_RE = /(["']?(?:api[_-]?key|secret|token|password|passwd|authorization|credential|private[_-]?key)\s*["']?\s*[:=]\s*)(["'][^"']*["']|[^\s,}]+)/gi;

/**
 * 递归打码疑似密钥字段：字段名匹配 apiKey/token/secret/password/authorization 时值置为脱敏占位。
 * 用于任何可能进入日志 / UI 的接口载荷，避免 API Key 经错误响应泄露（F-02）。
 */
export function redactSecrets<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(SECRET_TEXT_RE, '$1***REDACTED***') as unknown as T;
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

export async function get<T>(path: string, opts?: { timeoutMs?: number; deviceToken?: string | null }): Promise<T> {
  const token = opts?.deviceToken;
  const init: RequestInit = { signal: AbortSignal.timeout(opts?.timeoutMs ?? REQUEST_TIMEOUT_MS) };
  if (token) init.headers = { 'X-Device-Token': token };
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) throw await parseErrorResponse(res);
  return readJsonBody<T>(res);
}

export async function send<T>(path: string, body?: unknown, method = 'POST', deviceToken?: string | null, opts?: { timeoutMs?: number }): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (deviceToken) headers['X-Device-Token'] = deviceToken;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(opts?.timeoutMs ?? REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return readJsonBody<T>(res);
}
/*
 * ── 测试运行备注（C1 回归面）────────────────────────────────────────────
 * 测试目的：成功响应的**空体**必须按 `undefined` 返回，不能抛异常。
 *   重点一条端到端不变量：DELETE /api/v1/sessions/:id（204）之后，
 *   `removeOnServer` 必须继续执行到本地列表退场，而不是停在 await。
 * 运行方式（仓库根）：
 *   1) 前端全套：cd client && npm test
 *   2) 类型面：cd client && npx tsc --noEmit
 *   3) 服务端回执面（确认 204 不被改成 200/空 JSON）：
 *      cd server && npx vitest run tests/sessions.test.ts
 * 预期结果：
 *   - 删除成功后本地会话列表立即少一项，活动会话切到下一个（无「删了还在」）；
 *   - `send<void>` / `get<void>` 拿到 204 → resolve(undefined)，不产生 ApiError；
 *   - 若把 readJsonBody 的 204 分支删掉，第 1 条必须转红（否则用例只是装饰）。
 * 已知边界：200 + 空 body 同样返回 undefined（与 204 同语义）；200 + 非法 JSON
 *   仍抛 SyntaxError —— 那是服务端契约破坏，属于应当暴露的错误。
 */