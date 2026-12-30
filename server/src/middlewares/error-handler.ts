/**
 * Unified error handler: { "error": { code, message, details? } }. Never leaks apiKey or upstream bodies.
 *
 * 批次 2.4（可观测性）5xx 日志策略：
 *   - 只有 5xx（未知错误 500 INTERNAL_ERROR、status >= 500 的 AppError，含 headersSent 的 SSE 路径）
 *     才落一条结构化 error 日志（event = 'http_error'）；4xx（ZodError 400、AppError < 500、
 *     payloadTooLargeHandler 的 413/400）不记 error 日志，避免噪声。
 *   - 日志**只入服务端日志**（单行 JSON 到 console.error），绝不出网；响应的 message/stack 保持
 *     原壳不变（未知错误仍只回 `服务内部错误 (name)`）。errMessage/stack 只存在于服务端日志里。
 *   - 查询串经 redactUrl 脱敏（token/secret 等置 ***）；requestId 由 logger 从 AsyncLocalStorage
 *     自动补齐。日志调用被 try/catch 包裹，自身绝不抛、绝不影响响应流程。
 */

import type { ErrorRequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCode, isAppError } from '../utils/errors.js';
import { errorToLogFields, logError } from '../utils/logger.js';
import { SENSITIVE_FIELD_RE } from '../utils/redaction-patterns.js';
import { redactUrl } from './request-log.js';
import type { SseErrorPayload } from '../types/agent-events.js';

interface ErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

/**
 * `details` 出网前的白名单化（NEW23 B-17）。
 *
 * 为什么需要：`AppError` 的第四个参数是结构化上下文（如 422 的 `rejected` 列表），
 * 但旧实现只序列化 code/message，`details` 永远到不了客户端 —— 服务端有能力表达、
 * 客户端有能力消费、中间层把它扔了。放开它之前必须先收紧：本文件头承诺
 * 「Never leaks apiKey or upstream bodies」，所以只放行**扁平标量**与**标量数组**，
 * 嵌套对象一律丢弃（上游 payload 通常是嵌套的），键名命中密钥形态一律丢弃。
 * F-15：密钥形态的判定收敛到 utils/redaction-patterns.ts 的 SENSITIVE_FIELD_RE
 * （整名锚定）—— 旧版本地未锚定正则会把 promptTokens / totalTokens 这类合法指标键
 * 也整键丢弃；现在它们会被保留。
 */
const MAX_DETAIL_ARRAY = 50;

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function sanitizeDetails(details: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_FIELD_RE.test(key)) continue;
    if (isScalar(value)) {
      out[key] = value;
    } else if (Array.isArray(value)) {
      out[key] = value.filter(isScalar).slice(0, MAX_DETAIL_ARRAY);
    }
    // 嵌套对象：丢弃。details 只承载「可展示的扁平上下文」。
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  if (res.headersSent) {
    // Headers already flushed (SSE stream): emit an SSE error frame instead.
    // NEW23 B-06：只有真的是 SSE 流才写 SSE 帧 —— 否则会把一帧文本塞进 JSON body，
    // 客户端 JSON.parse 直接炸且错误码丢失。
    // 测试替身可能没有 getHeader（tests/ 属人所有，不改夹具）：此时保持旧行为（假定 SSE）。
    const contentType = typeof res.getHeader === 'function'
      ? String(res.getHeader('content-type') ?? '')
      : 'text/event-stream';
    if (!res.writableEnded && contentType.startsWith('text/event-stream')) {
      // P2-13: the fallback frame must satisfy the SseErrorPayload contract
      // (types/agent-events.ts) — the client reads `retryable` unconditionally
      // on every error event, so an unexpected error must still carry it.
      // Unexpected failures are never safe to retry blindly.
      const frame: SseErrorPayload = { code, message, retryable: false };
      res.write(`event: error\ndata: ${JSON.stringify(frame)}\n\n`);
    }
    if (!res.writableEnded) res.end();
    return;
  }
  const safeDetails = sanitizeDetails(details);
  const body: ErrorBody = safeDetails
    ? { error: { code, message, details: safeDetails } }
    : { error: { code, message } };
  res.status(status).json(body);
}

/** 从 req 里安全取 method/path（测试替身可能是 `{}`：非字符串一律空串兜底，绝不抛）。 */
function requestLogMeta(req: unknown): { method: string; path: string } {
  const r = (req ?? {}) as { method?: unknown; originalUrl?: unknown; url?: unknown };
  const method = typeof r.method === 'string' ? r.method : '';
  const rawUrl =
    typeof r.originalUrl === 'string' && r.originalUrl.length > 0
      ? r.originalUrl
      : typeof r.url === 'string'
        ? r.url
        : '';
  let path = '';
  if (rawUrl) {
    try {
      path = redactUrl(rawUrl);
    } catch {
      path = '';
    }
  }
  return { method, path };
}

/** 5xx 落 error 日志（只入服务端日志，不出网）；4xx 静默。日志失败不影响响应。 */
function logServerError(req: unknown, status: number, code: string, err: unknown): void {
  if (status < 500) return;
  try {
    const { method, path } = requestLogMeta(req);
    logError('http_error', { method, path, status, code, ...errorToLogFields(err, true) });
  } catch {
    // 日志通道故障不得改变错误响应
  }
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, `请求参数校验失败: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim());
    return;
  }
  if (isAppError(err)) {
    logServerError(req, err.status, err.code, err);
    sendError(res, err.status, err.code, err.message, err.details);
    return;
  }
  // Unknown error: the response only carries the shape (name), never the raw message/stack;
  // the full detail (errMessage/stack) goes to the server-side error log only.
  const name = err instanceof Error ? err.name : 'UnknownError';
  logServerError(req, 500, ErrorCode.INTERNAL_ERROR, err);
  sendError(res, 500, ErrorCode.INTERNAL_ERROR, `服务内部错误 (${name})`);
};

/**
 * Shared with app.ts so the body limit and the 413 message cannot drift apart.
 * Raised from 64kb (P2-11): AgentRequestSchema allows `message` up to 32000
 * chars, and 21k CJK chars already UTF-8-encode past 64KB — the old limit
 * rejected spec-legal payloads with a raw 413 before zod ever saw them.
 */
export const JSON_BODY_LIMIT = '256kb';

/** body-parser failures -> unified JSON shell instead of Express's default HTML. */
export const payloadTooLargeHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (err && typeof err === 'object' && 'type' in err) {
    const type = (err as { type?: string }).type;
    if (type === 'entity.too.large') {
      sendError(res, 413, ErrorCode.PAYLOAD_TOO_LARGE, `请求体超过大小限制（最大 ${JSON_BODY_LIMIT.toUpperCase()}）`);
      return;
    }
    // P2-11: malformed JSON used to surface as Express's default HTML 400.
    // The spec promises one application/json error shell, so translate it.
    if (type === 'entity.parse.failed') {
      sendError(res, 400, ErrorCode.VALIDATION_ERROR, '请求体不是合法的 JSON');
      return;
    }
  }
  next(err);
};
