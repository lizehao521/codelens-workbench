/**
 * 迁移 010：code-review 三表与记账，领域逻辑在 code-review/migration.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyCodeReviewMigration } from '../../services/code-review/migration.js';
import type { MigrationStep } from './types.js';

export const migration010: MigrationStep = {
  version: 10,
  name: '010-code-review-surfaces',
  run(db: MigrationDb): number[] {
    return applyCodeReviewMigration(db);
  },
};
