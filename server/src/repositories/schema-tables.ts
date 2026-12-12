/**
 * 健康面的**结构判据**：从 `SCHEMA_SQL` 提取「必需存在的表名」。
 *
 * 为什么不数数量：`tableCount >= EXPECTED_TABLE_COUNT` 是**结构代理**——
 * 一个旧库只要多出一张遗留表，就能把「缺一张新表」抵消成等号，`/api/health` 仍然报 ok，
 * 而第一次真正用到那张表时才会炸在业务里（那时证据已经不在健康面上）。
 *
 * 单一事实来源：名单由 `SCHEMA_SQL` 的 `CREATE TABLE IF NOT EXISTS` 语句提取，
 * 新增表只要写进 schema.ts 就自动进名单，无需再维护第二份清单。
 *
 * 为什么单独成文件：`schema.ts` 已顶到行数棘轮（786 行），任何新增都会被判越线；
 * 这里只做「解析 + 导出」，把判据放在调用方（health.controller）能复用的地方。
 */

import { SCHEMA_SQL, EXPECTED_TABLE_COUNT } from './schema.js';

const CREATE_TABLE_RE = /CREATE TABLE IF NOT EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)/g;

/** 去重并排序的必需表名（顺序稳定，便于断言与日志比对）。 */
export const REQUIRED_TABLES: readonly string[] = (() => {
  const names = new Set<string>();
  for (const match of SCHEMA_SQL.matchAll(CREATE_TABLE_RE)) {
    const name = match[1];
    if (name) names.add(name);
  }
  return [...names].sort();
})();

/**
 * 交叉校验：表名提取数必须与 `EXPECTED_TABLE_COUNT` 一致。
 * 这条不是运行期判据，而是给单测/启动自检用的**内部一致性**哨兵：
 * 一旦 DDL 写法变了（例如改用 `CREATE TABLE` 无 `IF NOT EXISTS`），
 * 这里会立刻对不上，而不是悄悄少解析几张表、让 health 永远报 ok。
 */
export const REQUIRED_TABLES_COUNT: number = REQUIRED_TABLES.length;
export const REQUIRED_TABLES_MATCH_EXPECTED: boolean = REQUIRED_TABLES_COUNT === EXPECTED_TABLE_COUNT;

/*
 * ── 测试运行备注（RSI 审查 NEW15 / P-10）──────────────────────────────────
 * 目的：health 的 `db.ok` 必须能从「缺表」翻红，而不只是「表太少」。
 * 运行（仓库根）：
 *   cd server && node node_modules/vitest/vitest.mjs run tests/health.controller.test.ts
 *   cd server && node --experimental-transform-types --input-type=module -e \
 *     "const m=await import('./src/repositories/schema-tables.ts'); \
 *      console.log(m.REQUIRED_TABLES_COUNT, m.REQUIRED_TABLES_MATCH_EXPECTED)"
 * 预期：健康用例全绿（干净库表齐 → ok）；探针输出两个数相等且 `true`。
 * 反证：在探针里手工 DROP 一张 REQUIRED_TABLES 中的表再查 health，`db.ok` 必须为 false
 *      且 `db.missingTables` 里出现该表名——这正是旧实现（数量比较）漏掉的情形。
 */