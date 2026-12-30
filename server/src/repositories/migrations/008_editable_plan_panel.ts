/**
 * 迁移 008：可编辑计划面板（agent_plans），领域逻辑在 plan-schema.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyPlanMigration } from '../plan-schema.js';
import type { MigrationStep } from './types.js';

export const migration008: MigrationStep = {
  version: 8,
  name: '008-editable-plan-panel',
  run(db: MigrationDb): number[] {
    return applyPlanMigration(db);
  },
};
