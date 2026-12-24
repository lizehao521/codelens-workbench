/** Minimal request logging: method/path/status/duration only. Never logs body, headers, or keys. */

import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';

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

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (config.nodeEnv === 'test') {
    next();
    return;
  }
  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const line = `${req.method} ${redactUrl(req.originalUrl)} ${res.statusCode} ${durationMs}ms`;
    // eslint-disable-next-line no-console
    console.log(line);
  });
  next();
}
