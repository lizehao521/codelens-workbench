/**
 * 批次 2.6 结构归一验收：迁移注册表收口、023 snake_case 重命名（新库 + 老库升级）、
 * 仓储别名契约、启动迁移版本日志与 SCHEMA_SQL 索引卫生。
 */
import { describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL, EXPECTED_TABLE_COUNT } from '../src/repositories/schema.js';
import { applyMigrations as fromRunner } from '../src/repositories/schema-migration-runner.js';
import { applyMigrations as fromSchema } from '../src/repositories/schema.js';
import { MIGRATIONS } from '../src/repositories/migrations/index.js';
import { RoutineRepository } from '../src/repositories/routine.repository.js';
import { WorkProposalRepository } from '../src/repositories/work-proposal.repository.js';
import { bootstrapSchema, reportAppliedMigrations } from '../src/repositories/db-bootstrap.js';
import { applyProactiveMigration } from '../src/repositories/proactive-schema.js';

const EXPECTED_FIRST_APPLIED = [
  2, 3, 4, 6, 14, 5, 7, 8, 9, 10, 11, 22, 12, 13, 15, 16, 17, 18, 19, 20, 21, 23,
];

function columnNames(db: ReturnType<typeof createDb>, table: string): string[] {
  return db.all<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name);
}

function indexSecondColumn(db: ReturnType<typeof createDb>, indexName: string): string | undefined {
  return db.all<{ name: string }>(`PRAGMA index_info(${indexName})`)[1]?.name;
}

function rebuildLegacyProactiveTablesWithoutIndexes(db: ReturnType<typeof createDb>): void {
  db.exec('DROP INDEX IF EXISTS idx_routines_due');
  db.exec('DROP INDEX IF EXISTS idx_work_proposals_status');
  db.exec('DROP TABLE routines');
  db.exec('DROP TABLE work_proposals');
  db.exec(`
    CREATE TABLE routines (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT NOT NULL, cron TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1, lastRunAt INTEGER, nextRunAt INTEGER,
      lastSkipReason TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    );
    CREATE TABLE work_proposals (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, why TEXT, source TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', createdAt INTEGER NOT NULL, decidedAt INTEGER
    );
  `);
}

describe('迁移收口与 snake_case 列归一', () => {
  it('MIGRATIONS 顺序契约、facade 同引用与首次/二次执行幂等', () => {
    expect(MIGRATIONS.map((m) => m.version)).toEqual(EXPECTED_FIRST_APPLIED);
    for (const m of MIGRATIONS) {
      expect(typeof m.version).toBe('number');
      expect(typeof m.name).toBe('string');
      expect(m.name.length).toBeGreaterThan(0);
    }
    expect(fromSchema).toBe(fromRunner);
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      expect(fromSchema(db)).toEqual(EXPECTED_FIRST_APPLIED);
      expect(fromSchema(db)).toEqual([]);
      const ledger23 = db.all<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 23');
      expect(ledger23[0]?.n).toBe(1);
    } finally {
      db.close();
    }
  });

  it('新库物理列为 snake_case，索引第二列使用 snake_case', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      fromSchema(db);
      const rc = columnNames(db, 'routines');
      for (const c of ['last_run_at', 'next_run_at', 'last_skip_reason', 'created_at', 'updated_at']) {
        expect(rc).toContain(c);
      }
      for (const c of ['lastRunAt', 'nextRunAt', 'lastSkipReason', 'createdAt', 'updatedAt']) {
        expect(rc).not.toContain(c);
      }
      const pc = columnNames(db, 'work_proposals');
      expect(pc).toContain('created_at');
      expect(pc).toContain('decided_at');
      expect(pc).not.toContain('createdAt');
      expect(pc).not.toContain('decidedAt');
      expect(indexSecondColumn(db, 'idx_routines_due')).toBe('next_run_at');
      expect(indexSecondColumn(db, 'idx_work_proposals_status')).toBe('created_at');
    } finally {
      db.close();
    }
  });

  it('RoutineRepository 与 WorkProposalRepository 对外 camelCase 与状态机不变', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      fromSchema(db);
      const routines = new RoutineRepository(db);
      const inserted = routines.insert({
        id: 'r1', title: 't', prompt: 'p', cron: '* * * * *', enabled: true, nextRunAt: 100, createdAt: 50, updatedAt: 50,
      });
      expect(inserted.nextRunAt).toBe(100);
      expect(inserted.createdAt).toBe(50);
      expect(inserted.updatedAt).toBe(50);
      expect(inserted.lastRunAt).toBeNull();
      expect(inserted.lastSkipReason).toBeNull();
      expect(routines.list()[0]?.nextRunAt).toBe(100);
      expect(routines.listDue(100)[0]?.id).toBe('r1');
      const ran = routines.markRun('r1', 120, 200);
      expect(ran?.lastRunAt).toBe(120);
      expect(ran?.nextRunAt).toBe(200);
      expect(ran?.updatedAt).toBe(120);
      const skipped = routines.markSkip('r1', 'budget', 130, 300);
      expect(skipped?.lastSkipReason).toBe('budget');
      expect(skipped?.nextRunAt).toBe(300);
      const patched = routines.patch('r1', { nextRunAt: 400, updatedAt: 140 });
      expect(patched?.nextRunAt).toBe(400);
      expect(patched?.updatedAt).toBe(140);

      const proposals = new WorkProposalRepository(db);
      const p = proposals.insertIfAbsent({ id: 'p1', title: 'pt', why: 'w', source: 's', createdAt: 60 });
      expect(p?.createdAt).toBe(60);
      expect(p?.decidedAt).toBeNull();
      expect(proposals.list('pending')[0]?.id).toBe('p1');
      expect(proposals.decide('p1', 'approved', 70)?.decidedAt).toBe(70);
      expect(proposals.reopen('p1')?.status).toBe('pending');
      proposals.decide('p1', 'approved', 71);
      proposals.markDone('p1', 80);
      expect(proposals.get('p1')?.status).toBe('done');
      expect(proposals.get('p1')?.decidedAt).toBe(71);
    } finally {
      db.close();
    }
  });

  it('老库 camelCase 表经 021 → 023 升级：数据保留、索引自动跟随新列且幂等', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      fromSchema(db);
      db.exec('DROP INDEX IF EXISTS idx_routines_due');
      db.exec('DROP INDEX IF EXISTS idx_work_proposals_status');
      db.exec('DROP TABLE routines');
      db.exec('DROP TABLE work_proposals');
      db.exec(`
        CREATE TABLE routines (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT NOT NULL, cron TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1, lastRunAt INTEGER, nextRunAt INTEGER,
          lastSkipReason TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
        );
        CREATE INDEX idx_routines_due ON routines(enabled, nextRunAt);
        CREATE TABLE work_proposals (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, why TEXT, source TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending', createdAt INTEGER NOT NULL, decidedAt INTEGER
        );
        CREATE INDEX idx_work_proposals_status ON work_proposals(status, createdAt DESC);
        CREATE UNIQUE INDEX uq_work_proposals_source_title ON work_proposals(source, title);
      `);
      db.run(
        'INSERT INTO routines (id, title, prompt, cron, enabled, lastRunAt, nextRunAt, lastSkipReason, createdAt, updatedAt) VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)',
        ['legacy-r', 'lr', 'lp', '* * * * *', 11, 222, 5, 5],
      );
      db.run(
        "INSERT INTO work_proposals (id, title, why, source, status, createdAt, decidedAt) VALUES ('legacy-p', 'lpt', 'w', 's', 'approved', 7, 8)",
      );
      db.exec('DELETE FROM schema_migrations WHERE version IN (21, 23)');

      const upgraded = fromRunner(db);
      expect(upgraded).toEqual([21, 23]);
      expect(upgraded.filter((v) => v === 23)).toHaveLength(1);
      const rc = columnNames(db, 'routines');
      expect(rc).toContain('next_run_at');
      expect(rc).not.toContain('nextRunAt');
      const pc = columnNames(db, 'work_proposals');
      expect(pc).toContain('created_at');
      expect(pc).not.toContain('createdAt');
      expect(new RoutineRepository(db).get('legacy-r')?.nextRunAt).toBe(222);
      expect(new RoutineRepository(db).get('legacy-r')?.lastRunAt).toBe(11);
      expect(new WorkProposalRepository(db).get('legacy-p')?.createdAt).toBe(7);
      expect(new WorkProposalRepository(db).get('legacy-p')?.decidedAt).toBe(8);
      expect(indexSecondColumn(db, 'idx_routines_due')).toBe('next_run_at');
      expect(fromRunner(db)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('reportAppliedMigrations 仅在非空时打印 db_migrations_applied', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      reportAppliedMigrations([]);
      expect(spy).not.toHaveBeenCalled();
      spy.mockClear();
      reportAppliedMigrations([6, 14, 5, 23]);
      expect(spy).toHaveBeenCalledTimes(1);
      const payload = JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;
      expect(payload.event).toBe('db_migrations_applied');
      expect(payload.versions).toEqual([6, 14, 5, 23]);
      expect(payload.count).toBe(4);
    } finally {
      spy.mockRestore();
    }
  });

  it('老库 camelCase 两表缺索引且 21 已记账时 bootstrapSchema 不炸且升级幂等', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      rebuildLegacyProactiveTablesWithoutIndexes(db);
      db.exec("INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (21, '021-proactive-routines-proposals', 1)");
      const applied = bootstrapSchema(db);
      expect(applied).toContain(23);
      expect(applied.filter((v) => v === 23)).toHaveLength(1);
      expect(columnNames(db, 'routines')).toContain('next_run_at');
      expect(columnNames(db, 'routines')).not.toContain('nextRunAt');
      expect(columnNames(db, 'work_proposals')).toContain('created_at');
      expect(columnNames(db, 'work_proposals')).not.toContain('createdAt');
      expect(indexSecondColumn(db, 'idx_routines_due')).toBe('next_run_at');
      expect(indexSecondColumn(db, 'idx_work_proposals_status')).toBe('created_at');
      expect(bootstrapSchema(db)).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('021 直接作用于无索引 snake_case 两表时自适应列名建索引', () => {
    const db = createDb(':memory:');
    try {
      db.exec(SCHEMA_SQL);
      db.exec('DROP INDEX IF EXISTS idx_routines_due');
      db.exec('DROP INDEX IF EXISTS idx_work_proposals_status');
      expect(applyProactiveMigration(db)).toEqual([21]);
      expect(indexSecondColumn(db, 'idx_routines_due')).toBe('next_run_at');
      expect(indexSecondColumn(db, 'idx_work_proposals_status')).toBe('created_at');
    } finally {
      db.close();
    }
  });

  it('SCHEMA_SQL 索引卫生：共 45 个索引定义、无重名、无单行双 CREATE INDEX', () => {
    const indexDefs = SCHEMA_SQL.match(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/g) ?? [];
    const names = [...SCHEMA_SQL.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
    expect(indexDefs).toHaveLength(45);
    expect(names).toHaveLength(45);
    expect(new Set(names).size).toBe(45);
    for (const line of SCHEMA_SQL.split('\n')) {
      expect((line.match(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS/g) ?? []).length).toBeLessThanOrEqual(1);
    }
    expect(EXPECTED_TABLE_COUNT).toBe(35);
  });
});
