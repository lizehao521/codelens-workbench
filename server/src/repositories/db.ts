/**
 * node:sqlite wrapper: connection lifecycle, pragmas, prepared-statement helpers,
 * and nested transactions via SAVEPOINT (DatabaseSync has no BEGIN nesting).
 * 嵌套回滚先 ROLLBACK TO 再 RELEASE：SQLite 的 ROLLBACK TO 不会移除 savepoint，
 * 不释放会把 sp_n 残留在栈上（后续同名 savepoint 行为不可预期）。
 */

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export interface Db {
  readonly raw: DatabaseSync;
  exec(sql: string): void;
  run(sql: string, params?: SqlParams): { changes: number; lastInsertRowid: number | bigint };
  get<T>(sql: string, params?: SqlParams): T | undefined;
  all<T>(sql: string, params?: SqlParams): T[];
  /** Runs `fn` inside a transaction; nested calls reuse the outer savepoint. */
  transaction<T>(fn: () => T): T;
  close(): void;
}

export type SqlParams = Array<string | number | null> | Record<string, string | number | null>;

const PRAGMAS = [
  // D33：新库启用增量 vacuum；已有库在首次维护 VACUUM 后同样转为 INCREMENTAL。
  'PRAGMA auto_vacuum = INCREMENTAL',
  'PRAGMA journal_mode = WAL',
  'PRAGMA foreign_keys = ON',
  'PRAGMA busy_timeout = 5000',
  'PRAGMA synchronous = NORMAL',
];

function openDatabase(filePath: string): DatabaseSync {
  if (filePath !== ':memory:') {
    const dir = path.dirname(filePath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  for (const pragma of PRAGMAS) db.exec(pragma);
  return db;
}

export function createDb(filePath: string): Db {
  const raw = openDatabase(filePath);
  let depth = 0;

  // 参数只有两种形态（类型契约 SqlParams）：数组 → 位置参数展开；对象 → 命名参数整体绑定
  // （node:sqlite 原生支持）；undefined → 无参数。原先的 normalize() 是恒等映射（三分支里
  // 两条返回同一个值），删掉后分支直接看 params，行为逐字节等价。
  return {
    raw,
    exec(sql: string): void {
      raw.exec(sql);
    },
    run(sql: string, params?: SqlParams) {
      const stmt = raw.prepare(sql);
      const result = params === undefined
        ? stmt.run()
        : Array.isArray(params)
          ? stmt.run(...params)
          : stmt.run(params);
      return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
    },
    get<T>(sql: string, params?: SqlParams): T | undefined {
      const stmt = raw.prepare(sql);
      const row = params === undefined
        ? stmt.get()
        : Array.isArray(params)
          ? stmt.get(...params)
          : stmt.get(params);
      return row as T | undefined;
    },
    all<T>(sql: string, params?: SqlParams): T[] {
      const stmt = raw.prepare(sql);
      const rows = params === undefined
        ? stmt.all()
        : Array.isArray(params)
          ? stmt.all(...params)
          : stmt.all(params);
      return rows as T[];
    },
    transaction<T>(fn: () => T): T {
      const savepoint = `sp_${depth}`;
      if (depth === 0) raw.exec('BEGIN');
      else raw.exec(`SAVEPOINT ${savepoint}`);
      depth += 1;
      try {
        const result = fn();
        // NEW23 B-09：类型上 `T` 可以是 Promise，但实现不等它 —— async 回调会在第一个
        // await 处就 COMMIT，后续写入落在事务外且抛错不 ROLLBACK。当前 10 个调用点全是
        // 同步箭头函数，所以这是「类型允许、实现不支持」的定时炸弹；这里把它变成立刻可红的错误。
        if (result instanceof Promise) {
          throw new Error('db.transaction() 不支持 async 回调：请在事务外 await，再同步写入');
        }
        if (depth === 1) raw.exec('COMMIT');
        else raw.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (err) {
        if (depth === 1) raw.exec('ROLLBACK');
        else {
          raw.exec(`ROLLBACK TO ${savepoint}`);
          raw.exec(`RELEASE ${savepoint}`);
        }
        throw err;
      } finally {
        depth -= 1;
      }
    },
    close(): void {
      raw.close();
    },
  };
}
