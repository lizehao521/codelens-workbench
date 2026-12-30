/**
 * 增量迁移步骤接口：每个迁移模块自包含执行并返回本次新应用的版本号数组。
 */
import type { MigrationDb } from '../schema-migrations.js';

export interface MigrationStep {
  readonly version: number;
  readonly name: string;
  run(db: MigrationDb): number[];
}
