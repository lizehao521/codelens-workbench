/**
 * 迁移 021：主动型 routines / work_proposals 索引与记账，领域逻辑在 proactive-schema.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyProactiveMigration } from '../proactive-schema.js';
import type { MigrationStep } from './types.js';

export const migration021: MigrationStep = {
  version: 21,
  name: '021-proactive-routines-proposals',
  run(db: MigrationDb): number[] {
    return applyProactiveMigration(db);
  },
};
