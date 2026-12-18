/**
 * judge.deep-target.ts — 深判「目标解析」模块（NEW39 / R25-02 第五刀）。
 *
 * 这是什么：把一次深判请求解析成可执行的 DeepTarget —— provider / model / baseUrl
 * 的优先级判定、凭证来源、快照可判性早退、以及落库用的 provider 指纹。
 *
 * 为何单独存在：judge.deep.ts 原本 368 行超出 300 行棘轮。解析部分只依赖 deps 与
 * 快照，不触碰仓储写入与并发状态，因此可以切成独立纯逻辑单元；拆分后 runDeep 只做
 * 「解析 → 委托」的薄门面。
 *
 * 谁调用：judge.deep.ts 的 runDeep（编排入口）。本文件不抛异常：不可判一律返回
 * `{ ok:false, result: unexec(...) }`，由调用方原样返回，保证既有早退语义逐字不变。
 */
import { hostOf } from './judge.contract.js';
import { resolveBaseUrl } from '../../providers/registry.js';
import type {
  DeepKeySource,
  DeepModelSource,
  DeepProviderFingerprint,
  JudgeDeepOptions,
  JudgeDeepResult,
} from './judge.contract.js';
import type { JudgeRepository, JudgeRunRow } from '../../repositories/judge.repository.js';
import type { JudgeRunContextSnapshot } from './replay.js';
import type { JudgeEvidence } from './types.js';
import type { JudgeDeps } from './judge.service.js';

export interface DeepTargetInput {
  deps: JudgeDeps;
  runId: number;
  row: JudgeRunRow;
  snapshot: JudgeRunContextSnapshot;
  opts: JudgeDeepOptions;
}

/** 解析成功后的执行目标：凭证只留在内存，指纹不含 apiKey。 */
export interface DeepTarget {
  providerId: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  semantic: NonNullable<JudgeRunContextSnapshot['semantic']>;
  evidence: JudgeEvidence & { truncated?: boolean };
  fingerprint: DeepProviderFingerprint;
}

export type DeepTargetResolution =
  | { ok: true; target: DeepTarget }
  | { ok: false; result: JudgeDeepResult };

/** 统一的不可判返回：所有早退分支共用同一形状，避免搬运时字段漂移。 */
function unexec(
  runId: number,
  failure: string,
  reasons: string[],
  reason?: string,
): JudgeDeepResult {
  return {
    parentRun: runId,
    tier: 'deep' as const,
    reused: false,
    wroteRow: false,
    status: 'unexec',
    runId: null,
    deep: null,
    failure,
    ...(reason === undefined ? {} : { reason }),
    reasons,
  };
}

/** 解析深判目标；不可判时返回 unexec 结果而不抛异常。 */
export function resolveDeepTarget(input: DeepTargetInput): DeepTargetResolution {
  const { deps, runId, row, snapshot, opts } = input;

  const semantic = snapshot.semantic;
  if (!semantic) {
    return {
      ok: false,
      result: unexec(runId, 'original_not_eligible', ['original_not_eligible']),
    };
  }

  // 证据被截断时无法深判：用片段去评判会得到看似合法、实则无据的结论。
  const evidence = snapshot.evidence as JudgeEvidence & { truncated?: boolean };
  if (evidence.truncated) {
    return {
      ok: false,
      result: unexec(
        runId,
        'original_not_eligible',
        ['evidence_truncated'],
        'evidence_truncated',
      ),
    };
  }

  // ── 凭证：客户端优先，服务端兜底。二者都没有就是「没配」，不是「请求错」。 ──
  // 服务端 key 只允许发往服务端自己配置的地址（或可信 provider 目录解析出的地址）：
  // 客户端自带 baseUrl 时绝不能回退服务端 key，否则等于把服务端 key 发到任意 URL。
  const clientKey = (opts.apiKey ?? '').trim();
  const serverKey = (deps.serverApiKey ?? '').trim();
  const requestedBaseUrl = (opts.baseUrl ?? '').trim();
  const serverBaseUrl = (deps.deepAssessorBaseUrl ?? '').trim();
  const mayUseServerKey = requestedBaseUrl === '' || requestedBaseUrl === serverBaseUrl;
  const apiKey = clientKey || (mayUseServerKey ? serverKey : '');
  const keySource: DeepKeySource = clientKey ? 'client' : 'server';
  if (!apiKey) {
    return {
      ok: false,
      result: unexec(
        runId,
        'not_configured',
        ['no_server_credential'],
        mayUseServerKey ? 'no_server_credential' : 'client_baseurl_requires_client_key',
      ),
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
    try {
      baseUrl = resolveBaseUrl(providerId);
    } catch {
      /* provider 不在目录，继续走 custom 兜底 */
    }
  }

  if (!providerId || !model) {
    return {
      ok: false,
      result: unexec(
        runId,
        'not_configured',
        ['no_provider_or_model'],
        'no_provider_or_model',
      ),
    };
  }
  if (!baseUrl) {
    // sessions 表不存 baseUrl，custom 会话事后必然拿不到地址 —— 这是常态不是异常。
    return {
      ok: false,
      result: unexec(
        runId,
        'not_configured',
        ['custom_baseurl_unknown'],
        'custom_baseurl_unknown',
      ),
    };
  }

  const fingerprint: DeepProviderFingerprint = {
    providerId,
    model,
    baseUrlHost: hostOf(baseUrl),
    keySource,
    modelSource,
  };

  return {
    ok: true,
    target: { providerId, model, baseUrl, apiKey, semantic, evidence, fingerprint },
  };
}