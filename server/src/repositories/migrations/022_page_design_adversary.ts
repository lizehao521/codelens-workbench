/**
 * 迁移 022：page_designs 对抗记录列，领域逻辑在 fullstack-adapt/migration.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyPageDesignAdversaryMigration } from '../../services/fullstack-adapt/migration.js';
import type { MigrationStep } from './types.js';

export const migration022: MigrationStep = {
  version: 22,
  name: '022-page-design-adversary-record',
  run(db: MigrationDb): number[] {
    return applyPageDesignAdversaryMigration(db);
  },
};
