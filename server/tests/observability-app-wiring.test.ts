/**
 * 批次 2.4 可观测性 · app 装配级判据。
 *   1. 静态守卫：server/src/app.ts 中 requestIdMiddleware → requestLogger → express.json 顺序；
 *   2. 运行时最小 app：413 / 400 / 404 都必须经过 requestLogger（X-Request-Id 响应头 + 指标计数）。
 * 运行：cd server && npx vitest run tests/observability-app-wiring.test.ts
 */

import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_ID_HEADER, requestIdMiddleware, requestLogger } from '../src/middlewares/request-log.js';
import { errorHandler, payloadTooLargeHandler } from '../src/middlewares/error-handler.js';
import { notFoundHandler } from '../src/middlewares/not-found.js';
import { getHttpMetrics, resetHttpMetrics } from '../src/utils/http-metrics.js';

const APP_SOURCE = readFileSync(fileURLToPath(new URL('../src/app.ts', import.meta.url)), 'utf8');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.restoreAllMocks();
  resetHttpMetrics();
});

async function startApp(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

/** 按 app.ts 的关键顺序复刻最小 app（略去路由/静态资源，只留本次判据相关中间件）。 */
function buildMinimalApp(): express.Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(requestLogger);
  app.use(express.json({ limit: '1kb' }));
  app.use(payloadTooLargeHandler);
  app.post('/api/echo', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('app.ts 装配顺序（静态守卫）', () => {
  it('requestIdMiddleware → requestLogger → express.json，且 requestLogger 仅挂载一次', () => {
    const idAt = APP_SOURCE.indexOf('app.use(requestIdMiddleware)');
    const logAt = APP_SOURCE.indexOf('app.use(requestLogger)');
    const jsonAt = APP_SOURCE.indexOf('app.use(express.json(');
    expect(idAt).toBeGreaterThanOrEqual(0);
    expect(logAt).toBeGreaterThan(idAt);
    expect(jsonAt).toBeGreaterThan(logAt);
    expect(APP_SOURCE.split('app.use(requestLogger)').length - 1).toBe(1);
    expect(APP_SOURCE.indexOf('app.use(payloadTooLargeHandler)')).toBeGreaterThan(jsonAt);
  });
});

describe('requestLogger 装配运行时判据', () => {
  it('413 / 400 / 404 均带 X-Request-Id，且 total 与 errors4xx 逐请求 +1', async () => {
    const { url, close } = await startApp(buildMinimalApp());
    try {
      resetHttpMetrics();

      const tooLarge = await fetch(`${url}/api/echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: 'x'.repeat(4096) }),
      });
      expect(tooLarge.status).toBe(413);
      expect(tooLarge.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_RE);
      await tooLarge.text();
      let m = getHttpMetrics();
      expect(m.total).toBe(1);
      expect(m.errors4xx).toBe(1);
      expect(m.errors5xx).toBe(0);

      const malformed = await fetch(`${url}/api/echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"a":',
      });
      expect(malformed.status).toBe(400);
      expect(malformed.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_RE);
      await malformed.text();
      m = getHttpMetrics();
      expect(m.total).toBe(2);
      expect(m.errors4xx).toBe(2);
      expect(m.errors5xx).toBe(0);

      const missing = await fetch(`${url}/api/nope`);
      expect(missing.status).toBe(404);
      expect(missing.headers.get(REQUEST_ID_HEADER)).toMatch(UUID_RE);
      await missing.text();
      m = getHttpMetrics();
      expect(m.total).toBe(3);
      expect(m.errors4xx).toBe(3);
      expect(m.errors5xx).toBe(0);
    } finally {
      await close();
    }
  });
});
