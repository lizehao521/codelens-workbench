/**
 * Tool executor: the only place tool handlers are invoked.
 * Responsibilities (architecture 7.5): approval gate → run with per-tool timeout
 * → one bounded auto-retry for retryable kinds → result truncation + artifact
 * offload → audit persistence → tool_result SSE event.
 * Parallel calls run 4-at-a-time; anything beyond is serialized.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ToolCallRow } from '../../repositories/tool-call.repository.js';
import type { ToolResultRepository } from '../../repositories/tool-result.repository.js';
import type { EffectItem, EffectPreview, ReviewFacts, ReviewResult, ToolDefinition, ToolExecutionContext, ToolOutcome, RiskVerdict } from '../../types/tool.js';
import type { SseWriter } from '../agent/sse-writer.js';
import type { ApprovalService } from '../agent/approval.service.js';
import type { ApprovalDedupService } from '../agent/approval-dedup.service.js';
import { RETRYABLE_KINDS } from '../../types/error-kind.js';
import type { BudgetAuthority } from '../governance/budget-authority.js';
import { renderToolObservation, serializeToolData } from './observation-render.js';
import { markScopeUnverified, preAdmitWriteIntent } from './write-intent.js';
import { collectWriteSnapshots, restoreWriteSnapshots } from './file-batch.js';
import { ERR_TOOL_ABORTED, ERR_TOOL_TIMEOUT, isTaskAbort, tagToolError } from './settle-error.js';
import { ARTIFACT_OFFLOAD_DEADLINE_MS, REVIEW_SYNC_DEADLINE_MS, TOOL_SETTLE_GRACE_MS, approvalParkBoundMs, toolTimeoutOutcome, withDeadline, withDeadlineKeepingReject } from './tool-deadline.js';
/** 回灌渲染已拆到 observation-render.ts；re-export 维持既有调用方契约。 */
export { clipToTokenBudget, OBSERVATION_MAX_TOKENS } from './observation-render.js';
export interface ExecuteItemInput {
  toolCall: ToolCallRow;
  definition: ToolDefinition;
  args: Record<string, unknown>;
  digest: string;
  verdict: RiskVerdict;
  channel: 'native' | 'react';
  iteration: number;
}
export interface ExecutorDeps {
  toolCalls: import('../../repositories/tool-call.repository.js').ToolCallRepository;
  toolResults: ToolResultRepository;
  approvals: ApprovalService;
  sse: SseWriter;
  sandboxRoot: string;
  /** 沙箱外允许目录（白名单，已校验 + realpath 的绝对目录）；透传给 path-jail 放行允许范围内的路径。 */
  allowedDirs: string[];
  /** Task-level retry budget (5 per task); consumed once per auto-retry. */
  canRetry: () => boolean;
  onRetryConsumed: () => void;
  /** 任务 wall-clock deadline：审批 park 不得超过它。 */
  approvalDeadline?: number;
  /** 不可逆调用的同步复核（关键路径等待结论）。 */
  reviewIrreversible?: (facts: ReviewFacts) => Promise<ReviewResult | null>;
  /** E：当前 run 标识（去重键的一部分）。 */
  runId?: string;
  /** E：同一 run 内的可逆审批去重登记表。 */
  dedup?: ApprovalDedupService;
  /** E：沿用了哪一次授权（供 RunState 留痕）。 */
  onApprovalDedup?: (info: {
    toolCall: ToolCallRow;
    reusedGrantId: string;
    reusedStep: number;
  }) => void;
  /** 每次审批结论（含拒绝/过期/中止），供 RunState 记录。 */
  onApprovalDecision?: (info: {
    toolCall: ToolCallRow;
    approvalMode: 'soft' | 'hard' | 'two_step';
    decision:
      'allow_once' | 'allow_session' | 'reject' | 'expired' | 'aborted' | 'revised_direct' | 'revise_failed';
  }) => void;
  /**
   * 计划写上下文 provider（方向一残留②）：按 sessionId 派生活跃条目准入上下文。
   * 缺失时 ctx 不带 planWrite，写闸跳过计划准入，行为与改造前一致。
   */
  planWriteProvider?: (sessionId: string) => import('../plan/plan-write-context.js').PlanWriteContext | undefined;
  /** 写范围锁（scope lock）：本次 run 声明允许写的沙箱内相对路径前缀。缺失 = 不限制。 */
  writeScope?: { allow: string[] }; contextOccupancy?: () => number | null; finishReason?: () => string | null;
  budgetAuthority?: BudgetAuthority; // R33-C1/R34-C2 治理预算账本（可选）：执行前按 budgetToSpend 原子预扣；无账本/未注入 → 跳过
}
/** What the loop feeds back to the LLM as the `role: tool` message content. */
export interface ExecutionOutcome {
  callId: string;
  toolCallId: string;
  toolName: string;
  status: import('../../repositories/tool-call.repository.js').ToolCallStatus;
  summary: string;
  observation: string;
  errorKind: string | null;
  /** R35-C2：本次调用未真正执行（审批拒绝/过期/改参未过审/后继缺失）→ 预扣可退。 */
  notExecuted?: true;
}
const INLINE_PREVIEW_CHARS = 4000;
const PARALLEL_LIMIT = 4;
/** AUDIT-005: how many independent confirmations a `two_step` verdict needs. */
const TWO_STEP_PASSES = 2;
/**
 * AUDIT-005: labels the confirmation step so the approval card can say which
 * one of the two the user is looking at. A silent identical second prompt reads
 * like a UI glitch, and users approve what looks like a repeat.
 */
function passReason(reason: string | undefined, pass: number, requiredPasses: number): string {
  const base = reason ?? '该操作需要用户确认';
  if (requiredPasses <= 1) return base;
  return pass === requiredPasses ? `最终确认（第 ${pass}/${requiredPasses} 步）：${base}` : `第 ${pass}/${requiredPasses} 步确认：${base}`;
}
/** P2-3: result integrity checksum — the column shipped but was hardwired to null at both
 * insert points, so the audit chain could not detect a tampered result row. */
function sha256Of(serialized: string): string | null {
  if (!serialized) return null;
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}
/**
 * 执行后的存在性 / 字节数投影。投影错了复核会照着错事实指摘（afterExists 恒 false 时
 * overwrite 被描述成「文件写完就没了」→ 判为不可逆删除并升级确认，无人值守必然超时）；
 * 字节数按 fs.write 的真实写入口径算（utf8 编码后的 content）。
 */
function projectAfter(
  toolName: string,
  operation: string,
  args: Record<string, unknown>,
  it: EffectItem,
  index: number,
  items: EffectItem[],
): { afterExists: boolean; afterBytes: number | null } {
  // 非 fs.write 只枚举 cwd 一类路径，预览不预测其变化，照原样陈述。
  if (toolName !== 'fs.write') return { afterExists: it.exists, afterBytes: it.bytes };
  const contentBytes = Buffer.byteLength(String(args.content ?? ''), 'utf8');
  switch (operation) {
    case 'create':
    case 'overwrite':
      return { afterExists: true, afterBytes: contentBytes };
    case 'append':
      return { afterExists: true, afterBytes: (it.bytes ?? 0) + contentBytes };
    case 'delete':
      return { afterExists: false, afterBytes: null };
    case 'purge':
      // 清空内容但目录本身保留。
      return { afterExists: true, afterBytes: null };
    case 'rename':
      // buildEffectPreview 先推源路径再推目标；目标解析失败时只有源一项。
      return index === 0
        ? { afterExists: false, afterBytes: null }
        : { afterExists: true, afterBytes: items[0]?.bytes ?? null };
    default:
      return { afterExists: it.exists, afterBytes: it.bytes };
  }
}
/**
 * 把「执行前」的后果预览转成复核事实。
 * 只放事实（路径/操作/存在性/条目数/命令），不携带主脑推理与计划。
 */
function plannedFacts(item: ExecuteItemInput): ReviewFacts {
  const effect = item.verdict.effect;
  const args = item.args;
  const operation = String(args.operation ?? item.definition.name);
  const paths = (effect?.items ?? []).filter((it) => it.kind === 'file' || it.kind === 'dir');
  const affectedPaths = paths.map((it, index) => ({
    path: it.path,
    operation,
    beforeExists: it.exists,
    beforeBytes: it.bytes,
    ...projectAfter(item.definition.name, operation, args, it, index, paths),
  }));
  const sideEffects: string[] = [];
  if (effect?.summary) sideEffects.push(effect.summary);
  if (item.definition.name === 'http.request') {
    sideEffects.push(`${String(args.method ?? 'GET').toUpperCase()} ${String(args.url ?? '')}`);
  }
  return {
    toolName: item.definition.name,
    callId: item.toolCall.call_id,
    iteration: item.iteration,
    command: typeof args.command === 'string' ? args.command : undefined,
    cwd: typeof args.cwd === 'string' ? args.cwd : undefined,
    affectedPaths,
    itemCount: effect?.itemCount ?? 1,
    sideEffects,
  };
}

export class ToolExecutor {
  constructor(private readonly deps: ExecutorDeps) {}

  /**
   * Runs a batch of calls; chunks of 4 in parallel, remainder serialized.
   * `signal` is the task-level cancellation source (AUDIT-003), threaded down to every
   * handler's `ctx.signal`; absent → a per-call signal (handlers never get an unusable one).
   */
  async executeBatch(items: ExecuteItemInput[], signal?: AbortSignal): Promise<Map<string, ExecutionOutcome>> {
    const outcomes = new Map<string, ExecutionOutcome>();
    const snapshots = await collectWriteSnapshots(items, this.deps.sandboxRoot);
    let failed = false;
    for (let start = 0; start < items.length; start += PARALLEL_LIMIT) {
      const chunk = items.slice(start, start + PARALLEL_LIMIT);
      const results = await Promise.all(chunk.map(async (item) => {
        const reserved = await this.deps.budgetAuthority?.reserveForTool(item.toolCall.session_id, item.definition.name, item.args); // R34-C2：执行前原子预扣（无账本/未注入 → 照常执行）
        if (reserved === false) return this.budgetDeniedOutcome(item);
        const refund = async (err: unknown): Promise<never> => { await this.deps.budgetAuthority?.refundForTool(item.toolCall.session_id, item.definition.name, item.args); throw err; }; // R36-C3：抛错即退回预扣。
        const outcome = await this.executeOne(item, signal).catch(refund);
        if (outcome?.notExecuted) await this.deps.budgetAuthority?.refundForTool(item.toolCall.session_id, item.definition.name, item.args); // R35-C3：预扣后未真正执行 → 退回
        return outcome;
      }));
      for (const outcome of results) { if (outcome) outcomes.set(outcome.callId, outcome); }
      failed = results.some((outcome) => outcome !== null && outcome.status !== 'success' && outcome.status !== 'skipped');
      if (failed) break;
    }
    if (failed && snapshots.length > 0) {
      const restored = await restoreWriteSnapshots(snapshots);
      if (restored > 0) {
        for (const outcome of outcomes.values()) outcome.summary += `；本批次失败，已回滚 ${restored} 个文件`;
      }
    }
    return outcomes;
  }

  private async executeOne(item: ExecuteItemInput, signal?: AbortSignal): Promise<ExecutionOutcome | null> {
    const { toolCall, definition } = item;
    const sessionId = toolCall.session_id;

    // ── approval gate ────────────────────────────────────────────────────────
    // AUDIT-005: `two_step` must clear TWO independent confirmations (the gateway advertised
    // the double gate for deleting the sandbox root but nothing consumed the verdict — a single
    // allow wiped everything). Each pass issues its own challenge; a session grant never satisfies it.
    const approvalMode = item.verdict.approvalMode;
    const requiredPasses = approvalMode === 'two_step' ? TWO_STEP_PASSES : 1;
    // R6 审批语义：`soft` 表示「可逆，默认放行 + 事后审结果」，不再前置打断；
    // 只有不可逆的 hard/two_step 才走前置审批（审后果预览）。
    // D28：MCP 的 readOnly 声明只是建议 —— 首次调用仍要人审（会话级 sentinel '*'）。
    const firstUse = definition.requiresFirstUseApproval === true &&
      !this.deps.approvals.hasSessionGrant(sessionId, toolCall.tool_name, '*');
    const mustChallenge = firstUse || ((approvalMode === 'hard' || approvalMode === 'two_step') &&
      (approvalMode === 'two_step' || !this.deps.approvals.hasSessionGrant(sessionId, toolCall.tool_name, item.digest)));
    // E：可逆写入的第二次起沿用本 run 内同目录同操作的上一次授权。
    // 不可逆 / 敏感路径 / 越界目录在 keyFor 里直接返回 null（红线，永不去重）。
    const dedupEligible =
      mustChallenge && this.deps.runId && this.deps.dedup
        ? this.deps.dedup.keyFor({
            runId: this.deps.runId,
            toolName: toolCall.tool_name,
            effect: item.verdict.effect ?? null,
            sandboxRoot: this.deps.sandboxRoot,
            allowedDirs: this.deps.allowedDirs,
          })
        : null;
    let dedupHit = false;
    if (dedupEligible && this.deps.dedup) {
      const reused = this.deps.dedup.lookup(dedupEligible.key);
      if (reused) {
        dedupHit = true;
        this.deps.sse.emit('approval_dedup', {
          callId: toolCall.call_id,
          name: toolCall.tool_name,
          reusedGrantId: reused.grantId,
          reusedStep: reused.step,
          text: '已按你上次的授权执行，可撤销',
        });
        this.deps.onApprovalDedup?.({
          toolCall,
          reusedGrantId: reused.grantId,
          reusedStep: reused.step,
        });
      }
    }

    if (mustChallenge && !dedupHit) {
      let issuedGrantId: string | null = null;
      let issuedStep = item.iteration;
      for (let pass = 1; pass <= requiredPasses; pass += 1) {
        // 审批 park 的硬闸：正常等待很长（到期时刻 = min(TTL, approvalDeadline)，prolong/revise
        // 也被同一 deadline 夹住），所以上界取「到 approvalDeadline 的剩余时间 + 宽容窗」——
        // 只有 park 的 resolve 丢失 / 写入永挂时才会触发，触发即按「过期」收口（调用未执行）。
        const decision = await withDeadlineKeepingReject(
          this.deps.approvals.requestApproval(
            {
              sessionId,
              toolCall,
              args: item.args,
              digest: item.digest,
              reason: passReason(item.verdict.reason, pass, requiredPasses),
              effect: item.verdict.effect ?? null,
              deadline: this.deps.approvalDeadline,
              onIssued: (approvalId) => {
                issuedGrantId = approvalId;
                issuedStep = item.iteration;
              },
            },
            this.deps.sse,
          ),
          approvalParkBoundMs(this.deps.approvalDeadline),
          () => { console.warn(`[executor] 审批 park 超过上界，按过期收口: ${toolCall.call_id}`); return 'expired' as const; },
        );
        this.deps.onApprovalDecision?.({
          toolCall,
          approvalMode: approvalMode as 'soft' | 'hard' | 'two_step',
          decision,
        });
        if (decision === 'revise_failed') { // approval.service 已落账并发过唯一一次 tool_result，这里只回灌观察
          const failed = this.deps.toolCalls.get(toolCall.id), message = failed?.error_msg ?? '改参数未通过校验';
          return { callId: toolCall.call_id, toolCallId: toolCall.id, toolName: toolCall.tool_name, status: 'failed', summary: `改参数未通过校验：${message}`, observation: `工具 ${toolCall.tool_name} 未执行：改参数未通过校验：${message}`, errorKind: failed?.error_kind === 'security' ? 'security' : 'invalid_args', notExecuted: true };
        }
        if (decision === 'reject' || decision === 'expired' || decision === 'aborted') {
          const base =
            decision === 'reject'
              ? '用户拒绝了这次调用'
              : decision === 'expired'
                ? '审批已过期（5 分钟有效期），调用未执行'
                : '审批已被中止，调用未执行';
          const message =
            requiredPasses > 1 ? `两步确认未走完（第 ${pass}/${requiredPasses} 步）：${base}` : base;
          const code = decision === 'reject' ? 'TOOL_REJECTED' : 'TOOL_APPROVAL_EXPIRED';
          const kind: 'not_found' | 'timeout' = decision === 'reject' ? 'not_found' : 'timeout';
          return this.rejectOutcome(toolCall, message, code, kind);
        }
        // A parameter revision re-arms the challenge under the SAME park, so an allow decision
        // may now refer to a successor row carrying NEW arguments (the token binds args_digest).
        // Every allow path resolves to the latest pending row of this callId — executing the
        // stale row would run parameters the user never approved (P0-3).
        if (decision === 'revised_direct' || decision === 'allow_once' || decision === 'allow_session') {
          // Not the last confirmation yet: go back and ask again. Executing here
          // would make the second step decorative.
          if (pass < requiredPasses) continue;
          // D28：首次人审通过后，本会话后续调用按 soft 放行。
          this.deps.approvals.addSessionGrant?.(sessionId, toolCall.tool_name, '*');
          // 首次授权成功后登记，供本 run 后续同类可逆写入沿用。
          // revised_direct 携带的是「改过参数」的新授权，不当作同操作登记。
          if (
            decision !== 'revised_direct' &&
            dedupEligible &&
            issuedGrantId &&
            this.deps.dedup
          ) {
            this.deps.dedup.remember(dedupEligible.key, issuedGrantId, issuedStep);
          }
          const successor = this.latestPendingByCallId(sessionId, toolCall.call_id);
          if (!successor) {
            // P2-6: the approved row vanished (consumed by a concurrent path, e.g. a resume
            // rewind). Returning null used to drop this call's observation entirely, but its
            // assistant message still carries the tool_calls entry → next turn goes upstream with
            // an orphaned call (HTTP 400). Synthesize a failure outcome so exactly one is fed back.
            const message = '该调用已被其他路径处理，未能执行';
            this.deps.sse.emit('tool_result', {
              callId: toolCall.call_id,
              name: toolCall.tool_name,
              status: 'failed',
              summary: message,
              data: null,
              truncated: false,
              durationMs: 0,
              resultId: '',
              error: { code: 'TOOL_NOT_FOUND', kind: 'not_found', message, retryable: false },
            });
            return {
              callId: toolCall.call_id,
              toolCallId: toolCall.id,
              toolName: toolCall.tool_name,
              status: 'failed',
              summary: message,
              observation: `工具 ${toolCall.tool_name} 未执行：${message}`,
              errorKind: 'not_found',
              notExecuted: true,
            };
          }
          if (successor.id === toolCall.id) {
            // No revision happened: the approved row is the one we were handed.
            return this.runAndRecord(
              toolCall,
              definition,
              item.args,
              item.channel,
              item.iteration,
              signal,
              item.verdict.effect,
            );
          }
          return this.runAndRecord(
            successor,
            definition,
            this.parseArgs(successor.args_json),
            successor.channel as 'native' | 'react',
            successor.iteration,
            signal,
            undefined,
          );
        }
      }
    }

    // ── 不可逆：执行前同步复核（关键路径等待结论）───────────────────────
    // 只喂事实；复核只回答「哪一条不可逆或影响面被低估」。
    // 若复核认定影响面被低估，则把发现写回审批理由并要求重新确认。
    const effect = item.verdict.effect;
    if (this.deps.reviewIrreversible && effect && !effect.reversible) {
      // 复核也是无上限 await：挂住则 tool_call 停在 pending/approval 里不动。上界取
      // 复核适配器的 2 倍超时窗口；到点按「未得出结论」处理（不升级风险，继续原审批流程）。
      const review = await withDeadlineKeepingReject(
        this.deps.reviewIrreversible(plannedFacts(item)),
        REVIEW_SYNC_DEADLINE_MS,
        () => { console.warn(`[executor] 不可逆复核超过上界 ${REVIEW_SYNC_DEADLINE_MS}ms，按未复核继续: ${toolCall.call_id}`); return null; },
      );
      if (review) {
        this.deps.sse.emit('review_result', { callId: toolCall.call_id, result: review });
        if (review.status === 'underestimated') {
          const findings = review.findings.map((f) => f.claim).join('；') || '复核认为影响面可能被低估';
          const decision = await withDeadlineKeepingReject(
            this.deps.approvals.requestApproval(
              {
                sessionId,
                toolCall,
                args: item.args,
                digest: item.digest,
                reason: `复核提示（风险升级，需重新确认）：${findings}`,
                effect,
                deadline: this.deps.approvalDeadline,
              },
              this.deps.sse,
            ),
            approvalParkBoundMs(this.deps.approvalDeadline),
            () => { console.warn(`[executor] 复核后重新确认超过上界，按过期收口: ${toolCall.call_id}`); return 'expired' as const; },
          );
          this.deps.onApprovalDecision?.({
            toolCall,
            approvalMode: approvalMode as 'soft' | 'hard' | 'two_step',
            decision,
          });
          if (decision !== 'allow_once' && decision !== 'allow_session' && decision !== 'revised_direct') {
            const message =
              decision === 'reject' ? '复核提示后用户拒绝执行' : '复核后的确认已过期或中止，调用未执行';
            return this.rejectOutcome(
              toolCall,
              message,
              decision === 'reject' ? 'TOOL_REJECTED' : 'TOOL_APPROVAL_EXPIRED',
              decision === 'reject' ? 'not_found' : 'timeout',
            );
          }
        }
      }
    }

    return this.runAndRecord(
      toolCall,
      definition,
      item.args,
      item.channel,
      item.iteration,
      signal,
      effect,
    );
  }

  /** R34-C2：执行前预扣被拒（预算耗尽 / 本次消耗超出剩余）→ 不执行；落失败行 + SSE + 观察。 */
  private budgetDeniedOutcome(item: ExecuteItemInput): ExecutionOutcome {
    const { toolCall } = item;
    const message = `预算守卫拒绝：${toolCall.tool_name} 未执行（会话预算已耗尽或本次消耗超出剩余）`;
    this.deps.toolCalls.markFinished(toolCall.id, { status: 'failed', errorKind: 'security', errorMsg: message });
    this.deps.sse.emit('tool_result', { callId: toolCall.call_id, name: toolCall.tool_name, status: 'failed', summary: message, data: null, truncated: false, durationMs: 0, resultId: '', error: { code: 'TOOL_BUDGET_DENIED', kind: 'security', message, retryable: false } });
    return { callId: toolCall.call_id, toolCallId: toolCall.id, toolName: toolCall.tool_name, status: 'failed', summary: message, observation: `工具 ${toolCall.tool_name} 未执行：${message}。请勿重试同一工具，直接收尾或告知用户。`, errorKind: 'security' };
  }

  /** 统一的「未执行」落账 + SSE，供复核后拒绝等路径复用。 */
  private rejectOutcome(
    toolCall: ToolCallRow,
    message: string,
    code: string,
    kind: 'not_found' | 'timeout',
  ): ExecutionOutcome {
    const skipped = code === 'TOOL_APPROVAL_EXPIRED';
    const status = skipped ? 'skipped' : 'rejected';
    this.deps.toolCalls.markFinished(toolCall.id, {
      status,
      // FIX(M-2): DB 与 outcome 的 errorKind 口径统一——reject 记 kind('not_found')，不再写 'revised' 造成审计链分裂。
      errorKind: skipped ? 'approval_expired' : kind,
      errorMsg: message,
    });
    this.deps.sse.emit('tool_result', {
      callId: toolCall.call_id,
      name: toolCall.tool_name,
      status,
      summary: message,
      data: null,
      truncated: false,
      durationMs: 0,
      resultId: '',
      error: { code, kind, message, retryable: false },
    });
    return {
      callId: toolCall.call_id,
      toolCallId: toolCall.id,
      toolName: toolCall.tool_name,
      status,
      summary: message,
      observation: `工具 ${toolCall.tool_name} 未执行：${message}`,
      errorKind: skipped ? 'approval_expired' : kind,
      notExecuted: true, // R35-C2：拒绝/过期/中止都未执行 → 由 executeBatch 退回预扣
    };
  }

  private latestPendingByCallId(sessionId: string, callId: string): ToolCallRow | undefined {
    return this.deps.toolCalls.listBySession(sessionId).filter((row) => row.call_id === callId && row.status === 'pending').at(-1); // ASC list: newest pending wins
  }

  private parseArgs(argsJson: string): Record<string, unknown> {
    try {
      return JSON.parse(argsJson) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private async runAndRecord(toolCall: ToolCallRow, definition: ToolDefinition, args: Record<string, unknown>, channel: 'native' | 'react', iteration: number, signal?: AbortSignal, effect?: EffectPreview): Promise<ExecutionOutcome> {
    this.deps.toolCalls.markRunning(toolCall.id);
    const startedAt = Date.now();

    let attempt = 0;
    for (;;) {
      attempt += 1;
      // AUDIT-003: the TASK-level signal is what the handler must observe; the per-attempt
      // controller is only a stand-in for callers that pass none (its signal can never fire —
      // exactly the orphan the audit flagged). Preferring `signal` makes "stop" reach a live tool.
      const callSignal = signal ?? new AbortController().signal;
      // 硬闸：race 的腿都是 Promise，任一处不再 settle 都会让 tool_call 永久停在 running
      //（Timeout 已被 finally 清掉）—— 用独立 timer 把本次尝试的结局钉死在窗口内。
      const outcome = await withDeadline(
        this.runHandler(definition, args, toolCall, callSignal, iteration),
        definition.timeoutMs + TOOL_SETTLE_GRACE_MS,
        () => toolTimeoutOutcome(definition.timeoutMs),
      );
      const durationMs = Date.now() - startedAt;

      if (outcome.ok) {
        return this.recordSuccess(toolCall, outcome, durationMs, definition, args);
      }

      const kind = outcome.error?.kind ?? 'internal';
      // 超时不再自动重试：它已经烧掉整个 timeoutMs 窗口，再试一次等于把单次调用放大成
      // 2×窗口（code.search 15s → 30s 才落终态），还会把 fs 长尾再开一遍。重试预算只留给
      // 「立刻失败」的 kind（upstream/network/rate_limit/mcp）。
      const retryable = kind !== 'timeout' && RETRYABLE_KINDS.includes(kind) && outcome.error?.retryable !== false;
      // AC-08 kind table：非幂等工具只有「天然只读」的 GET/HEAD 才允许自动重试
      //（覆盖 network/upstream/rate_limit 等 RETRYABLE_KINDS；timeout 已在上一条里排除）
      // 否则重试一个非幂等 POST/PUT（5xx）会重复写副作用。
      const method = typeof args.method === 'string' ? String(args.method).toUpperCase() : undefined;
      const idempotentSafe = definition.idempotent || (method !== undefined && ['GET', 'HEAD'].includes(method));
      // P2-1: `mcp` is a RETRYABLE_KIND, but retrying a non-idempotent external write duplicates
      // a side effect (MCP servers expose writes/deletes/payments). Idempotent-hinted MCP tools
      // are registered idempotent by the adapter and may still auto-retry.
      const mcpSafe = definition.source !== 'mcp' || definition.idempotent;
      if (attempt === 1 && retryable && idempotentSafe && mcpSafe && this.deps.canRetry()) {
        this.deps.onRetryConsumed();
        this.deps.sse.emit('tool_progress', {
          callId: toolCall.call_id,
          stage: 'retrying',
          message: `第 ${attempt} 次失败（${kind}），自动重试一次`,
          at: Date.now(),
        });
        continue;
      }
      return this.recordFailure(toolCall, outcome, durationMs, definition, (outcome as { notExecuted?: true }).notExecuted === true);
    }
  }

  private async runHandler(definition: ToolDefinition, args: Record<string, unknown>, toolCall: ToolCallRow, outerSignal: AbortSignal, iteration: number): Promise<ToolOutcome & { notExecuted?: true }> {
    // AUDIT-003: this is the ONE controller whose signal reaches the handler. Previously a
    // second local controller took the timer's abort while `ctx.signal` came from one nothing
    // ever aborted, so "stop" left an already-approved write running. Both sources land here.
    const controller = new AbortController();
    // A34-B-1：aborted 腿必须覆盖「中止发生在 race 之后」。原实现只在构造时读一次
    // aborted、之后不监听，不响应 signal 的 handler 只能等 timeoutMs，还会被 catch
    // 误判为可重试 timeout → 已中止的任务自动重试。单监听器同时中止 handler 与结算。
    let rejectAborted!: (e: Error) => void;
    const aborted = new Promise<never>((_resolve, reject) => { rejectAborted = reject; });
    const forwardAbort = (): void => { controller.abort(); rejectAborted(tagToolError(new Error('TOOL_ABORTED'), ERR_TOOL_ABORTED)); };
    if (outerSignal.aborted) forwardAbort();
    else outerSignal.addEventListener('abort', forwardAbort, { once: true });
    aborted.catch(() => undefined);

    const ctx: ToolExecutionContext = {
      sessionId: toolCall.session_id,
      toolCallId: toolCall.id,
      callId: toolCall.call_id,
      iteration,
      sandboxRoot: this.deps.sandboxRoot,
      allowedDirs: this.deps.allowedDirs,
      signal: controller.signal,
      reportProgress: (stage, message) => {
        this.deps.sse.emit('tool_progress', { callId: toolCall.call_id, stage, message, at: Date.now() });
      },
      planWrite: this.deps.planWriteProvider?.(toolCall.session_id),
      writeScope: this.deps.writeScope,
      contextOccupancy: this.deps.contextOccupancy?.(), finishReason: this.deps.finishReason?.(),
    };
    // R4-B：写意图前置准入（词法层）。只在声明了写范围时生效；不替代 jail 之后的权威判定，也不改变 jail 先于 scope 的顺序。
    const writeIntent = preAdmitWriteIntent(definition, args, ctx);
    if (!writeIntent.allowed) {
      return {
        ok: false,
        summary: writeIntent.reason ?? 'NOT_RUN：写范围准入拒绝',
        error: { code: 'WRITE_GATE_CLOSED', kind: 'security', message: writeIntent.reason ?? '写范围准入拒绝', retryable: false },
        notExecuted: true, // R85-C1：准入拒绝 = 从未执行 → 与审批拒绝同口径，由 executeBatch 退回预扣（不新增 ToolOutcome 契约字段）
      };
    }
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const e = tagToolError(new Error('TOOL_TIMEOUT'), ERR_TOOL_TIMEOUT);
        // 先结算再 abort：abort 的监听器抛错时（Node 走 uncaughtException），结算仍已完成。
        reject(e);
        try { controller.abort(e); } catch { /* 监听器抛错不得吞掉结算 */ }
      }, definition.timeoutMs);
    });
    try {
      return markScopeUnverified(await Promise.race([definition.handler(args, ctx), timeout, aborted]), definition.wireName, writeIntent); // R4-B′ 修红队 B-2（标记必须被消费）
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (((err as { code?: unknown } | null | undefined)?.code === ERR_TOOL_TIMEOUT) || message === 'TOOL_TIMEOUT') {
        return toolTimeoutOutcome(definition.timeoutMs);
      }
      if (isTaskAbort(err, outerSignal)) {
        return {
          ok: false,
          summary: '任务已中止',
          error: { code: 'TOOL_ABORTED', kind: 'internal', message: '任务已被用户中止', retryable: false },
        };
      }
      return {
        ok: false,
        summary: `工具内部错误：${message.slice(0, 200)}`,
        error: { code: 'TOOL_INTERNAL', kind: 'internal', message: `工具内部错误：${message.slice(0, 200)}`, retryable: false },
      };
    } finally {
      if (timer) clearTimeout(timer);
      outerSignal.removeEventListener('abort', forwardAbort);
    }
  }

  private async recordSuccess(toolCall: ToolCallRow, outcome: ToolOutcome, durationMs: number, definition: ToolDefinition, args: Record<string, unknown>): Promise<ExecutionOutcome> {
    const serialized = serializeToolData(outcome.data);
    const bytes = Buffer.byteLength(serialized, 'utf8');
    const truncated = serialized.length > INLINE_PREVIEW_CHARS;
    // 落盘必须有上限：它挂在 markFinished 之前，挂住就等于 tool_call 永久 running。
    const artifactPath = await withDeadline(this.maybeWriteArtifact(toolCall, serialized, truncated), ARTIFACT_OFFLOAD_DEADLINE_MS, () => null);
    const result = this.deps.toolResults.insert({
      toolCallId: toolCall.id,
      inlinePreview: truncated ? serialized.slice(0, INLINE_PREVIEW_CHARS) : serialized || null,
      artifactPath,
      bytes,
      truncated,
      sha256: sha256Of(serialized),
    });
    this.deps.toolCalls.markFinished(toolCall.id, {
      status: 'success',
      resultRef: result.id,
      resultSummary: outcome.summary,
      truncated,
    });
    this.deps.sse.emit('tool_result', {
      callId: toolCall.call_id,
      name: toolCall.tool_name,
      status: 'success',
      summary: outcome.summary,
      data: outcome.data ?? null,
      truncated,
      durationMs,
      resultId: result.id,
    });
    // 喂给模型的内容两道闸都收在 observation-render 里：先按工具自己声明的 `maxResultChars`
    // 裁（它此前是死元数据：12 处声明、0 处读取 —— 正是 C2「加了模块但没人调用」），再按全局
    // token 硬顶裁；渲染层拿到结构化 payload 因此能按语义取字段。审计链仍以全量 serialized 为准。
    const observation = renderToolObservation({
      toolName: toolCall.tool_name, source: definition.source,
      summary: outcome.summary,
      data: outcome.data,
      serialized,
      artifactPath,
      maxResultChars: definition.maxResultChars,
      args,
    });
    return {
      callId: toolCall.call_id,
      toolCallId: toolCall.id,
      toolName: toolCall.tool_name,
      status: 'success',
      summary: outcome.summary,
      observation,
      errorKind: null,
    };
  }

  /**
   * 溢出结果落盘；返回实际可引用的相对路径（失败则 null）。Awaited rather than
   * fire-and-forget: the audit row must not advertise an artifact that failed to land, and the
   * observation must not point the model at a missing file (P1-1). 抽出来同时降 recordSuccess 嵌套。
   */
  private async maybeWriteArtifact(
    toolCall: ToolCallRow,
    serialized: string,
    truncated: boolean,
  ): Promise<string | null> {
    if (!truncated) return null;
    const relPath = `.artifacts/${toolCall.id}.json`;
    return (await this.writeArtifact(relPath, serialized)) ? relPath : null;
  }

  private async recordFailure(
    toolCall: ToolCallRow, outcome: ToolOutcome, durationMs: number,
    definition: ToolDefinition, notExecuted?: boolean,
  ): Promise<ExecutionOutcome> {
    const kind = outcome.error?.kind ?? 'internal';
    const status = kind === 'timeout' ? 'timeout' : 'failed';
    const serialized = outcome.data === undefined ? '' : JSON.stringify(outcome.data);
    const truncated = serialized.length > INLINE_PREVIEW_CHARS;
    const artifactPath = await withDeadline(this.maybeWriteArtifact(toolCall, serialized, truncated), ARTIFACT_OFFLOAD_DEADLINE_MS, () => null);
    const result = this.deps.toolResults.insert({
      toolCallId: toolCall.id,
      inlinePreview: serialized.slice(0, INLINE_PREVIEW_CHARS) || null,
      artifactPath, bytes: Buffer.byteLength(serialized, 'utf8'), truncated, sha256: sha256Of(serialized),
    });
    this.deps.toolCalls.markFinished(toolCall.id, {
      status, errorKind: kind, errorMsg: outcome.error?.message ?? outcome.summary,
      resultRef: result.id, resultSummary: outcome.summary,
    });
    this.deps.sse.emit('tool_result', {
      callId: toolCall.call_id, name: toolCall.tool_name, status, summary: outcome.summary,
      data: outcome.data ?? null, truncated, durationMs, resultId: result.id,
      error: {
        code: outcome.error?.code ?? 'TOOL_FAILED', kind,
        message: outcome.error?.message ?? outcome.summary, suggestion: outcome.error?.suggestion,
        retryable: outcome.error?.retryable ?? false,
      },
    });
    // G1 第二层：失败 observation 与成功路径共用 renderToolObservation 的
    // token 预算与 sanitizeUntrustedText 消毒边界，不再手拼 error.message。
    const observation = renderToolObservation({
      toolName: toolCall.tool_name, source: definition.source, summary: outcome.summary,
      status: 'failed', error: outcome.error, data: outcome.data, serialized, artifactPath,
      maxResultChars: definition.maxResultChars,
    });
    return {
      callId: toolCall.call_id, toolCallId: toolCall.id, toolName: toolCall.tool_name,
      status, summary: outcome.summary, observation, errorKind: kind, ...(notExecuted ? { notExecuted: true as const } : {}),
    };
  }

  /** Writes the offloaded result; returns whether the file actually landed. */
  private async writeArtifact(relPath: string, content: string): Promise<boolean> {
    try {
      const abs = path.resolve(this.deps.sandboxRoot, relPath);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, content, 'utf8');
      return true;
    } catch (err) {
      // Best-effort offload: the inline preview still carries the data, but the
      // failure is now logged and surfaced to the model instead of silent.
      console.warn(`[artifact] 写入失败 ${relPath}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }
}
