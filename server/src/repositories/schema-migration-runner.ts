/**
 * applyMigrations 顺序编排器（原 schema.ts applyMigrations 的函数签名与版本顺序不变）。
 * 步骤调用顺序严格对应原函数体的源码出现顺序（注意原代码中 006→014→005 记账顺序保持原样）。
 */
import type { MigrationDb } from './schema-migrations.js';
import {
  migrate002JudgeParentRun,
  migrate003ObservabilitySurfaces,
  migrate004RunEvidenceChain,
  migrate005IndexesAnd006ManifestCol,
  migrate014TraceIdAnd005Ledger,
  migrate007VerdictDataJson,
  migrate008PlanAnd009SchedulerRuns,
} from './schema-migration-steps-a.js';
import {
  migrate010To012FeatureModules,
  migrate013SchedulerConfig,
  migrate015ProviderCapabilities,
  migrate016ContextAnchors,
  migrate017SessionThinkingLevel,
  migrate018ToolCallArgsRepaired,
  migrate019SessionProject,
  migrate020TraceSpanSeqAnd021Proactive,
} from './schema-migration-steps-b.js';

export function applyMigrations(db: MigrationDb): number[] {
  const applied: number[] = [];
  migrate002JudgeParentRun(db, applied);
  migrate003ObservabilitySurfaces(db, applied);
  migrate004RunEvidenceChain(db, applied);
  migrate005IndexesAnd006ManifestCol(db, applied);
  migrate014TraceIdAnd005Ledger(db, applied);
  migrate007VerdictDataJson(db, applied);
  migrate008PlanAnd009SchedulerRuns(db, applied);
  migrate010To012FeatureModules(db, applied);
  migrate013SchedulerConfig(db, applied);
  migrate015ProviderCapabilities(db, applied);
  migrate016ContextAnchors(db, applied);
  migrate017SessionThinkingLevel(db, applied);
  migrate018ToolCallArgsRepaired(db, applied);
  migrate019SessionProject(db, applied);
  migrate020TraceSpanSeqAnd021Proactive(db, applied);
  return applied;
}
