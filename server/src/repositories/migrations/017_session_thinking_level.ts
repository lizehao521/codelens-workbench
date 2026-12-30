/**
 * 迁移 017：sessions.thinking_level 补列与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration017: MigrationStep = {
  version: 17,
  name: '017-session-thinking-level',
  run(db: MigrationDb): number[] {
    // 017: sessions.thinking_level（旧库 CREATE IF NOT EXISTS 不补列，必须显式 ADD）
    const sessionColumns = db.all<{ name: string }>('PRAGMA table_info(sessions)');
    if (sessionColumns.length > 0 && !sessionColumns.some((c) => c.name === 'thinking_level')) {
      db.exec('ALTER TABLE sessions ADD COLUMN thinking_level INTEGER NOT NULL DEFAULT 1 CHECK (thinking_level IN (0, 1, 2, 3))');
    }
    const v17 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 17');
    if ((v17?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (17, '017-session-thinking-level', ?)`,
        [Date.now()],
      );
      return [17];
    }
    return [];
  },
};
