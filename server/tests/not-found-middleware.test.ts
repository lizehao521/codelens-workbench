/**
 * 判据 · 404 中间件四分支（R17-C5）。
 *
 * 背景：`not-found.ts:24-35` 尾注自认「裸 `/api` 用例尚无专门断言（见日志 P-09）」；
 * 实测 `tests/` 对 `notFoundHandler` 0 命中、`'/api'` 字面量在 tests/ 0 命中 ——
 * 「`/api` 前缀一律 JSON 错误壳」这条 spec 契约的 4 个分支全无判据。
 *
 * 装配与 app.ts 同序：业务路由 → `notFoundHandler` → 下游「SPA 回退」占位 → `errorHandler`。
 * 覆盖（5 条）：
 *   1. `GET /api`（裸）→ 404 JSON 错误壳（删掉 `req.path === '/api' ||` 就会回 200 index.html）；
 *   2. `GET /api/` → 404 JSON 错误壳；
 *   3. `POST /api/v1/nope` → 404 JSON 错误壳；
 *   4. 非 API 的 POST → 404 JSON（不再落 Express 默认 HTML）；
 *   5. 非 API 的 GET/HEAD 不被截获 → 交给下游（SPA）200。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/not-found-middleware.test.ts
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { notFoundHandler } from '../src/middlewares/not-found.js';
import { errorHandler } from '../src/middlewares/error-handler.js';

function makeApp(): express.Express {
  const app = express();
  app.get('/api/v1/ok', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(notFoundHandler);
  // 下游「SPA 回退」占位：只有没被 notFoundHandler 截获的 GET/HEAD 才会到这里
  app.use((_req, res) => {
    res.status(200).type('html').send('<!DOCTYPE html><div id="root"></div>');
  });
  app.use(errorHandler);
  return app;
}

describe('R17-C5 notFoundHandler 四分支', () => {
  it('GET /api（裸路径）→ 404 JSON 错误壳（不是 SPA 200）', async () => {
    const res = await request(makeApp()).get('/api');
    expect(res.status).toBe(404);
    expect(String(res.headers['content-type'])).toContain('application/json');
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/ → 404 JSON 错误壳', async () => {
    const res = await request(makeApp()).get('/api/');
    expect(res.status).toBe(404);
    expect(String(res.headers['content-type'])).toContain('application/json');
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('POST /api/v1/nope → 404 JSON 错误壳', async () => {
    const res = await request(makeApp()).post('/api/v1/nope').send({ a: 1 });
    expect(res.status).toBe(404);
    expect(String(res.headers['content-type'])).toContain('application/json');
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('非 API 的 POST → 404 JSON（不再是 Express 默认 HTML）', async () => {
    const res = await request(makeApp()).post('/some/unknown/path').send({ a: 1 });
    expect(res.status).toBe(404);
    expect(String(res.headers['content-type'])).toContain('application/json');
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('非 API 的 GET/HEAD 不被截获 → 下游 SPA 200', async () => {
    const app = makeApp();
    const get = await request(app).get('/deep/spa/route');
    expect(get.status).toBe(200);
    expect(get.text).toContain('id="root"');

    const head = await request(app).head('/deep/spa/route');
    expect(head.status).toBe(200);
  });
});
