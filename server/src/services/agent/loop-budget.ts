/**
 * Loop budget and termination (architecture 4.4, 7.5): T-1..T-5.
 * Pure state machine: the loop feeds it observations, it answers "continue or stop".
 *
 * 默认沿用 2026-12-03「预算最大」语义：只响应 abort；工具调用数仅观测。
 * 主循环可通过显式配置启用迭代数 / 墙钟 / 已计费执行 token 的绝对硬闸；
 * 这些硬闸在轮间检查，不会强行截断正在运行的单次上游或工具调用。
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
  tokenBudget: number;     // 观测值；用量触及后由 extendTokenBudget 按步长上调（不作为停止条件）
  /** 自适应软上限：extendTokenBudget 的上界；当前不作为主循环停止条件。 */
  tokenBudgetMax?: number;
  /** 每次扩展的步长；0/缺省 = 不扩展。 */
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
  /** 累计已计费执行 token 硬闸（可选，>0 才生效）；只在轮间检查，不承诺中断单次上游调用。 */
  hardTokenBudget?: number;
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
 * 硬闸由 AGENT_HARD_MAX_ITERATIONS / AGENT_HARD_WALL_CLOCK_MS / AGENT_HARD_TOKEN_BUDGET
 * 显式配置（默认 0 = 关闭，不改变「默认只认 abort」的历史语义）；推荐 200 轮 / 30min
 * 作为失控 run 的绝对兜底，按产品策略取用，本模块不自动启用。
 */
/**
 * 系数 <= 0 或非有限 = 显式无上限（返回 UNLIMITED_TOKEN_BUDGET）：
 * AGENT_TOKEN_BUDGET_FACTOR=0 时首档与封顶同为 UNLIMITED，extendTokenBudget 恒不触发。
 */
export function deriveTokenBudget(contextWindow: number, factor = TOKEN_BUDGET_CONTEXT_FACTOR): number {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return UNLIMITED_TOKEN_BUDGET;
  if (!Number.isFinite(factor) || factor <= 0) return UNLIMITED_TOKEN_BUDGET;
  return Math.max(1, Math.floor(contextWindow * factor));
}

/**
 * 自适应软预算扩展（E-02）：执行用量触及当前软预算、且未到软上限时，按步长上调一档。
 *
 * 为什么只改这个数：tokenBudget 不是停止条件（历史「预算最大」语义：只有 abort 与显式
 * 硬闸会停）。它只是 meta/done 事件、预算降档比例与 judge 的 budget.efficiency 判据
 * 共用的分母；扩展只放宽这个分母，不新增任何停止语义。
 *
 * 边界：到顶（tokenBudget >= tokenBudgetMax）、max 缺省/非有限、step<=0、用量未到当前
 * 预算 → 不动并返回 false。
 */
export function extendTokenBudget(state: BudgetState, usedTokens: number): boolean {
  const max = state.tokenBudgetMax;
  if (max === undefined || !Number.isFinite(max)) return false;
  if (!Number.isFinite(state.tokenBudget) || state.tokenBudget >= max) return false;
  const step = state.tokenBudgetStep ?? 0;
  if (!Number.isFinite(step) || step <= 0) return false;
  if (!Number.isFinite(usedTokens) || usedTokens < state.tokenBudget) return false;
  const next = Math.min(max, state.tokenBudget + step);
  if (next <= state.tokenBudget) return false;
  state.tokenBudget = next;
  return true;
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

export function consumeRetry(state: BudgetState): void {
  state.retriesUsed += 1;
}

/**
 * 主循环终止判定。
 *
 * 历史语义（2026-12-03「预算最大」）：只响应 abort；iteration/token/墙钟仅观测。
 * 绝对硬闸由配置显式启用；不改变默认仅观测的历史语义：
 *  - 未设置 maxIterations / hardWallClockMs / hardTokenBudget（或设为非正数）→ 行为与改造前逐字相同；
 *  - 显式设置后，硬闸先于「continue」判定，返回带 BudgetHit 的 stop，
 *    调用方既有的 `term.budget` 记账与 finish 接线可直接消费，无需改循环结构。
 *
 * 为什么必须独立于审批 deadline：totalBudgetMs 只约束「等审批」的时长，
 * 模型用「每次只改一个字符」等方式持续通过收敛检测时，审批 deadline 永不触达，
 * 于是 run 永久占槽烧 token。硬闸用迭代数/墙钟/累计执行 token 兜底，均在两轮之间判定。
 */
export function checkTermination(
  state: BudgetState,
  usedTokens = 0,
  usedToolCalls = state.toolCallsUsed,
  now = Date.now(),
): Termination {
  if (state.aborted) return { kind: 'stop', finishReason: 'aborted', detail: '用户中止了任务' };

  // R52-C2：三道硬闸的「入参可读性」口径统一（R51-C1 只补了 token 一侧）：
  // 硬闸启用而它读的那个数非有限 → fail-closed（旧 `NaN >= limit` 恒 false → continue，
  // 等于闸门配了却静默放行）。占位写法同 R51-C1：不把 NaN / Infinity 写进 BudgetHit。
  const step = Number.isFinite(state.iteration) ? state.iteration : 0;

  const maxIterations = state.maxIterations;
  if (Number.isFinite(maxIterations) && (maxIterations as number) > 0) {
    const iterationLimit = maxIterations as number;
    if (!Number.isFinite(state.iteration)) {
      return {
        kind: 'stop',
        finishReason: 'max_iterations',
        detail: `达到绝对迭代硬上限 ${iterationLimit}（轮次不可读，按已耗尽收口）`,
        budget: { kind: 'iterations', limit: iterationLimit, used: iterationLimit, atStep: step },
      };
    }
    if (state.iteration >= iterationLimit) {
      return {
        kind: 'stop',
        finishReason: 'max_iterations',
        detail: `达到绝对迭代硬上限 ${iterationLimit}（已完成 ${state.iteration} 轮）`,
        budget: { kind: 'iterations', limit: iterationLimit, used: state.iteration, atStep: state.iteration },
      };
    }
  }

  const hardWallClockMs = state.hardWallClockMs;
  if (Number.isFinite(hardWallClockMs) && (hardWallClockMs as number) > 0) {
    const wallClockLimit = hardWallClockMs as number;
    const elapsed = now - state.startedAt;
    // R52-C2：启用墙钟硬闸而 elapsed 非有限（now / startedAt 不可读，±Infinity 也算）→ fail-closed。
    if (!Number.isFinite(elapsed)) {
      return {
        kind: 'stop',
        finishReason: 'budget_exhausted',
        detail: `达到绝对墙钟硬上限 ${Math.round(wallClockLimit / 1000)}s（时钟不可读，按已耗尽收口）`,
        budget: { kind: 'wall_clock', limit: wallClockLimit, used: wallClockLimit, atStep: step },
      };
    }
    if (elapsed >= wallClockLimit) {
      return {
        kind: 'stop',
        finishReason: 'budget_exhausted',
        detail: `达到绝对墙钟硬上限 ${Math.round(wallClockLimit / 1000)}s`,
        budget: { kind: 'wall_clock', limit: wallClockLimit, used: elapsed, atStep: step },
      };
    }
  }

  // 显式启用时，按执行模型实际累计用量在轮间截断；不把工具调用观测值冒充硬闸。
  const hardTokenBudget = state.hardTokenBudget;
  if (Number.isFinite(hardTokenBudget) && (hardTokenBudget as number) > 0) {
    const tokenLimit = hardTokenBudget as number;
    // R51-C1：启用硬闸而「用量不可读」（usedTokens 非有限）→ fail-closed。
    // 旧实现 `NaN >= limit` 恒 false → 硬闸静默放行（闸门缺参即失效）。同文件另外
    // 两道硬闸（迭代 / 墙钟）都校验了自身入参，唯独这里漏了 usedTokens 一侧。
    // `budget.used` 用 limit 占位（按已耗尽收口）：不把 NaN/Infinity 写进
    // RunState.budget，否则 report 的 budgetReason 会打出「NaN/40000」。
    if (!Number.isFinite(usedTokens)) {
      return {
        kind: 'stop', finishReason: 'budget_exhausted',
        detail: `达到执行 token 硬上限 ${tokenLimit}（用量不可读，按已耗尽收口）`,
        budget: { kind: 'tokens', limit: tokenLimit, used: tokenLimit, atStep: step },
      };
    }
    if (usedTokens >= tokenLimit) {
      return {
        kind: 'stop', finishReason: 'budget_exhausted',
        detail: `达到执行 token 硬上限 ${tokenLimit}（已用 ${usedTokens}）`,
        budget: { kind: 'tokens', limit: tokenLimit, used: usedTokens, atStep: step },
      };
    }
  }
  // usedToolCalls 仅为兼容保留，不参与判定（与历史语义一致）。
  return { kind: 'continue' };
}

export function circuitOpenTermination(toolName: string): Termination {
  return { kind: 'stop', finishReason: 'circuit_open', detail: `工具 ${toolName} 已熔断` };
}
