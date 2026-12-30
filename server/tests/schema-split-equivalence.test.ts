/**
 * schema.ts 实拆等价判据（批次 2.5）：
 *  - SCHEMA_SQL 字节级哈希 / 长度 / 表数与拆前完全一致；
 *  - applyMigrations 函数引用唯一、迁移顺序与幂等性不变；
 *  - 拆分后各文件 checker 行数守住上限。
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import {
  SCHEMA_SQL,
  EXPECTED_TABLE_COUNT,
  applyMigrations as fromSchema,
} from '../src/repositories/schema.js';
import { applyMigrations as fromRunner } from '../src/repositories/schema-migration-runner.js';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const SRC_DIR = path.join(REPO_ROOT, 'server', 'src', 'repositories');

const EXPECTED_FIRST_APPLIED = [
  2, 3, 4, 6, 14, 5, 7, 8, 9, 10, 11, 22, 12, 13, 15, 16, 17, 18, 19, 20, 21,
];

function checkerLines(relName: string): number {
  return readFileSync(path.join(SRC_DIR, relName), 'utf8').split('\n').length;
}

function columnNames(db: Db, table: string): string[] {
  return db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
}

describe('schema.ts 拆分等价性', () => {
  it('SCHEMA_SQL 长度、sha256 与 EXPECTED_TABLE_COUNT 与拆前逐字一致', () => {
    const hash = createHash('sha256').update(SCHEMA_SQL).digest('hex');
    expect(SCHEMA_SQL.length).toBe(27156);
    expect(hash).toBe('a7a611753abebb32c0948d76230ed3842f161dfb77021c56c1b21661827d508e');
    expect(EXPECTED_TABLE_COUNT).toBe(35);
  });

  it('schema.ts 与 runner 导出的 applyMigrations 是同一个函数引用', () => {
    expect(fromSchema).toBe(fromRunner);
    expect(typeof fromSchema).toBe('function');
  });

  it('applyMigrations 迁移结果、关键列与幂等性保持原语义', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      const first = fromSchema(db);
      expect(first).toEqual(EXPECTED_FIRST_APPLIED);

      expect(columnNames(db, 'judge_runs')).toContain('parent_run');
      expect(columnNames(db, 'policy_rsi_runs')).toContain('trace_id');
      expect(columnNames(db, 'policy_rsi_runs')).toContain('next_manifest_json');
      expect(columnNames(db, 'judge_verdicts')).toContain('data_json');
      expect(columnNames(db, 'workspace_checkpoints')).toContain('run_id');

      const missing = extractTableNames()
        .filter((t) => !db.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [t]));
      expect(missing).toEqual([]);
      expect(fromSchema(db)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('schema.ts 与全部新建 schema-ddl / schema-migration 文件行数 ≤ 300（新文件 ≤ 295）', () => {
    expect(checkerLines('schema.ts')).toBeLessThanOrEqual(300);
    const newFiles = [
      'schema-ddl-core.ts',
      'schema-ddl-extra.ts',
      'schema-migration-steps-a.ts',
      'schema-migration-steps-b.ts',
      'schema-migration-runner.ts',
    ];
    for (const f of newFiles) {
      expect(checkerLines(f)).toBeLessThanOrEqual(295);
    }
  });
});

function extractTableNames(): string[] {
  const matches = SCHEMA_SQL.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/gi);
  return [...new Set([...matches].map((m) => m[1] as string))];
}
