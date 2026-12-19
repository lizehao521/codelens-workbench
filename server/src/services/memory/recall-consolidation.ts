/**
 * A 项·召回巩固纯函数：把召回候选接入 Memory 飞轮的 consolidate / shouldForget。
 *
 * 复用既有纯函数，不重写合并或衰减逻辑：
 * - 候选 → MemoryRecord 的口径与 run-recall-slot.ts 的 recallRecord 一致
 *   （tier='semantic'，summary 信任 0.8 / message 0.5，createdAt=updatedAt，content=snippet）；
 * - 合并交给 consolidate（同 tier 内 Jaccard 相似度传递闭包）；
 * - 陈旧低信任交给 shouldForget（半衰期衰减 + minTrust 闸门）。
 *
 * 纯函数：不修改入参，空输入返回空数组，决策可复算。
 */

import type { RecallCandidate } from '../agent/recall-query.js';
import type { MemoryRecord } from './retention-policy.js';
import { consolidate, shouldForget } from './memory-consolidation.js';

export interface ConsolidateRecallOptions {
  /** 当前时间戳（ms），用于衰减判定。 */
  now: number;
  /** 信任半衰期（ms）。 */
  halfLifeMs: number;
  /** 衰减后信任低于该值即遗忘。 */
  minTrust: number;
  /** Jaccard 相似度阈值，达到即视为同一条记忆；默认沿用 consolidate 的 0.6。 */
  similarityThreshold?: number;
}

/**
 * 召回候选 → 保留策略记录（与 recallRecord 同口径，仅在此复用为内部适配层）。
 */
function toMemoryRecord(candidate: RecallCandidate, index: number): MemoryRecord {
  return {
    // 用索引做 id：合并组里是「不同会话」的候选，sessionId 不唯一也不代表组归属。
    id: `#${index}`,
    tier: 'semantic',
    content: candidate.snippet,
    tokens: candidate.snippet.length + candidate.title.length,
    createdAt: candidate.updatedAt,
    trust: candidate.source === 'summary' ? 0.8 : 0.5,
  };
}

/**
 * 巩固召回候选：合并同 tier 近似内容，再过滤陈旧低信任。
 *
 * 回映射规则：sessionId 取该组最早 createdAt 那条；其余字段
 * （title / project / updatedAt / source / snippet / matchedKeywords）
 * 取该组 content 最长那条的值，与 consolidate 的组内代表选择保持一致。
 */
export function consolidateRecall(
  candidates: readonly RecallCandidate[],
  opts: ConsolidateRecallOptions,
): RecallCandidate[] {
  if (candidates.length === 0) return [];

  const records = candidates.map(toMemoryRecord);
  const { records: consolidated, mergedGroups } = consolidate(records, {
    similarityThreshold: opts.similarityThreshold,
  });

  // 组归属只能由 mergedGroups 给出：组内成员是不同会话，靠 sessionId 回查必错。
  const groupOf = new Map<string, number[]>();
  for (const ids of mergedGroups) {
    const indexes = ids.map((id) => Number(id.slice(1)));
    for (const id of ids) groupOf.set(id, indexes);
  }

  const kept: RecallCandidate[] = [];
  for (const record of consolidated) {
    if (shouldForget(record, opts)) continue;
    kept.push(toRecallCandidate(record, candidates, groupOf));
  }
  if (kept.length === 0) return [];

  return kept;
}

/**
 * 合并后的记录 → 召回候选。
 * - sessionId / createdAt 来自合并记录（组内最早 createdAt）；
 * - 其余字段取原组中 content 最长（即 snippet 最长）那条的值。
 */
function toRecallCandidate(
  record: MemoryRecord,
  candidates: readonly RecallCandidate[],
  groupOf: Map<string, number[]>,
): RecallCandidate {
  const indexes = groupOf.get(record.id) ?? [Number(record.id.slice(1))];
  const group = indexes
    .map((index) => candidates[index])
    .filter((candidate): candidate is RecallCandidate => candidate !== undefined);
  if (group.length === 0) {
    // 不应发生：record.id 来自候选索引。fail-closed 返回最小形态。
    return {
      sessionId: record.id,
      matchedKeywords: 1,
      source: 'message',
      updatedAt: record.createdAt,
      snippet: record.content,
      title: '',
      project: '',
    };
  }

  const earliest = group.reduce((acc, candidate) =>
    candidate.updatedAt < acc.updatedAt ? candidate : acc,
  );
  const longest = group.reduce((acc, candidate) =>
    candidate.snippet.length > acc.snippet.length ? candidate : acc,
  );

  return {
    sessionId: earliest.sessionId,
    matchedKeywords: longest.matchedKeywords,
    source: longest.source,
    updatedAt: longest.updatedAt,
    snippet: longest.snippet,
    title: longest.title,
    project: longest.project,
  };
}
