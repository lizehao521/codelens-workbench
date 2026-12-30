/**
 * 迁移 005：RSI 对账旁路（policy_rsi_runs）三索引与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration005: MigrationStep = {
  version: 5,
  name: '005-rsi-bridge-l1',
  run(db: MigrationDb): number[] {
    // ── 005：RSI 对账旁路（policy_rsi_runs）──────────────────────────────────
    // 新表已由 SCHEMA_SQL 里的 CREATE TABLE IF NOT EXISTS 幂等建出（L1 旁路审计）。
    // 这里显式保证索引 + 版本记账，旧库升上来后不会漏。
    db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_session ON policy_rsi_runs(session_id, created_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_generation ON policy_rsi_runs(session_id, generation DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_judge ON policy_rsi_runs(judge_run_id)');
    const v5 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 5');
    if ((v5?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (5, '005-rsi-bridge-l1', ?)`,
        [Date.now()],
      );
      return [5];
    }
    return [];
  },
};
