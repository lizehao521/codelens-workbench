/**
 * 判据 · SPA 回退回调语义（R17-C2）。
 *
 * 背景（实读 `node_modules/express/lib/response.js:924-982`）：`res.sendFile` 的 `sendfile()`
 * 在 `onend` / `onfinish` 分支**成功时也调用 `callback()`（err === undefined）**，
 * `onerror` / `onabort` / `ondirectory` 才传 err。
 * 旧实现两处（`app.ts:183-185` 与 `merged-entry.ts:103-105`）都写成
 *   `res.sendFile('index.html', {root}, (err) => next(err ?? new AppError(NOT_FOUND, '页面不存在')))`
 * ⇒ 每次**成功**的 SPA 响应之后都会把一条合成 404 AppError 送进错误管线。
 * 今天 errorHandler 因 headersSent 静默吸收，HTTP 面看不出；但任何错误计数/告警都会被污染。
 * 同时 `index.html` 缺失（ENOENT）走 `next(err)` → errorHandler 只能回 500 INTERNAL_ERROR。
 *
 * 本文件用 fake `res` 直接驱动回调（不依赖 Express 内部），把三条语义钉死：
 *   1. 成功（err=undefined）→ **不调 next**；
 *   2. ENOENT → 404 NOT_FOUND 错误壳（不是 500）；
 *   3. 其它错误原样透传；非 GET/HEAD 放行；GET/HEAD 都设 `Cache-Control: no-cache`。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/spa-fallback.test.ts
 */
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { createSpaFallback } from '../src/middlewares/spa-fallback.js';
import { AppError, ErrorCode } from '../src/utils/errors.js';

interface FakeRes {
  headers: Record<string, string>;
  sendFileCalls: Array<{ file: string; opts: unknown }>;
  setHeader(name: string, value: string): void;
  sendFile(file: string, opts: unknown, cb: (err?: NodeJS.ErrnoException) => void): void;
}

function fakeRes(err?: NodeJS.ErrnoException): FakeRes {
  const res: FakeRes = {
    headers: {},
    sendFileCalls: [],
    setHeader(name, value) {
      res.headers[name.toLowerCase()] = value;
    },
    sendFile(file, opts, cb) {
      res.sendFileCalls.push({ file, opts });
      cb(err); // Express 成功时同样会以 err=undefined 回调
    },
  };
  return res;
}

function fakeReq(method: string, path: string): Request {
  return { method, path } as unknown as Request;
}

function nextSpy(): { next: NextFunction; calls: unknown[] } {
  const calls: unknown[] = [];
  const next = ((err?: unknown) => {
    calls.push(err);
  }) as NextFunction;
  return { next, calls };
}

function call(
  method: string,
  path: string,
  err?: NodeJS.ErrnoException,
): { res: FakeRes; calls: unknown[] } {
  const res = fakeRes(err);
  const { next, calls } = nextSpy();
  createSpaFallback('/dist-client')(fakeReq(method, path), res as unknown as Response, next);
  return { res, calls };
}

describe('R17-C2 createSpaFallback 回调语义', () => {
  it('成功（err=undefined）不得调 next —— 旧实现会在这里塞一条合成 404 AppError', () => {
    const { res, calls } = call('GET', '/deep/spa/route');
    expect(res.sendFileCalls).toEqual([{ file: 'index.html', opts: { root: '/dist-client' } }]);
    expect(calls).toEqual([]);
  });

  it('GET/HEAD 都设 Cache-Control: no-cache（壳必须每次重新验证）', () => {
    for (const method of ['GET', 'HEAD']) {
      const { res } = call(method, '/');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.sendFileCalls).toHaveLength(1);
    }
  });

  it('ENOENT（index.html 缺失）→ 404 NOT_FOUND 错误壳，不是 500', () => {
    const enoent = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
    const { calls } = call('GET', '/missing-shell', enoent);
    expect(calls).toHaveLength(1);
    const err = calls[0];
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(ErrorCode.NOT_FOUND);
    expect((err as AppError).status).toBe(404);
  });

  it('其它 sendFile 错误原样透传（不吞、不改写）', () => {
    const eacces = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    const { calls } = call('GET', '/x', eacces);
    expect(calls).toEqual([eacces]);
  });

  it('非 GET/HEAD 方法直接放行：不调 sendFile、不设头', () => {
    const { res, calls } = call('POST', '/deep/spa/route');
    expect(res.sendFileCalls).toEqual([]);
    expect(res.headers['cache-control']).toBeUndefined();
    expect(calls).toEqual([undefined]);
  });
});
