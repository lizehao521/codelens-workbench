/**
 * 批次 1.3：建表 + 迁移原子化（bootstrapSchema）与嵌套回滚释放 savepoint。
 *
 *   a) 正常 bootstrap：建表 + 迁移记账、重复调用幂等
 *   b) 原子性反证：迁移中途抛错 → SCHEMA_SQL 的 30+ DDL 全部回滚，不留半建库
 *   c) 嵌套回滚补 RELEASE：sp_1 不残留（ROLLBACK TO sp_1 报 no such savepoint）
 *   d) 连续 3 次嵌套回滚后外层提交正确，后续最外层事务可用
 */

import { describe, expect, it } from 'vitest';
import { createDb, type Db, type SqlParams } from '../src/repositories/db.js';
import { bootstrapSchema } from '../src/repositories/db-bootstrap.js';

/** 包装 Db：透传所有调用到真实库，可选在每次 run 前观察/注入故障。 */
function wrapDb(base: Db, onRun?: (sql: string, params?: SqlParams) => void): Db {
  return {
    raw: base.raw,
    exec(sql: string): void {
      base.exec(sql);
    },
    run(sql: string, params?: SqlParams) {
      onRun?.(sql, params);
      return base.run(sql, params);
    },
    get<T>(sql: string, params?: SqlParams): T | undefined {
      return base.get<T>(sql, params);
    },
    all<T>(sql: string, params?: SqlParams): T[] {
      return base.all<T>(sql, params);
    },
    transaction<T>(fn: () => T): T {
      return base.transaction(fn);
    },
    close(): void {
      base.close();
    },
  };
}

function tableNames(db: Db, names: string[]): string[] {
  const placeholders = names.map(() => '?').join(', ');
  return db
    .all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders}) ORDER BY name`,
      names,
    )
    .map((r) => r.name);
}

function rowsOfT(db: Db): number[] {
  return db.all<{ x: number }>('SELECT x FROM t ORDER BY x').map((r) => r.x);
}

describe('bootstrapSchema · 正常路径', () => {
  it('建表并返回迁移版本；重复调用幂等不报错', () => {
    const db = createDb(':memory:');
    try {
      const first = bootstrapSchema(db);
      expect(Array.isArray(first)).toBe(true);
      expect(first).toContain(2);
      expect(first).toContain(15);
      expect(tableNames(db, ['sessions', 'judge_runs', 'provider_capabilities', 'schema_migrations'])).toEqual([
        'judge_runs',
        'provider_capabilities',
        'schema_migrations',
        'sessions',
      ]);

      // 幂等：第二次无新迁移、不抛错，版本记录不重复
      const second = bootstrapSchema(db);
      expect(Array.isArray(second)).toBe(true);
      expect(second).toEqual([]);
      const versions = db.all<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version').map((r) => r.version);
      expect(new Set(versions).size).toBe(versions.length);
      expect(versions).toContain(2);
    } finally {
      db.close();
    }
  });
});

describe('bootstrapSchema · 原子性（反证）', () => {
  it('applyMigrations 中途抛错 → 整库回滚，sessions / judge_runs 表均不存在', () => {
    const base = createDb(':memory:');
    try {
      const wrapped = wrapDb(base, (sql) => {
        // 迁移 002 的记账写入：在此之前 SCHEMA_SQL 全部 DDL 已执行
        if (sql.includes('INSERT OR IGNORE INTO schema_migrations') && sql.includes('VALUES (2,')) {
          throw new Error('injected migration failure');
        }
      });

      expect(() => bootstrapSchema(wrapped)).toThrow('injected migration failure');

      // 30+ DDL 整体回滚：不留半建库
      expect(tableNames(base, ['sessions', 'judge_runs', 'schema_migrations'])).toEqual([]);

      // 回滚后同一个库仍可正常 bootstrap
      const applied = bootstrapSchema(base);
      expect(applied).toContain(2);
      expect(tableNames(base, ['sessions', 'judge_runs'])).toEqual(['judge_runs', 'sessions']);
    } finally {
      base.close();
    }
  });
});

describe('db.transaction · 嵌套回滚释放 savepoint', () => {
  it('内层抛错被外层吞掉后 sp_1 已释放（ROLLBACK TO sp_1 报错），外层提交保留正确行', () => {
    const db = createDb(':memory:');
    try {
      db.exec('CREATE TABLE t (x INTEGER)');
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (1)');
        try {
          db.transaction(() => {
            db.run('INSERT INTO t (x) VALUES (2)');
            throw new Error('inner');
          });
        } catch {
          /* 外层吞掉内层错误，继续提交 */
        }
        // RELEASE 之后 sp_1 不存在；若只 ROLLBACK TO 不 RELEASE，这里会成功（savepoint 残留）
        expect(() => db.raw.exec('ROLLBACK TO sp_1')).toThrow();
        db.run('INSERT INTO t (x) VALUES (3)');
      });

      expect(rowsOfT(db)).toEqual([1, 3]);

      // depth 复位：后续最外层事务正常
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (4)');
      });
      expect(rowsOfT(db)).toEqual([1, 3, 4]);
    } finally {
      db.close();
    }
  });

  it('连续 3 次嵌套回滚后外层提交仍正确，且后续最外层事务可用', () => {
    const db = createDb(':memory:');
    try {
      db.exec('CREATE TABLE t (x INTEGER)');
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (1)');
        for (let i = 0; i < 3; i += 1) {
          try {
            db.transaction(() => {
              db.run('INSERT INTO t (x) VALUES (?)', [100 + i]);
              throw new Error(`inner-${i}`);
            });
          } catch {
            /* 每次吞掉内层错误 */
          }
          expect(() => db.raw.exec('ROLLBACK TO sp_1')).toThrow();
        }
        // 嵌套成功路径仍正常
        db.transaction(() => {
          db.run('INSERT INTO t (x) VALUES (2)');
        });
      });

      expect(rowsOfT(db)).toEqual([1, 2]);

      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (3)');
      });
      expect(rowsOfT(db)).toEqual([1, 2, 3]);
    } finally {
      db.close();
    }
  });
});
