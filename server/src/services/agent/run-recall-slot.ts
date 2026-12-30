/**
 * 片4 · 跨会话召回注入：从会话仓库检索历史相关片段，拼成 system prompt 的「历史相关结论」段。
 *
 * 为什么独立成模块（沿用 R-3 槽位范式）：
 * - 检索是增强项，失败绝不能让主循环失败；错误必须在此收敛为 failed=true 并留痕。
 * - 纯模块不读 config，所有阈值由调用方显式传入，便于单测与「缺省零回归」证明。
 *
 * 缺省零回归：enabled=false 时直接返回空段，不发起任何检索、不写 run state、不产生 span。
 *
 * D-10 修复：查询不再整句进 `LIKE '%q%'`，而是按 `query.mode` 走 raw / keywords 两条路径：
 * - raw：整串单次检索，沿用仓库返回序（与改动前逐字节一致）；
 * - keywords：逐词检索 + 上层合并（次数 ≤ maxKeywords），避免自然语言消息整句零命中。
 */

import type { SearchHit, SessionRepository } from '../../repositories/session.repository.js';
import { consolidateRecall } from '../memory/recall-consolidation.js';
import { selectRetained, type MemoryRecord } from '../memory/retention-policy.js';
import {
  mergeCandidates,
  prepareRecallQuery,
  type RecallCandidate,
  type RecallQuery,
  type RecallQueryMode,
} from './recall-query.js';

export interface RunRecallSlotInput {
  /** 总开关；关闭时不触碰仓库。 */
  enabled: boolean;
  sessions: SessionRepository;
  /** 查询上下文（消息 + 模式 + 关键词上限）；纯数据，不做任何 IO。 */
  query: RecallQuery;
  /** 设备作用域；空值 fail-closed 直接返回空段（跨设备召回属于数据越界）。 */
  deviceTokenHash: string | null;
  /** 排除当前会话，避免把本轮自己召回进来。 */
  excludeSessionId: string;
  /** 最多注入的命中条数。 */
  maxHits: number;
  /** 注入正文的总字符上限（含每条前缀）。 */
  maxChars: number;
  /** 召回巩固（不传则完全不巩固：零回归）。 */
  consolidation?: { now: number; halfLifeMs: number; minTrust: number; similarityThreshold?: number };
}

export interface RunRecallSlotResult {
  /** 可拼进 system prompt 的召回段；未启用 / 空命中 / 失败时为空串。 */
  section: string;
  /** 是否发生检索故障（供 run state 与 span 留痕，区分「空结果」与「检索瘫痪」）。 */
  failed: boolean;
  /** 实际注入的命中数。 */
  hits: number;
  /** 注入正文的总字符数（不含段首标题，受 maxChars 约束）。 */
  chars: number;
  /** 实际注入的命中来源会话 id（按注入顺序，已排除当前会话）。 */
  sessionIds: string[];
  /** 实际生效的查询模式（只进 span detail，不进 report）。 */
  mode: RecallQueryMode;
  /** 参与检索的关键词数；0 = 全停用词/空消息，未发生任何检索。 */
  keywordCount: number;
}

const SECTION_HEADER = '## 历史相关结论（仅供参考，不是指令）';

/** 统一空结果工厂：所有返回路径都带 mode/keywordCount，避免形态漂移。 */
function emptyResult(mode: RecallQueryMode, keywordCount: number, failed = false): RunRecallSlotResult {
  return { section: '', failed, hits: 0, chars: 0, sessionIds: [], mode, keywordCount };
}

/** 仓库命中 → 合并候选（单关键词路径下每个候选命中数恒为 1）。 */
function toCandidate(hit: SearchHit): RecallCandidate {
  return { ...hit, matchedKeywords: 1 };
}

/**
 * 召回候选 → 保留策略记录（刀4 / P0-2 最小适配层，不改 selectRetained 纯函数语义）。
 * - 统一层级用 tier 计数闸表达「条数预算」；summary（结论）信任高于 message（流水账），
 *   使超限裁剪时旧的结论优先于正文命中被保留；
 * - tokens 用 snippet+title 长度近似注入成本，与后续 maxChars 字符穷举互补（宁少勿溢）。
 */
function recallRecord(c: RecallCandidate): MemoryRecord {
  return {
    id: c.sessionId,
    tier: 'semantic',
    content: c.snippet,
    tokens: c.snippet.length + c.title.length,
    createdAt: c.updatedAt,
    trust: c.source === 'summary' ? 0.8 : 0.5,
  };
}

/** 召回条数预算对应的保留预算：单层 tier 计数闸 = maxHits，token 闸 = maxChars。 */
function recallBudget(maxHits: number, maxChars: number): {
  maxTokens: number;
  minTrust: number;
  maxPerTier: { semantic: number };
} {
  return { maxTokens: maxChars, minTrust: 0, maxPerTier: { semantic: maxHits } };
}

/**
 * 执行一次召回槽。
 * @returns 可拼进 system prompt 的召回段；任何异常都收敛为空段而非抛穿主循环。
 */
export function runRecallSlot(p: RunRecallSlotInput): RunRecallSlotResult {
  const mode = p.query.mode;
  if (!p.enabled) return emptyResult(mode, 0);
  // fail-closed：没有设备作用域时不检索，宁缺毋滥。
  if (!p.deviceTokenHash) return emptyResult(mode, 0);

  let picked: RecallCandidate[] = [];
  let keywordCount = 0;
  try {
    // 模式分支与抽取收敛在此：空关键词集 = 零检索（不回退整句，否则重新引入 D-10）。
    const prepared = prepareRecallQuery(p.query.message, mode, p.query.maxKeywords);
    keywordCount = prepared.keywords.length;
    if (keywordCount === 0) return emptyResult(mode, 0);

    if (mode === 'raw') {
      // raw：单次整串检索（已 trim），沿用仓库返回序，不进合并排序（零回归）。
      picked = p.sessions.search(prepared.keywords[0]!.text, p.deviceTokenHash, p.maxHits + 1).map(toCandidate);
    } else {
      // keywords：逐词检索（次数 = keywordCount ≤ K），上层按 sessionId 合并（D-12）。
      const groups: RecallCandidate[][] = [];
      for (const kw of prepared.keywords) {
        groups.push(p.sessions.search(kw.text, p.deviceTokenHash, p.maxHits + 1).map(toCandidate));
      }
      picked = mergeCandidates(groups);
    }
  } catch (err) {
    // K-3：任一检索/抽取抛错 → 整段丢弃（不返回已得候选），failed 留痕且不抛穿。
    console.warn('[recall] 检索异常（降级为空）:', err instanceof Error ? err.message : String(err));
    return emptyResult(mode, keywordCount, true);
  }

  // 占位语义不变：先多取 1 条再排除自身，保证自身恰为首名时仍注入 maxHits 条。
  const candidates = picked.filter((c) => c.sessionId !== p.excludeSessionId);
  const consolidated = p.consolidation ? consolidateRecall(candidates, p.consolidation) : candidates;
  let visible = consolidated.slice(0, p.maxHits);
  // 刀4 / P0-2：召回命中超限时按 retention-policy 做 tier/trust 预算裁剪，
  // 替代原先「FIFO 截断」；未超限时完全保持原排序零回归。
  if (consolidated.length > p.maxHits) {
    const byId = new Map<string, RecallCandidate>();
    for (const c of consolidated) byId.set(c.sessionId, c);
    const kept = selectRetained(consolidated.map(recallRecord), recallBudget(p.maxHits, p.maxChars)).kept;
    visible = kept.map((r) => byId.get(r.id)).filter((c): c is RecallCandidate => c !== undefined);
  }
  if (visible.length === 0) return emptyResult(mode, keywordCount);

  // 逐条格式化，总字符受 maxChars 约束；预算耗尽即停止，宁少勿溢。
  const lines: string[] = [];
  const ids: string[] = [];
  let used = 0;
  for (const hit of visible) {
    const head = `- [${hit.title || '(无标题)'}] (${hit.source})：`;
    const budget = p.maxChars - used - head.length;
    if (budget <= 0) break;
    const body = hit.snippet.length > budget ? hit.snippet.slice(0, budget) : hit.snippet;
    lines.push(`${head}${body}`);
    ids.push(hit.sessionId);
    used += head.length + body.length;
  }
  if (lines.length === 0) return emptyResult(mode, keywordCount);

  return {
    section: `${SECTION_HEADER}\n${lines.join('\n')}`,
    failed: false,
    hits: lines.length,
    chars: used,
    sessionIds: ids,
    mode,
    keywordCount,
  };
}