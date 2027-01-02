// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { ReasonerUsageSummary, RunDegradedSlot, SlotUsageSummary } from '@contracts/slots';

export type RunOutcome = 'completed' | 'budget_exhausted' | 'aborted' | 'error' | 'converged' | 'max_iterations' | 'stalled';
export type { FailureRecovery, FailureTrio } from './failure-trio';
export interface RunReport {
  runId: string;
  sessionId: string;
  /** A/B：与「任务完成」分离的终态；前端文案必须按它分叉。 */
  outcome: RunOutcome;
  /** 机器可读状态码：RUN_COMPLETED / RUN_BUDGET_TOOL_CALLS / RUN_CONVERGED … */
  statusCode: string;
  /** 收尾原因（预算耗尽时写明哪道、第几步、已做什么、没做什么）。 */
  reason: string | null;
  notDone: string[];
  status: 'ok' | 'aborted' | 'error' | 'warning';
  finishReason: string | null;
  durationMs: number;
  iteration: number;
  toolCallCount: number;
  fileChangeCount: number;
  irreversibleCount: number;
  approvalCount: number;
  errorCount: number;
  promptTokens: number;
  completionTokens: number;
  reviewPromptTokens: number;
  reviewCompletionTokens: number;
  hasMaterialChange: boolean;
  triggers: string[];
  summary: string;
  budgetAdjustments?: Array<{ kind: 'tokens'; from: number; to: number; atStep: number; at: number }>;
  budget?: {
    kind: 'iterations' | 'tool_calls' | 'tokens' | 'wall_clock';
    limit: number;
    used: number;
    atStep: number;
    triggeredAt: number;
  } | null;
  at: number;
  /** 分槽用量（R-2：仅实际调用过槽位时才出现；示意估算，非账单） */
  slotCost?: {
    refine?: SlotUsageSummary;
    reasoner?: ReasonerUsageSummary;
    /** 执行主模型用量（与顶层 prompt/completion 同源，槽位分列用）。 */
    execute?: { promptTokens: number; completionTokens: number };
  };
  /** 本 run 发生过的槽位降级（旧数据/未启用时缺省） */
  degradedSlots?: RunDegradedSlot[];
  failure?: import('./failure-trio').FailureTrio; // T-12：仅失败终态输出，干净 stop 保持兼容
}
