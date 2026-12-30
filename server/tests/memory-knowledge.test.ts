/**
 * 记忆知识面判据（轮 13 · 双循环互审）：跨会话检索（session-search）。
 *
 * 注：锚点 HTTP 面 / 服务（anchors.routes、anchor.controller、anchor.service、anchor.repository）
 * 已于批次 2.3 裁撤，本文件只保留跨会话检索判据。
 *
 * 覆盖的不变量：
 *  1. `SessionRepository.search` 的 LIMIT 在「同会话去重」之后生效：一条会话的多条
 *     命中不能把其它会话挤出结果（R13-C1）。
 *  2. 摘要命中优先于正文命中；同会话只回一条（既有语义回归锁）。
 *  3. snippet 的 INSTR 与 LIKE 同一大小写口径（ASCII 不区分大小写），否则命中却从
 *     正文开头开窗（R13-C2）。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository, type SessionRow } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { sha256Hex } from '../src/utils/hash.js';

const DEVICE = 'device-token-round13';
const DEVICE_HASH = sha256Hex(DEVICE);

let db: Db;
let sessions: SessionRepository;
let messages: MessageRepository;

function setUpdatedAt(id: string, ts: number): void {
  db.run('UPDATE sessions SET updated_at = ? WHERE id = ?', [ts, id]);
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
