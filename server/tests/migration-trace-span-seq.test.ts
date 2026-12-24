/**
 * 轮 18 · R18-C2：迁移 020（applyTraceSpanSeqUnique）契约判据。
 *
 * 迁移 020 做三件事：把历史重复 (trace_id, seq) 的去重 renumber 到该 trace 的
 * MAX(seq) 之上（不删行）、建 UNIQUE 索引 uq_agent_trace_spans_trace_seq、
 * 记 schema_migrations version=20。此前 0 判据 —— 改坏任一环都没有红。
 */

import { describe, it, expect } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';

function freshDb(): Db {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  return db;
}

function seedTrace(db: Db, id: string): void {
  db.run(
    `INSERT INTO agent_traces (id, session_id, root_name, status, started_at) VALUES (?, 's', 'r', 'ok', 1)`,
    [id],
  );
}

function addSpan(db: Db, id: string, traceId: string, seq: number): void {
  db.run(
    `INSERT INTO agent_trace_spans (id, trace_id, seq, kind, name, status, created_at)
     VALUES (?, ?, ?, 'act', ?, 'ok', 1)`,
    [id, traceId, seq, id],
  );
}

function seqOf(db: Db, id: string): number {
  return db.get<{ seq: number }>('SELECT seq FROM agent_trace_spans WHERE id = ?', [id])?.seq ?? -1;
}

describe('R18-C2 迁移 020：trace span (trace_id, seq) 唯一约束', () => {
  it('重复 seq 去重：每组首行保序，其余重编号到 MAX 之上，不删行', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    addSpan(db, 'a', 't1', 1);
    addSpan(db, 'b', 't1', 1);
    addSpan(db, 'c', 't1', 2);
    addSpan(db, 'd', 't1', 2);

    const applied = applyMigrations(db);

    expect(applied).toContain(20);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_trace_spans')?.n).toBe(4);
    expect(seqOf(db, 'a')).toBe(1);
    expect(seqOf(db, 'c')).toBe(2);
    expect(seqOf(db, 'b')).toBe(3);
    expect(seqOf(db, 'd')).toBe(4);
    db.close();
  });

  it('唯一索引真的建出来了：迁移后插入重复 (trace_id, seq) 被拒', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    addSpan(db, 'a', 't1', 1);

    applyMigrations(db);

    expect(() => addSpan(db, 'dup', 't1', 1)).toThrow(/UNIQUE|constraint/i);
    db.close();
  });

  it('版本记账：schema_migrations 记 version=20，且 applied 只含一次', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    addSpan(db, 'a', 't1', 1);

    const applied = applyMigrations(db);

    expect(applied.filter((v) => v === 20)).toHaveLength(1);
    const row = db.get<{ name: string }>('SELECT name FROM schema_migrations WHERE version = 20');
    expect(row?.name).toBe('020-trace-span-seq-unique');
    db.close();
  });

  it('幂等：二次 applyMigrations 返回 []，seq 与索引状态不变', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    addSpan(db, 'a', 't1', 1);
    addSpan(db, 'b', 't1', 1);

    applyMigrations(db);
    const after1 = db.all<{ id: string; seq: number }>('SELECT id, seq FROM agent_trace_spans ORDER BY id');
    const applied2 = applyMigrations(db);
    const after2 = db.all<{ id: string; seq: number }>('SELECT id, seq FROM agent_trace_spans ORDER BY id');

    expect(applied2).toEqual([]);
    expect(after2).toEqual(after1);
    expect(after2.map((r) => r.seq)).toEqual([1, 2]);
    db.close();
  });

  it('无重复 no-op：seq 原样，仍建索引并记账', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    addSpan(db, 'a', 't1', 7);
    addSpan(db, 'b', 't1', 9);

    const applied = applyMigrations(db);

    expect(applied).toContain(20);
    expect(seqOf(db, 'a')).toBe(7);
    expect(seqOf(db, 'b')).toBe(9);
    const idx = db.get<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'uq_agent_trace_spans_trace_seq'`,
    );
    expect(idx?.name).toBe('uq_agent_trace_spans_trace_seq');
    db.close();
  });

  it('多 trace 独立：去重按 trace_id 分组，跨 trace 同 seq 不算重复', () => {
    const db = freshDb();
    seedTrace(db, 't1');
    seedTrace(db, 't2');
    addSpan(db, 'a1', 't1', 1);
    addSpan(db, 'a2', 't1', 1);
    addSpan(db, 'b1', 't2', 1);
    addSpan(db, 'b2', 't2', 1);

    applyMigrations(db);

    expect(seqOf(db, 'a1')).toBe(1);
    expect(seqOf(db, 'a2')).toBe(2);
    expect(seqOf(db, 'b1')).toBe(1);
    expect(seqOf(db, 'b2')).toBe(2);
    db.close();
  });
});
