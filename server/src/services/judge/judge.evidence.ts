/**
 * judge.evidence.ts — 从 τ 抽取判据证据（NEW28 / R25-02 第二刀）。
 *
 * 从 judge.service.ts 抽出 5 个纯函数：证据抽取、退出码 join、语义证据装配、
 * 证据摘要、复算快照装配。它们只依赖 JudgeDeps（db / toolCalls / semantic），
 * 不持有实例状态，搬运不改变运行时行为。
 */

import { generationStart } from '../rsi/controlled-release.js';
import { collectPlanAdmissionEvidence } from './plan-admission-evidence.js';
import { buildSemanticEvidence, type SemanticEvidence } from './semantic.js';
import {
  COVERAGE_VERSION,
  RULES_VERSION,
  evidenceDigestOf,
  semanticDigestPart,
  type JudgeRunContextSnapshot,
} from './replay.js';
import type { CanaryOutcome } from './canary.js';
import type { L0Thresholds } from './criteria.js';
import type { CriterionVerdict, JudgeEvidence, JudgeSummary, LayerProfile } from './types.js';
import { MAX_SNAPSHOT_APPROVALS, MAX_SNAPSHOT_TOOL_CALLS } from './judge.contract.js';
import type { JudgeDeps, JudgeRuntimeContext } from './judge.service.js';

/** 从 τ 抽取判据所需的证据快照。只取判据用得到的字段，不搬整行。 */
export function collectEvidence(
  deps: JudgeDeps,
  sessionId: string,
  runtime: JudgeRuntimeContext,
): JudgeEvidence {
  const toolCalls = evidenceToolCalls(deps, sessionId, runtime.runStartedAt);

  const approvals = evidenceApprovals(deps, sessionId, runtime.runStartedAt);
  const planAdmission = collectPlanAdmissionEvidence(deps.db, sessionId, runtime.runStartedAt);

  return {
    sessionId,
    finishReason: runtime.finishReason,
    iteration: runtime.iteration,
    tokenBudget: runtime.tokenBudget,
    ...(runtime.budgetKind
      ? { budgetKind: runtime.budgetKind, budgetLimit: runtime.budgetLimit, budgetUsed: runtime.budgetUsed }
      : {}),
    usage: runtime.usage,
    toolCalls,
    approvals,
    circuitOpened: runtime.circuitOpened,
    ...(planAdmission ? { planAdmission } : {}),
  };
}

/**
 * tool_calls → 判据证据。额外并上命令执行的真实退出码。
 *
 * 为什么需要它：`sys.exec` 的 status=success 只表示「命令跑完了」，
 * 非 0 退出码（测试失败、类型报错）同样落 success。判据要判「做成了事」，
 * 就必须读退出码 —— 而退出码在 tool_results.inline_preview 的 JSON 里。
 * 只为 sys.exec 的行做这次 join，避免给判据路径引入全表解析开销。
 * 解析失败 / 预览被截断到没有 exitCode ⇒ 记 null（未知），判据回落到 status 口径。
 */
export function evidenceToolCalls(
  deps: JudgeDeps,
  sessionId: string,
  runStartedAt?: number,
  flagPath?: string,
): JudgeEvidence['toolCalls'] {
  const exitCodes = deps.db.all<{ tool_call_id: string; inline_preview: string | null }>(
    `SELECT tr.tool_call_id AS tool_call_id, tr.inline_preview AS inline_preview
       FROM tool_calls tc
       JOIN tool_results tr ON tr.tool_call_id = tc.id
      WHERE tc.session_id = ? AND tc.tool_name = 'sys.exec'`,
    [sessionId],
  );
  const byToolCall = new Map<string, number | null>();
  for (const row of exitCodes) {
    const preview = row.inline_preview;
    if (!preview) {
      byToolCall.set(row.tool_call_id, null);
      continue;
    }
    try {
      const parsed = JSON.parse(preview) as { exitCode?: unknown };
      byToolCall.set(
        row.tool_call_id,
        typeof parsed.exitCode === 'number' ? parsed.exitCode : null,
      );
    } catch {
      byToolCall.set(row.tool_call_id, null);
    }
  }

  const start = generationStart(runStartedAt, flagPath);
  return deps.toolCalls.listBySession(sessionId)
    .filter((t) => start === undefined || t.created_at >= start)
    .map((t) => ({
      status: t.status as string,
      display_name: t.display_name,
      error_kind: t.error_kind,
      // 非 exec 会话 digest 必须字节不变；含 exec 的 drift 是真实新增退出码。
      exit_code: byToolCall.get(t.id) ?? undefined,
    }));
}

/**
 * approvals → 判据证据。**必须与 evidenceToolCalls 共用同一时间窗**。
 *
 * 旧实现只按 `session_id` 取全会话审批，而 toolCalls 走 `generationStart(runStartedAt)`
 * + `created_at >= start`：同一份证据快照里两条判据读两个时间窗。后果是
 * `approval.friction` 在长会话里永远读历史累计拒绝率（本轮判决被历史污染），
 * 且 `decided.length === 0 → unexec` 这条 C4 诚实分支几乎不可达 ——
 * 「本轮没发生审批」被伪装成「本轮摩擦率 X%」。
 *
 * 两个调用点（collectEvidence / currentEvidenceDigest）必须共用本函数：
 * 任一侧单独改口径都会让 exec 会话恒判「证据漂移」假红。
 * `flagPath` 仅供单测注入，生产调用不传。
 */
export function evidenceApprovals(
  deps: JudgeDeps,
  sessionId: string,
  runStartedAt?: number,
  flagPath?: string,
): JudgeEvidence['approvals'] {
  const start = generationStart(runStartedAt, flagPath);
  return deps.db.all<{ status: string; decision: string | null }>(
    `SELECT status, decision FROM approvals WHERE session_id = ?` +
      (start === undefined ? '' : ' AND created_at >= ?'),
    start === undefined ? [sessionId] : [sessionId, start],
  );
}

/**
 * 从 messages + tool_calls 装配 L2 输入。
 *
 * goal 只取**最后一条**非摘要用户消息，不拼接历史：
 *  - 用户此刻要什么，最后一条说了算；历史诉求已被更近的诉求覆盖；
 *  - 拼接会让长会话的目标无限膨胀并最终超长，把整条语义判据拖成不可判
 *    （实测：十来轮对话就够 8000 字符）。
 */
export function collectSemanticEvidence(
  deps: JudgeDeps,
  sessionId: string,
  evidence: JudgeEvidence,
): SemanticEvidence {
  const goal = deps.db.get<{ content: string }>(
    `SELECT content FROM messages
     WHERE session_id = ? AND role = 'user' AND is_summary = 0
     ORDER BY seq DESC LIMIT 1`,
    [sessionId],
  );
  const turns = deps.db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM messages WHERE session_id = ? AND role = 'assistant'`,
    [sessionId],
  );
  const lastAssistant = deps.db.get<{ content: string }>(
    `SELECT content FROM messages
     WHERE session_id = ? AND role = 'assistant'
     ORDER BY seq DESC LIMIT 1`,
    [sessionId],
  );

  return buildSemanticEvidence({
    goal: goal?.content ?? '',
    finalAnswer: lastAssistant?.content ?? '',
    assistantTurns: turns?.n ?? 0,
    toolCalls: evidence.toolCalls,
    finishReason: evidence.finishReason,
  });
}

/**
 * DB 现况的 evidence digest。只用于「证据是否漂移」，
 * finishReason 这类运行期元数据不在 DB 里，沿用快照值（若没有则 unknown）。
 */
export function currentEvidenceDigest(
  deps: JudgeDeps,
  sessionId: string,
  snapshot: JudgeRunContextSnapshot | null,
): string {
  // 必须与 collectEvidence 用同一份映射（含 exit_code），否则 exec 会话的
  // digest 会与快照恒不相等，被判成「证据漂移」的假红。
  const runStartedAt = snapshot?.context?.runStartedAt ?? undefined;
  const toolCalls = evidenceToolCalls(deps, sessionId, runStartedAt);
  const approvals = evidenceApprovals(deps, sessionId, runStartedAt);
  const finishReason = snapshot?.context?.finishReason ?? snapshot?.finishReason ?? 'unknown';
  const semantic = deps.semantic
    ? semanticDigestPart(
        collectSemanticEvidence(deps, sessionId, {
          sessionId,
          finishReason,
          iteration: 0,
          tokenBudget: 0,
          usage: { promptTokens: 0, completionTokens: 0 },
          toolCalls,
          approvals,
          circuitOpened: false,
        }),
      )
    : null;
  return evidenceDigestOf({ toolCalls, approvals, semantic });
}

/** 装配复算快照（v2）：证据、阈值、金丝雀一并入库，供 replay 复算。 */
export function buildContext(
  deps: JudgeDeps,
  runtime: JudgeRuntimeContext,
  input: {
    profiles: LayerProfile[];
    summary: JudgeSummary;
    thresholds: L0Thresholds;
    canary: CanaryOutcome;
    evidence: JudgeEvidence;
    evidenceDigest: string;
    semantic: SemanticEvidence | null;
    /** 依赖当前仓库/沙箱、无法用快照证据重算的判据结论（工具纪律闸、代码修复族读数）。 */
    extraVerdicts: CriterionVerdict[];
  },
): JudgeRunContextSnapshot & JudgeRuntimeContext {
  const { profiles, summary, thresholds, canary, evidence, evidenceDigest, semantic, extraVerdicts } =
    input;
  const truncate =
    evidence.toolCalls.length > MAX_SNAPSHOT_TOOL_CALLS ||
    evidence.approvals.length > MAX_SNAPSHOT_APPROVALS;

  return {
    // ── 兼容旧读取方（历史测试与前端直接读顶层字段） ──────────────────
    ...runtime,
    // ── 复算快照（v2） ────────────────────────────────────────────────
    coverageVersion: COVERAGE_VERSION,
    judgeVersion: {
      rules: RULES_VERSION,
      coverage: COVERAGE_VERSION,
      assessor: deps.semantic?.id ?? null,
    },
    profiles,
    unavailableLayers: summary.unavailableLayers,
    towerCoverage: summary.towerCoverage,
    towerExecuted: summary.towerExecuted,
    towerTotal: summary.towerTotal,
    layerCoverage: summary.layerCoverage,
    thresholds,
    context: {
      finishReason: runtime.finishReason,
      iteration: runtime.iteration,
      tokenBudget: runtime.tokenBudget,
      usage: runtime.usage,
      circuitOpened: runtime.circuitOpened,
      runStartedAt: generationStart(runtime.runStartedAt),
    },
    canary: {
      status: canary.verdict.status,
      goodScore: canary.goodScore,
      badScore: canary.badScore,
    },
    evidence: truncate
      ? {
          digest: evidenceDigest,
          truncated: true,
          counts: { toolCalls: evidence.toolCalls.length, approvals: evidence.approvals.length },
        }
      : evidence,
    extraVerdicts,
    semantic: semantic ? { assessorId: deps.semantic?.id ?? 'rules.v1', evidence: semantic } : null,
    evidenceDigest,
    reasons: summary.reasons,
    requiredGaps: summary.requiredGaps,
    degraded: summary.degraded,
  };
}
