/**
 * 轮 18 · R18-C4：`db.transaction`（SAVEPOINT 嵌套 / 回滚 / async 守卫）契约判据。
 *
 * `createDb().transaction` 的文档契约：嵌套调用复用外层 savepoint；抛错时整体或
 * 局部回滚；async 回调立刻报错（实现不支持，不能让它 COMMIT 在 await 之前）。
 * 此前没有直接判据 —— 只被 2 个用例间接走到成功路径。
 */

import { describe, it, expect } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';

function freshDb(): Db {
  const db = createDb(':memory:');
  db.exec('CREATE TABLE t (x INTEGER)');
  return db;
}

function rows(db: Db): number[] {
  return db.all<{ x: number }>('SELECT x FROM t ORDER BY x').map((r) => r.x);
}

describe('R18-C4 db.transaction 契约', () => {
  it('返回值原样透传且提交', () => {
    const db = freshDb();
    const value = db.transaction(() => {
      db.run('INSERT INTO t (x) VALUES (1)');
      return 42;
    });

    expect(value).toBe(42);
    expect(rows(db)).toEqual([1]);
    db.close();
  });

  it('fn 抛错 → 回滚已写入的行，并原样抛出同一个错误', () => {
    const db = freshDb();
    const boom = new Error('boom');

    let caught: unknown;
    try {
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (1)');
        throw boom;
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBe(boom);
    expect(rows(db)).toEqual([]);
    db.close();
  });

  it('嵌套：内层抛错被外层吞掉 → 只回滚内层；外层提交保留，且之后嵌套仍可用（depth 复位）', () => {
    const db = freshDb();

    db.transaction(() => {
      db.run('INSERT INTO t (x) VALUES (1)');
      try {
        db.transaction(() => {
          db.run('INSERT INTO t (x) VALUES (2)');
          throw new Error('inner');
        });
      } catch {
        // 外层吞掉内层错误，继续提交
      }
      db.run('INSERT INTO t (x) VALUES (3)');
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (4)');
      });
    });

    expect(rows(db)).toEqual([1, 3, 4]);
    db.close();
  });

  it('外层抛错 → 内层已成功的写入也一起回滚', () => {
    const db = freshDb();

    expect(() =>
      db.transaction(() => {
        db.run('INSERT INTO t (x) VALUES (1)');
        db.transaction(() => {
          db.run('INSERT INTO t (x) VALUES (2)');
        });
        throw new Error('outer');
      }),
    ).toThrow('outer');

    expect(rows(db)).toEqual([]);
    db.close();
  });

  it('async 回调守卫：立刻抛错、事务回滚、depth 复位后可继续用', () => {
    const db = freshDb();

    expect(() =>
      db.transaction((async () => {
        db.run('INSERT INTO t (x) VALUES (1)');
        return 1;
      }) as unknown as () => number),
    ).toThrow(/async/);

    expect(rows(db)).toEqual([]);
    // depth 复位：下一次同步事务正常提交。
    const ok = db.transaction(() => {
      db.run('INSERT INTO t (x) VALUES (9)');
      return 'ok';
    });
    expect(ok).toBe('ok');
    expect(rows(db)).toEqual([9]);
    db.close();
  });

  it('嵌套调用返回内层值', () => {
    const db = freshDb();
    const v = db.transaction(() => db.transaction(() => 'inner-value'));
    expect(v).toBe('inner-value');
    db.close();
  });
});
