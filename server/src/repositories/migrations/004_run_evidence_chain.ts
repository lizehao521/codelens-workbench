/**
 * 迁移 004：run 级证据链补列（workspace_checkpoints）与相关索引、版本记账。
 */
import type { MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration004: MigrationStep = {
  version: 4,
  name: '004-run-evidence-chain',
  run(db: MigrationDb): number[] {
    // ── 004：run 级证据链 + RunState + 复核 + 目录授权 ───────────────────────
    // 旧库的 workspace_checkpoints 只有 9 列；新列必须逐列 ADD（CREATE IF NOT EXISTS 不会补列）。
    // 新表（agent_runs / agent_reviews / sandbox_grants）已由 SCHEMA_SQL 幂等建出。
    const ckptColumns = db.all<{ name: string }>('PRAGMA table_info(workspace_checkpoints)');
    const ckptNames = new Set(ckptColumns.map((c) => c.name));
    const addCkptColumn = (name: string, ddl: string): void => {
      if (!ckptNames.has(name)) db.exec(`ALTER TABLE workspace_checkpoints ADD COLUMN ${ddl}`);
    };
    addCkptColumn('run_id', 'run_id TEXT');
    addCkptColumn('step', 'step INTEGER');
    addCkptColumn('tool_call_ids_json', `tool_call_ids_json TEXT NOT NULL DEFAULT '[]'`);
    addCkptColumn('after_manifest_json', 'after_manifest_json TEXT');
    addCkptColumn('diff_json', 'diff_json TEXT');
    // 带 CHECK 的列在 ADD COLUMN 上不引入约束（SQLite 限制），用默认值 + 应用层校验兜底。
    addCkptColumn('status', `status TEXT NOT NULL DEFAULT 'active'`);
    addCkptColumn('restored_at', 'restored_at INTEGER');
    addCkptColumn('restore_json', 'restore_json TEXT');
    addCkptColumn('pinned', 'pinned INTEGER NOT NULL DEFAULT 0');
    db.exec('CREATE INDEX IF NOT EXISTS idx_workspace_checkpoints_run ON workspace_checkpoints(run_id, step)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_runs_session ON agent_runs(session_id, started_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_reviews_run ON agent_reviews(run_id, created_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_agent_reviews_call ON agent_reviews(call_id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_sandbox_grants_dir ON sandbox_grants(real_path)');
    const v4 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 4');
    if ((v4?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (4, '004-run-evidence-chain', ?)`,
        [Date.now()],
      );
      return [4];
    }
    return [];
  },
};
