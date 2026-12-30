/**
 * 迁移 003：可观测面索引补齐与版本记账（workspace_checkpoints / agent_traces / skills）。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration003: MigrationStep = {
  version: 3,
  name: '003-observability-surfaces',
  run(db: MigrationDb): number[] {
    // ── 003：可观测面三表（workspace_checkpoints / agent_traces / skills）────
    // 这三张表对旧库是「表整体不存在」，不是「列缺失」，因此 `SCHEMA_SQL` 里的
    // `CREATE TABLE IF NOT EXISTS` 在每次启动时就已经把表补齐了（该语句幂等）。
    // 这里只做两件启动期必须保证的事：① 索引（SCHEMA_SQL 已含，同样幂等，
    // 但显式再声明一次可以让「索引属于本迁移」这件事在代码里可见）；
    // ② 版本记账 —— 否则老库升上来后无法区分「有这三张表」和「本来就有」。
    db.exec('CREATE INDEX IF NOT EXISTS idx_workspace_checkpoints_session ON workspace_checkpoints(session_id, created_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_traces_session ON agent_traces(session_id, started_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_trace_spans_trace ON agent_trace_spans(trace_id, seq)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_skills_name ON skills(name)');
    const v3 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 3');
    if ((v3?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (3, '003-observability-surfaces', ?)`,
        [Date.now()],
      );
      return [3];
    }
    return [];
  },
};
