/**
 * 迁移 011：fullstack-adapt 四表与记账，领域逻辑在 fullstack-adapt/migration.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyFullstackAdaptMigration } from '../../services/fullstack-adapt/migration.js';
import type { MigrationStep } from './types.js';

export const migration011: MigrationStep = {
  version: 11,
  name: '011-fullstack-adapt-surfaces',
  run(db: MigrationDb): number[] {
    return applyFullstackAdaptMigration(db);
  },
};
