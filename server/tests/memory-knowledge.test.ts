/**
 * 记忆知识面判据（轮 13 · 双循环互审）：跨会话检索（session-search）+ 上下文锚点 HTTP 面。
 *
 * 覆盖的不变量：
 *  1. `SessionRepository.search` 的 LIMIT 在「同会话去重」之后生效：一条会话的多条
 *     命中不能把其它会话挤出结果（R13-C1）。
 *  2. 摘要命中优先于正文命中；同会话只回一条（既有语义回归锁）。
 *  3. snippet 的 INSTR 与 LIKE 同一大小写口径（ASCII 不区分大小写），否则命中却从
 *     正文开头开窗（R13-C2）。
 *  4. 锚点端点（search / getBySlug / deleteBySession）按 AUDIT-018 / D22 做设备归属
 *     校验：无令牌 / 错令牌 / 未知会话一律 403（P-20 收口，R13-C3）。
 *  5. 锚点检索的 LIKE 模式转义 `%`、`_`、`\`：查询是字面量，不是通配符（R13-C4）。
 *  6. 锚点既有正确行为（精确 slug、跨会话隔离、deleteBySession 只删本会话）回归锁。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository, type SessionRow } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { AnchorRepository } from '../src/services/memory/anchor.repository.js';
import { AnchorService } from '../src/services/memory/anchor.service.js';
import { AnchorController } from '../src/controllers/anchor.controller.js';
import { sha256Hex } from '../src/utils/hash.js';
import type { Request, Response } from 'express';

const DEVICE = 'device-token-round13';
const DEVICE_HASH = sha256Hex(DEVICE);

let db: Db;
let sessions: SessionRepository;
let messages: MessageRepository;
let anchors: AnchorRepository;
let anchorService: AnchorService;
let controller: AnchorController;

function setUpdatedAt(id: string, ts: number): void {
  db.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [ts, id]);
}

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

function seedSession(token: string | null = DEVICE): SessionRow {
  return sessions.create({
    provider: 'p', model: 'm', deviceTokenHash: token === null ? null : sha256Hex(token),
  });
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  sessions = new SessionRepository(db);
  messages = new MessageRepository(db);
  anchors = new AnchorRepository(db);
  anchorService = new AnchorService(db);
  controller = new AnchorController(anchorService, sessions);
});

afterEach(() => {
  db.close();
});

describe('R13-C1 跨会话检索：LIMIT 在去重之后生效', () => {
  it('一条会话的多条命中不挤占其它会话', () => {
    const s1 = seedSession();
    const s2 = seedSession();
    for (let i = 0; i < 5; i += 1) {
      messages.insert({ sessionId: s1.id, role: 'assistant', content: `ZZQKEY 命中一 ${i}` });
    }
    messages.insert({ sessionId: s2.id, role: 'user', content: 'ZZQKEY 命中二' });
    setUpdatedAt(s1.id, 3000);
    setUpdatedAt(s2.id, 2000);

    const hits = sessions.search('ZZQKEY', DEVICE_HASH, 3);
    // 修复前：SQL 先 LIMIT 3（全部来自 s1）再去重 → 只剩 s1，s2 永远不可达。
    expect(hits.map((h) => h.sessionId)).toEqual([s1.id, s2.id]);
  });

  it('同会话多条命中只返回一条（去重不退化）', () => {
    const s1 = seedSession();
    messages.insert({ sessionId: s1.id, role: 'user', content: 'DUPKEY 第一条' });
    messages.insert({ sessionId: s1.id, role: 'assistant', content: 'DUPKEY 第二条' });
    messages.insert({ sessionId: s1.id, role: 'assistant', content: 'DUPKEY 第三条' });

    const hits = sessions.search('DUPKEY', DEVICE_HASH, 10);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.sessionId).toBe(s1.id);
  });

  it('摘要命中优先于正文命中（source=summary）', () => {
    const s1 = seedSession();
    messages.insert({ sessionId: s1.id, role: 'user', content: 'SUMSRC 正文里也有' });
    sessions.setSummary(s1.id, JSON.stringify({ at: 1, text: 'SUMSRC 摘要结论' }));

    const hits = sessions.search('SUMSRC', DEVICE_HASH, 10);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.source).toBe('summary');
  });

  it('fail-closed：无设备令牌 / 空查询 → 空数组', () => {
    seedSession();
    expect(sessions.search('ZZQKEY', null, 10)).toEqual([]);
    expect(sessions.search('   ', DEVICE_HASH, 10)).toEqual([]);
  });
});

describe('R13-C2 snippet 开窗与 LIKE 同口径（大小写不敏感）', () => {
  it('查询大写、正文字小写 → snippet 命中原词而非正文开头', () => {
    const s = seedSession();
    const body = `${'前言'.repeat(100)} 目标词 zzqkey 在这里 ${'后记'.repeat(100)}`;
    sessions.setSummary(s.id, JSON.stringify({ at: 1, text: body }));

    const hits = sessions.search('ZZQKEY', DEVICE_HASH, 10);
    expect(hits).toHaveLength(1);
    // 修复前：INSTR 大小写敏感返回 0 → SUBSTR(...,1,160) 从正文开头开窗，不含命中词。
    expect(hits[0]!.snippet).toContain('zzqkey');
  });
});

describe('R13-C3 锚点端点归属校验（P-20 收口）', () => {
  function seedAnchor(sessionId: string, slug: string): void {
    anchors.insert({ sessionId, sourceType: 'code', slug, title: slug, content: `content of ${slug}` });
  }

  it('search：无令牌 → 403 SESSION_ACCESS_DENIED；正确令牌 → 200', () => {
    const s = seedSession();
    seedAnchor(s.id, 'fn:alpha');

    const deny = resOf();
    expect(() => controller.search(reqOf({ query: { sessionId: s.id } }), deny.res)).toThrowError(
      expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }),
    );

    const ok = resOf();
    controller.search(reqOf({ query: { sessionId: s.id }, token: DEVICE }), ok.res);
    const body = ok.take() as { items: Array<{ slug: string }>; total: number };
    expect(body.total).toBe(1);
    expect(body.items[0]!.slug).toBe('fn:alpha');
  });

  it('getBySlug：无令牌 / 错令牌 → 403；正确令牌 → 200', () => {
    const s = seedSession();
    seedAnchor(s.id, 'fn:beta');

    expect(() => controller.getBySlug(
      reqOf({ query: { sessionId: s.id }, params: { slug: 'fn:beta' } }),
      resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));

    expect(() => controller.getBySlug(
      reqOf({ query: { sessionId: s.id }, params: { slug: 'fn:beta' }, token: 'wrong-token' }),
      resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));

    const ok = resOf();
    controller.getBySlug(
      reqOf({ query: { sessionId: s.id }, params: { slug: 'fn:beta' }, token: DEVICE }),
      ok.res,
    );
    expect((ok.take() as { slug: string }).slug).toBe('fn:beta');
  });

  it('deleteBySession：无令牌 → 403 且数据不丢；正确令牌 → 删除成功', () => {
    const s = seedSession();
    seedAnchor(s.id, 'fn:gamma');

    expect(() => controller.deleteBySession(
      reqOf({ params: { sessionId: s.id } }),
      resOf().res,
    )).toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
    expect(anchors.listBySession(s.id)).toHaveLength(1);

    const ok = resOf();
    controller.deleteBySession(reqOf({ params: { sessionId: s.id }, token: DEVICE }), ok.res);
    expect((ok.take() as { deleted: number }).deleted).toBe(1);
    expect(anchors.listBySession(s.id)).toHaveLength(0);
  });

  it('未知 sessionId / 历史空哈希会话 → 403（fail-closed，不泄露存在性）', () => {
    const legacy = seedSession(null); // device_token_hash 为空（早于设备绑定机制）

    expect(() => controller.search(reqOf({ query: { sessionId: 'no-such-session' }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));

    expect(() => controller.search(reqOf({ query: { sessionId: legacy.id }, token: DEVICE }), resOf().res))
      .toThrowError(expect.objectContaining({ code: 'SESSION_ACCESS_DENIED', status: 403 }));
  });
});

describe('R13-C4 锚点检索：LIKE 模式按字面量转义', () => {
  async function seedLiteralAnchors(sessionId: string): Promise<void> {
    await anchorService.storeAnchors([
      { sessionId, sourceType: 'code', slug: 'fn:foo', title: 'foo', content: 'plain foo content' },
      { sessionId, sourceType: 'code', slug: 'fn:f_o', title: 'f_o', content: 'literal f_o content' },
      { sessionId, sourceType: 'code', slug: 'fn:percent', title: 'pct', content: '100% done' },
    ]);
  }

  it('searchAnchors：query 里的 _ / % 不是通配符', async () => {
    const s = seedSession();
    await seedLiteralAnchors(s.id);

    const under = anchorService.searchAnchors({ sessionId: s.id, query: 'f_o', limit: 10 });
    expect(under.map((a) => a.slug)).toEqual(['fn:f_o']);

    const pct = anchorService.searchAnchors({ sessionId: s.id, query: '100%', limit: 10 });
    expect(pct.map((a) => a.slug)).toEqual(['fn:percent']);
  });

  it('AnchorRepository.search：term 里的 _ / % 不是通配符', async () => {
    const s = seedSession();
    await seedLiteralAnchors(s.id);

    const byUnder = anchors.search(s.id, 'f_o', 10);
    expect(byUnder.map((r) => r.anchor.slug)).toEqual(['fn:f_o']);

    const byPct = anchors.search(s.id, '%', 10);
    // 只有字面含 '%' 的锚点（100% done）命中；修复前 '%' 匹配全部三条。
    expect(byPct.map((r) => r.anchor.slug)).toEqual(['fn:percent']);
  });

  it('searchBySlugPrefix：slugPrefix 按字面量前缀匹配', async () => {
    const s = seedSession();
    await seedLiteralAnchors(s.id);

    // 修复前 'f_' 作为通配前缀会同时命中 fn:foo 与 fn:f_o。
    const hits = anchors.searchBySlugPrefix(s.id, 'fn:f_', 10);
    expect(hits.map((a) => a.slug)).toEqual(['fn:f_o']);
  });
});

describe('锚点既有行为回归锁', () => {
  it('getBySlug 精确匹配，跨会话不可见', async () => {
    const s1 = seedSession();
    const s2 = seedSession();
    await anchorService.storeAnchors([
      { sessionId: s1.id, sourceType: 'code', slug: 'fn:only', title: 'only', content: 'x' },
    ]);
    expect(anchorService.getBySlug(s1.id, 'fn:only')?.slug).toBe('fn:only');
    expect(anchorService.getBySlug(s2.id, 'fn:only')).toBeUndefined();
    expect(anchorService.getBySlug(s1.id, 'fn:othe')).toBeUndefined();
  });

  it('deleteBySession 只删本会话锚点', async () => {
    const s1 = seedSession();
    const s2 = seedSession();
    await anchorService.storeAnchors([
      { sessionId: s1.id, sourceType: 'code', slug: 'fn:a', title: 'a', content: 'a' },
      { sessionId: s2.id, sourceType: 'code', slug: 'fn:b', title: 'b', content: 'b' },
    ]);
    expect(await anchorService.deleteBySession(s1.id)).toBe(1);
    expect(anchors.listBySession(s1.id)).toHaveLength(0);
    expect(anchors.listBySession(s2.id)).toHaveLength(1);
  });
});
