/**
 * 轮 18 · R18-C1：recordSpan 的 seq 分配与 span_count 自愈契约。
 *
 * 背景：`TraceRepository.appendSpan` 的本意是「一条 INSERT 里现算 MAX(seq)+1，
 * 同事务回读 COUNT(*) 修正 span_count」；但记录到的行为是 `recordSpan` 仍走
 * `trace.span_count + 1`（可漂移的缓存计数）。本文件钉住真实契约：
 *  - span_count 与真实行数漂移时，下一条 span 仍拿到不冲突的 seq（MAX+1），
 *    并把 span_count 修回真实条数（自愈）；
 *  - 唯一索引（迁移 020）存在时不再「插入失败被 catch 吞成 null」；
 *  - 正常路径 / 外层事务回滚的既有语义不回归。
 */

import { describe, it, expect } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { TraceService } from '../src/services/observability/trace.service.js';

function freshDb(): Db {
  const db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  return db;
}

function spanCountOf(db: Db, traceId: string): number {
  return db.get<{ span_count: number }>('SELECT span_count FROM agent_traces WHERE id = ?', [traceId])
    ?.span_count ?? -1;
}

function spanRowsOf(db: Db, traceId: string): number {
  return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM agent_trace_spans WHERE trace_id = ?', [traceId])
    ?.n ?? -1;
}

describe('R18-C1 recordSpan → appendSpan（seq 用 MAX(seq)+1，span_count 自愈真实条数）', () => {
  it('span_count 漂移为 0 时：新 span 仍拿到 MAX(seq)+1（不撞唯一索引）且 span_count 修回真实条数', () => {
    const db = freshDb();
    const service = new TraceService({ db, enabled: true });
    const trace = service.startTrace('sess-drift', 'loop')!;

    expect(service.recordSpan(trace.traceId, { kind: 'act', name: 'a' })?.seq).toBe(1);
    expect(service.recordSpan(trace.traceId, { kind: 'act', name: 'b' })?.seq).toBe(2);

    // 模拟缓存计数漂移（历史库 / 外部写入 / 手工改库）。
    db.run('UPDATE agent_traces SET span_count = 0 WHERE id = ?', [trace.traceId]);

    const healed = service.recordSpan(trace.traceId, { kind: 'act', name: 'c' });

    expect(healed).not.toBeNull();
    expect(healed?.seq).toBe(3);
    expect(spanCountOf(db, trace.traceId)).toBe(3);
    expect(spanRowsOf(db, trace.traceId)).toBe(3);
    const seqs = db
      .all<{ seq: number }>('SELECT seq FROM agent_trace_spans WHERE trace_id = ? ORDER BY seq', [trace.traceId])
      .map((r) => r.seq);
    expect(seqs).toEqual([1, 2, 3]);
    db.close();
  });

  it('正常路径：seq 连续 1..3、span_count 与行数一致、返回字段不变', () => {
    const db = freshDb();
    const service = new TraceService({ db, enabled: true });
    const trace = service.startTrace('sess-ok', 'loop')!;

    const s1 = service.recordSpan(trace.traceId, {
      kind: 'judge',
      name: 'judge.runs',
      status: 'error',
      detail: '预算不足',
      durationMs: 12,
    });
    expect(s1?.seq).toBe(1);
    expect(s1?.kind).toBe('judge');
    expect(s1?.status).toBe('error');
    expect(s1?.detail).toBe('预算不足');
    expect(s1?.durationMs).toBe(12);

    expect(service.recordSpan(trace.traceId, { kind: 'act', name: 'x' })?.seq).toBe(2);
    expect(service.recordSpan(trace.traceId, { kind: 'update', name: 'y' })?.seq).toBe(3);
    expect(spanCountOf(db, trace.traceId)).toBe(3);
    expect(service.getSpans(trace.traceId).map((s) => s.seq)).toEqual([1, 2, 3]);
    db.close();
  });

  it('外层事务回滚时：span 与 span_count 一起回滚（不残留半行）', () => {
    const db = freshDb();
    const service = new TraceService({ db, enabled: true });
    const trace = service.startTrace('sess-rb', 'loop')!;

    try {
      db.transaction(() => {
        service.recordSpan(trace.traceId, { kind: 'act', name: 'doomed' });
        throw new Error('boom');
      });
    } catch {
      // 预期抛出：外层事务回滚。
    }

    expect(spanRowsOf(db, trace.traceId)).toBe(0);
    expect(spanCountOf(db, trace.traceId)).toBe(0);
    // 回滚后仍可继续追加，且 seq 从 1 开始（复用 appendSpan 的 MAX 语义）。
    expect(service.recordSpan(trace.traceId, { kind: 'act', name: 'after' })?.seq).toBe(1);
    db.close();
  });
});
