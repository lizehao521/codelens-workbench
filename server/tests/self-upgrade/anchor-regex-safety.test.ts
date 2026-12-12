// BUG-2 回归：AnchorRepository.search 对用户输入正则元字符做转义
// 从 anchor.test.ts 独立出来，避免存量大文件行数越棘轮闸。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../src/repositories/db.js';
import { SCHEMA_SQL } from '../../src/repositories/schema.js';
import { AnchorRepository } from '../../src/services/memory/anchor.repository.js';

function makeTestDb(): Db {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  return db;
}

function createTestSession(db: Db, sessionId: string): void {
  db.run(
    `INSERT INTO sessions (id, provider, model, channel_mode, created_at, updated_at)
     VALUES (?, 'test', 'test-model', 'auto', ?, ?)`,
    [sessionId, Date.now(), Date.now()],
  );
}

describe('AnchorRepository.search 正则元字符安全（BUG-2）', () => {
  let db: Db;
  let repo: AnchorRepository;

  beforeEach(() => {
    db = makeTestDb();
    repo = new AnchorRepository(db);
    createTestSession(db, 'sess-regex');
  });

  afterEach(() => db.close());

  it('查询词含正则元字符（foo( / a[ / (a+)+）按字面匹配，不抛 SyntaxError', () => {
    repo.insert({
      sessionId: 'sess-regex',
      sourceType: 'code',
      slug: 'fn:literal',
      title: 'literal',
      content: 'literal foo( and a[ and (a+)+ here',
    });
    for (const query of ['foo(', 'a[', '(a+)+']) {
      expect(() => repo.search('sess-regex', query)).not.toThrow();
      const results = repo.search('sess-regex', query);
      expect(results.length).toBe(1);
      expect(results[0].snippet).toContain(query);
    }
  });
});
