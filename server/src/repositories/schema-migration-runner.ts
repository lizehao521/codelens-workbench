/**
 * applyMigrations 顺序编排器：遍历 migrations/index.ts 的 MIGRATIONS 顺序数组执行。
 * 历史账本应用顺序（含 006→014→005 记账顺序）由 MIGRATIONS 数组保持，applied 原样汇总返回。
 */
import type { MigrationDb } from './schema-migrations.js';
import { MIGRATIONS } from './migrations/index.js';

export function applyMigrations(db: MigrationDb): number[] {
  const applied: number[] = [];
  for (const step of MIGRATIONS) {
    applied.push(...step.run(db));
  }
  return applied;
}
