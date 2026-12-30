/**
 * 迁移 006：policy_rsi_runs.next_manifest_json 补列与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration006: MigrationStep = {
  version: 6,
  name: '006-rsi-manifest-reuse',
  run(db: MigrationDb): number[] {
    // 006：policy_rsi_runs.next_manifest_json —— 复用上一代 manifest 原文
    // （CREATE IF NOT EXISTS 不会给旧表补列，必须显式 ADD）
    const rsiColumns = db.all<{ name: string }>('PRAGMA table_info(policy_rsi_runs)');
    if (rsiColumns.length > 0 && !rsiColumns.some((c) => c.name === 'next_manifest_json')) {
      db.exec('ALTER TABLE policy_rsi_runs ADD COLUMN next_manifest_json TEXT');
    }
    const v6 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 6');
    if ((v6?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (6, '006-rsi-manifest-reuse', ?)`,
        [Date.now()],
      );
      return [6];
    }
    return [];
  },
};
