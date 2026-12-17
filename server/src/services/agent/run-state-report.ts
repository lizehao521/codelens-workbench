/**
 * RunState 汇报卡的纯构建逻辑（从 run-state.service.ts 抽出）。
 *
 * 为什么单独成文件：`buildReport` 及其终态判定 / 预算原因 / 文案拼装全都是
 * (state) → report 的纯函数，不碰 DB、不依赖类实例。抽出来既能通过文件行数
 * 棘轮（只许缩不许涨），也让「报告形状」这一最易变的对外契约独立、可单测。
 */

import type { RunBudgetRecord, RunOutcome, RunReport, RunStateData } from '../../types/run-state.js';

const BUDGET_LABEL: Record<RunBudgetRecord['kind'], string> = {
  iterations: '迭代轮数预算',
  tool_calls: '工具调用预算',
  tokens: 'token 预算',
  wall_clock: '墙钟预算',
};

const BUDGET_STATUS_CODE: Record<RunBudgetRecord['kind'], string> = {
  iterations: 'RUN_BUDGET_ITERATIONS',
  tool_calls: 'RUN_BUDGET_TOOL_CALLS',
  tokens: 'RUN_BUDGET_TOKENS',
  wall_clock: 'RUN_BUDGET_WALL_CLOCK',
};

/** A：终态码与完成态严格分离（预算耗尽不得冒充完成）。 */
function resolveOutcome(state: RunStateData): { outcome: RunOutcome; statusCode: string } {
  if (state.budget) {
    return { outcome: 'budget_exhausted', statusCode: BUDGET_STATUS_CODE[state.budget.kind] };
  }
  if (state.finishReason === 'max_iterations') return { outcome: 'max_iterations', statusCode: 'RUN_MAX_ITERATIONS' };
  if (state.finishReason === 'converged') return { outcome: 'converged', statusCode: 'RUN_CONVERGED' };
  if (state.finishReason === 'aborted') return { outcome: 'aborted', statusCode: 'RUN_ABORTED' };
  if (state.status === 'error') return { outcome: 'error', statusCode: 'RUN_ERROR' };
  return { outcome: 'completed', statusCode: 'RUN_COMPLETED' };
}

/** A：预算耗尽时的一句话原因（哪道预算、第几步、已做什么、没做什么）。 */
function budgetReason(state: RunStateData, budget: RunBudgetRecord): string {
  const done: string[] = [];
  if (state.tools.length > 0) done.push(`已完成 ${state.tools.length} 次工具调用`);
  if (state.fileChanges.length > 0) {
    done.push(`改动 ${new Set(state.fileChanges.map((f) => f.path)).size} 个文件`);
  }
  if (done.length === 0) done.push('未产生工具调用与文件改动');
  const unit = budget.kind === 'wall_clock' ? 'ms' : budget.kind === 'tokens' ? 'token' : '次';
  const todo = state.cutoff?.unfinished.length ? state.cutoff.unfinished.join('、') : '后续步骤未执行';
  return `${BUDGET_LABEL[budget.kind]}在第 ${budget.atStep} 步触发（${budget.used}/${budget.limit} ${unit}）；已做：${done.join('、')}；未做：${todo}`;
}

export interface BuildRunReportOptions {
  /** true = 每轮都出汇报卡；false = 仅有实质变化时出。 */
  everyRun: boolean;
  /** 收尾原因的可读细节（如 context_full 的压缩自检失败项）；仅用于报告 reason 兜底。 */
  detail?: string | null;
}

export function buildRunReport(state: RunStateData, opts: BuildRunReportOptions): RunReport {
  const { everyRun, detail } = opts;
  const triggers: string[] = [];
  const irreversibleCount = state.tools.filter((t) => t.effectReversible === false).length;
  const totalTokens = state.cost.promptTokens + state.cost.completionTokens + state.cost.reviewPromptTokens + state.cost.reviewCompletionTokens;

  if (state.fileChanges.length > 0) triggers.push('文件改动');
  if (irreversibleCount > 0) triggers.push('不可逆操作');
  if (state.approvals.length > 0) triggers.push('审批');
  if (state.errors.length > 0) triggers.push('错误/降级');
  if (state.status === 'error' || state.status === 'aborted') {
    // context_full 的 reason 已经写明「上下文已满…安全回退」，再挂通用「异常终止」
    // 会在同一张卡上出现互相冲突的措辞。换成同义但准确的标签，且保持 triggers
    // 非空 —— 否则 hasMaterialChange 变 false，汇报卡反而整个不显示。
    triggers.push(state.finishReason === 'context_full' ? '上下文已满' : '异常终止');
  }
  if (state.finishReason === 'converged') triggers.push('收敛判定');

  const hasMaterialChange = everyRun || triggers.length > 0;
  const { outcome, statusCode } = resolveOutcome(state);
  const reason = state.budget
    ? budgetReason(state, state.budget)
    : state.finishReason === 'converged'
      ? '连续多轮无新增文件改动 / 证据 / 工具结果变化，我判断已到头'
      : state.finishReason === 'context_full'
        ? detail?.trim() ||
          '上下文已满：压缩自检未通过，任务已安全回退（未把超窗对话继续发给模型）。建议：新建会话，或把任务拆小后重试'
        : state.finishReason === 'max_iterations'
          ? detail?.trim() || '达到最大轮次上限，后续步骤未执行'
          : null;
  const notDone = state.cutoff?.unfinished ?? [];
  // R-2：只有真正产生过槽位调用（或思考槽降级）才输出 slotCost。缺省单模型路径保持原报告形状，
  // 这样「零回归」可用报告逐字节比对来证明，而不是靠人眼确认。
  const hasRefine = state.cost.refineCalls > 0;
  const hasReasoner = state.cost.reasonerCalls > 0 || state.cost.reasonerDegraded;
  const slotCost = hasRefine || hasReasoner
    ? {
        ...(hasRefine
          ? {
              refine: {
                promptTokens: state.cost.refinePromptTokens,
                completionTokens: state.cost.refineCompletionTokens,
                calls: state.cost.refineCalls,
                durationMs: state.cost.refineDurationMs,
              },
            }
          : {}),
        ...(hasReasoner
          ? {
              reasoner: {
                promptTokens: state.cost.reasonerPromptTokens,
                completionTokens: state.cost.reasonerCompletionTokens,
                calls: state.cost.reasonerCalls,
                durationMs: state.cost.reasonerDurationMs,
                degraded: state.cost.reasonerDegraded,
              },
            }
          : {}),
        execute: { promptTokens: state.cost.promptTokens, completionTokens: state.cost.completionTokens },
      }
    : undefined;
  const durationMs = state.cost.durationMs;
  const seconds = (durationMs / 1000).toFixed(1);
  const parts: string[] = [];
  if (state.fileChanges.length > 0) {
    const files = new Set(state.fileChanges.map((f) => f.path)).size;
    parts.push(`改动 ${files} 个文件（${state.fileChanges.length} 次写入）`);
  }
  if (irreversibleCount > 0) parts.push(`不可逆操作 ${irreversibleCount} 次`);
  if (state.approvals.length > 0) parts.push(`审批 ${state.approvals.length} 次`);
  if (state.errors.length > 0) parts.push(`错误/降级 ${state.errors.length} 次`);
  if (state.tools.length > 0) parts.push(`工具调用 ${state.tools.length} 次`);
  parts.push(`耗时 ${seconds}s`);
  parts.push(`token ${totalTokens}（复核 ${state.cost.reviewPromptTokens + state.cost.reviewCompletionTokens}）`);
  return {
    runId: state.runId,
    sessionId: state.sessionId,
    outcome,
    statusCode,
    reason,
    notDone,
    hasMaterialChange,
    triggers,
    finishReason: state.finishReason,
    budget: state.budget,
    fileChangeCount: new Set(state.fileChanges.map((f) => f.path)).size,
    irreversibleCount,
    approvalCount: state.approvals.length,
    errorCount: state.errors.length,
    toolCallCount: state.tools.length,
    promptTokens: state.cost.promptTokens,
    completionTokens: state.cost.completionTokens,
    durationMs,
    summary: parts.join('；'),
    budgetAdjustments: state.budgetAdjustments ?? [],
    ...(slotCost ? { slotCost } : {}),
    ...(state.degradedSlots?.length ? { degradedSlots: state.degradedSlots } : {}),
    // 片4：召回证据按「未发生即不出现」条件展开 —— 缺省关闭时此键不存在，报告逐字节不变。
    ...(state.recall ? { recall: state.recall } : {}),
    // 片6：降档证据同理；键序固定在 recall 之后（DL-09）。
    ...(state.downgrades?.length ? { downgrades: state.downgrades } : {}),
  };
}