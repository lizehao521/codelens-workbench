/**
 * 批次 2.4 可观测性 · 日志/计分边界补测（P2 修复轮）。
 * 覆盖：保留键不可覆盖、requestId 显式/ALS 回退、Date/JSON.stringify 被篡改仍不抛、
 * 凭据掩码、logInfo 在 console 抛错时不抛、ALS 跨 await/timer、状态码口径边界（499/599/600）、
 * fatal-stats 契约（自 observability-request-logging.test.ts 迁入）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRequestId, runWithRequestContext } from '../src/utils/request-context.js';
import { errorToLogFields, formatLogLine, logInfo } from '../src/utils/logger.js';
import { getHttpMetrics, recordHttpRequest, resetHttpMetrics } from '../src/utils/http-metrics.js';
import { logRequestCompletion } from '../src/middlewares/request-log.js';
import { getFatalStats, recordFatal } from '../src/utils/fatal-stats.js';

afterEach(() => {
  vi.restoreAllMocks();
  resetHttpMetrics();
});

const parseLine = (spy: { mock: { calls: unknown[][] } }, idx = 0): Record<string, unknown> =>
  JSON.parse(String(spy.mock.calls[idx]?.[0])) as Record<string, unknown>;

describe('logger 加固', () => {
  it('fields 不能覆盖 ts/level/event；显式 requestId 不被 ALS 覆盖；空值回落 ALS', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    runWithRequestContext({ requestId: 'req-als-1' }, () => {
      logInfo('real_event', {
        ts: 'forged', level: 'error', event: 'forged_event', requestId: 'req-explicit', ok: 1,
      });
      logInfo('fallback_event', { requestId: '' });
      logInfo('fallback_event', { requestId: null });
    });
    logInfo('outside_event', { requestId: undefined });
    const l1 = parseLine(log, 0);
    expect(l1.level).toBe('info');
    expect(l1.event).toBe('real_event');
    expect(l1.ts).not.toBe('forged');
    expect(l1.requestId).toBe('req-explicit');
    expect(l1.ok).toBe(1);
    expect(parseLine(log, 1).requestId).toBe('req-als-1');
    expect(parseLine(log, 2).requestId).toBe('req-als-1');
    expect('requestId' in parseLine(log, 3)).toBe(false);
    expect(parseLine(log, 3).event).toBe('outside_event');
  });

  it('errorToLogFields 掩码 Bearer / sk- / api_key= / token=，普通消息与截断上限不变', () => {
    const err = new Error('Bearer abc.def-123 sk-abcdefghijklmnop api_key=k1 token=t2 普通消息 ok');
    const fields = errorToLogFields(err);
    expect(fields.errMessage).not.toContain('abc.def-123');
    expect(fields.errMessage).not.toContain('abcdefghijklmnop');
    expect(fields.errMessage).not.toContain('k1');
    expect(fields.errMessage).not.toContain('=t2');
    expect(fields.errMessage).toContain('***');
    expect(fields.errMessage).toContain('普通消息 ok');
    const long = new Error('token=secret ' + 'm'.repeat(1500));
    const masked = errorToLogFields(long);
    expect(masked.errMessage.length).toBe(1000);
    expect(masked.errMessage).not.toContain('secret');
    expect(errorToLogFields('plain message')).toEqual({ errName: 'string', errMessage: 'plain message' });
  });

  it('Date.toISOString 抛错时不抛，兜底 JSON 保留真实 level/event', () => {
    vi.spyOn(Date.prototype, 'toISOString').mockImplementation(() => {
      throw new Error('tampered Date');
    });
    const line = formatLogLine('warn', 'date_event', { a: 1 });
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.logSerializeFailed).toBe(true);
    expect(parsed.level).toBe('warn');
    expect(parsed.event).toBe('date_event');
    expect(typeof parsed.ts).toBe('string');
  });

  it('JSON.stringify 也抛错时手工转义兜底仍合法 JSON，保留真实 level/event', () => {
    const json = JSON as unknown as { stringify: (value: unknown) => string };
    const orig = json.stringify;
    let line = '';
    try {
      json.stringify = () => {
        throw new Error('no stringify');
      };
      line = formatLogLine('error', 'ev"t\\x');
    } finally {
      json.stringify = orig;
    }
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.level).toBe('error');
    expect(parsed.event).toBe('ev"t\\x');
    expect(parsed.logSerializeFailed).toBe(true);
  });

  it('logInfo 在 console.log 抛错时不抛', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {
      throw new Error('console broken');
    });
    expect(() => logInfo('event', { a: 1 })).not.toThrow();
  });

  it('runWithRequestContext 跨 await 与 setTimeout 仍可读到 requestId', async () => {
    const seen = await runWithRequestContext({ requestId: 'req-async-1' }, async () => {
      await Promise.resolve();
      const afterAwait = getRequestId();
      const afterTimer = await new Promise<string | undefined>((resolve) => {
        setTimeout(() => resolve(getRequestId()), 1);
      });
      return { afterAwait, afterTimer };
    });
    expect(seen).toEqual({ afterAwait: 'req-async-1', afterTimer: 'req-async-1' });
    expect(getRequestId()).toBeUndefined();
  });
});

describe('状态码口径边界（日志分级与指标对齐）', () => {
  it('499→warn 且不计 5xx；599→error 且计 5xx；600→info 且既非 error 也不计 5xx', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    logRequestCompletion({ method: 'GET', path: '/a', status: 499, durationMs: 1 });
    recordHttpRequest(499, 1);
    expect(getHttpMetrics()).toMatchObject({ total: 1, errors4xx: 1, errors5xx: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();

    logRequestCompletion({ method: 'GET', path: '/b', status: 599, durationMs: 1 });
    recordHttpRequest(599, 1);
    expect(getHttpMetrics()).toMatchObject({ total: 2, errors4xx: 1, errors5xx: 1 });
    expect(error).toHaveBeenCalledTimes(1);
    expect(parseLine(error).level).toBe('error');

    logRequestCompletion({ method: 'GET', path: '/c', status: 600, durationMs: 1 });
    recordHttpRequest(600, 1);
    expect(getHttpMetrics()).toMatchObject({ total: 3, errors4xx: 1, errors5xx: 1 });
    expect(error).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(parseLine(log).level).toBe('info');
    expect(parseLine(log).status).toBe(600);
  });
});

describe('fatal-stats', () => {
  it('recordFatal 输出 JSON 到 console.error，计数仍累加，畸形 payload 不抛', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = getFatalStats();
    recordFatal('uncaughtException', new Error('kataboom'));
    const after = getFatalStats();
    expect(after.uncaughtException).toBe(before.uncaughtException + 1);
    expect(after.total).toBe(before.total + 1);
    expect(after.lastAt).toBeGreaterThan(0);
    const line = parseLine(errSpy);
    expect(typeof line.ts).toBe('string');
    expect(line.level).toBe('error');
    expect(line.event).toBe('fatal');
    expect(line.kind).toBe('uncaughtException');
    expect(line.errName).toBe('Error');
    expect(line.errMessage).toBe('kataboom');
    expect(typeof line.stack).toBe('string');

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => recordFatal('unhandledRejection', circular)).not.toThrow();
    const after2 = getFatalStats();
    expect(after2.unhandledRejection).toBe(before.unhandledRejection + 1);
    expect(after2.total).toBe(before.total + 2);
    const line2 = parseLine(errSpy, 1);
    expect(line2.event).toBe('fatal');
    expect(line2.kind).toBe('unhandledRejection');
  });
});
