/**
 * 迁移 012：post-sync-verify 验证记录表与记账，领域逻辑在 post-sync-verify/migration.ts。
 */
import type { MigrationDb } from '../schema-migrations.js';
import { applyPostSyncVerifyMigration } from '../../services/post-sync-verify/migration.js';
import type { MigrationStep } from './types.js';

export const migration012: MigrationStep = {
  version: 12,
  name: '012-post-sync-verify-surfaces',
  run(db: MigrationDb): number[] {
    return applyPostSyncVerifyMigration(db);
  },
};
