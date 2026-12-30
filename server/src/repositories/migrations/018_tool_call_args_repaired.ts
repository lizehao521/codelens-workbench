/**
 * 迁移 018：tool_calls.args_repaired_from 补列与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration018: MigrationStep = {
  version: 18,
  name: '018-tool-call-args-repaired',
  run(db: MigrationDb): number[] {
    // 018: tool_calls.args_repaired_from（S-5 修复原文留痕）
    const tcCols = db.all<{ name: string }>('PRAGMA table_info(tool_calls)');
    if (tcCols.length > 0 && !tcCols.some((c) => c.name === 'args_repaired_from')) {
      db.exec('ALTER TABLE tool_calls ADD COLUMN args_repaired_from TEXT');
    }
    const v18 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 18');
    if ((v18?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (18, '018-tool-call-args-repaired', ?)`,
        [Date.now()],
      );
      return [18];
    }
    return [];
  },
};
