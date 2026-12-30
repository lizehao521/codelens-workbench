/**
 * 增量迁移注册表：迁移逻辑收口于本目录，schema-migration-runner.ts 按本数组顺序执行。
 * 数组顺序严格保持历史账本应用顺序（006 → 014 → 005 与 011 → 022 → 012 是 applied 返回值契约，
 * 不可按版本号重排）；023 为批次 2.6 新增 snake_case 列归一迁移，追加在末尾。
 */
import { migration002 } from './002_judge_parent_run.js';
import { migration003 } from './003_observability_surfaces.js';
import { migration004 } from './004_run_evidence_chain.js';
import { migration005 } from './005_rsi_bridge_l1.js';
import { migration006 } from './006_rsi_manifest_reuse.js';
import { migration007 } from './007_judge_verdict_data.js';
import { migration008 } from './008_editable_plan_panel.js';
import { migration009 } from './009_scheduler_runs.js';
import { migration010 } from './010_code_review_tables.js';
import { migration011 } from './011_fullstack_adapt_tables.js';
import { migration012 } from './012_post_sync_verify_table.js';
import { migration013 } from './013_scheduler_config_persistence.js';
import { migration014 } from './014_rsi_trace_id.js';
import { migration015 } from './015_provider_capabilities_deprecated.js';
import { migration016 } from './016_context_anchors.js';
import { migration017 } from './017_session_thinking_level.js';
import { migration018 } from './018_tool_call_args_repaired.js';
import { migration019 } from './019_session_project.js';
import { migration020 } from './020_trace_span_seq_unique.js';
import { migration021 } from './021_proactive_routines_proposals.js';
import { migration022 } from './022_page_design_adversary.js';
import { migration023 } from './023_proactive_snake_case.js';
import type { MigrationStep } from './types.js';

export const MIGRATIONS: readonly MigrationStep[] = [
  migration002,
  migration003,
  migration004,
  migration006,
  migration014,
  migration005,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration022,
  migration012,
  migration013,
  migration015,
  migration016,
  migration017,
  migration018,
  migration019,
  migration020,
  migration021,
  migration023,
];
