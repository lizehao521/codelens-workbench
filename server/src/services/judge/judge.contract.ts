/**
 * judge.contract.ts — 判据塔的契约层（NEW27 / R25-02 第一刀）。
 *
 * 从 judge.service.ts 抽出：纯常量、纯函数、深判类型契约。
 * 这些成员不持有实例状态、不访问 this，搬运不改变任何运行时行为。
 * judge.service.ts 保留 re-export，对外导入面不变。
 */

import type { CriterionVerdict, JudgeSummary } from './types.js';
import type { DeepAssessMeta } from './deep-assessor.js';
import { DEFAULT_INSIGHT_LIMIT, MAX_INSIGHT_LIMIT } from './insight.js';

/**
 * 快照里证据条数的上限：再大就不是判决快照，而是第二个 tool_calls 表。
 * 150 是实测折中：常见任务的工具调用量远低于它，而单条 run 的 context_json
 * 压缩后能稳定落在个位数 KB。
 */
export const MAX_SNAPSHOT_TOOL_CALLS = 150;
export const MAX_SNAPSHOT_APPROVALS = 200;

/** 深判超时：默认 20s，clamp 到 3–60s。adapter 自带的 60s 兜底太慢，本地计时器才是权威。 */
export function clampTimeout(ms?: number): number {
  if (ms === undefined || !Number.isFinite(ms)) return 20_000;
  return Math.min(60_000, Math.max(3_000, Math.trunc(ms)));
}

/** 只取 host：剥掉 userinfo / path / query —— 凭证可能藏在 https://user:pass@host/… 里。 */
export function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return 'invalid';
  }
}

/** 洞察视图的窗口上界：与 listRuns 同界，避免前端随手拉一个慢查询。 */
export function clampLimit(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_INSIGHT_LIMIT;
  return Math.min(MAX_INSIGHT_LIMIT, Math.max(1, Math.trunc(raw)));
}

/** L2 未接线时的判决：unexec 而非 pass，且理由写清「缺什么」。 */
export function unwiredL2(): CriterionVerdict {
  return {
    layer: 'L2',
    criterion: 'semantic.task_completion',
    status: 'unexec',
    detail: '语义判据需要 SemanticAssessor，当前进程未注入；按 C4 记为未执行而非通过',
  };
}

/** L3 恒为未执行：红队判据依赖 L2 且尚未接入。 */
export function unwiredL3(): CriterionVerdict {
  return {
    layer: 'L3',
    criterion: 'adversarial.claim_evidence_match',
    status: 'unexec',
    detail: '没有语义证据（最终回答），声明—证据一致性无从校验',
  };
}

/** 深判的凭据与模型来源。只记来源不记值 —— 事后能回答「谁跑的」，但不泄露凭证。 */
export type DeepKeySource = 'client' | 'server';
export type DeepModelSource = 'env' | 'request' | 'session';

/** 深判的 provider 指纹：进快照，但**永不含 apiKey**。 */
export interface DeepProviderFingerprint {
  providerId: string;
  model: string;
  /** 只取 host：会剥掉 userinfo/path/query —— 凭证可能藏在 URL 里。 */
  baseUrlHost: string;
  keySource: DeepKeySource;
  modelSource: DeepModelSource;
}

export interface JudgeDeepOptions {
  provider?: string;
  model?: string;
  baseUrl?: string;
  /** 只在内存中使用；绝不落快照、不落 detail、不落日志。 */
  apiKey?: string;
  force?: boolean;
  timeoutMs?: number;
}

/** 深判终局。`rejected` 表示被并发闸挡下，调用方应映射成 409/429。 */
export type JudgeDeepStatus = 'ok' | 'unexec' | 'reused' | 'rejected';

export interface JudgeDeepResult {
  status: JudgeDeepStatus;
  parentRun: number;
  /** 新写入（或复用）的判决行 id；未写行为 null。 */
  runId: number | null;
  reused: boolean;
  wroteRow: boolean;
  tier: 'deep';
  /** 深判失败/不可判的原因。 */
  failure?: string;
  reason?: string;
  rejected?: 'in_flight' | 'busy';
  deep: (Omit<DeepAssessMeta, 'provider'> & { provider: DeepProviderFingerprint }) | null;
  verdict?: JudgeSummary['verdict'];
  score?: number;
  coverage?: number;
  reasons: string[];
  verdicts?: CriterionVerdict[];
}
