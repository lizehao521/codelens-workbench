/** Unified error handler: { "error": { code, message } }. Never leaks apiKey or upstream bodies. */

import type { ErrorRequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { AppError, ErrorCode, isAppError } from '../utils/errors.js';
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
 */
const SECRET_KEY_RE = /(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|authorization|credential|private[_-]?key)/i;
const MAX_DETAIL_ARRAY = 50;

function isScalar(value: unknown): value is string | number | boolean | null {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function sanitizeDetails(details: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (SECRET_KEY_RE.test(key)) continue;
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

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    sendError(res, 400, ErrorCode.VALIDATION_ERROR, `请求参数校验失败: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim());
    return;
  }
  if (isAppError(err)) {
    sendError(res, err.status, err.code, err.message, err.details);
    return;
  }
  // Unknown error: log shape only, never the raw error (may contain upstream payloads/keys).
  const name = err instanceof Error ? err.name : 'UnknownError';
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
