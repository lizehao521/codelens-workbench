/**
 * RunState：一次 run 的结构化状态。
 *
 * 约束（与总纲一致）：
 * - 每个阶段 / 工具调用 / 审批 / 文件改动 / 错误降级 / 成本都有时间戳；
 * - 不落凭证与工具参数正文（参数只留摘要与 callId）；
 * - 汇报卡里的每个数字都必须能在 RunState 里找到来源。
 */

import type { RunDegradedSlot, SlotUsageSummary, ReasonerUsageSummary } from './contracts/slots.js';

export type RunStageName =
  | 'connecting'
  | 'upstream_first_byte'
  | 'reasoning'
  | 'content'
  | 'tool_call'
  | 'approval'
  | 'file_change'
  /** A：修饰槽生成任务书（在首个执行轮之前）。 */
  | 'refining'
  /** C：思考槽生成规划（在首个执行轮之前）。 */
  | 'planning'
  | 'done'
  | 'upstream_error'
  | 'upstream_timeout'
  | 'aborted';

export interface RunStageRecord {
  stage: RunStageName;
  at: number;
  elapsedMs: number;
  detail: string | null;
}

export interface RunToolRecord {
  callId: string;
  name: string;
  iteration: number;
  status: 'success' | 'failed' | 'timeout' | 'rejected' | 'skipped';
  startedAt: number;
  durationMs: number;
  risk: 'low' | 'medium' | 'high';
  approvalMode: 'none' | 'soft' | 'hard' | 'two_step';
  effectReversible: boolean | null;
  resultSummary: string | null;
  errorCode: string | null;
  /**
   * A-53：工具参数指纹（稳定序列化后 hash）。收敛判据用它区分「同一文件的分段续读」
   * 与「原地重复同一调用」——前者是进展，后者才是空转。旧数据可缺省。
   */
  argsDigest?: string;
}

export interface RunApprovalRecord {
  callId: string;
  name: string;
  approvalMode: 'soft' | 'hard' | 'two_step';
  decision:
    | 'allow_once'
    | 'allow_session'
    | 'reject'
    | 'expired'
    | 'aborted'
    | 'revised'
    | 'revise_failed'
    /** E：沿用了同一 run 内上一次可逆写入的授权（未弹卡）。 */
    | 'deduped';
  at: number;
  /** E：沿用哪一次授权（审批 id / 步骤号），撤销时可追溯。 */
  reusedGrantId?: string | null;
  reusedStep?: number | null;
}

/** A：自适应 token 预算的一次扩展记录。 */
export interface RunBudgetAdjustmentRecord {
  kind: 'tokens';
  from: number;
  to: number;
  atStep: number;
  at: number;
}

/** A：触顶的是哪一道预算、上限、已用、在第几步触发。 */
export interface RunBudgetRecord {
  kind: 'iterations' | 'tool_calls' | 'tokens' | 'wall_clock';
  limit: number;
  used: number;
  atStep: number;
  triggeredAt: number;
}

/** A：收尾时的截止点 —— 已做什么、没做什么。 */
export interface RunCutoffRecord {
  lastStage: RunStageName | null;
  completedToolCalls: number;
  completedFileChanges: number;
  unfinished: string[];
}

export interface RunFileChangeRecord {
  path: string;
  step: number | null;
  checkpointId: string | null;
  beforeSha256: string | null;
  afterSha256: string | null;
  added: number;
  removed: number;
}

export interface RunErrorRecord {
  code: string;
  kind: 'error' | 'degraded' | 'retry' | 'timeout';
  message: string;
  at: number;
}

export interface RunCostRecord {
  promptTokens: number;
  completionTokens: number;
  reviewPromptTokens: number;
  reviewCompletionTokens: number;
  durationMs: number;
  /**
   * 修饰槽（Refine）用量。与执行模型用量分开记账：槽位调用不参与执行 token 预算，
   * 否则「多一个模型」会悄悄挤占任务本身的预算。缺省全 0 表示未启用。
   */
  refinePromptTokens: number;
  refineCompletionTokens: number;
  refineCalls: number;
  refineDurationMs: number;
  /** 思考槽（Reasoner）用量，同样与执行用量分开记账。 */
  reasonerPromptTokens: number;
  reasonerCompletionTokens: number;
  reasonerCalls: number;
  reasonerDurationMs: number;
  /** 本 run 的思考槽是否发生过降级（含熔断短路；无调用也可能为 true）。 */
  reasonerDegraded: boolean;
}

/** 槽位降级事实（run 级，可多槽位并存）；形状单一来源 = 跨端契约 RunDegradedSlot。 */
export type RunDegradedSlotRecord = RunDegradedSlot;

/** 片4：本 run 的跨会话召回注入事实（发生过召回才出现）。 */
export interface RunRecallRecord {
  /** 实际注入的命中条数。 */
  hits: number;
  /** 注入正文的总字符数（受 maxChars 约束）。 */
  chars: number;
  /** 实际注入的命中来源会话 id（已排除当前会话）。 */
  sessionIds: string[];
  /** 是否发生检索故障（区分「检索为空」与「检索瘫痪」）。 */
  failed: boolean;
}

/** 片6：一次思考档位降档事实（按 step 去重后落盘）。 */
export interface RunThinkingDowngradeRecord {
  /** 触发时执行到的轮次（与工具记录同口径）。 */
  atStep: number;
  /** 降档前档位。 */
  from: number;
  /** 降档后档位（单调递减，最低 0）。 */
  to: number;
  /** 触发时的 used/tokenBudget（用于复盘阈值是否合适）。 */
  ratio: number;
  /** 人类可读原因（预算比例、阈值）。 */
  reason: string;
}

/** R11：本 run 的 v4.1 手册注入事实（真注入才落；只进 trace/报告，不落 system 正文）。 */
export interface RunPlaybookRecord {
  /** 实际生效档位（summary / index / pointer / full）。 */
  mode: string;
  /** 文件 meta 版本串。 */
  version: string;
  /** 文件 sha256 前 12 位指纹。 */
  sha12: string;
  /** 注入正文（不含段首 marker）sha256 前 12 位指纹。 */
  summarySha12: string;
}

export interface RunStateData {
  runId: string;
  sessionId: string;
  provider: string;
  model: string;
  channel: string | null;
  startedAt: number;
  endedAt: number | null;
  status: 'running' | 'ok' | 'error' | 'aborted';
  finishReason: string | null;
  stages: RunStageRecord[];
  tools: RunToolRecord[];
  approvals: RunApprovalRecord[];
  fileChanges: RunFileChangeRecord[];
  errors: RunErrorRecord[];
  cost: RunCostRecord;
  /** A：非 null 表示本次因预算触顶而收尾。 */
  budget: RunBudgetRecord | null;
  /** A：运行中自适应扩展过的 token 预算（可为空）。 */
  budgetAdjustments: RunBudgetAdjustmentRecord[];
  /** A：收尾截止点；正常完成时也为完整记录（unfinished 为空）。 */
  cutoff: RunCutoffRecord | null;
  /** A：本 run 发生过的槽位降级（旧数据可缺省）。 */
  degradedSlots?: RunDegradedSlotRecord[];
  /** 片4：本 run 的召回注入结果（关闭时为缺省，保证零回归）。 */
  recall?: RunRecallRecord;
  /** 片6：本 run 发生过的思考降档（按 step 去重；关闭时为缺省）。 */
  downgrades?: RunThinkingDowngradeRecord[];
  /** R11：本 run 的手册注入事实（关闭/缺失时为缺省，保证零回归）。 */
  playbookInjected?: RunPlaybookRecord;
  /** T-12：受阻停止（stalled）的结构化原因，收尾分类据此判错误码（不再嗅探文案）。 */
  stallCause?: StallCause;
}

export type StallCause = 'no_progress' | 'tool_failures';

export type RunOutcome = 'completed' | 'budget_exhausted' | 'aborted' | 'error' | 'converged' | 'max_iterations' | 'stalled';

export interface FailureRecovery { kind: 'resume_text'; label: string; prompt: string; }
export interface FailureTrio { code: string; reason: string; nextStep: string; recovery: FailureRecovery; }

export interface RunReport {
  runId: string;
  sessionId: string;
  /** 与「任务完成」分离的终态码；前端据此使用不同文案（A-3）。 */
  outcome: RunOutcome;
  /** 机器可读状态码：RUN_COMPLETED / RUN_BUDGET_TOOL_CALLS / … */
  statusCode: string;
  /** A：收尾时命中的预算（无则 null）；与 RunState 同源。 */
  budget?: RunBudgetRecord | null;
  /** 收尾原因（预算耗尽时写明哪道、第几步、已做什么、没做什么）。 */
  reason: string | null;
  /** 未完成项（正常完成时为空数组）。 */
  notDone: string[];
  hasMaterialChange: boolean;
  /** 为什么出卡（文件改动 / 不可逆操作 / 审批 / 错误·降级 / 上下文已满 / 异常终止 / 收敛判定 / 成本超阈值）。 */
  triggers: string[];
  finishReason: string | null;
  fileChangeCount: number;
  irreversibleCount: number;
  approvalCount: number;
  errorCount: number;
  toolCallCount: number;
  promptTokens: number;
  completionTokens: number;
  durationMs: number;
  /** 由 RunState 数字模板化生成的结论。 */
  summary: string;
  /** A：自适应 token 预算扩展历史（旧报告可能缺省）。 */
  budgetAdjustments?: RunBudgetAdjustmentRecord[];
  /**
   * 分槽成本（R-2：**仅在启用任一槽位时输出**）。
   * 缺省单模型路径不写该字段，保证 run_report 与改动前逐字节可比。
   */
  slotCost?: {
    refine?: SlotUsageSummary;
    reasoner?: ReasonerUsageSummary;
    execute: { promptTokens: number; completionTokens: number };
  };
  /** 本 run 的槽位降级证据（有降级才输出）。 */
  degradedSlots?: RunDegradedSlotRecord[];
  /** 片4：召回注入证据（仅召回开启且实际处理过才输出）。 */
  recall?: RunRecallRecord;
  /** 片6：思考降档证据（仅发生降档才输出；键序固定在 recall 之后）。 */
  downgrades?: RunThinkingDowngradeRecord[];
  /** 仅失败/未完成终态输出，干净 stop 完成态不输出以保持报告逐字节兼容 */
  failure?: FailureTrio;
}
