/** 404 handling: JSON for /api/*; other paths fall through to the SPA fallback in app.ts. */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, ErrorCode } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  // 边界：`/api` 与 `/api/` 都算 API 面。旧实现只判 `startsWith('/api/')`，
  // 裸 `GET /api` 会一路掉到 SPA 回退，回一张 200 的 index.html —— 与「/api/* 一律
  // application/json 错误壳」的契约相反，且这种 200 最难被发现（前端会当成“接口存在”）。
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    next(new AppError(ErrorCode.NOT_FOUND, `接口不存在: ${req.method} ${req.path}`));
    return;
  }
  // Non-API path: GET/HEAD are served by the SPA fallback registered later.
  // P2-12: anything else (POST/PUT/DELETE on a non-API path) has no handler at
  // all — it used to fall through to Express's default HTML 404, breaking the
  // spec's "unified application/json error shell". Answer in JSON here.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next(new AppError(ErrorCode.NOT_FOUND, `路径不存在: ${req.method} ${req.path}`));
    return;
  }
  next();
};
/*
 * ── 测试运行备注（R17-C5 已补判据；原 NEW15 / P-09「尚无专门断言」的缺口已闭合）──
 * 测试目的：
 *   1. `GET /api`、`GET /api/`、`POST /api/v1/nope` 一律 `application/json` + 404；
 *   2. 非 API 的 GET/HEAD 不被本中间件截获（留给 SPA 回退），其余方法给 JSON 404；
 *   3. 反证：把 `req.path === '/api' ||` 删掉，用例 1 的裸路径会回 200 + index.html。
 * 运行方式：cd server && node node_modules/vitest/vitest.mjs run tests/not-found-middleware.test.ts
 * 预期结果：5/5 通过（R17-C5 实测反证：删 `req.path === '/api' ||` → 1 failed
 *   「expected 200 to be 404」→ 还原 → 5/5）。
 * 现状：裸 `/api` 判据已由 `tests/not-found-middleware.test.ts` 覆盖（此前 tests/ 对
 *   notFoundHandler 0 命中）。
 */