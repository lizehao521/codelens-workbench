/**
 * 迁移 002：judge_runs.parent_run（L2 LLM 深判父子关系与部分索引）。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration002: MigrationStep = {
  version: 2,
  name: '002-judge-deep-parent-run',
  run(db: MigrationDb): number[] {
    // ── 002：judge_runs.parent_run —— L2 LLM 深判的父子关系 ────────────────
    // 深判不改写原判决（原行是不可变的证据），而是新增一行指向它的子判决。
    // 因此需要 parent_run：既用于「同一 run 的深判幂等复用」，也用于
    // 「统计时排除深判行、不污染原口径」。
    const columns = db.all<{ name: string }>('PRAGMA table_info(judge_runs)');
    if (!columns.some((c) => c.name === 'parent_run')) {
      db.exec('ALTER TABLE judge_runs ADD COLUMN parent_run INTEGER');
    }
    // 部分索引：绝大多数行（规则判决）parent_run IS NULL，不占索引空间。
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_judge_runs_parent
         ON judge_runs(parent_run) WHERE parent_run IS NOT NULL`,
    );
    const already = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 2');
    if ((already?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (2, '002-judge-deep-parent-run', ?)`,
        [Date.now()],
      );
      return [2];
    }
    return [];
  },
};
