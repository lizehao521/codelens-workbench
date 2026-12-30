/**
 * 请求日志（可观测性 · 请求侧）：requestId 透传 + 脱敏后的结构化完成日志 + HTTP 指标。
 * 只记录 method/path/status/duration/requestId —— 永不记录 body、headers 或查询串明文。
 */

import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';
import { getRequestId, runWithRequestContext } from '../utils/request-context.js';
import { logError, logInfo, logWarn, type LogFields } from '../utils/logger.js';
import { recordHttpRequest } from '../utils/http-metrics.js';

/** D23：查询串里可能带密钥/恢复码；日志只保留路径与脱敏后的参数。
 *  C1（B5 观察项收尾）：补 auth/credential/passwd/private_key——API 暂无此参数名，
 *  但清单要先于参数出现，避免第一个带 auth 的路由直接漏明文。
 *  R17-C3：补 OAuth 三家（access_token / refresh_token / id_token）、client_secret 与
 *  连字符形态 api-key（同目录 error-handler.ts:17 的 api[_-]?key 早已覆盖该形态）。
 *  仍然是**整名锚定**：不放宽成裸 *-key / *-token 通配（`pageToken` 这类正常参数必须保留）。 */
const SENSITIVE_QUERY =
  /^(token|device_?token|access_?token|refresh_?token|id_?token|recovery|recovery_?code|code|api[-_]?key|key|secret|client_?secret|password|passwd|signature|sig|auth|authorization|credential|private_?key)$/i;

export function redactUrl(url: string): string {
  const queryAt = url.indexOf('?');
  if (queryAt < 0) return url;
  const path = url.slice(0, queryAt);
  const params = new URLSearchParams(url.slice(queryAt + 1));
  let changed = false;
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY.test(key)) {
      params.set(key, '***');
      changed = true;
    }
  }
  return changed ? `${path}?${params.toString()}` : url;
}

/** 请求追踪响应头（回显上游合法 id 或回写新生成的 UUID）。 */
export const REQUEST_ID_HEADER = 'X-Request-Id';

/** 入站 requestId 白名单：8–64 位字母/数字/点/下划线/连字符；挡日志注入、超长与非法字符。 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

export interface RequestLogFields {
  requestId?: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

/** 合法入站值（数组取首元素）复用；否则生成新 UUID。 */
export function resolveRequestId(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string' && REQUEST_ID_PATTERN.test(candidate)) return candidate;
  return randomUUID();
}

/** 建立请求上下文：生成/复用 requestId，写响应头与 res.locals，并在 ALS 上下文中调用 next()。 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const raw = req.headers ? req.headers['x-request-id'] : undefined;
  const id = resolveRequestId(raw);
  try {
    if (typeof res.setHeader === 'function') res.setHeader(REQUEST_ID_HEADER, id);
  } catch {
    /* 响应头写入失败不阻断请求（响应头值受白名单约束，正常不会失败） */
  }
  try {
    if (res.locals && typeof res.locals === 'object') res.locals.requestId = id;
  } catch {
    /* res.locals 不可写时容错 */
  }
  runWithRequestContext({ requestId: id }, () => next());
}

/** 纯函数：构造完成日志字段（path 已脱敏；不含 body/headers/query 明文；requestId 仅透传传入值）。 */
export function buildRequestLogFields(
  req: Pick<Request, 'method' | 'originalUrl' | 'url'>,
  status: number,
  durationMs: number,
  requestId?: string,
): RequestLogFields {
  const method = typeof req.method === 'string' ? req.method : '';
  const rawUrl =
    typeof req.originalUrl === 'string' && req.originalUrl.length > 0
      ? req.originalUrl
      : typeof req.url === 'string'
        ? req.url
        : '';
  const fields: RequestLogFields = {
    method,
    path: redactUrl(rawUrl),
    status: Number.isFinite(status) ? status : 0,
    durationMs: Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0,
  };
  if (requestId !== undefined) fields.requestId = requestId;
  return fields;
}

/** 按状态码分级落日志：500–599→error，400–499→warn，其余（含 600）→info；口径与 http-metrics 一致。 */
export function logRequestCompletion(fields: RequestLogFields): void {
  const payload: LogFields = { ...fields };
  const status = Number.isFinite(fields.status) ? fields.status : 0;
  if (status >= 500 && status <= 599) logError('http_request', payload);
  else if (status >= 400 && status <= 499) logWarn('http_request', payload);
  else logInfo('http_request', payload);
}

/**
 * 请求日志 + 指标中间件：
 *   - 进入时同步捕获 requestId（finish 回调的异步上下文未必保留 ALS）与 startedAt；
 *   - finish 时始终 recordHttpRequest；
 *   - 仅非测试环境写结构化日志（测试环境静默但仍记指标）。
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = Date.now();
  let requestId: string | undefined;
  try {
    const fromAls = getRequestId();
    const fromLocals =
      res.locals && typeof res.locals.requestId === 'string' ? (res.locals.requestId as string) : undefined;
    requestId = fromAls ?? fromLocals;
  } catch {
    requestId = undefined;
  }
  res.on('finish', () => {
    const durationMs = Math.max(0, Date.now() - startedAt);
    try {
      recordHttpRequest(res.statusCode, durationMs);
    } catch {
      /* 指标失败不影响响应收尾 */
    }
    if (config.nodeEnv === 'test') return;
    try {
      logRequestCompletion(buildRequestLogFields(req, res.statusCode, durationMs, requestId));
    } catch {
      /* 日志失败不影响响应收尾 */
    }
  });
  next();
}
