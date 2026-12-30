/**
 * 迁移 019：sessions.project 补列、项目分组索引与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration019: MigrationStep = {
  version: 19,
  name: '019-session-project',
  run(db: MigrationDb): number[] {
    // 019: sessions.project —— 片4 知识管理：会话归档/项目分组维度
    // 旧库 CREATE IF NOT EXISTS 不补列，必须显式 ADD（默认值让既有会话归入「默认」组）。
    const sessCols19 = db.all<{ name: string }>('PRAGMA table_info(sessions)');
    if (sessCols19.length > 0 && !sessCols19.some((c) => c.name === 'project')) {
      db.exec("ALTER TABLE sessions ADD COLUMN project TEXT NOT NULL DEFAULT '默认'");
    }
    db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project, updated_at DESC)');
    const v19 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 19');
    if ((v19?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (19, '019-session-project', ?)`,
        [Date.now()],
      );
      return [19];
    }
    return [];
  },
};
