/**
 * 迁移 016：上下文锚点表索引补齐与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration016: MigrationStep = {
  version: 16,
  name: '016-context-anchors',
  run(db: MigrationDb): number[] {
    // 016：上下文锚点表（SCHEMA_SQL 已幂等建表，这里只做版本记账）
    const v16 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 16');
    if ((v16?.n ?? 0) === 0) {
      db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_session ON anchors(session_id, created_at DESC)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_slug ON anchors(session_id, slug)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_source_type ON anchors(session_id, source_type)');
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (16, '016-context-anchors', ?)`,
        [Date.now()],
      );
      return [16];
    }
    return [];
  },
};
