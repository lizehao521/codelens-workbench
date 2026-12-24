/**
 * 环境残留过滤（「伪待办」判据）—— 把一次性环境事故挡在待批队列之外。
 *
 * 为什么需要：backlog 里几乎每一条「Run 错误」都只是一次**事故痕**，不等于一件该做的活。
 * 旧上游地址 / 临时回环端口 / 一次超时 若各成一条待批提案，队列只剩噪音 → 「自生工作」报废。
 * 「这一类失败在反复」由聚合源（run-health / tool-health / token-trend）回答，而不是逐条事故。
 *
 * ── 判据表（可组合：各判据得分相加，score >= DROP_SCORE(2) → 判为伪待办，不进候选）──
 *   +2  env-residue   文案命中断定的一次性环境事故（清单 ENV_RESIDUE_PATTERNS）：
 *                       · 临时回环端口 `127.0.0.1:NNNN`（每次重起上游都会变，无从下手）
 *                       · 无法连接上游 / fetch failed / 请检查网络/代理（网络瞬断）
 *                       · 上游（host）在 Ns 内没有响应（超时）
 *                       · 上游服务返回错误 / 上游（host）不认识这个模型（对端一次性状态）
 *   +2  transient     文案命中 Run / 模型端的一次性失败（清单 TRANSIENT_PATTERNS）：
 *                       · 超时 / 未返回 / 返回空内容 / 返回空响应
 *                       · 不是合法 JSON / invalid_json / 槽位降级 / stream_interrupted
 *                       · 上游 HTTP 4xx-5xx / 限速 429 / stale_swept
 *   +1  stale         条目时间（updatedAt ?? createdAt）早于 now - STALE_DAYS(30) —— 过时
 *   +1  thin-evidence 缺陷数组为空，或只有 1 条且没有 location（孤证无定位，无从下手）
 *
 * ── 误杀可控的取舍（明知会说「为什么不直接按时间杀」）──
 *   · stale 单独**不弃**（score=1）：旧账本里还躺着真该做却一直没人动的活，时间不是罪的证据。
 *   · 有实据的条目（多条缺陷 / 带 location）即使过时也留下，只要文案不是事故痕。
 *   · 事故痕（env-residue / transient）单独就弃：它们不是「该修的逻辑」，修也修不出来。
 *   · 过时与孤证同时命中（1+1=2）才弃 —— 又旧又无从下手，才够格判伪。
 *   · 判据全是纯函数（无 IO / 无时间副作用），可直接单测；阈值走 opts 可注入。
 *
 * 轮 20 · R20-C5（P-16）：导出面拼写修正（ResiduePatterun→ResiduePattern、
 * TRANSINTE_PATTERNS→TRANSIENT_PATTERNS、assesResidue→assessResidue、residu→residue、
 * 标签 upstreem-*→upstream-*、信号前缀 transiente:→transient:）。零行为变化：
 * 判据与阈值逐项一致，仅标识符/标签拼写不同。
 */

import type { ProposalCandidate } from './work-proposal.service.js';

/** 过时判据的天数上界（缺省）。 */
export const STALE_DAYS = 30;

/** 判为伪待办的分值线（缺省）。 */
export const DROP_SCORE = 2;

/** 一毫秒写作常量，判过时用。 */
const MS_PER_DAY = 86_400_000;

export interface ResiduePattern {
  /** 判据标签（落进 verdict.signals，便于日志/测试断言）。 */
  label: string;
  regex: RegExp;
}

/** 环境残留-硬：一次性环境事故（地址 / 端口 / 网络瞬断 / 对端状态）。 */
export const ENV_RESIDUE_PATTERNS: readonly ResiduePattern[] = [
  { label: 'loopback-port', regex: /127\.0\.0\.1:\d+/ },
  { label: 'upstream-unreachable', regex: /无法连接上游|fetch failed|请检查网络\/代理/ },
  { label: 'upstream-no-response', regex: /上游[^。\n]{0,40}内没有响应|没有响应（超时）/ },
  { label: 'upstream-error-http', regex: /上游服务返回错误|上游（[^）]+）不认识这个模型/ },
];

/** 事故痕-软（仍旧 +2）：Run / 模型端一次性失败文案。 */
export const TRANSIENT_PATTERNS: readonly ResiduePattern[] = [
  { label: 'timeout', regex: /超时|timeout/i },
  { label: 'no-return', regex: /未返回/ },
  { label: 'empty-reply', regex: /返回空内容|返回空响应/ },
  { label: 'invalid-json', regex: /不是合法 JSON|invalid_json/ },
  { label: 'slot-downgrade', regex: /降级:/ },
  { label: 'stream-interrupted', regex: /stream_interrupted|内容流中断/ },
  { label: 'upstream-4xx-5xx', regex: /HTTP\s*[45]\d\d/i },
  { label: 'rate-limit', regex: /限速|429/ },
  { label: 'stale-swept', regex: /stale_swept/ },
];

/** 一条 backlog 条目的可判面（从 RawBacklogEntry 取出来的最小集）。 */
export interface ResidueProbe {
  symptom?: string | null;
  defectsCount?: number;
  hasLocation?: boolean;
  updatedAt?: number | null;
  createdAt?: number | null;
}

export interface ResidueVerdict {
  /** true = 伪待办（不进候选）。 */
  residue: boolean;
  /** 判据得分合计。 */
  score: number;
  /** 命中的判据（如 ['env-residue:loopback-port', 'stale']）。 */
  signals: string[];
}

export interface ResidueOpts {
  /** 「现在」的毫秒时间（测试注入）；缺省 Date.now()。 */
  now?: number;
  staleDays?: number;
  dropScore?: number;
}

/** 逐条判伪待办：纯函数，无 IO。 */
export function assessResidue(probe: ResidueProbe, opts: ResidueOpts = {}): ResidueVerdict {
  const now = opts.now ?? Date.now();
  const staleDays = opts.staleDays ?? STALE_DAYS;
  const dropScore = opts.dropScore ?? DROP_SCORE;
  const text = probe.symptom ?? '';
  const signals: string[] = [];
  let score = 0;

  for (const pattern of ENV_RESIDUE_PATTERNS) {
    if (pattern.regex.test(text)) {
      score += 2;
      signals.push(`env-residue:${pattern.label}`);
      break;
    }
  }
  for (const pattern of TRANSIENT_PATTERNS) {
    if (pattern.regex.test(text)) {
      score += 2;
      signals.push(`transient:${pattern.label}`);
      break;
    }
  }

  const ts = probe.updatedAt ?? probe.createdAt ?? 0;
  if (ts > 0 && now - ts > staleDays * MS_PER_DAY) {
    score += 1;
    signals.push('stale');
  }
  const count = probe.defectsCount ?? 0;
  if (count === 0 || (count === 1 && probe.hasLocation !== true)) {
    score += 1;
    signals.push('thin-evidence');
  }
  return { residue: score >= dropScore, score, signals };
}

/** 同批候选去重（同 source+title 只留第一条）：多源/多模式撞题时先在这一层收口。 */
export function dedupCandidates(candidates: ProposalCandidate[]): ProposalCandidate[] {
  const seen = new Set<string>();
  const out: ProposalCandidate[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.source}\u0000${candidate.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}
