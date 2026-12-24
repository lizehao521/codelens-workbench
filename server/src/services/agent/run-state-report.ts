/**
 * RunState 汇报卡的纯构建逻辑（从 run-state.service.ts 抽出）。
 *
 * 为什么单独成文件：`buildReport` 及其终态判定 / 预算原因 / 文案拼装全都是
 * (state) → report 的纯函数，不碰 DB、不依赖类实例。抽出来既能通过文件行数
 * 棘轮（只许缩不许涨），也让「报告形状」这一最易变的对外契约独立、可单测。
 */

import type { RunBudgetRecord, RunOutcome, RunReport, RunStateData } from '../../types/run-state.js';
import { sanitizeCost } from './run-cost-caliber.js';
import { sanitizeBudgetRecord } from './run-budget-caliber.js';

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
function resolveOutcome(state: RunStateData, budget: RunBudgetRecord | null): { outcome: RunOutcome; statusCode: string } {
  if (budget) {
    return { outcome: 'budget_exhausted', statusCode: BUDGET_STATUS_CODE[budget.kind] };
  }
  if (state.finishReason === 'max_iterations') return { outcome: 'max_iterations', statusCode: 'RUN_MAX_ITERATIONS' };
  if (state.finishReason === 'converged') return { outcome: 'converged', statusCode: 'RUN_CONVERGED' };
  if (state.finishReason === 'aborted') return { outcome: 'aborted', statusCode: 'RUN_ABORTED' };
  if (state.status === 'error') return { outcome: 'error', statusCode: 'RUN_ERROR' };
  return { outcome: 'completed', statusCode: 'RUN_COMPLETED' };
}

/** R54-C2：cutoff.unfinished 口径 = 字符串数组（legacy / 篡改 state_json 的非数组 / 非字符串项丢弃；不得让 .join 炸掉收尾）。 */
function cutoffUnfinished(state: RunStateData): string[] {
  const raw = state.cutoff?.unfinished;
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string');
}

/** A：预算耗尽时的一句话原因（哪道预算、第几步、已做什么、没做什么）。 */
function budgetReason(state: RunStateData, budget: RunBudgetRecord, notDone: string[]): string {
  const done: string[] = [];
  if (state.tools.length > 0) done.push(`已完成 ${state.tools.length} 次工具调用`);
  if (state.fileChanges.length > 0) {
    done.push(`改动 ${new Set(state.fileChanges.map((f) => f.path)).size} 个文件`);
  }
  if (done.length === 0) done.push('未产生工具调用与文件改动');
  const unit = budget.kind === 'wall_clock' ? 'ms' : budget.kind === 'tokens' ? 'token' : '次';
  const todo = notDone.length > 0 ? notDone.join('、') : '后续步骤未执行';
  return `${BUDGET_LABEL[budget.kind]}在第 ${budget.atStep} 步触发（${budget.used}/${budget.limit} ${unit}）；已做：${done.join('、')}；未做：${todo}`;
}

export interface BuildRunReportOptions {
  /** true = 每轮都出汇报卡；false = 仅有实质变化时出。 */
  everyRun: boolean;
  /** 收尾原因的可读细节（如 context_full 的压缩自检失败项）；仅用于报告 reason 兜底。 */
  detail?: string | null;
  /**
   * R50-C3：成本触发阈值（**只算 prompt+completion**）。用量 ≥ 阈值即算「有实质变化」→ 出卡。
   * 缺省 / 非有限 / ≤0 = 关闭（回到只看 triggers 的既有行为）。
   */
  costTokenThreshold?: number;
}

/** R50-C3：成本触发判定 —— 阈值缺省 / 非有限 / ≤0 一律关闭（fail-closed 不误出卡）。 */
function costThresholdHit(billedTokens: number, threshold: number | undefined): boolean {
  return typeof threshold === 'number' && Number.isFinite(threshold) && threshold > 0 && billedTokens >= threshold;
}

export function buildRunReport(state: RunStateData, opts: BuildRunReportOptions): RunReport {
  const { everyRun, detail } = opts;
  const triggers: string[] = [];
  const irreversibleCount = state.tools.filter((t) => t.effectReversible === false).length;
  // R50-C1：投影口径 = 有限非负（写侧漏网 / legacy 脏 state_json 不得把汇报卡打成「token NaN」）。
  const cost = sanitizeCost(state.cost);
  const totalTokens = cost.promptTokens + cost.completionTokens + cost.reviewPromptTokens + cost.reviewCompletionTokens;

  if (state.fileChanges.length > 0) triggers.push('文件改动');
  if (irreversibleCount > 0) triggers.push('不可逆操作');
  if (state.approvals.length > 0) triggers.push('审批');
  if (state.errors.length > 0) triggers.push('错误/降级');
  // R50-C3：成本超阈值（契约见 types/run-state.ts「triggers」与 agent-finish「默认只在有实质变化…」）。
  if (costThresholdHit(cost.promptTokens + cost.completionTokens, opts.costTokenThreshold)) triggers.push('成本超阈值');
  if (state.status === 'error' || state.status === 'aborted') {
    // context_full 的 reason 已经写明「上下文已满…安全回退」，再挂通用「异常终止」
    // 会在同一张卡上出现互相冲突的措辞。换成同义但准确的标签，且保持 triggers
    // 非空 —— 否则 hasMaterialChange 变 false，汇报卡反而整个不显示。
    triggers.push(state.finishReason === 'context_full' ? '上下文已满' : '异常终止');
  }
  if (state.finishReason === 'converged') triggers.push('收敛判定');

  const hasMaterialChange = everyRun || triggers.length > 0;
  // R53-C2：预算记录数值口径 = 有限非负 + kind 白名单（legacy/篡改 state_json 的 null/NaN 不得
  // 把原因打成「null/40000」或让 statusCode 缺字；未知 kind 不冒充预算触顶 → 回落 finishReason）。
  const budget = sanitizeBudgetRecord(state.budget);
  const { outcome, statusCode } = resolveOutcome(state, budget);
  const notDone = cutoffUnfinished(state);
  const reason = budget
    ? budgetReason(state, budget, notDone)
    : state.finishReason === 'converged'
      ? '连续多轮无新增文件改动 / 证据 / 工具结果变化，我判断已到头'
      : state.finishReason === 'context_full'
        ? detail?.trim() ||
          '上下文已满：压缩自检未通过，任务已安全回退（未把超窗对话继续发给模型）。建议：新建会话，或把任务拆小后重试'
        : state.finishReason === 'max_iterations'
          ? detail?.trim() || '达到最大轮次上限，后续步骤未执行'
          : null;
  // R-2：只有真正产生过槽位调用（或思考槽降级）才输出 slotCost。缺省单模型路径保持原报告形状，
  // 这样「零回归」可用报告逐字节比对来证明，而不是靠人眼确认。
  const hasRefine = cost.refineCalls > 0;
  const hasReasoner = cost.reasonerCalls > 0 || cost.reasonerDegraded;
  const slotCost = hasRefine || hasReasoner
    ? {
        ...(hasRefine
          ? {
              refine: {
                promptTokens: cost.refinePromptTokens,
                completionTokens: cost.refineCompletionTokens,
                calls: cost.refineCalls,
                durationMs: cost.refineDurationMs,
              },
            }
          : {}),
        ...(hasReasoner
          ? {
              reasoner: {
                promptTokens: cost.reasonerPromptTokens,
                completionTokens: cost.reasonerCompletionTokens,
                calls: cost.reasonerCalls,
                durationMs: cost.reasonerDurationMs,
                degraded: cost.reasonerDegraded,
              },
            }
          : {}),
        execute: { promptTokens: cost.promptTokens, completionTokens: cost.completionTokens },
      }
    : undefined;
  const durationMs = cost.durationMs;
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
  parts.push(`token ${totalTokens}（复核 ${cost.reviewPromptTokens + cost.reviewCompletionTokens}）`);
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
    budget,
    fileChangeCount: new Set(state.fileChanges.map((f) => f.path)).size,
    irreversibleCount,
    approvalCount: state.approvals.length,
    errorCount: state.errors.length,
    toolCallCount: state.tools.length,
    promptTokens: cost.promptTokens,
    completionTokens: cost.completionTokens,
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