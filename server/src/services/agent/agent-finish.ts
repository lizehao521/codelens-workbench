/**
 * agent-finish.ts — 终局收口外提（NEW39 / 块三）。
 *
 * 这是什么：一次 run 的终局收口——RunState 落库与 stage、主动汇报卡、标题生成、
 * 经验沉淀回调、会话级状态清理、审批看护收尾、done 事件发送。
 *
 * 为何单独存在：finish 约 78 行，是 agent-loop.service.ts 逼近棘轮上限的主要块。
 * 收口逻辑只依赖注入的 deps 与少量引用型状态（reportedRuns / nonMeasureSessions /
 * measureSampleCounts），可等价外提，类内 finish 仅保留 12 参数签名并装配上下文。
 *
 * 谁调用：AgentLoopService.finish（薄壳）。顺序与去重语义逐字保留，不可调整。
 */
import type { SseWriter } from './sse-writer.js';
import type { SessionRow, SessionRepository } from '../memory/session.repository.js';
import type { ToolCallRepository } from '../memory/tool-call.repository.js';
import type { AgentFinishReason } from '../../types/agent-events.js';
import type { Usage } from '../../types/index.js';
import type { BudgetHit } from './loop-budget.js';
import type { RunStateService } from './run-state.service.js';
import type { CheckpointService } from '../tx/checkpoint.service.js';
import type { ApprovalService } from './approval.service.js';
import { scanRunForDefects, writeToBacklog, promoteAgentActionable } from '../rsi/defect-registrar.js';
import { getFatalStats } from '../../utils/fatal-stats.js';

/** 收口所需的最小依赖面（只读 deps 子集）。 */
export interface FinishDeps {
  runState?: RunStateService;
  checkpoint?: CheckpointService;
  sessions: SessionRepository;
  toolCalls: ToolCallRepository;
}

export interface FinishContext {
  sse: SseWriter;
  session: SessionRow;
  deps: FinishDeps;
  approvalService: ApprovalService;
  /** 每个 run 只发一次汇报卡。 */
  reportedRuns: Set<string>;
  nonMeasureSessions: Set<string>;
  measureSampleCounts: Map<string, number>;
  /** 沉淀回调：由 AgentLoopService 注入薄壳方法。 */
  maybeDepositLesson: (
    session: SessionRow,
    finishReason: AgentFinishReason,
    iteration: number,
    usage: Usage,
    tokenBudget: number,
    budgetHit?: BudgetHit,
    runStartedAt?: number,
  ) => void;
  detail?: string;
  /** T-12：受阻停止的结构化原因（仅 stalled 收尾传入）。 */
  stallCause?: import('../../types/run-state.js').StallCause;
  messageId?: string;
  tokenBudget?: number;
  firstTokenMs?: number | null;
  budgetHit?: BudgetHit;
  runStartedAt?: number;
  /** false = 只收口 DB/RunState（错误分支已单独发 error 帧），不再补 done 帧。 */
  emitTerminal: boolean;
  /** 片8：traceId 用于缺陷记录的回查关联。 */
  traceId?: string | null;
}

/** 执行终局收口。顺序与去重语义与旧实现逐字一致。 */
export function finishRun(
  ctx: FinishContext,
  finishReason: AgentFinishReason,
  iteration: number,
  usage: Usage,
): void {
  const {
    sse, session, deps, approvalService, reportedRuns, nonMeasureSessions,
    measureSampleCounts, maybeDepositLesson, detail, messageId, tokenBudget,
    firstTokenMs, budgetHit, runStartedAt, emitTerminal,
  } = ctx;

  // P-17：normalEnd 只算一次。此前它在同一个函数里出现两份（一份决定 DB status、
  // 一份决定标题生成），新增一种「正常收尾」原因时若只改一处，就会出现
  // status=ok 但不生成标题、或反之的分叉——这正是本仓其它地方反复警告的「两处各管一半」。
  const normalEnd =
    finishReason === 'stop' ||
    finishReason === 'max_iterations' ||
    finishReason === 'budget_exhausted' ||
    finishReason === 'stalled' || finishReason === 'converged';
  // 本任务 forge 的义肢在 Judge/汇报之前回收；能力库 .codelens 不动。
  // （cleanupForgedTools 调用保留在 AgentLoopService.finish 薄壳，结构判据依赖该字面量。）
  // ── RunState 收尾 + 主动汇报卡 ──────────────────────────────────────────
  // 默认只在有实质变化（文件改动/不可逆/审批/错误/成本超阈值）时出卡；
  // 纯问答 no-tools 不插卡。RUN_REPORT_EVERY=1 时才每轮必报。
  const runId = sse.runId;
  if (runId && deps.runState && !reportedRuns.has(runId)) {
    reportedRuns.add(runId);
    // 预算触顶 / 收敛判定是「正常收尾但未完成」，不是异常：DB status 保持 ok，
    // 由 report.outcome + statusCode 区分（A-3：不得把预算耗尽记成完成或 error）。
    const status: 'ok' | 'error' | 'aborted' =
      finishReason === 'aborted' ? 'aborted' : normalEnd ? 'ok' : 'error';
    // FIX: H-2 — stage/finish 走写队列，fire-and-forget + .then 发汇报卡
    // FIX(收尾-unhandled)：enqueueWrite 在 DB 写失败时返回 rejected Promise，
    // 裸 void 链会把它变成 unhandledRejection，且让主动汇报卡「静默丢失」。
    // 两条链各自补 catch 留痕（主流程不中断，但失败在日志里可回查）。
    void deps.runState
      .stage(runId, finishReason === 'aborted' ? 'aborted' : 'done', detail ?? null)
      .catch((err) => console.warn(`[agent-finish] stage 落库失败 runId=${runId}:`, err));
    void deps.runState
      .finish(runId, status, finishReason, usage, detail ?? null, ctx.stallCause)
      .then((report) => {
        if (report && report.hasMaterialChange) {
          sse.emit('run_report', report);
        }
      })
      .catch((err) => console.warn(`[agent-finish] finish 落库/汇报卡生成失败 runId=${runId}:`, err));
    // 保留策略：按 20 run / 200 MB 先到先淘汰；失败不阻断。
    if (deps.checkpoint) {
      void deps.checkpoint.prune().catch((err) => {
        /* 淘汰失败不影响主流程 */
        console.warn('[agent-finish] checkpoint.prune 失败（不影响主流程）:', String(err));
      });
    }
    // ── 片8：缺陷登记闸（fire-and-forget，不阻断主流程）─────────────────
    // run 收尾自动扫描「系统没拦住的问题」，登记成内循环新题候选。
    void (() => {
      try {
        const runState = deps.runState?.get(runId);
        if (!runState) return;
        const fatalStats = getFatalStats();
        const { defects, stats } = scanRunForDefects(runState, {
          uncaughtCount: fatalStats.total,
          traceId: ctx.traceId ?? undefined,
        });
        if (defects.length === 0) return;
        const written = writeToBacklog(defects);
        // R114-C1 接线：登记完立即转正。原来只调 writeToBacklog，条目永远停在
        // status='candidate'，promoteAgentActionable 全仓无调用方（已写未接线）——
        // 内循环的 agent_actionable 入口因此从未被点亮。转正失败不阻断主流程，
        // 但必须留痕（否则「条目为什么还是 candidate」在运行时无法回答）。
        try {
          const promoted = promoteAgentActionable();
          if (promoted === false) {
            console.warn('[defect-registrar] 转正写盘失败（条目仍是 candidate，账本未谎报）');
          }
        } catch (pe) {
          console.warn('[defect-registrar] 转正流程异常:', pe instanceof Error ? pe.message : pe);
        }
        // 两线边界：内核记账不进产品线的 delta 文本流——那段文本会被写进 messages 表，
        // 成为下一轮 prompt 的一部分。成功登记的事实由 backlog 文件本身承载（账本即回执）。
        // 扫描数 ≠ 登记数时留痕：写盘失败或去重都会让两者不等，静默会让审计面撒谎。
        if (written.length !== defects.length) {
          console.warn(`[defect-registrar] 扫描 ${defects.length} 条（errors=${stats.errors} degraded=${stats.degradedSlots} rejected=${stats.rejectedTools} uncaught=${stats.uncaught}），实际登记 ${written.length} 条（写盘失败或去重）`);
        }
      } catch (e) {
        // 不阻断主流程，但必须留痕：否则「本轮登记了什么」在运行时无法回答。
        console.warn('[defect-registrar] 登记流程异常:', e instanceof Error ? e.message : e);
      }
    })();
  }
  // 会话标题自动生成：首轮正常完成后，若标题仍为默认值，则基于首条用户消息生成。
  if (normalEnd && session.title === '新会话') {
    deps.sessions.generateTitleFromFirstMessage(session.id);
  }
  // 片4 知识管理：消息数达阈值（默认 20）时规则式自动摘要——零 LLM 成本，
  // 失败静默降级（摘要缺失时跨会话检索退化为正文匹配，不阻断主链路）。
  deps.sessions.maybeUpdateSummary(session.id);
  // 强化内核闭环：先由 Judge 产出结构化判决 r，再由 Update 消费 r 生成 π 增量。
  maybeDepositLesson(session, finishReason, iteration, usage, tokenBudget ?? 0, budgetHit, runStartedAt);
  // 用完即清：同一 session 下一轮可能是测量轮（rsiMeasure=true）。
  nonMeasureSessions.delete(session.id);
  measureSampleCounts.delete(session.id);
  // P1-2 watchdog: no approval park may outlive its task. Anything still
  // parked at this point is stale (its loop is gone) — settle it so no
  // executor awaits a decision that can never arrive.
  approvalService.abortSession(session.id);
  if (detail) {
    sse.emit('delta', { text: `\n\n【${detail}】` });
  }
  // 阶段终局：done 在 done 事件之前发，前端可先收状态再收统计。
  if (!emitTerminal) return;
  sse.emitStage('done', detail ?? null);
  // D10：done.toolCallCount 是「本次 run」的调用数，不是整个会话的累计值。
  const runCalls = runStartedAt
    ? deps.toolCalls.listBySessionSince(session.id, runStartedAt)
    : deps.toolCalls.listBySession(session.id);
  sse.emit('done', {
    finishReason,
    iteration,
    toolCallCount: runCalls.length,
    usage,
    tokenBudget: tokenBudget ?? 0,
    messageId: messageId ?? '',
    firstTokenMs: firstTokenMs ?? null,
  });
}