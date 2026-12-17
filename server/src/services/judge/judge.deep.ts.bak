/**
 * 深判的「定档与落库」模块（R25-02 第四刀，NEW36）。
 *
 * 从 judge.service.ts 搬出：runDeep（深判主流程 + 定档 + 事务落库）与
 * findReusableDeep（幂等键查找）。二者只依赖 deps 与 repo，不碰服务的并发状态，
 * 因此可以外提为纯函数；并发闸与快照加载留在 JudgeService.judgeDeep。
 */
import { generationStart } from '../rsi/controlled-release.js';
import {
  JudgeRepository,
  type JudgeRunRow,
} from '../../repositories/judge.repository.js';
import {
  L0_CRITERIA,
  resolveThresholds,
} from './criteria.js';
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
import { resolveBaseUrl } from '../../providers/registry.js';
import {
  DEFAULT_LAYER_PROFILES,
  type CriterionVerdict,
  type JudgeEvidence,
  type LayerProfile,
} from './types.js';
import {
  clampTimeout,
  hostOf,
  type DeepKeySource,
  type DeepModelSource,
  type DeepProviderFingerprint,
  type JudgeDeepOptions,
  type JudgeDeepResult,
} from './judge.contract.js';
import { JudgeDeps } from './judge.service.js';

export async function runDeep(
  deps: JudgeDeps,
  repo: JudgeRepository,
    runId: number,
    row: JudgeRunRow,
    snapshot: JudgeRunContextSnapshot,
    opts: JudgeDeepOptions,
  ): Promise<JudgeDeepResult> {
    const base = { parentRun: runId, tier: 'deep' as const, reused: false, wroteRow: false };

    const semantic = snapshot.semantic;
    if (!semantic) {
      return {
        ...base,
        status: 'unexec',
        runId: null,
        deep: null,
        failure: 'original_not_eligible',
        reasons: ['original_not_eligible'],
      };
    }

    // 证据被截断时无法深判：用片段去评判会得到看似合法、实则无据的结论。
    const evidence = snapshot.evidence as JudgeEvidence & { truncated?: boolean };
    if (evidence.truncated) {
      return {
        ...base,
        status: 'unexec',
        runId: null,
        deep: null,
        failure: 'original_not_eligible',
        reason: 'evidence_truncated',
        reasons: ['evidence_truncated'],
      };
    }

    // ── 凭证：客户端优先，服务端兜底。二者都没有就是「没配」，不是「请求错」。 ──
    const clientKey = (opts.apiKey ?? '').trim();
    const serverKey = (deps.serverApiKey ?? '').trim();
    const apiKey = clientKey || serverKey;
    const keySource: DeepKeySource = clientKey ? 'client' : 'server';
    if (!apiKey) {
      return {
        ...base,
        status: 'unexec',
        runId: null,
        deep: null,
        failure: 'not_configured',
        reason: 'no_server_credential',
        reasons: ['no_server_credential'],
      };
    }

    // ── provider / model / baseUrl（会话优先，env 兜底） ─────────────────────
    const session = deps.db.get<{ provider: string; model: string }>(
      `SELECT provider, model FROM sessions WHERE id = ?`,
      [row.session_id],
    );
    // 会话里的 provider 可能是 demo/placeholder（演示 / 内存库），用 env 兜底。
    const providerId =
      (opts.provider ?? '').trim() ||
      (session?.provider && session.provider !== 'demo' ? session.provider.trim() : '') ||
      deps.deepAssessorProvider?.trim() ||
      '';
    const model =
      (opts.model ?? '').trim() ||
      (session?.model && session.model !== 'demo-model' ? session.model.trim() : '') ||
      deps.deepAssessorModel?.trim() ||
      '';
    const modelSource: DeepModelSource =
      (opts.model ?? '').trim()
        ? 'request'
        : session?.model && session.model !== 'demo-model'
          ? 'session'
          : 'env';
    let baseUrl = (opts.baseUrl ?? '').trim() || deps.deepAssessorBaseUrl?.trim() || '';
    if (!baseUrl && providerId) {
      try { baseUrl = resolveBaseUrl(providerId); } catch { /* provider 不在目录，继续走 custom 兜底 */ }
    }

    if (!providerId || !model) {
      return {
        ...base,
        status: 'unexec',
        runId: null,
        deep: null,
        failure: 'not_configured',
        reason: 'no_provider_or_model',
        reasons: ['no_provider_or_model'],
      };
    }
    if (!baseUrl) {
      // sessions 表不存 baseUrl，custom 会话事后必然拿不到地址 —— 这是常态不是异常。
      return {
        ...base,
        status: 'unexec',
        runId: null,
        deep: null,
        failure: 'not_configured',
        reason: 'custom_baseurl_unknown',
        reasons: ['custom_baseurl_unknown'],
      };
    }

    const fingerprint: DeepProviderFingerprint = {
      providerId,
      model,
      baseUrlHost: hostOf(baseUrl),
      keySource,
      modelSource,
    };

    // ── 幂等：同键成功过就直接复用，不再花钱 ────────────────────────────────
    if (!opts.force) {
      const reusableRunId = findReusableDeep(repo, runId, providerId, model, keySource);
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
