/**
 * 锚点查询面输入校验判据（轮 15 · R15-C6 / R15-C7 · P-13 / P-14）。
 *
 * 覆盖的不变量：
 *  1. `sourceType` 只认枚举白名单（code / doc / explicit / tool_result）：非法值 400
 *     VALIDATION_ERROR（此前裸强转 `as`，脏值静默过 SQL → 0 条，像「没数据」）。
 *  2. `limit` 解析：缺省 20；非整数（NaN / 负数 / 小数 / 空串）→ 400；越界夹逼到 [1, 500]
 *     （此前 parseInt('abc')=NaN → service 静默当 50，调用方没要过 50）。
 *  3. 合法值行为不变（回归锁）：合法 sourceType 仍按枚举过滤，合法 limit 仍生效。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/anchor-query-validation.test.ts
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository, type SessionRow } from '../src/services/memory/session.repository.js';
import { AnchorRepository } from '../src/services/memory/anchor.repository.js';
import { AnchorService } from '../src/services/memory/anchor.service.js';
import { AnchorController, parseAnchorSearchLimit } from '../src/controllers/anchor.controller.js';
import { sha256Hex } from '../src/utils/hash.js';
import type { Request, Response } from 'express';

const DEVICE = 'device-token-round15';
let db: Db;
let sessions: SessionRepository;
let anchors: AnchorRepository;
let anchorService: AnchorService;
let controller: AnchorController;

/** 最小 req 桩：query + header（X-Device-Token）。 */
function reqOf(opts: { query?: Record<string, string>; params?: Record<string, string>; token?: string }): Request {
  return {
    query: opts.query ?? {},
    params: opts.params ?? {},
    header: (name: string) => (name === 'X-Device-Token' ? opts.token : undefined),
  } as unknown as Request;
}

function resOf(): { res: Response; take: () => unknown } {
  let payload: unknown;
  const res = {
    json: (body: unknown) => { payload = body; return res; },
    status: () => res,
  } as unknown as Response;
  return { res, take: () => payload };
}

function seedSession(): SessionRow {
  return sessions.create({ provider: 'p', model: 'm', deviceTokenHash: sha256Hex(DEVICE) });
}

function seedAnchors(sessionId: string): void {
  anchors.insert({ sessionId, sourceType: 'code', slug: 'fn:one', title: 'one', content: 'code anchor' });
  anchors.insert({ sessionId, sourceType: 'doc', slug: 'heading:two', title: 'two', content: 'doc anchor' });
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  anchors = new AnchorRepository(db);
  anchorService = new AnchorService(db);
  controller = new AnchorController(anchorService, sessions);
});

afterEach(() => {
  db.close();
});

describe('R15-C6 sourceType 枚举校验（fail-closed）', () => {
  it('合法 sourceType 仍按枚举过滤（回归锁）', () => {
    const s = seedSession();
    seedAnchors(s.id);
    const ok = resOf();
    controller.search(reqOf({ query: { sessionId: s.id, sourceType: 'doc' }, token: DEVICE }), ok.res);
    const body = ok.take() as { items: Array<{ source_type: string }>; total: number };
    expect(body.total).toBe(1);
    expect(body.items[0]!.source_type).toBe('doc');
  });

  it('非法 sourceType → 400 VALIDATION_ERROR（此前静默返回 0 条）', () => {
    const s = seedSession();
    seedAnchors(s.id);
    expect(() => controller.search(
      reqOf({ query: { sessionId: s.id, sourceType: 'bogus' }, token: DEVICE }), resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
  });
});

describe('R15-C7 limit 解析（默认 20 / 非法 400 / 夹逼 [1, 500]）', () => {
  it('controller：limit=abc / limit=-5 → 400（此前 parseInt NaN → service 静默落 50 条）', () => {
    const s = seedSession();
    seedAnchors(s.id);
    expect(() => controller.search(
      reqOf({ query: { sessionId: s.id, limit: 'abc' }, token: DEVICE }), resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
    expect(() => controller.search(
      reqOf({ query: { sessionId: s.id, limit: '-5' }, token: DEVICE }), resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR', status: 400 }));
  });

  it('controller：合法 limit 生效（limit=1 → 只回 1 条，回归锁）', () => {
    const s = seedSession();
    seedAnchors(s.id);
    const ok = resOf();
    controller.search(reqOf({ query: { sessionId: s.id, limit: '1' }, token: DEVICE }), ok.res);
    expect((ok.take() as { items: unknown[] }).total).toBe(1);
  });

  it('parseAnchorSearchLimit：缺省 20 / 越界夹逼 [1,500] / 非整数 400', () => {
    expect(parseAnchorSearchLimit(undefined)).toBe(20);
    expect(parseAnchorSearchLimit('10')).toBe(10);
    expect(parseAnchorSearchLimit('0')).toBe(1);
    expect(parseAnchorSearchLimit('99999')).toBe(500);
    expect(() => parseAnchorSearchLimit('abc')).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() => parseAnchorSearchLimit('1.5')).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() => parseAnchorSearchLimit('')).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
