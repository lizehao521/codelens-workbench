/**
 * 批次 2.4 边界加固（互审修复轮）：非 Error 抛值 errName/errMessage、req 畸形/缺失不抛、
 * SSE 降级帧逐帧解析不泄 message/stack、健康面 fatals 期望由 getFatalStats() 推导。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { errorHandler } from '../src/middlewares/error-handler.js';
import { ErrorCode } from '../src/utils/errors.js';
import { recordHttpRequest, resetHttpMetrics } from '../src/utils/http-metrics.js';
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

/** 按 SSE 帧分隔（\n\n）解析出 event + JSON data。 */
function frames(res: FakeResponse): Array<{ event: string; data: Record<string, unknown> }> {
  return res.written
    .join('')
    .split('\n\n')
    .filter((block) => block.includes('data: '))
    .map((block) => ({
      event: /^event:\s*(.+)$/m.exec(block)?.[1]?.trim() ?? '',
      data: JSON.parse(/data:\s*(.+)$/m.exec(block)![1]) as Record<string, unknown>,
    }));
}

const noop = (() => {}) as never;

/** 调用 errorHandler，断言不抛、console.error 恰一次且为单行 JSON，返回解析后的日志对象。 */
function run(err: unknown, req: unknown, res: FakeResponse): Record<string, unknown> {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect(() => errorHandler(err as never, req as never, res as never, noop)).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
    const first = spy.mock.calls[0]?.[0];
    expect(typeof first).toBe('string');
    const line = first as string;
    expect(line).not.toContain('\n');
    return JSON.parse(line) as Record<string, unknown>;
  } finally {
    spy.mockRestore();
  }
}

describe('errorHandler 边界加固', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('非 Error 抛值：errName 按 typeof / UnknownError，errMessage 为字符串化值，响应壳一致', () => {
    const cases: Array<{ value: unknown; name: string; msg: string | RegExp }> = [
      { value: 'raw string failure', name: 'string', msg: 'raw string failure' },
      { value: { message: 'obj failure' }, name: 'object', msg: /obj failure/ },
      { value: undefined, name: 'UnknownError', msg: 'undefined' },
      { value: null, name: 'UnknownError', msg: 'null' },
    ];
    for (const c of cases) {
      const res = fakeRes();
      const entry = run(c.value, { method: 'POST', originalUrl: '/api/v1/boom' }, res);
      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({
        error: { code: ErrorCode.INTERNAL_ERROR, message: '服务内部错误 (UnknownError)' },
      });
      expect(entry.event).toBe('http_error');
      expect(entry.status).toBe(500);
      expect(entry.errName).toBe(c.name);
      if (typeof c.msg === 'string') expect(entry.errMessage).toBe(c.msg);
      else expect(String(entry.errMessage)).toMatch(c.msg);
      expect(JSON.stringify(res.body)).not.toContain('raw string failure');
    }
  });

  it('req 为 undefined 或 method/originalUrl 非字符串：不抛，日志 method/path 空串兜底', () => {
    const resNoReq = fakeRes();
    const entryNoReq = run(new Error('no req'), undefined, resNoReq);
    expect(entryNoReq.method).toBe('');
    expect(entryNoReq.path).toBe('');
    expect(resNoReq.statusCode).toBe(500);

    const resBadReq = fakeRes();
    const entryBadReq = run(new Error('bad req'), { method: 123, originalUrl: { evil: true }, url: 456 }, resBadReq);
    expect(entryBadReq.method).toBe('');
    expect(entryBadReq.path).toBe('');
    expect(entryBadReq.event).toBe('http_error');
    expect(resBadReq.statusCode).toBe(500);
  });

  it('SSE 5xx：恰 1 帧 error 帧，data.code=INTERNAL_ERROR，帧内不泄 message/stack；日志含 errMessage/stack', () => {
    const res = fakeRes({ headersSent: true });
    const entry = run(
      new Error('sse boom'),
      { method: 'GET', originalUrl: '/api/v1/stream?token=zzz' },
      res,
    );
    const parsed = frames(res);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].event).toBe('error');
    expect(parsed[0].data.code).toBe(ErrorCode.INTERNAL_ERROR);
    expect(parsed[0].data.retryable).toBe(false);
    const raw = res.written.join('');
    expect(raw).not.toContain('sse boom');
    expect(raw).not.toContain('at ');
    expect(res.writableEnded).toBe(true);
    // 服务端日志仍保留完整 errMessage/stack（只入日志，不出网）
    expect(entry.event).toBe('http_error');
    expect(entry.status).toBe(500);
    expect(entry.method).toBe('GET');
    expect(String(entry.errMessage)).toContain('sse boom');
    expect(typeof entry.stack).toBe('string');
    expect(String(entry.stack)).toContain('sse boom');
    expect(String(entry.path)).not.toContain('zzz');
    expect(String(entry.path)).toContain('token=***');
  });
});

describe('health controller 边界加固', () => {
  const dirs: string[] = [];
  afterEach(() => {
    resetHttpMetrics();
    try {
      for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    } catch (err) {
      console.warn('[test-cleanup] 临时目录清理失败（不影响测试结论）:', err instanceof Error ? err.message : err);
    }
  });

  it('fatals 期望由 getFatalStats() 推导；http.total 与 recordHttpRequest 次数一致；db 在 finally 关闭', () => {
    resetHttpMetrics();
    const sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-obs-edge-sb-'));
    dirs.push(sandboxRoot);
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-obs-edge-db-'));
    dirs.push(dir);
    const dbPath = path.join(dir, 'agent.db');
    const db: Db = createDb(dbPath);
    db.exec(SCHEMA_SQL);
    try {
      const mcp = { health: () => ({ servers: 2, healthy: 1 }) } as unknown as McpManagerService;
      const controller = new HealthController(db, mcp, sandboxRoot, dbPath);
      recordHttpRequest(200, 5);
      recordHttpRequest(404, 7);
      recordHttpRequest(503, 11);
      let body: Record<string, any> = {};
      const res = { json: (b: Record<string, any>) => { body = b; } } as unknown as Response;
      controller.check({} as any, res);

      const fatalTotal = getFatalStats().total;
      expect(body.fatals.total).toBe(fatalTotal);
      expect(body.status).toBe(fatalTotal > 0 ? 'degraded' : 'ok');
      expect(body.http.total).toBe(3);
      expect(body.http.errors5xx).toBe(1);
      expect(body.http.errors4xx).toBe(1);
      expect(body.http.rate5xx).toBeCloseTo(1 / 3, 10);
      // 实际响应形状与 openapi HealthResponse 对齐（无旧 uptime/mcp.servers 字段）
      expect(body.uptime).toBeUndefined();
      expect(body.mcp).toEqual({ connected: 1, configured: 2 });
      expect(body.db.expectedTables).toBe(body.db.actualTables);
      expect(body.db.missingTables).toEqual([]);
      expect(typeof body.uptimeMs).toBe('number');
      expect(Object.keys(body).sort()).toEqual([
        'buildHash', 'db', 'fatals', 'gitCommit', 'http', 'mcp', 'pid',
        'sandbox', 'status', 'toolCount', 'uptimeMs', 'version',
      ]);
    } finally {
      db.close();
    }
  });
});
