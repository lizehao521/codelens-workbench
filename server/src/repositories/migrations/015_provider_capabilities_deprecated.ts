/**
 * 迁移 015：provider_capabilities.probe_status CHECK 增加 deprecated（重建表）。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration015: MigrationStep = {
  version: 15,
  name: '015-provider-capabilities-deprecated',
  run(db: MigrationDb): number[] {
    // ── 015：provider_capabilities.probe_status 新增 'deprecated' 值 ────────────
    // SQLite 不支持 ALTER TABLE 修改 CHECK 约束，需重建表。
    const v15 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 15');
    if ((v15?.n ?? 0) === 0) {
      db.exec(`
        CREATE TABLE provider_capabilities_new (
          provider                     TEXT    NOT NULL,
          model                        TEXT    NOT NULL,
          supports_function_calling    INTEGER,
          probe_status                 TEXT    NOT NULL DEFAULT 'unknown'
                                           CHECK (probe_status IN ('unknown', 'supported',
                                                                   'unsupported', 'failed', 'deprecated')),
          context_window               INTEGER,
          lightweight_model            TEXT,
          tool_choice_values_json      TEXT,
          retain_reasoning_content     INTEGER NOT NULL DEFAULT 0,
          require_tool_stream_flag     INTEGER NOT NULL DEFAULT 0,
          explicit_parallel_tool_calls INTEGER NOT NULL DEFAULT 0,
          probed_at                    INTEGER,
          notes                        TEXT,
          PRIMARY KEY (provider, model)
        );
        INSERT INTO provider_capabilities_new
          SELECT provider, model, supports_function_calling, probe_status,
                 context_window, lightweight_model, tool_choice_values_json,
                 retain_reasoning_content, require_tool_stream_flag,
                 explicit_parallel_tool_calls, probed_at, notes
          FROM provider_capabilities;
        DROP TABLE provider_capabilities;
        ALTER TABLE provider_capabilities_new RENAME TO provider_capabilities;
        CREATE INDEX IF NOT EXISTS idx_capabilities_probed ON provider_capabilities(probed_at DESC);
      `);
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (15, '015-provider-capabilities-deprecated', ?)`,
        [Date.now()],
      );
      return [15];
    }
    return [];
  },
};
