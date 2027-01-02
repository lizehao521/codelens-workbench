/**
 * `http.request` 的纯函数层：入参校验 + 失败/结果形状（无 I/O、无重定向状态）。
 *
 * 拆出理由（轮 65 · C17）：
 *  - 工具文件里 handler 曾是一个 180 行 / 圈复杂度 53 的单体（cross-review X2L 热点），
 *    按阶段拆开后纯函数集中在本模块，工具文件只留「重定向逐跳执行 + 工具定义」；
 *  - 行数棘轮（scripts/check-file-size.mjs）：工具文件上限 300 行，只能靠拆模块落位。
 *
 * 语义不变式（改动本文件时必须保持）：
 *   - 入参非法 → `invalid_args`（不耗重试预算）；非法请求头额外显式 `retryable:false`；
 *   - 传输失败三分归 `http-request.classify.ts`；未归类归 upstream 且不重试；
 *   - 响应头在回声面脱敏（`SENSITIVE_HEADER_RE`），出站头 VERBATIM 直传。
 */

import http from 'node:http';
import type { ToolOutcome } from '../../types/tool.js';
import { classifyTransportFailure } from './http-request.classify.js';
import type { RawResponse } from './http-request.transport.js';
import { stripCrossOriginCredentials } from '../../utils/redirect-headers.js';

export const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
// 掩码口径统一为「敏感词 + 分隔符前后缀」：x-api-key / x-auth-token / set-cookie /
// x-goog-api-key 都要挡。旧实现只匹配整串，与 redirect-headers 的出站剥离表不同源。
export const SENSITIVE_HEADER_RE = /^(?:.*[-_])?(?:api[-_]?key|auth[-_]?key|token|secret|password|passwd|authorization|cookie|credential)(?:[-_].*)?$/i;

export function maskHeaders(headers: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_RE.test(key)) out[key] = '***';
    else if (typeof value === 'string' || typeof value === 'number') out[key] = String(value);
  }
  return out;
}

/** 入参非法（不耗重试预算）。 */
export function invalidArgsOutcome(message: string): ToolOutcome {
  return { ok: false, summary: message, error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message } };
}

/** 非法请求头：显式 retryable:false（这类输入必然失败，模型不应重试）。 */
export function illegalHeaderOutcome(message: string): ToolOutcome {
  return {
    ok: false,
    summary: message,
    error: { code: 'TOOL_INVALID_ARGS', kind: 'invalid_args', message, retryable: false },
  };
}

/** 安全策略拒绝（SSRF / 重定向目标越界）。 */
export function securityDeniedOutcome(message: string): ToolOutcome {
  return {
    ok: false,
    summary: message,
    error: { code: 'TOOL_SECURITY_DENIED', kind: 'security', message, retryable: false },
  };
}

export interface ParsedRequestArgs {
  method: string;
  timeoutMs: number;
  rawHeaders: Record<string, unknown>;
}

/** 校验请求头条目：非法头名/值（含空格、CR/LF 等控制字符）会让 Node 在 transport.request() 里同步抛错，
 *  原本落进兜底 catch 被归成 kind:'network' + retryable:true，模型于是无限重试一个必然失败的输入；
 *  这里先校验并归为 invalid_args（不耗重试预算）。 */
export function validateHeaderEntries(rawHeaders: Record<string, unknown>): ToolOutcome | null {
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return invalidArgsOutcome(`请求头 ${key} 的值必须是字符串`);
    }
    try {
      http.validateHeaderName(key);
      http.validateHeaderValue(key, String(value));
    } catch {
      return illegalHeaderOutcome(`请求头 ${JSON.stringify(key)} 的名称或值非法：不得含空格、CR/LF 等控制字符`);
    }
  }
  return null;
}

/** 解析并校验入参；失败时直接给出 ToolOutcome。 */
export function parseRequestArgs(
  args: Record<string, unknown>,
): { ok: true; value: ParsedRequestArgs } | { ok: false; outcome: ToolOutcome } {
  const method = args.method === undefined ? 'GET' : String(args.method).toUpperCase();
  if (!METHODS.includes(method as (typeof METHODS)[number])) {
    return { ok: false, outcome: invalidArgsOutcome(`method 必须是 ${METHODS.join('/')}`) };
  }
  const timeoutMs = args.timeoutMs === undefined ? 10000 : Number(args.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    return { ok: false, outcome: invalidArgsOutcome('timeoutMs 必须是 1-30000 的整数') };
  }
  const rawHeaders = args.headers === undefined ? {} : args.headers;
  if (typeof rawHeaders !== 'object' || rawHeaders === null || Array.isArray(rawHeaders)) {
    return { ok: false, outcome: invalidArgsOutcome('headers 必须是对象') };
  }
  const headerError = validateHeaderEntries(rawHeaders as Record<string, unknown>);
  if (headerError) return { ok: false, outcome: headerError };
  return { ok: true, value: { method, timeoutMs, rawHeaders: rawHeaders as Record<string, unknown> } };
}

// 出站头 VERBATIM 直传：掩码是回声面的事；在此跑 maskHeaders 会把 Authorization/api-key/token/cookie 改写成 '***'，
// 认证调用一律 401 且看不出原因（原本就是这么坏的）。
export function buildRequestHeaders(rawHeaders: Record<string, unknown>): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawHeaders)) headers[key] = String(value);
  return headers;
}

export function timeoutOutcome(timeoutMs: number): ToolOutcome {
  return {
    ok: false,
    summary: `目标在 ${timeoutMs}ms 内未响应`,
    error: {
      code: 'TOOL_TIMEOUT', kind: 'timeout',
      message: `目标服务在 ${timeoutMs}ms 内未返回响应`,
      suggestion: '该目标近期不稳定，可重试或改用备选接口', retryable: true,
    },
  };
}

/** 单跳失败分类：null = ABORTED（调用方原样抛出，不得吞）。分类收敛到纯函数
 *  （http-request.classify.ts）：输入类 / 传输抖动 / 未归类三分。未归类错误归 upstream 且不重试。 */
export function classifyHopError(err: unknown, hostname: string, timeoutMs: number): ToolOutcome | null {
  const message = err instanceof Error ? err.message : String(err);
  if (message === 'ABORTED') return null;
  if (message === 'TIMEOUT') return timeoutOutcome(timeoutMs);
  const failure = classifyTransportFailure(err, hostname);
  return {
    ok: false,
    summary: `${failure.label}：${failure.message}`,
    error: {
      code: failure.code,
      kind: failure.kind,
      message: failure.message,
      suggestion: failure.suggestion,
      retryable: failure.retryable,
    },
  };
}

/** 重定向响应的 Location；非 3xx 或缺 location 时返回 null。 */
export function redirectLocation(res: RawResponse): string | null {
  if (res.status < 300 || res.status >= 400) return null;
  const location = res.headers['location'];
  return location === undefined ? null : location;
}

export function tooManyRedirectsOutcome(maxRedirects: number): ToolOutcome {
  return {
    ok: false, summary: `重定向超过 ${maxRedirects} 跳`,
    error: { code: 'TOOL_UPSTREAM', kind: 'upstream', message: `重定向链超过 ${maxRedirects} 跳上限`, retryable: false },
  };
}

/** 303 一律转 GET（HEAD 保持 HEAD）；301/302 **只把 POST 降级**为 GET —— RFC 9110 §15.4.3
 *  允许的改写仅限 POST。原条件 `currentMethod !== 'HEAD'` 一刀切，会把 PUT/PATCH/DELETE
 *  静默改成 GET 并丢掉请求体（幂等性也被破坏）。 */
export function isDowngradeToGet(status: number, method: string): boolean {
  return status === 303 || ((status === 301 || status === 302) && method === 'POST');
}

/** 跨源跳转不得携带调用方凭据（RFC 9110 §15.4 / Fetch "redirect" 步骤）；同源（含默认端口归一化）保持原样。 */
export function scopeRedirectCredentials(
  currentHeaders: Record<string, string>,
  from: URL,
  to: URL,
): { headers: Record<string, string>; dropped: boolean } {
  const beforeHeaderCount = Object.keys(currentHeaders).length;
  const scopedHeaders = stripCrossOriginCredentials(currentHeaders, from, to);
  // 该函数按契约恒返回新对象，不能用引用比较判「剥了凭据」；仅当确有头被移除时才算。
  return { headers: scopedHeaders, dropped: Object.keys(scopedHeaders).length < beforeHeaderCount };
}

export function dropEntityHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([key]) => !['content-type', 'content-length'].includes(key.toLowerCase())),
  );
}

/** 非 2xx/3xx 的错误形状（429 限流 / 其余上游错误）。 */
export function httpErrorFor(status: number): ToolOutcome['error'] {
  if (status === 429) {
    return {
      code: 'TOOL_RATE_LIMITED',
      kind: 'rate_limit',
      message: `上游返回 HTTP ${status}`,
      suggestion: '上游限流，稍后重试',
      retryable: true,
    };
  }
  return {
    code: 'TOOL_UPSTREAM',
    kind: 'upstream',
    message: `上游返回 HTTP ${status}`,
    suggestion: status >= 500 ? '上游服务错误，可重试' : '检查请求参数与鉴权信息',
    retryable: status >= 500,
  };
}

/** 响应 → ToolOutcome（响应头脱敏、JSON 解析、截断标记）。 */
export function buildHttpOutcome(res: RawResponse, method: string, hostname: string, credentialsDropped: boolean): ToolOutcome {
  const contentType = res.headers['content-type'] ?? '';
  const text = res.body.toString('utf8');
  const isJson = contentType.includes('json') || /^\s*[[{]/.test(text);
  let data: Record<string, unknown> = {
    status: res.status,
    // K-01 (echo half): response headers are de-sensitised here - this object
    // becomes the LLM observation, the tool_result SSE frame and the persisted
    // inline preview. Outbound request headers are NOT masked (see above).
    headers: maskHeaders(res.headers),
    contentType,
    bytes: res.body.byteLength,
    truncatedBytes: res.truncatedBytes,
    // 可观测事实：跟随时剥过凭据头就明说，避免「认证悄悄没了」只能靠上游 401 反推。
    ...(credentialsDropped ? { credentialsDropped: true } : {}),
    body: text.slice(0, res.truncatedBytes ? 4000 : 1_000_000),
  };
  if (isJson) {
    try {
      data = { ...data, json: JSON.parse(text) };
    } catch (err) {
      // keep raw text when JSON.parse fails
      console.debug('[http-request] 响应体不是合法 JSON，保留原始文本:', String(err));
    }
  }
  const ok = res.status >= 200 && res.status < 400;
  const truncatedNote = res.truncatedBytes ? '，已截断' : '';
  return {
    ok,
    summary: `${method} ${hostname} → HTTP ${res.status}（${res.body.byteLength} 字节${truncatedNote}）`,
    data,
    error: ok ? undefined : httpErrorFor(res.status),
  };
}
