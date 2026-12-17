/**
 * 020+ 增量迁移：从 schema.ts 拆出，保持与 SCHEMA_SQL 的先后顺序语义。
 * 迁移按版本串行调用；本模块只依赖 MigrationDb 结构类型，不引入仓储依赖。
 */

/** `applyMigrations` 需要的最小 DB 表面（结构类型，避免 schema ↔ db 的导入环）。 */
export interface MigrationDb {
  exec(sql: string): void;
  run(sql: string, params?: unknown): unknown;
  get<T>(sql: string, params?: unknown): T | undefined;
  all<T>(sql: string, params?: unknown): T[];
}

/**
 * 020：agent_trace_spans(trace_id, seq) 唯一约束。
 *
 * 并发写 span 时 seq 原由调用方读 span_count+1 分配，普通索引不报错，重复 seq
 * 会静默破坏回放顺序。这里补 UNIQUE 索引，让重复在写入期就暴露（配合仓储层
 * appendSpan 的原子 seq 分配）。
 *
 * 迁移影响：历史库可能已存在重复 seq（正是该缺陷留下的）。直接 CREATE UNIQUE INDEX
 * 会因重复行失败并阻断启动。先把同组内靠后的重复行 renumber 到该 trace 当前 MAX
 * 之上——不删任何行，证据全部保留——再建唯一索引；无重复时这段是 no-op。
 * 刻意不放进 SCHEMA_SQL：那里在 applyMigrations 之前执行，旧库会在去重前来不及
 * 就被唯一索引卡住。span 由 id 引用而非 seq，renumber 不影响关联完整性。
 */
export function applyTraceSpanSeqUnique(db: MigrationDb, applied: number[]): void {
  const dupGroups = db.all<{ trace_id: string; seq: number }>(
    `SELECT trace_id, seq FROM agent_trace_spans
      GROUP BY trace_id, seq HAVING COUNT(*) > 1`,
  );
  for (const group of dupGroups) {
    const maxRow = db.get<{ m: number }>(
      'SELECT MAX(seq) AS m FROM agent_trace_spans WHERE trace_id = ?', [group.trace_id],
    );
    let next = (maxRow?.m ?? 0) + 1;
    const later = db.all<{ id: string }>(
      `SELECT id FROM agent_trace_spans
        WHERE trace_id = ? AND seq = ?
        ORDER BY rowid ASC LIMIT -1 OFFSET 1`,
      [group.trace_id, group.seq],
    );
    for (const row of later) {
      db.run('UPDATE agent_trace_spans SET seq = ? WHERE id = ?', [next, row.id]);
      next += 1;
    }
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_trace_spans_trace_seq ON agent_trace_spans(trace_id, seq)');
  const v20 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 20');
  if ((v20?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (20, '020-trace-span-seq-unique', ?)`,
      [Date.now()],
    );
    applied.push(20);
  }
}
