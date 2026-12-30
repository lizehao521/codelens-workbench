/** 批次 2.4 可观测性 · 请求侧判据：ALS requestId / JSON 日志 / HTTP 指标 / request-log。
 *  运行：cd server && npx vitest run tests/observability-request-logging.test.ts */

import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config/env.js';
import { getRequestId, runWithRequestContext } from '../src/utils/request-context.js';
import { errorToLogFields, formatLogLine, logError, logInfo, logWarn } from '../src/utils/logger.js';
import { getHttpMetrics, recordHttpRequest, resetHttpMetrics } from '../src/utils/http-metrics.js';
import {
  REQUEST_ID_HEADER, buildRequestLogFields, logRequestCompletion, requestIdMiddleware, requestLogger, resolveRequestId,
} from '../src/middlewares/request-log.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.restoreAllMocks();
  resetHttpMetrics();
});

/** 极简 HTTP 服务器（回环随机端口），验证中间件与 ALS 的端到端行为。 */
async function startApp(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const parseLine = (spy: { mock: { calls: unknown[][] } }, idx = 0): Record<string, unknown> =>
  JSON.parse(String(spy.mock.calls[idx]?.[0])) as Record<string, unknown>;

describe('resolveRequestId', () => {
  it('合法入站值复用；数组取首元素', () => {
    expect(resolveRequestId('abcd1234')).toBe('abcd1234');
    expect(resolveRequestId('A1b2C3d4-e5f6_7890.xyz')).toBe('A1b2C3d4-e5f6_7890.xyz');
    expect(resolveRequestId(['valid-id-123', 'other-id-456'])).toBe('valid-id-123');
  });

  it('缺失/过短/过长/非法字符（CRLF、script、空格）→ 新 UUID', () => {
    const bad: Array<string | string[] | undefined> = [
      undefined, '', 'abc', 'a'.repeat(65), 'abcdefgh\r\nX-Injected: 1', '<script>alert(1)</script>',
      'abc defgh', [], ['bad', 'valid-id-123'],
    ];
    for (const raw of bad) {
      const id = resolveRequestId(raw);
      expect(id).toMatch(UUID_RE);
      expect(id).not.toContain('valid-id-123');
    }
  });
});

describe('requestIdMiddleware', () => {
  it('无入站 id 写响应头与 res.locals，next() 内 ALS 可见', () => {
    const req = { headers: {} } as unknown as Request;
    const headers: Record<string, string> = {};
    const res = {
      locals: {} as Record<string, unknown>,
      setHeader: (name: string, value: string) => { headers[name] = value; },
    } as unknown as Response;
    let inNext: string | undefined;
    const next = vi.fn(() => { inNext = getRequestId(); });
    requestIdMiddleware(req, res, next as unknown as NextFunction);
    expect(next).toHaveBeenCalledTimes(1);
    const id = headers[REQUEST_ID_HEADER];
    expect(id).toMatch(UUID_RE);
    expect(res.locals.requestId).toBe(id);
    expect(inNext).toBe(id);
    expect(getRequestId()).toBeUndefined();
  });

  it('express 端到端：响应头、下游 getRequestId、入站复用/替换', async () => {
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/echo', (_req, res) => { res.json({ id: getRequestId(), locals: res.locals.requestId }); });
    const { url, close } = await startApp(app);
    try {
      const r1 = await fetch(`${url}/echo`);
      const h1 = r1.headers.get(REQUEST_ID_HEADER);
      expect(h1).toMatch(UUID_RE);
      const b1 = (await r1.json()) as { id: string; locals: string };
      expect(b1.id).toBe(h1);
      expect(b1.locals).toBe(h1);

      const r2 = await fetch(`${url}/echo`, { headers: { 'X-Request-Id': 'client-req-0001' } });
      expect(r2.headers.get(REQUEST_ID_HEADER)).toBe('client-req-0001');
      expect(((await r2.json()) as { id: string }).id).toBe('client-req-0001');

      const r3 = await fetch(`${url}/echo`, { headers: { 'X-Request-Id': 'bad id <script>' } });
      const h3 = r3.headers.get(REQUEST_ID_HEADER);
      expect(h3).toMatch(UUID_RE);
      expect(((await r3.json()) as { id: string }).id).toBe(h3);
    } finally {
      await close();
    }
  });
});

describe('logger', () => {
  it('logInfo/logWarn/logError 输出单行 JSON，自动补 requestId，剔除 undefined', () => {
    const info = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    runWithRequestContext({ requestId: 'req-abc-123' }, () => {
      logInfo('test_event', { foo: 1, nope: undefined });
      logWarn('warn_event', { w: true });
      logError('err_event', { e: 'x' });
    });
    const li = parseLine(info);
    expect(li.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(li.level).toBe('info');
    expect(li.event).toBe('test_event');
    expect(li.requestId).toBe('req-abc-123');
    expect(li.foo).toBe(1);
    expect('nope' in li).toBe(false);
    expect(parseLine(warn).level).toBe('warn');
    expect(parseLine(error).level).toBe('error');
    expect(info).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('errorToLogFields：截断 stack/message、includeStack=false 不带 stack、非 Error 不抛', () => {
    const err = new Error('m'.repeat(1500));
    err.stack = 's'.repeat(5000);
    const full = errorToLogFields(err);
    expect(full.errName).toBe('Error');
    expect(full.errMessage.length).toBe(1000);
    expect(full.stack?.length).toBe(4000);
    expect('stack' in errorToLogFields(err, false)).toBe(false);
    expect(errorToLogFields('boom')).toEqual({ errName: 'string', errMessage: 'boom' });
    expect(errorToLogFields(null).errName).toBe('UnknownError');
    expect(errorToLogFields(undefined).errName).toBe('UnknownError');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const fromCircular = errorToLogFields(circular);
    expect(fromCircular.errName).toBe('object');
    expect(fromCircular.errMessage.length).toBeGreaterThan(0);
    expect(fromCircular.errMessage.length).toBeLessThanOrEqual(1000);
    const hostile = Object.create({ toJSON: () => { throw new Error('x'); } }) as unknown;
    expect(() => errorToLogFields(hostile)).not.toThrow();
  });

  it('formatLogLine 对循环引用/BigInt 不抛，回退为合法 JSON', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const p1 = parseLine({ mock: { calls: [[formatLogLine('info', 'circular_event', { circular })]] } });
    expect(p1.logSerializeFailed).toBe(true);
    expect(p1.event).toBe('circular_event');
    expect(p1.level).toBe('info');
    expect(typeof p1.ts).toBe('string');
    const l2 = formatLogLine('warn', 'bigint_event', { n: 10n });
    expect(parseLine({ mock: { calls: [[l2]] } }).logSerializeFailed).toBe(true);
  });
});

describe('request-log', () => {
  it('buildRequestLogFields 脱敏敏感查询参数并透传 requestId', () => {
    const fields = buildRequestLogFields(
      { method: 'GET', originalUrl: '/api/x?token=abc&deviceToken=dt&x=1', url: '/api/x' }, 200, 12.5, 'rid-12345678',
    );
    expect(fields.method).toBe('GET');
    expect(fields.path).toContain('token=***');
    expect(fields.path).toContain('deviceToken=***');
    expect(fields.path).toContain('x=1');
    expect(fields.path).not.toContain('abc');
    expect(fields.path).not.toContain('dt');
    expect(fields.status).toBe(200);
    expect(fields.durationMs).toBe(12.5);
    expect(fields.requestId).toBe('rid-12345678');
    const noId = buildRequestLogFields({ method: '', originalUrl: '', url: '/fallback' }, Number.NaN, Number.NaN);
    expect(noId.path).toBe('/fallback');
    expect(noId.status).toBe(0);
    expect(noId.durationMs).toBe(0);
    expect('requestId' in noId).toBe(false);
  });

  it('logRequestCompletion：200→log / 404→warn / 500→error，event=http_request 且 JSON 可解析', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    logRequestCompletion({ requestId: 'rid-12345678', method: 'GET', path: '/a', status: 200, durationMs: 1 });
    logRequestCompletion({ method: 'GET', path: '/b', status: 404, durationMs: 1 });
    logRequestCompletion({ method: 'POST', path: '/c', status: 500, durationMs: 2 });
    const l = parseLine(log);
    expect(l.event).toBe('http_request');
    expect(l.level).toBe('info');
    expect(l.status).toBe(200);
    expect(l.requestId).toBe('rid-12345678');
    const w = parseLine(warn);
    expect(w.level).toBe('warn');
    expect(w.status).toBe(404);
    const e = parseLine(error);
    expect(e.level).toBe('error');
    expect(e.status).toBe(500);
    expect(e.event).toBe('http_request');
  });

  it('requestLogger：测试环境静默但仍记指标', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = Object.assign(new EventEmitter(), { statusCode: 503, locals: { requestId: 'rid-local-123' } });
    const req = { method: 'GET', originalUrl: '/api/v1/x?token=abc', url: '/api/v1/x' } as unknown as Request;
    const next = vi.fn();
    runWithRequestContext({ requestId: 'rid-als-123456' }, () => {
      requestLogger(req, res as unknown as Response, next as unknown as NextFunction);
    });
    expect(next).toHaveBeenCalledTimes(1);
    res.emit('finish');
    const m = getHttpMetrics();
    expect(m.total).toBe(1);
    expect(m.errors5xx).toBe(1);
    expect(m.rate5xx).toBe(1);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('requestLogger：非测试环境在进入时同步捕获 requestId（finish 在 ALS 外仍命中）并脱敏查询串', () => {
    const prevEnv = config.nodeEnv;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      config.nodeEnv = 'development';
      const res = Object.assign(new EventEmitter(), {
        statusCode: 200,
        locals: { requestId: 'rid-local-must-not-win' },
      });
      const req = { method: 'GET', originalUrl: '/api/v1/x?token=supersecret&x=1', url: '/api/v1/x' } as unknown as Request;
      const next = vi.fn();
      runWithRequestContext({ requestId: 'rid-als-123456' }, () => {
        requestLogger(req, res as unknown as Response, next as unknown as NextFunction);
      });
      expect(next).toHaveBeenCalledTimes(1);
      res.emit('finish'); // finish 回调在 ALS 上下文之外执行
      expect(log).toHaveBeenCalledTimes(1);
      const line = parseLine(log);
      expect(line.event).toBe('http_request');
      expect(line.level).toBe('info');
      expect(line.requestId).toBe('rid-als-123456');
      expect(line.method).toBe('GET');
      expect(line.status).toBe(200);
      expect(typeof line.durationMs).toBe('number');
      expect(String(line.path)).toContain('token=***');
      expect(String(line.path)).not.toContain('supersecret');
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    } finally {
      config.nodeEnv = prevEnv;
      log.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    }
  });
});

describe('http-metrics', () => {
  it('reset 后零值自洽；2×200+1×500 → total=3/errors5xx=1/rate5xx≈1/3；非法入参不产生 NaN', () => {
    resetHttpMetrics();
    const zero = getHttpMetrics();
    expect(zero).toMatchObject({ total: 0, errors5xx: 0, errors4xx: 0, rate5xx: 0, maxDurationMs: 0 });
    const delayValues = (d: { meanMs: number; p99Ms: number; maxMs: number }): number[] => [d.meanMs, d.p99Ms, d.maxMs];
    for (const v of delayValues(zero.eventLoopDelayMs)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
    recordHttpRequest(200, 12);
    recordHttpRequest(200, 30);
    recordHttpRequest(500, 7);
    const m = getHttpMetrics();
    expect(m.total).toBe(3);
    expect(m.errors5xx).toBe(1);
    expect(m.errors4xx).toBe(0);
    expect(m.rate5xx).toBeCloseTo(1 / 3, 10);
    expect(m.maxDurationMs).toBe(30);
    recordHttpRequest(Number.NaN, Number.NaN);
    recordHttpRequest(404, -5);
    recordHttpRequest(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    const after = getHttpMetrics();
    expect(after.total).toBe(6);
    expect(after.errors4xx).toBe(1);
    expect(after.maxDurationMs).toBe(30);
    for (const v of [after.total, after.errors5xx, after.errors4xx, after.rate5xx, after.maxDurationMs, ...delayValues(after.eventLoopDelayMs)]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
    resetHttpMetrics();
    expect(getHttpMetrics().total).toBe(0);
  });
});
