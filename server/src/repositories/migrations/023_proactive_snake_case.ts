/**
 * 迁移 023：routines / work_proposals 物理列统一重命名为 snake_case，并按新列名幂等建索引。
 * SQLite RENAME COLUMN 会自动更新引用旧列的既有索引定义。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { ensureProactiveIndexes } from '../proactive-schema.js';
import type { MigrationStep } from './types.js';

type ColumnRename = readonly [string, string];

const ROUTINE_RENAMES: readonly ColumnRename[] = [
  ['lastRunAt', 'last_run_at'],
  ['nextRunAt', 'next_run_at'],
  ['lastSkipReason', 'last_skip_reason'],
  ['createdAt', 'created_at'],
  ['updatedAt', 'updated_at'],
];

const PROPOSAL_RENAMES: readonly ColumnRename[] = [
  ['createdAt', 'created_at'],
  ['decidedAt', 'decided_at'],
];

function renameColumnsIfNeeded(db: MigrationDb, table: string, pairs: readonly ColumnRename[]): void {
  const columns = db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (columns.length === 0) {
    return;
  }
  const names = new Set(columns.map((c) => c.name));
  for (const [oldName, newName] of pairs) {
    if (names.has(oldName) && !names.has(newName)) {
      db.exec(`ALTER TABLE ${table} RENAME COLUMN ${oldName} TO ${newName}`);
      names.delete(oldName);
      names.add(newName);
    }
  }
}

export const migration023: MigrationStep = {
  version: 23,
  name: '023-proactive-columns-snake-case',
  run(db: MigrationDb): number[] {
    renameColumnsIfNeeded(db, 'routines', ROUTINE_RENAMES);
    renameColumnsIfNeeded(db, 'work_proposals', PROPOSAL_RENAMES);
    ensureProactiveIndexes(db);
    const v23 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 23');
    if ((v23?.n ?? 0) === 0) {
      db.run(
        `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (23, '023-proactive-columns-snake-case', ?)`,
        [Date.now()],
      );
      return [23];
    }
    return [];
  },
};
