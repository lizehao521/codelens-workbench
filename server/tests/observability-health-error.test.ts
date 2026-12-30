/**
 * 批次 2.4：5xx 日志 + 健康面 http 指标。边界/加固用例见 observability-health-error-edge.test.ts。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { errorHandler, payloadTooLargeHandler } from '../src/middlewares/error-handler.js';
import { AppError, ErrorCode } from '../src/utils/errors.js';
import { runWithRequestContext } from '../src/utils/request-context.js';
import { getHttpMetrics, recordHttpRequest, resetHttpMetrics } from '../src/utils/http-metrics.js';
import { getFatalStats } from '../src/utils/fatal-stats.js';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { HealthController } from '../src/controllers/health.controller.js';
import type { McpManagerService } from '../src/services/mcp/mcp-manager.service.js';

interface FakeResponse {
  statusCode: number; body: unknown; headersSent: boolean; writableEnded: boolean; written: string[];
  status(code: number): FakeResponse; json(payload: unknown): FakeResponse;
  write(chunk: string): boolean; end(): FakeResponse;
}

function fakeRes(opts: { headersSent?: boolean } = {}): FakeResponse {
  const res: FakeResponse = {
    statusCode: 0, body: undefined, headersSent: opts.headersSent ?? false, writableEnded: false, written: [],
    status(code) { res.statusCode = code; return res; },
    json(payload) { res.body = payload; return res; },
    write(chunk) { res.written.push(chunk); return true; },
    end() { res.writableEnded = true; return res; },
  };
  return res;
}

const noop = (() => {}) as never;

/** 断言 console.error 恰一次，且首参是单行合法 JSON；返回解析后的日志对象。 */
function captureErrorLog(): { parsed: () => Record<string, unknown>; restore: () => void } {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  return {
    parsed: () => {
      expect(spy).toHaveBeenCalledTimes(1);
      const first = spy.mock.calls[0]?.[0];
      expect(typeof first).toBe('string');
      const line = first as string;
      expect(line).not.toContain('\n');
      return JSON.parse(line) as Record<string, unknown>;
    },
    restore: () => spy.mockRestore(),
  };
}

describe('errorHandler: 5xx server-side error logging (batch 2.4)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('未知错误 500：响应壳不变；console.error 恰一次，单行 JSON 含脱敏 path 与 errMessage/stack', () => {
    const log = captureErrorLog();
    const res = fakeRes();
    const req = { method: 'POST', originalUrl: '/api/v1/x?token=abc&x=1' };
    errorHandler(new Error('secret upstream payload'), req as never, res as never, noop);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: { code: ErrorCode.INTERNAL_ERROR, message: '服务内部错误 (Error)' } });
    expect(JSON.stringify(res.body)).not.toContain('secret upstream payload');
    const entry = log.parsed();
    expect(entry.level).toBe('error');
    expect(entry.event).toBe('http_error');
    expect(entry.status).toBe(500);
    expect(entry.code).toBe('INTERNAL_ERROR');
    expect(entry.method).toBe('POST');
    expect(String(entry.errMessage)).toContain('secret upstream payload');
    expect(typeof entry.stack).toBe('string');
    expect(String(entry.stack)).toContain('secret upstream payload');
    expect(typeof entry.path).toBe('string');
    expect(String(entry.path)).not.toContain('abc');
    expect(String(entry.path)).toContain('token=***');
    expect(String(entry.path)).toContain('/api/v1/x');
  });

  it('requestId 由 ALS 自动进日志；响应体不泄露 requestId 或 stack', () => {
    const log = captureErrorLog();
    const res = fakeRes();
    runWithRequestContext({ requestId: 'req-12345678' }, () => {
      errorHandler(new Error('boom-in-als'), {} as never, res as never, noop);
    });
    const entry = log.parsed();
    expect(entry.requestId).toBe('req-12345678');
    expect(entry.event).toBe('http_error');
    expect(entry.method).toBe(''); // req 是 `{}` 测试替身：空串兜底，不抛
    expect(entry.path).toBe('');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('req-12345678');
    expect(serialized).not.toContain('stack');
    expect(res.body).toEqual({ error: { code: ErrorCode.INTERNAL_ERROR, message: '服务内部错误 (Error)' } });
  });

  it('AppError 5xx（INTERNAL_ERROR 500 / UPSTREAM_ERROR 502）→ 落 error 日志含 code/stack，响应透传', () => {
    const log = captureErrorLog();
    const res = fakeRes();
    errorHandler(new AppError(ErrorCode.INTERNAL_ERROR, 'boom', 500), { method: 'GET', originalUrl: '/api/v1/app' } as never, res as never, noop);
    const entry = log.parsed();
    expect(entry.level).toBe('error');
    expect(entry.event).toBe('http_error');
    expect(entry.status).toBe(500);
    expect(entry.code).toBe('INTERNAL_ERROR');
    expect(entry.method).toBe('GET');
    expect(entry.path).toBe('/api/v1/app');
    expect(String(entry.errMessage)).toContain('boom');
    expect(typeof entry.stack).toBe('string');
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'boom' } });
    log.restore();
    const log502 = captureErrorLog();
    const res502 = fakeRes();
    errorHandler(new AppError(ErrorCode.UPSTREAM_ERROR, '上游失败'), { method: 'POST', url: '/api/v1/run' } as never, res502 as never, noop);
    const entry502 = log502.parsed();
    expect(entry502.status).toBe(502);
    expect(entry502.code).toBe('UPSTREAM_ERROR');
    expect(entry502.path).toBe('/api/v1/run'); // originalUrl 缺失时回落 url
    expect(res502.statusCode).toBe(502);
  });

  it('AppError 4xx（VALIDATION_ERROR 400 / RECOVERY_LOCKED 423）→ 不落 error 日志', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res400 = fakeRes();
    errorHandler(new AppError(ErrorCode.VALIDATION_ERROR, 'bad', 400), { method: 'POST' } as never, res400 as never, noop);
    const res423 = fakeRes();
    errorHandler(new AppError(ErrorCode.RECOVERY_LOCKED, '已锁定', 423), {} as never, res423 as never, noop);
    expect(spy).not.toHaveBeenCalled();
    expect(res400.statusCode).toBe(400);
    expect(res423.statusCode).toBe(423);
  });

  it('ZodError 400 与 payloadTooLargeHandler 413/400 不落 error 日志', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const parsed = z.object({ message: z.string() }).safeParse({ message: 42 });
    expect(parsed.success).toBe(false);
    const resZod = fakeRes();
    if (!parsed.success) errorHandler(parsed.error, {} as never, resZod as never, noop);
    const res413 = fakeRes();
    payloadTooLargeHandler({ type: 'entity.too.large' } as Error, {} as never, res413 as never, noop);
    const res400 = fakeRes();
    payloadTooLargeHandler({ type: 'entity.parse.failed' } as Error, {} as never, res400 as never, noop);
    expect(spy).not.toHaveBeenCalled();
    expect(resZod.statusCode).toBe(400);
    expect(res413.statusCode).toBe(413);
    expect(res400.statusCode).toBe(400);
  });
  it('SSE（headersSent）路径的 5xx 同样落 error 日志并写出降级帧', () => {
    const log = captureErrorLog();
    const res = fakeRes({ headersSent: true });
    errorHandler(new Error('sse boom'), { method: 'GET', originalUrl: '/api/v1/stream?token=zzz' } as never, res as never, noop);
    const entry = log.parsed();
    expect(entry.event).toBe('http_error');
    expect(entry.status).toBe(500);
    expect(entry.code).toBe('INTERNAL_ERROR');
    expect(String(entry.path)).not.toContain('zzz');
    expect(String(entry.path)).toContain('token=***');
    expect(res.written.join('')).toContain('event: error');
    expect(res.written.join('')).toContain('"retryable":false');
    expect(res.writableEnded).toBe(true);
  });
  it('抛出的值是非 Error（字符串/对象）时：日志不抛、响应仍为 500 壳', () => {
    const log = captureErrorLog();
    const resStr = fakeRes();
    expect(() => errorHandler('raw string failure', { method: 'GET' } as never, resStr as never, noop)).not.toThrow();
    expect(resStr.statusCode).toBe(500);
    expect((resStr.body as { error: { code: string } }).error.code).toBe('INTERNAL_ERROR');
    expect(log.parsed().status).toBe(500);
    expect(JSON.stringify(resStr.body)).not.toContain('raw string failure');
    log.restore();
    const log2 = captureErrorLog();
    const resObj = fakeRes();
    expect(() => errorHandler({ message: 'obj failure' }, {} as never, resObj as never, noop)).not.toThrow();
    expect(resObj.statusCode).toBe(500);
    expect(resObj.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: '服务内部错误 (UnknownError)' } });
    expect(log2.parsed().event).toBe('http_error');
    log2.restore();
  });
});
const dirs: string[] = [];

function makeController(sandboxRoot: string): { controller: HealthController; db: Db; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'codelens-obs-health-'));
  const dbPath = path.join(dir, 'agent.db');
  const db = createDb(dbPath);
  db.exec(SCHEMA_SQL);
  const mcp = { health: () => ({ servers: 2, healthy: 1 }) } as unknown as McpManagerService;
  const controller = new HealthController(db, mcp, sandboxRoot, dbPath);
  return { controller, db, dir };
}

function captureJson(): { res: Response; body: () => Record<string, any> } {
  let body: Record<string, any> = {};
  const res = { json: (b: Record<string, any>) => { body = b; } } as unknown as Response;
  return { res, body: () => body };
}

function expectFiniteNonNegative(v: unknown): void {
  expect(typeof v).toBe('number');
  expect(Number.isFinite(v as number)).toBe(true);
  expect(v as number).toBeGreaterThanOrEqual(0);
}

describe('http metrics + health controller http block (batch 2.4)', () => {
  afterEach(() => {
    resetHttpMetrics();
    try {
      for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    } catch (err) {
      console.warn('[test-cleanup] 临时目录清理失败（不影响测试结论）:', err instanceof Error ? err.message : err);
    }
  });

  it('getHttpMetrics 汇总 total/errors5xx/errors4xx/rate5xx/maxDurationMs/eventLoopDelayMs', () => {
    resetHttpMetrics();
    recordHttpRequest(200, 30);
    recordHttpRequest(200, 10);
    recordHttpRequest(500, 120);
    const m = getHttpMetrics();
    expect(m.total).toBe(3);
    expect(m.errors5xx).toBe(1);
    expect(m.errors4xx).toBe(0);
    expect(m.rate5xx).toBeCloseTo(1 / 3, 10);
    expect(m.maxDurationMs).toBe(120);
    expectFiniteNonNegative(m.eventLoopDelayMs.meanMs);
    expectFiniteNonNegative(m.eventLoopDelayMs.p99Ms);
    expectFiniteNonNegative(m.eventLoopDelayMs.maxMs);
  });

  it('零请求读数：total=0、rate5xx=0、无 NaN', () => {
    resetHttpMetrics();
    const m = getHttpMetrics();
    expect(m.total).toBe(0);
    expect(m.errors5xx).toBe(0);
    expect(m.errors4xx).toBe(0);
    expect(m.rate5xx).toBe(0);
    expect(m.maxDurationMs).toBe(0);
    expectFiniteNonNegative(m.eventLoopDelayMs.meanMs);
    expectFiniteNonNegative(m.eventLoopDelayMs.p99Ms);
    expectFiniteNonNegative(m.eventLoopDelayMs.maxMs);
  });

  it('HealthController 响应顶层带 http 块（3 次请求中 1 次 5xx），既有 status/db.ok 仍在', () => {
    resetHttpMetrics();
    recordHttpRequest(200, 30);
    recordHttpRequest(200, 10);
    recordHttpRequest(500, 120);
    const sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-obs-sandbox-'));
    dirs.push(sandboxRoot);
    const { controller, db, dir } = makeController(sandboxRoot);
    dirs.push(dir);
    try {
      const { res, body } = captureJson();
      controller.check({} as any, res);
      const b = body();
      expect(b.http).toBeDefined();
      expect(b.http.total).toBe(3);
      expect(b.http.errors5xx).toBe(1);
      expect(b.http.errors4xx).toBe(0);
      expect(b.http.rate5xx).toBeCloseTo(1 / 3, 10);
      expect(b.http.maxDurationMs).toBe(120);
      expectFiniteNonNegative(b.http.eventLoopDelayMs.meanMs);
      expectFiniteNonNegative(b.http.eventLoopDelayMs.p99Ms);
      expectFiniteNonNegative(b.http.eventLoopDelayMs.maxMs);
      // 既有字段仍在；status 由 db/sandbox/fatals 决定（不假设全局 fatals 为 0）
      const fatalTotal = getFatalStats().total;
      expect(b.fatals.total).toBe(fatalTotal);
      expect(b.status).toBe(fatalTotal > 0 ? 'degraded' : 'ok');
      expect(b.db.ok).toBe(true);
      expect(b.sandbox.rootConfigured).toBe(true);
    } finally {
      db.close();
    }
  });

  it('零请求时健康响应 http.rate5xx === 0（无 NaN）', () => {
    resetHttpMetrics();
    const sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-obs-sandbox0-'));
    dirs.push(sandboxRoot);
    const { controller, db, dir } = makeController(sandboxRoot);
    dirs.push(dir);
    try {
      const { res, body } = captureJson();
      controller.check({} as any, res);
      const b = body();
      expect(b.http.total).toBe(0);
      expect(b.http.rate5xx).toBe(0);
      expectFiniteNonNegative(b.http.eventLoopDelayMs.meanMs);
      expect(b.db.ok).toBe(true);
    } finally {
      db.close();
    }
  });
});
