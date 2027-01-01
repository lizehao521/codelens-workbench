/**
 * Agent loop · executeToolRound 单轮工具执行体（R148-T3-C3 自 agent-loop.service.ts L823–L1041 抽出）。
 * 零行为变化搬迁：原方法体按阶段拆为同模块小函数（每个 ≤60 行），执行顺序/分支/副作用逐条保留；
 * this.deps / this.finish / this.recordSpan 改为显式 host 参数（不反向 import 主服务运行时）。
 */
import type { SessionRow } from '../memory/session.repository.js';
import type { ReviewFacts } from '../../types/tool.js';
import type { Usage } from '../../types/index.js';
import type { AgentFinishReason } from '../../types/agent-events.js';
import type { StallCause } from '../../types/run-state.js';
import type { TraceSpanKind } from '../observability/trace.service.js';
import type { SseWriter } from './sse-writer.js';
import type { TurnIR } from './turn-ir.js';
import type { BudgetHit, BudgetState } from './loop-budget.js';
import type { Channel } from './channel-router.service.js';
import type { CallResolver, ResolvedCall } from './call-resolver.js';
import type { ExecutionOutcome, ToolExecutor } from '../tools/executor.service.js';
import type { CircuitBreaker } from './circuit-breaker.js';
import type { LoopDetector } from './loop-detector.js';
import type { ConvergenceDetector } from './convergence-detector.js';
import type { ReviewService, ReviewContext } from './review.service.js';
import type { AgentLoopDeps } from './agent-loop.service.js';
import { digestToolArgs } from './convergence-detector.js';
import { insertAssistantToolCallMessage, collectCircuitFeedback, invalidArgsToolRecord, checkConvergence } from './agent-tool-round.js';
import { selectFilesToSnapshot, selectCreatedFiles } from './agent-loop.helpers.js';
import { executeBatchGuarded } from './tool-batch-deadline.js';
import { reportCheckpointFailure } from './checkpoint-notice.js';
import { buildReviewFacts } from './review-facts.js';
import { estimateTextTokens } from './token-estimator.js';
import { config } from '../../config/env.js';

/** 宿主绑定：主服务的依赖与两个私有方法（finish / recordSpan），避免反向 import 成环。 */
export interface ToolRoundHost {
  deps: AgentLoopDeps;
  finish: (
    sse: SseWriter, session: SessionRow, finishReason: AgentFinishReason, iteration: number,
    usage: { promptTokens: number; completionTokens: number }, detail?: string, messageId?: string,
    tokenBudget?: number, firstTokenMs?: number | null, budgetHit?: BudgetHit, runStartedAt?: number,
    emitTerminal?: boolean, stallCause?: StallCause,
  ) => void;
  recordSpan: (
    traceId: string | null | undefined,
    span: { kind: TraceSpanKind; name: string; status?: 'ok' | 'error'; detail?: string; durationMs?: number },
  ) => void;
}

/** executeToolRound 的入参（与原私有方法 p 逐字段同型）。 */
export interface ToolRoundParams {
  sse: SseWriter; session: SessionRow; turn: TurnIR; budget: BudgetState; runId: string; channel: Channel; turnSignal: AbortSignal;
  resolver: CallResolver; executor: ToolExecutor; breaker: CircuitBreaker; detector: LoopDetector; convergence: ConvergenceDetector;
  reportedCircuit: Set<string>; review: ReviewService | undefined; reviewCtx: ReviewContext; traceId: string | null;
  usage: Usage; firstTokenMs: () => number | null;
}

type RoundItem = ResolvedCall['items'][number];
type RoundEffect = NonNullable<RoundItem['verdict']['effect']>;
type RoundFiles = Array<{ path: string; added: number; removed: number; preview: string }>;

interface SnapshotParams {
  session: SessionRow; budget: BudgetState; runId: string; resolved: ResolvedCall; filesToSnapshot: string[];
}

/** 写前快照（原内联块）：失败只告警并记入 RunState，不阻断本轮。 */
async function captureBeforeRound(host: ToolRoundHost, p: SnapshotParams): Promise<void> {
  const { session, budget, runId, resolved, filesToSnapshot } = p;
  if (filesToSnapshot.length === 0 || !host.deps.checkpoint?.enabled) return; // disabled 时不 capture，免得噪声 warn
  try {
    await host.deps.checkpoint?.capture(session.id, {
      files: filesToSnapshot, runId, step: budget.iteration,
      toolCallIds: resolved.items.map((item) => item.toolCall.call_id),
    });
  } catch (err) {
    console.warn('[checkpoint] 快照捕获失败，继续执行本轮工具:', err instanceof Error ? err.message : err);
    reportCheckpointFailure(host.deps.runState, runId, 'before', err); // B′：失败不得静默（进 errors/degraded）
  }
}

/** 写后回填证据链（原内联块）：只对「本轮有写前快照」的工具做，失败不阻断主流程。 */
async function captureAfterRound(
  host: ToolRoundHost, p: SnapshotParams & { createdFiles: string[] },
): Promise<{ afterCheckpointId: string | null; afterFiles: RoundFiles }> {
  const { session, budget, runId, resolved, filesToSnapshot, createdFiles } = p;
  let afterFiles: RoundFiles = [];
  let afterCheckpointId: string | null = null;
  if (filesToSnapshot.length > 0 && host.deps.checkpoint?.enabled) {
    try {
      const after = await host.deps.checkpoint.captureAfter(runId, budget.iteration, {
        files: filesToSnapshot, createdFiles, sessionId: session.id,
        toolCallIds: resolved.items.map((item) => item.toolCall.call_id),
      });
      if (after) {
        afterCheckpointId = after.checkpointId;
        afterFiles = after.files.map((f) => ({
          path: f.path, added: f.added, removed: f.removed, preview: f.diff.slice(0, 600),
        }));
        for (const f of after.files) {
          host.deps.runState?.fileChange(runId, {
            path: f.path, step: budget.iteration, checkpointId: after.checkpointId,
            beforeSha256: f.beforeSha256, afterSha256: f.afterSha256, added: f.added, removed: f.removed,
          });
        }
      }
    } catch (err) {
      console.warn('[checkpoint] 执行后回填失败:', err instanceof Error ? err.message : err);
      reportCheckpointFailure(host.deps.runState, runId, 'after', err); // B′：同上
    }
  }
  return { afterCheckpointId, afterFiles };
}

/** 单轮循环内的共享上下文（原 loop 外声明的变量与参数）。 */
interface ItemContext {
  sse: SseWriter; budget: BudgetState; runId: string; traceId: string | null; review: ReviewService | undefined;
  reviewCtx: ReviewContext; turnSignal: AbortSignal; breaker: CircuitBreaker; detector: LoopDetector;
  afterFiles: RoundFiles; afterCheckpointId: string | null; observations: Array<{ callId: string; content: string }>;
}

/** 记录一次工具调用的熔断器反馈、span 与 RunState 结构化记录；返回 verdict.effect。 */
function recordToolOutcome(host: ToolRoundHost, ctx: ItemContext, item: RoundItem, outcome: ExecutionOutcome): RoundEffect | null {
  if (outcome.status === 'success') ctx.breaker.recordSuccess(item.toolCall.tool_name);
  else if (outcome.status === 'failed' || outcome.status === 'timeout') ctx.breaker.recordFailure(item.toolCall.tool_name);
  // 工具动作 span：只记工具名/成败/call_id，不记参数与返回体（长期留存，可能含密钥）。
  host.recordSpan(ctx.traceId, {
    kind: 'act', name: item.toolCall.tool_name, status: outcome.status === 'success' ? 'ok' : 'error',
    detail: `call=${item.toolCall.call_id}`,
  });
  // RunState：每次工具调用的结构化记录（不含参数正文）。
  const effect = item.verdict.effect ?? null;
  host.deps.runState?.tool(ctx.runId, {
    callId: item.toolCall.call_id, name: item.toolCall.tool_name, iteration: ctx.budget.iteration,
    status: outcome.status === 'pending' || outcome.status === 'running' ? 'failed' : outcome.status,
    startedAt: Date.now(), durationMs: 0, risk: item.verdict.risk, approvalMode: item.verdict.approvalMode,
    effectReversible: effect ? effect.reversible : null,
    resultSummary: outcome.summary ? outcome.summary.slice(0, 200) : null,
    errorCode: outcome.errorKind ?? null, argsDigest: digestToolArgs(item.args),
  });
  return effect;
}

/** 可逆操作：默认放行，执行后出「结果审」卡（diff + 撤销 + 复核回填）。 */
function emitReversibleReview(
  host: ToolRoundHost, ctx: ItemContext, item: RoundItem, outcome: ExecutionOutcome, effect: RoundEffect | null,
): void {
  if (!(effect?.reversible && outcome.status === 'success')) return;
  const itemDiffs = ctx.afterFiles.filter((f) => effect.items.some((it) => it.path === f.path));
  ctx.sse.emit('result_review', {
    callId: item.toolCall.call_id, name: item.toolCall.tool_name, status: outcome.status, effect,
    runId: ctx.runId, step: ctx.budget.iteration, checkpointId: ctx.afterCheckpointId,
    undoAvailable: Boolean(ctx.afterCheckpointId), diff: itemDiffs, review: null, reviewPending: Boolean(ctx.review),
  });
  // 复核并行回填：不阻塞主流程；结论到达后单独发 review_result。
  if (!ctx.review) return;
  const facts: ReviewFacts = buildReviewFacts(item, effect, outcome.summary, ctx.budget.iteration, itemDiffs);
  void ctx.review.review(facts, ctx.reviewCtx, 'async', ctx.turnSignal)
    .then((result) => {
      host.deps.runState?.addReviewCost(ctx.runId, result.usage.promptTokens, result.usage.completionTokens);
      ctx.sse.emit('review_result', { callId: item.toolCall.call_id, result });
    })
    .catch((err) => {
      /* 复核是旁路能力：失败不连累主流程，ReviewResult 内已记原因 */
      console.warn('[agent-loop] 复核失败（旁路，不连累主流程）:', String(err));
    });
}

/** 处理单条已解析的工具调用；返回 true 表示命中 loop detector 的 abort 判定。 */
function handleToolItem(host: ToolRoundHost, ctx: ItemContext, item: RoundItem, outcomes: Map<string, ExecutionOutcome>): boolean {
  const outcome = outcomes.get(item.toolCall.call_id);
  if (!outcome) {
    // P-19：executeBatch 失败即停会让后续 chunk 无回执，缺这条会触发上游 400
    ctx.observations.push({ callId: item.toolCall.call_id, content: '【系统提示】本批次前序调用失败，该调用未执行（未真正调用工具）' });
    return false;
  }
  const effect = recordToolOutcome(host, ctx, item, outcome);
  emitReversibleReview(host, ctx, item, outcome, effect);
  const verdict = ctx.detector.record(item.toolCall.tool_name, item.args);
  let content = outcome.observation;
  if (verdict.kind === 'warn') content = `【系统提示】${verdict.message}\n${content}`;
  if (verdict.kind === 'abort') {
    content = `【系统提示】${verdict.message}`;
    ctx.observations.push({ callId: outcome.callId, content });
    return true;
  }
  ctx.observations.push({ callId: outcome.callId, content });
  return false;
}

/** Every tool_call gets exactly one role:tool message (upstream 400 guard). */
function insertToolMessages(host: ToolRoundHost, session: SessionRow, observations: Array<{ callId: string; content: string }>): void {
  for (const observation of observations) {
    const row = host.deps.messages.insert({
      sessionId: session.id, role: 'tool', content: observation.content,
      toolCallId: observation.callId, tokens: estimateTextTokens(observation.content),
    });
    host.deps.sessions.bumpCounters(session.id, 1, row.tokens);
  }
}

interface TurnResolveResult {
  resolved: ResolvedCall; observations: Array<{ callId: string; content: string }>; blockedTerminated: boolean;
}

/** 首段：落 role:assistant 工具调用消息 → 解析调用 → 熔断拦截（命中即 finish circuit_open）。 */
async function resolveToolTurn(host: ToolRoundHost, p: ToolRoundParams): Promise<TurnResolveResult> {
  const assistant = insertAssistantToolCallMessage(host.deps, p.session, p.turn);
  const resolved = await p.resolver.resolve(p.turn.toolCalls, p.session.id, assistant.id, p.budget.iteration, p.channel);
  const { observations, blockedToolName, invalidArgs } = collectCircuitFeedback(resolved, p.reportedCircuit);
  invalidArgs.forEach((bad, seq) => {
    const record = invalidArgsToolRecord({ ...bad, iteration: p.budget.iteration }, seq);
    void host.deps.runState?.tool(p.runId, record).catch((err) => console.warn(`[agent-loop] 参数失败记录落库失败 runId=${p.runId}:`, err));
  });
  if (blockedToolName) {
    host.finish(
      p.sse, p.session, 'circuit_open', p.budget.iteration, p.usage, `工具 ${blockedToolName} 已熔断，任务中止`,
      undefined, p.budget.tokenBudget, p.firstTokenMs(), undefined, p.budget.startedAt,
    );
    return { resolved, observations, blockedTerminated: true };
  }
  return { resolved, observations, blockedTerminated: false };
}

interface BatchResult {
  toolOffset: number; fileOffset: number; outcomes: Map<string, ExecutionOutcome>;
  afterCheckpointId: string | null; afterFiles: RoundFiles;
}

/** 中段：写前快照 → 偏移记账 → 批量执行 → 写后回填证据链。 */
async function runToolBatch(host: ToolRoundHost, p: ToolRoundParams, resolved: ResolvedCall): Promise<BatchResult> {
  // AUDIT-003: the task-level cancellation source must reach every handler (`ctx.signal`)。
  // 工作区快照：拍「本轮将被写入的文件」，失败不阻断任务（安全网不能把主流程带崩）。
  const filesToSnapshot = selectFilesToSnapshot(resolved.items);
  const createdFiles = selectCreatedFiles(resolved.items); // 新建文件执行前不存在，执行后按清单补 create 记录
  await captureBeforeRound(host, { session: p.session, budget: p.budget, runId: p.runId, resolved, filesToSnapshot });
  host.deps.runState?.stage(p.runId, 'tool_call', `${resolved.items.length} 个调用`);
  // B：本轮开始前的 RunState 快照偏移，用于生成本轮「真实差异」签名。
  const stateBeforeTurn = host.deps.runState?.get(p.runId);
  const toolOffset = stateBeforeTurn?.tools.length ?? 0;
  const fileOffset = stateBeforeTurn?.fileChanges.length ?? 0;
  // A：工具调用次数是观测值，必须在执行前记账——批次抛错时它才算「调用过」（不伪造证据）。
  p.budget.toolCallsUsed += resolved.items.length;
  const outcomes = await executeBatchGuarded(p.executor, resolved.items, p.turnSignal, host.deps.toolCalls, p.sse, p.budget.totalBudgetMs);
  // ── 执行后回填证据链（before/after + diff）─────────────────────────
  const { afterCheckpointId, afterFiles } = await captureAfterRound(host, {
    session: p.session, budget: p.budget, runId: p.runId, resolved, filesToSnapshot, createdFiles,
  });
  return { toolOffset, fileOffset, outcomes, afterCheckpointId, afterFiles };
}

export async function executeToolRound(host: ToolRoundHost, p: ToolRoundParams): Promise<{ terminated: boolean }> {
  const { sse, session, budget, runId, turnSignal, breaker, detector, convergence, review, reviewCtx, traceId, usage, firstTokenMs } = p;
  // ── tool-call turn ─────────────────────────────────────────────────────
  const { resolved, observations, blockedTerminated } = await resolveToolTurn(host, p);
  if (blockedTerminated) return { terminated: true };
  const { toolOffset, fileOffset, outcomes, afterCheckpointId, afterFiles } = await runToolBatch(host, p, resolved);
  const ctx: ItemContext = {
    sse, budget, runId, traceId, review, reviewCtx, turnSignal, breaker, detector, afterFiles, afterCheckpointId, observations,
  };
  let loopAbort = false;
  for (const item of resolved.items) {
    if (handleToolItem(host, ctx, item, outcomes)) loopAbort = true;
  }
  insertToolMessages(host, session, observations);
  if (loopAbort) {
    host.finish(sse, session, 'aborted', budget.iteration, usage, '检测到循环调用，任务已中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
    return { terminated: true };
  }
  // FIX: M-1 — 收敛判定前检查 budget.aborted，中止任务不得误报为"收敛"
  if (budget.aborted) {
    host.finish(sse, session, 'aborted', budget.iteration, usage, '任务已被用户中止', undefined, budget.tokenBudget, firstTokenMs(), undefined, budget.startedAt);
    return { terminated: true };
  }
  // B：收敛判定 —— 只读 RunState 相邻轮差异，模型自述不参与。
  const conv = checkConvergence({
    runState: host.deps.runState, runId, convergence, toolOffset, fileOffset, rounds: config.agentConvergenceRounds,
  });
  if (conv.kind) {
    host.finish(
      sse, session, conv.kind, budget.iteration, usage, conv.message, undefined, budget.tokenBudget, firstTokenMs(), undefined,
      budget.startedAt, true, conv.kind === 'stalled' ? conv.stallCause : undefined,
    );
    return { terminated: true };
  }
  return { terminated: false };
}
