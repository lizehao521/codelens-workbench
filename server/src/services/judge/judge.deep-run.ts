/**
 * judge.deep-run.ts — 深判「执行与定档落库」模块（NEW39 / R25-02 第五刀）。
 *
 * 这是什么：在拿到已解析的 DeepTarget 后，执行幂等复用 → L0/L1/L3 重跑 →
 * L2 LLM 深判（本地计时器权威）→ 定档 → 一次性事务落库。
 *
 * 为何单独存在：judge.deep.ts 的 runDeep 主体 288 行，超出 300 行棘轮。执行部分
 * 依赖仓储写入但不依赖服务并发状态，切成独立文件后主文件只留编排。
 *
 * 谁调用：judge.deep.ts 的 runDeep。并发闸（in_flight / busy）不在这里产生，
 * 保留在 JudgeService.judgeDeep，保证拒绝语义不变。
 */
import { L0_CRITERIA, resolveThresholds } from './criteria.js';
import { runCanary } from './canary.js';
import { summarize } from './summarize.js';
import { encodeSnapshot } from './snapshot-codec.js';
import {
  COVERAGE_VERSION,
  RULES_VERSION,
  parseContextSnapshot,
  type JudgeRunContextSnapshot,
} from './replay.js';
import {
  assessDeep,
  DEEP_ASSESSOR_ID,
  DEEP_CRITERION,
  type DeepAssessOutcome,
} from './deep-assessor.js';
import { adversarialClaimEvidence } from './red-team.js';
import {
  DEFAULT_LAYER_PROFILES,
  type CriterionVerdict,
  type LayerProfile,
} from './types.js';
import { clampTimeout, type DeepKeySource, type DeepProviderFingerprint } from './judge.contract.js';
import type { JudgeRepository, JudgeRunRow } from '../../repositories/judge.repository.js';
import type { JudgeDeepOptions, JudgeDeepResult } from './judge.contract.js';
import type { JudgeDeps } from './judge.service.js';
import type { DeepTarget } from './judge.deep-target.js';

export interface DeepRunContext {
  deps: JudgeDeps;
  repo: JudgeRepository;
  runId: number;
  row: JudgeRunRow;
  snapshot: JudgeRunContextSnapshot;
  opts: JudgeDeepOptions;
}

/** 在已解析目标上执行深判，并写出一行派生判决。 */
export async function runDeepWithTarget(
  ctx: DeepRunContext,
  target: DeepTarget,
): Promise<JudgeDeepResult> {
  const { deps, repo, runId, row, snapshot, opts } = ctx;
  const { providerId, model, baseUrl, apiKey, semantic, evidence, fingerprint } = target;

  // ── 幂等：同键成功过就直接复用，不再花钱 ────────────────────────────────
  if (!opts.force) {
    const reusableRunId = findReusableDeep(repo, runId, providerId, model, fingerprint.keySource);
    if (reusableRunId !== null) {
      const existing = repo.getRun(reusableRunId);
      const existingSnapshot = parseContextSnapshot(existing?.context_json ?? null) as
        | (JudgeRunContextSnapshot & { deep?: { provider?: DeepProviderFingerprint } })
        | null;
      return {
        status: 'reused',
        parentRun: runId,
        runId: reusableRunId,
        reused: true,
        wroteRow: false,
        tier: 'deep',
        deep: {
          assessorId: DEEP_ASSESSOR_ID,
          model: existingSnapshot?.deep?.provider?.model ?? model,
          provider: existingSnapshot?.deep?.provider ?? fingerprint,
          promptTemplateVersion: 1,
          evidenceDigest: existingSnapshot?.evidenceDigest ?? '',
          usage: { promptTokens: 0, completionTokens: 0 },
          latencyMs: 0,
        },
        verdict: existing?.verdict,
        score: existing?.score,
        coverage: existing?.coverage,
        reasons: [],
        verdicts: repo.listVerdicts(reusableRunId).map((v) => ({
          layer: v.layer,
          criterion: v.criterion,
          status: v.status,
          ...(v.score === null ? {} : { score: v.score }),
          ...(v.detail === null ? {} : { detail: v.detail }),
        })),
      };
    }
  }

  // ── L0 / L1 / L3：用快照重跑，保证与 replay 同一条计算路径 ───────────────
  const thresholds = snapshot.thresholds ?? resolveThresholds(null);
  const canary = runCanary(thresholds, L0_CRITERIA, deps.semantic);
  const l0Trusted = canary.verdict.status === 'pass';
  const l0 = L0_CRITERIA.map((fn) => fn(evidence, thresholds)).map((v) =>
    l0Trusted
      ? v
      : {
          ...v,
          status: 'unexec' as const,
          detail: `L0 判据未通过金丝雀自证，本结论作废：${v.detail ?? ''}`.trim(),
        },
  );

  // ── L2：真·LLM 深判。超时是「本地计时器权威」，adapter 自带的 60s 太慢。 ──
  const timeoutMs = clampTimeout(opts.timeoutMs);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  timer.unref?.();
  let outcome: DeepAssessOutcome;
  try {
    outcome = await assessDeep(semantic.evidence, {
      signal: controller.signal,
      model,
      provider: providerId,
      baseUrl,
      apiKey,
    });
  } finally {
    clearTimeout(timer);
  }

  // 超时的定性权归本地计时器，不归 adapter：它只会说「signal aborted」，
  // 分不清是我们叫停还是别的原因。而「超时」与「被中止」对复盘是两件事。
  if (timedOut && outcome.verdict.status === 'unexec') {
    outcome = {
      verdict: {
        layer: 'L2',
        criterion: DEEP_CRITERION,
        status: 'unexec',
        detail: `failure=timeout；深判超过 ${timeoutMs}ms 未返回，已中止`,
      },
      meta: { ...outcome.meta, failure: 'timeout' },
    };
  }

  // 深判行必须 fail-closed：L2 一旦可用就是必需层，否则 unexec 会被放过成 pass。
  const profiles: LayerProfile[] = (snapshot.profiles ?? DEFAULT_LAYER_PROFILES).map((p) =>
    p.layer === 'L2'
      ? {
          layer: 'L2' as const,
          available: true,
          required: true,
          reason: null,
          detail: `deep:${DEEP_ASSESSOR_ID}`,
        }
      : p,
  );

  // 深判行同样要跑 L3：一次「声称做了但其实没做」不会因为换了 L2 实现就消失。
  const verdicts: CriterionVerdict[] = [
    ...l0,
    canary.verdict,
    outcome.verdict,
    adversarialClaimEvidence(evidence, semantic.evidence),
  ];
  const summary = summarize(verdicts, profiles);

  const context = {
    ...snapshot.context,
    coverageVersion: COVERAGE_VERSION,
    judgeVersion: { rules: RULES_VERSION, coverage: COVERAGE_VERSION, assessor: DEEP_ASSESSOR_ID },
    profiles,
    unavailableLayers: summary.unavailableLayers,
    towerCoverage: summary.towerCoverage,
    towerExecuted: summary.towerExecuted,
    towerTotal: summary.towerTotal,
    layerCoverage: summary.layerCoverage,
    thresholds,
    context: snapshot.context,
    canary: { status: canary.verdict.status, goodScore: canary.goodScore, badScore: canary.badScore },
    evidence,
    // 这里必须写 DEEP_ASSESSOR_ID：replay 靠它识别「这是 LLM 判的、不可复算」，
    // 写成 rules.v1 会让 replay 用规则重算，碰巧同结论时会谎称 reproduced。
    semantic: { assessorId: DEEP_ASSESSOR_ID, evidence: semantic.evidence },
    evidenceDigest: snapshot.evidenceDigest,
    reasons: summary.reasons,
    requiredGaps: summary.requiredGaps,
    degraded: summary.degraded,
    parentRun: runId,
    deep: {
      assessorId: DEEP_ASSESSOR_ID,
      promptTemplateVersion: outcome.meta.promptTemplateVersion,
      provider: fingerprint,
      temperature: 0,
      usage: outcome.meta.usage,
      latencyMs: outcome.meta.latencyMs,
      failure: outcome.meta.failure ?? null,
      reason: outcome.meta.unknownReason ?? null,
      injectionSuspected: outcome.meta.injectionSuspected ?? false,
    },
  };

  // 一次事务写两处：run 行与 8 条判据要么一起进去，要么都不进去。
  const newRunId = deps.db.transaction(() => {
    const id = repo.insertRun({
      sessionId: row.session_id,
      verdict: summary.verdict,
      score: summary.score,
      coverage: summary.coverage,
      executed: summary.executed,
      total: summary.total,
      contextJson: encodeSnapshot(context),
      parentRun: runId,
    });
    repo.insertVerdicts(id, row.session_id, verdicts);
    return id;
  });

  return {
    status: outcome.verdict.status === 'unexec' ? 'unexec' : 'ok',
    parentRun: runId,
    runId: newRunId,
    reused: false,
    wroteRow: true,
    tier: 'deep',
    failure: outcome.meta.failure,
    deep: { ...outcome.meta, provider: fingerprint },
    verdict: summary.verdict,
    score: summary.score,
    coverage: summary.coverage,
    reasons: summary.reasons,
    verdicts,
  };
}

/**
 * 找可复用的深判行：同父行 + 同 assessor 版本 + 同 provider/model + 同凭证来源。
 * 凭证来源要进键：用别人的 key 与用服务端 key 得到的结果，不该互相顶替。
 */
function findReusableDeep(
  repo: JudgeRepository,
  runId: number,
  providerId: string,
  model: string,
  keySource: DeepKeySource,
): number | null {
  for (const candidate of repo.listDeepRuns(runId)) {
    const snap = parseContextSnapshot(candidate.context_json) as
      | (JudgeRunContextSnapshot & { deep?: { assessorId?: string; provider?: Partial<DeepProviderFingerprint> } })
      | null;
    const deep = snap?.deep;
    if (!deep?.assessorId || deep.assessorId !== DEEP_ASSESSOR_ID) continue;
    const fp = deep.provider;
    if (!fp) continue;
    if (fp.providerId !== providerId || fp.model !== model || fp.keySource !== keySource) continue;
    const l2 = repo.listVerdicts(candidate.id).find((v) => v.criterion === DEEP_CRITERION);
    // 只有「真的判出了结论」才算可复用；失败的行允许重试。
    if (l2 && l2.status !== 'unexec') return candidate.id;
  }
  return null;
}