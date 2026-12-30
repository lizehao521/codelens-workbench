/**
 * 迁移 020：trace span (trace_id, seq) 唯一约束，领域逻辑在 schema-migrations.ts。
 */
import { applyTraceSpanSeqUnique, type MigrationDb } from '../schema-migrations.js';
import type { MigrationStep } from './types.js';

export const migration020: MigrationStep = {
  version: 20,
  name: '020-trace-span-seq-unique',
  run(db: MigrationDb): number[] {
    const out: number[] = [];
    applyTraceSpanSeqUnique(db, out);
    return out;
  },
};
