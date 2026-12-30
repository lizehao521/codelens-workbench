/**
 * Schema DDL — single source of truth（对外单一入口 facade）。
 *
 * 纯 SQL DDL 拆在 schema-ddl-core.ts / schema-ddl-extra.ts；增量迁移步骤拆在
 * schema-migration-steps-a.ts / schema-migration-steps-b.ts，由
 * schema-migration-runner.ts 按原顺序编排。本模块继续导出同一份 SCHEMA_SQL
 * 字符串、同一个 applyMigrations 函数引用与 EXPECTED_TABLE_COUNT，
 * 「DB 与审阅文档同源、不可漂移」的不变量仍由这里的 SCHEMA_SQL 保证。
 * 单一口径入口仍为 schema.ts 的 SCHEMA_SQL；DDL 分片为纯 SQL 片段，改动须保持拼接字节与同步注记。
 */
import { PLAN_SCHEMA_DDL } from './plan-schema.js';
import { FULLSTACK_ADAPT_SCHEMA_DDL } from '../services/fullstack-adapt/migration.js';
import { POST_SYNC_VERIFY_SCHEMA_DDL } from '../services/post-sync-verify/migration.js';
import { CODE_REVIEW_SCHEMA_DDL } from '../services/code-review/migration.js';
import { PROACTIVE_SCHEMA_DDL } from './proactive-schema.js';
import { SCHEMA_DDL_CORE } from './schema-ddl-core.js';
import { SCHEMA_DDL_EXTRA } from './schema-ddl-extra.js';

export type { MigrationDb } from './schema-migrations.js';
export { applyMigrations } from './schema-migration-runner.js';

export const SCHEMA_SQL = `
${SCHEMA_DDL_CORE}${SCHEMA_DDL_EXTRA}${PLAN_SCHEMA_DDL}
${FULLSTACK_ADAPT_SCHEMA_DDL}
${POST_SYNC_VERIFY_SCHEMA_DDL}
${CODE_REVIEW_SCHEMA_DDL}${PROACTIVE_SCHEMA_DDL}`;

// D26：版本以 schema_migrations 表的最大值为准；不再暴露一个永远落后的常量。

/**
 * Number of application tables declared in SCHEMA_SQL (health check gate, AUDIT-026).
 * Derived from the assembled DDL so it never drifts from the table definitions.
 */
export const EXPECTED_TABLE_COUNT = (SCHEMA_SQL.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length;
