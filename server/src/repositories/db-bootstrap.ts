/**
 * 建表 + 增量迁移的原子入口（写路径事务化 / F-06）。
 *
 * SCHEMA_SQL 含 30+ 条 DDL，迁移 015 还有 CREATE tmp → INSERT → DROP → RENAME
 * 的重建表序列；SQLite 的 DDL 只有在显式事务内才具原子性。直接顺序 exec 时
 * 进程中途崩溃会留下半建库 / 丢表 / 半迁移库。这里把两者放进同一个
 * db.transaction()，要么全成要么全回滚。
 */

import type { Db } from './db.js';
import { SCHEMA_SQL, applyMigrations } from './schema.js';

/**
 * 在单个事务内执行 SCHEMA_SQL 与 applyMigrations。
 * @returns 本次真正新应用的迁移版本号（applyMigrations 的原样结果）
 */
export function bootstrapSchema(db: Db): number[] {
  return db.transaction(() => {
    db.exec(SCHEMA_SQL);
    return applyMigrations(db);
  });
}
