/**
 * 迁移 014：policy_rsi_runs.trace_id 补列与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration014: MigrationStep = {
  version: 14,
  name: '014-rsi-trace-id',
  run(db: MigrationDb): number[] {
    // 014：policy_rsi_runs.trace_id —— 影子判决 traceId 审计落库
    // （CREATE IF NOT EXISTS 不会给旧表补列，必须显式 ADD）
    const rsiColumns14 = db.all<{ name: string }>('PRAGMA table_info(policy_rsi_runs)');
    if (rsiColumns14.length > 0 && !rsiColumns14.some((c) => c.name === 'trace_id')) {
      db.exec('ALTER TABLE policy_rsi_runs ADD COLUMN trace_id TEXT');
    }
    const v14 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 14');
    if ((v14?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (14, '014-rsi-trace-id', ?)`,
        [Date.now()],
      );
      return [14];
    }
    return [];
  },
};
