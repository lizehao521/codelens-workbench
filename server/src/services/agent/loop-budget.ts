/**
 * Loop budget and termination (architecture 4.4, 7.5): T-1..T-5.
 * Pure state machine: the loop feeds it observations, it answers "continue or stop".
 *
 * 2026-12-03 预算语义（用户明确「预算最大、上下文压缩继续无限」）：
 * 主循环的停止条件只有 abort；迭代数 / 工具调用数 / 累计 token / 墙钟
 * 仅作为观测值与审批 deadline 使用，不再触发 budget_exhausted / max_iterations。
 * 需要恢复硬停时，先改这里并补判据，不要只改调用方。
 */

export type BudgetKind = 'iterations' | 'tool_calls' | 'tokens' | 'wall_clock';

export interface BudgetHit {
  kind: BudgetKind;
  /** 该道预算的上限。 */
  limit: number;
  /** 触发时已用量。 */
  used: number;
  /** 触发时已完成的轮次（0 = 首轮之前）。 */
  atStep: number;
}

export type Termination =
  | { kind: 'continue' }
  | {
      kind: 'stop';
      finishReason: 'stop' | 'max_iterations' | 'budget_exhausted' | 'aborted' | 'circuit_open';
      detail: string;
      budget?: BudgetHit;
    };

export interface BudgetState {
  iteration: number;       // LLM calls made so far (1-based when running)
  retriesUsed: number;     // task-level auto-retries consumed (budget 5)
  maxRetries: number;
  startedAt: number;
  totalBudgetMs: number;   // 仅用于审批等待 deadline；不触发主循环停止
  tokenBudget: number;     // 观测值 / 自适应扩展保留；当前不作为停止条件
  /** 自适应软上限（保留）；当前不作为主循环停止条件。 */
  tokenBudgetMax?: number;
  /** 每次扩展的步长（保留）；0/缺省 = 不扩展。 */
  tokenBudgetStep?: number;
  /** 任务累计工具调用次数（每轮 executeBatch 后累加，观测用）。 */
  toolCallsUsed: number;
  /** 工具调用总次数上限（观测值）；当前不作为主循环停止条件。 */
  maxToolCalls: number;
  aborted: boolean;
  /**
   * 绝对硬闸：最大迭代数（可选，>0 才生效）。独立于审批 deadline（totalBudgetMs）。
   * 缺省/undefined = 关闭，保持「预算最大、只认 abort」的历史观测语义不变。
   * 由调用方在 createBudget 时显式设置，用于兜住「微小变化绕过收敛检测」的失控 run。
   */
  maxIterations?: number;
  /**
   * 绝对硬闸：从 startedAt 起算的墙钟上限 ms（可选，>0 才生效）。独立于审批 deadline。
   * 必须跨整轮 run 保持 startedAt 不变，否则压缩/续跑重置起点会让硬闸失效。
   */
  hardWallClockMs?: number;
}

export const DEFAULT_MAX_RETRIES = 5;
/** 审批等待 deadline 的默认值（run-services.ts）；不触发主循环停止。 */
export const TASK_BUDGET_MS = 180_000;
/** token 预算的默认系数（观测/自适应扩展用）；不触发主循环停止。 */
export const TOKEN_BUDGET_CONTEXT_FACTOR = 2;
/** 工具调用观测上限默认值；不触发主循环停止。 */
export const DEFAULT_MAX_TOOL_CALLS = 40;
/** contextWindow 未知时的占位值；不参与主循环停止判定。 */
export const UNLIMITED_TOKEN_BUDGET = Number.MAX_SAFE_INTEGER;
/**
 * 硬闸的推荐默认值（仅建议值，不会自动启用）。调用方按产品策略取用：
 * 失控 run 会永久占槽并持续烧 token，必须有与「微小变化」无关的绝对上限兜底。
 */
export const DEFAULT_HARD_MAX_ITERATIONS = 200;
export const DEFAULT_HARD_WALL_CLOCK_MS = 30 * 60 * 1000;

export function deriveTokenBudget(contextWindow: number, factor = TOKEN_BUDGET_CONTEXT_FACTOR): number {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return UNLIMITED_TOKEN_BUDGET;
  return Math.max(1, Math.floor(contextWindow * factor));
}

export function createBudget(overrides: Partial<BudgetState> = {}): BudgetState {
  return {
    iteration: 0,
    retriesUsed: 0,
    maxRetries: DEFAULT_MAX_RETRIES,
    startedAt: Date.now(),
    totalBudgetMs: TASK_BUDGET_MS,
    tokenBudget: UNLIMITED_TOKEN_BUDGET,
    tokenBudgetMax: UNLIMITED_TOKEN_BUDGET,
    tokenBudgetStep: 0,
    toolCallsUsed: 0,
    maxToolCalls: DEFAULT_MAX_TOOL_CALLS,
    aborted: false,
    ...overrides,
  };
}

export function canRetry(state: BudgetState): boolean {
  return state.retriesUsed < state.maxRetries;
}

/**
 * token 预算自适应 helper（保留）；当前主循环未调用，不触发停止。
 * 有明确上限 + 有步长 + 未到硬顶时扩展；返回 null 表示不扩展。
 */
export function extendTokenBudget(
  state: BudgetState,
  usedTokens: number,
): { from: number; to: number } | null {
  const max = state.tokenBudgetMax ?? state.tokenBudget;
  const step = state.tokenBudgetStep ?? 0;
  if (state.tokenBudget === UNLIMITED_TOKEN_BUDGET || usedTokens < state.tokenBudget) return null;
  if (step <= 0 || max <= state.tokenBudget) return null;
  const to = Math.min(max, state.tokenBudget + step);
  if (to <= state.tokenBudget) return null;
  const from = state.tokenBudget;
  state.tokenBudget = to;
  return { from, to };
}

export function consumeRetry(state: BudgetState): void {
  state.retriesUsed += 1;
}

/**
 * 主循环终止判定。
 *
 * 历史语义（2026-12-03「预算最大」）：只响应 abort；iteration/token/墙钟仅观测。
 * 本轮只**增加**两道绝对硬闸能力，不改变上述观测语义：
 *  - 未设置 maxIterations / hardWallClockMs（或设为非正数）→ 行为与改造前逐字相同；
 *  - 显式设置后，硬闸先于「continue」判定，返回带 BudgetHit 的 stop，
 *    调用方既有的 `term.budget` 记账与 finish 接线可直接消费，无需改循环结构。
 *
 * 为什么必须独立于审批 deadline：totalBudgetMs 只约束「等审批」的时长，
 * 模型用「每次只改一个字符」等方式持续通过收敛检测时，审批 deadline 永不触达，
 * 于是 run 永久占槽烧 token。硬闸用绝对迭代数/绝对墙钟兜底，与变化幅度无关。
 */
export function checkTermination(
  state: BudgetState,
  usedTokens = 0,
  usedToolCalls = state.toolCallsUsed,
  now = Date.now(),
): Termination {
  if (state.aborted) return { kind: 'stop', finishReason: 'aborted', detail: '用户中止了任务' };

  const maxIterations = state.maxIterations;
  if (Number.isFinite(maxIterations) && (maxIterations as number) > 0 && state.iteration >= (maxIterations as number)) {
    return {
      kind: 'stop',
      finishReason: 'max_iterations',
      detail: `达到绝对迭代硬上限 ${maxIterations}（已完成 ${state.iteration} 轮）`,
      budget: { kind: 'iterations', limit: maxIterations as number, used: state.iteration, atStep: state.iteration },
    };
  }

  const hardWallClockMs = state.hardWallClockMs;
  if (Number.isFinite(hardWallClockMs) && (hardWallClockMs as number) > 0) {
    const elapsed = now - state.startedAt;
    if (elapsed >= (hardWallClockMs as number)) {
      return {
        kind: 'stop',
        finishReason: 'budget_exhausted',
        detail: `达到绝对墙钟硬上限 ${Math.round((hardWallClockMs as number) / 1000)}s`,
        budget: { kind: 'wall_clock', limit: hardWallClockMs as number, used: elapsed, atStep: state.iteration },
      };
    }
  }

  // usedTokens / usedToolCalls 仅为兼容保留，不参与判定（与历史语义一致）。
  return { kind: 'continue' };
}

export function circuitOpenTermination(toolName: string): Termination {
  return { kind: 'stop', finishReason: 'circuit_open', detail: `工具 ${toolName} 已熔断` };
}
