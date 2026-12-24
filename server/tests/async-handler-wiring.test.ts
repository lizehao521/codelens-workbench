/**
 * 判据 · 路由错误壳（R16-C1 / 悬置项 P-01）：统一 `asyncHandler` 包装 + 禁止手写 `.catch(next)`。
 *
 * 背景：docs/ADR-008、docs/spec.md、docs/phase1-architecture.md 都宣称「async handler 统一经
 * asyncHandler 包装」，但 `asyncHandler` 全仓 0 引用；8 个 route 文件 11 处内联
 * `void x().catch(next)`，rsi-scheduler 的 2 个 async handler 未包装。`tests/` 对该模块 0 判据。
 *
 * 覆盖：
 *  1. 行为（4 条）：返回 3 参普通 handler；resolve 不调 next；reject 把同一错误交 next；
 *     fn 同步抛错同步冒泡（与内联写法同语义，Express 同步 try/catch 接住）。
 *  2. 接线闸（3 条）：routes 目录不得再出现 `.catch(next)`；`asyncHandler(` 计数钉死 13
 *     （9 文件）；使用它的文件必须从 `../utils/async-handler.js` 导入。
 *
 * 说明：Express 5 会把 **返回的** rejected promise 自动交 next(err)（router/lib/layer.js），
 * 但 `void p.catch(next)` / 块体 async 不 return 的写法会丢 rejection —— 所以约定统一显式包装。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/async-handler-wiring.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it } from 'vitest';
import { asyncHandler } from '../src/utils/async-handler.js';

const ROUTES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'routes');

function routeFiles(): string[] {
  return readdirSync(ROUTES_DIR).filter((f) => f.endsWith('.ts')).sort();
}

function nextSpy(): { next: NextFunction; calls: unknown[] } {
  const calls: unknown[] = [];
  const next = ((err?: unknown) => {
    calls.push(err);
  }) as NextFunction;
  return { next, calls };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

describe('R16-C1 asyncHandler 行为（统一错误壳）', () => {
  it('返回 3 参 handler（Express 视为普通中间件，不是错误中间件）', () => {
    const h = asyncHandler(async () => undefined);
    expect(typeof h).toBe('function');
    expect(h.length).toBe(3);
  });

  it('promise resolve：不调用 next；fn 拿到同一 req/res/next 引用', async () => {
    const req = {} as Request;
    const res = {} as Response;
    const { next, calls } = nextSpy();
    let seen: unknown[] = [];
    const h = asyncHandler((r, s, n) => {
      seen = [r, s, n];
      return Promise.resolve();
    });
    h(req, res, next);
    await flush();
    expect(seen).toEqual([req, res, next]);
    expect(calls).toEqual([]);
  });

  it('promise reject：next 收到同一个错误对象（rejection 不丢）', async () => {
    const err = new Error('boom');
    const { next, calls } = nextSpy();
    const h = asyncHandler(() => Promise.reject(err));
    h({} as Request, {} as Response, next);
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe(err);
  });

  it('fn 同步抛错：同步冒泡给 Express（与内联写法同语义）', () => {
    const err = new Error('sync-boom');
    const { next, calls } = nextSpy();
    const h = asyncHandler(() => {
      throw err;
    });
    expect(() => h({} as Request, {} as Response, next)).toThrow(err);
    expect(calls).toEqual([]);
  });
});

describe('R16-C1 路由错误壳接线闸', () => {
  it('routes 目录不得再出现手写 `.catch(next)`', () => {
    const offenders: string[] = [];
    for (const file of routeFiles()) {
      const lines = readFileSync(join(ROUTES_DIR, file), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/\.catch\(\s*next\s*\)/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders, `以下路由仍手写 .catch(next)：\n${offenders.join('\n')}`).toEqual([]);
  });

  it('异步路由 handler 全部经 asyncHandler 包装：计数钉死 13（9 文件）', () => {
    const wrapped: string[] = [];
    let count = 0;
    for (const file of routeFiles()) {
      const text = readFileSync(join(ROUTES_DIR, file), 'utf8');
      const n = (text.match(/asyncHandler\(/g) ?? []).length;
      if (n > 0) wrapped.push(`${file}:${n}`);
      count += n;
    }
    expect(count).toBe(13);
    expect(wrapped).toEqual([
      'agent.routes.ts:1',
      'artifacts.routes.ts:1',
      'checkpoints.routes.ts:2',
      'judge.routes.ts:1',
      'mcp.routes.ts:3',
      'proposals.routes.ts:1',
      'routines.routes.ts:1',
      'rsi-scheduler.routes.ts:2',
      'runs.routes.ts:1',
    ]);
  });

  it('凡使用 asyncHandler 的路由文件都必须从 ../utils/async-handler.js 导入', () => {
    for (const file of routeFiles()) {
      const text = readFileSync(join(ROUTES_DIR, file), 'utf8');
      if (text.includes('asyncHandler(')) {
        expect(text, file).toContain("from '../utils/async-handler.js'");
      }
    }
  });
});
