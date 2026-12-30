/**
 * 迁移 013：scheduler_config 单行配置持久化表与版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration013: MigrationStep = {
  version: 13,
  name: '013-scheduler-config-persistence',
  run(db: MigrationDb): number[] {
    // ── 013：scheduler_config 持久化（D3：调度配置落库 + env→DB 迁移）──────────
    // 单行配置表（id=1），与 sandbox_permission_config 同范式。
    // 调度器服务（D4）不改：配置通过现有 start(config?) 接口传入，intervalMs 经 env 透传。
    const v13 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 13');
    if ((v13?.n ?? 0) === 0) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS scheduler_config (
          id           INTEGER PRIMARY KEY CHECK (id = 1),
          config_json  TEXT    NOT NULL,
          updated_at   INTEGER NOT NULL
        );
      `);
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (13, '013-scheduler-config-persistence', ?)`,
        [Date.now()],
      );
      return [13];
    }
    return [];
  },
};
