/**
 * C1 声明：Memory 飞轮——巩固（consolidation）与遗忘（forgetting）。
 *
 * 巩固把同 tier 下内容相近的记忆合并成一条，避免长期记忆只增不减；
 * 遗忘用半衰期模型把陈旧且低信任的记忆淘汰，pinned 永不遗忘。
 * 全部为纯函数：不修改入参，决策可判定、可复算。
 */

import type { MemoryRecord, MemoryTier } from './retention-policy.js';

export interface ConsolidationOptions {
  /** Jaccard 词集合相似度阈值，达到即视为同一条记忆。默认 0.6。 */
  similarityThreshold?: number;
}

export interface ConsolidationResult {
  /** 巩固后的记忆列表（未参与合并的记录原样保留引用）。 */
  records: MemoryRecord[];
  /** 被合并掉的 id 组，仅含长度 >= 2 的组；无合并时为空数组。 */
  mergedGroups: string[][];
}

const DEFAULT_SIMILARITY_THRESHOLD = 0.6;

/** 内容归一化：转小写、去标点，按空白切分为词集合。 */
function tokenize(content: string): Set<string> {
  const normalized = content.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/));
}

/** 词集合 Jaccard 相似度；任一集合为空时返回 0（空内容不视为近似）。 */
function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const smaller = a.size <= b.size ? a : b;
  const larger = a.size <= b.size ? b : a;
  for (const token of smaller) {
    if (larger.has(token)) intersection += 1;
  }
  return intersection / (a.size + b.size - intersection);
}

/**
 * 巩固：同 tier 内内容相似度 >= 阈值的记录合并为一组。
 *
 * 合并规则：id 取组内最早 createdAt 的那条；content 取组内最长；
 * tokens / trust 取最大值；createdAt 取最早；pinned 取组内任一为 true。
 * mergedGroups 记录每组被合并掉的 id（仅长度 >= 2 的组）。
 */
export function consolidate(
  records: readonly MemoryRecord[],
  opts?: ConsolidationOptions,
): ConsolidationResult {
  const threshold =
    opts?.similarityThreshold === undefined
      ? DEFAULT_SIMILARITY_THRESHOLD
      : opts.similarityThreshold;

  // 按 tier 分桶，只在同 tier 内做相似度传递闭包式的并查集合并。
  const byTier = new Map<MemoryTier, number[]>();
  records.forEach((record, index) => {
    const bucket = byTier.get(record.tier);
    if (bucket) bucket.push(index);
    else byTier.set(record.tier, [index]);
  });

  const parent = records.map((_, index) => index);
  function find(index: number): number {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[index]! !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  }
  function union(a: number, b: number): void {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  }

  const tokens = records.map((record) => tokenize(record.content));

  for (const indices of byTier.values()) {
    for (let i = 0; i < indices.length; i += 1) {
      const a = indices[i]!;
      for (let j = i + 1; j < indices.length; j += 1) {
        const b = indices[j]!;
        if (jaccardSimilarity(tokens[a]!, tokens[b]!) >= threshold) union(a, b);
      }
    }
  }

  const groups = new Map<number, number[]>();
  records.forEach((_, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (group) group.push(index);
    else groups.set(root, [index]);
  });

  const mergedGroups: string[][] = [];
  const consolidated: MemoryRecord[] = [];

  for (const indices of groups.values()) {
    const single = indices[0]!;
    if (indices.length === 1) {
      consolidated.push(records[single]!);
      continue;
    }

    const members = indices.map((index) => records[index]!);
    const [head] = members;
    if (!head) continue; // 不可能：indices.length > 1（保底守卫，同时给 reduce 提供初始值）
    const earliest = members.reduce((acc, record) => (record.createdAt < acc.createdAt ? record : acc), head);
    const longest = members.reduce((acc, record) => (record.content.length > acc.content.length ? record : acc), head);
    const maxTokens = members.reduce((max, record) => Math.max(max, record.tokens), 0);
    const maxTrust = members.reduce((max, record) => Math.max(max, record.trust), 0);
    const pinned = members.some((record) => Boolean(record.pinned));

    consolidated.push({
      id: earliest.id,
      tier: earliest.tier,
      content: longest.content,
      tokens: maxTokens,
      createdAt: earliest.createdAt,
      trust: maxTrust,
      ...(pinned ? { pinned: true } : {}),
    });
    mergedGroups.push(members.map((record) => record.id));
  }

  // 保持组内最早 createdAt 在前，输出顺序可复算。
  consolidated.sort((a, b) => a.createdAt - b.createdAt);

  return { records: consolidated, mergedGroups };
}

/**
 * 信任衰减：trust * 0.5^(age / halfLifeMs)，age = max(0, now - createdAt)。
 * halfLifeMs <= 0 时原样返回 trust；结果夹在 [0, 1]。
 */
export function decayTrust(record: MemoryRecord, now: number, halfLifeMs: number): number {
  if (!(halfLifeMs > 0)) return record.trust;
  const age = Math.max(0, now - record.createdAt);
  const decayed = record.trust * Math.pow(0.5, age / halfLifeMs);
  return Number.isFinite(decayed) ? Math.max(0, Math.min(1, decayed)) : 0;
}

export interface ForgetPolicy {
  /** 当前时间戳（ms）。 */
  now: number;
  /** 信任半衰期（ms）。 */
  halfLifeMs: number;
  /** 低于该信任值即遗忘。 */
  minTrust: number;
}

/**
 * 遗忘判定：pinned 永不遗忘；否则衰减后 trust < minTrust 时返回 true。
 */
export function shouldForget(record: MemoryRecord, policy: ForgetPolicy): boolean {
  if (Boolean(record.pinned)) return false;
  return decayTrust(record, policy.now, policy.halfLifeMs) < policy.minTrust;
}
