/**
 * 判据 · recall-consolidation：召回巩固（合并近似 + 遗忘陈旧）的纯函数用例。
 *
 * 背景：consolidate / shouldForget 此前零调用点；本模块把它们接到召回候选上。
 * 用例用固定时间锚点（不用 Date.now），保证可复算、不随机器时钟漂移。
 */
import { describe, expect, it } from 'vitest';

import type { RecallCandidate } from '../src/services/agent/recall-query.js';
import { consolidateRecall } from '../src/services/memory/recall-consolidation.js';

function cand(overrides: Partial<RecallCandidate> = {}): RecallCandidate {
  return {
    sessionId: 's1',
    matchedKeywords: 1,
    source: 'summary',
    updatedAt: 1_000,
    snippet: 'deploy the api to production',
    title: '部署',
    project: 'p1',
    ...overrides,
  };
}

describe('consolidateRecall', () => {
  it('同 tier 两条近似 snippet 被合并成一条（结果只有一个 sessionId）', () => {
    const a = cand({ sessionId: 'a', snippet: 'deploy the api to production' });
    const b = cand({ sessionId: 'b', snippet: 'deploy the api to production now' });

    const kept = consolidateRecall([a, b], { now: 10_000, halfLifeMs: 86_400_000, minTrust: 0.1 });

    expect(kept).toHaveLength(1);
    expect(kept[0]!.sessionId).toBe('a'); // sessionId 取组内最早 createdAt
    // 其余字段取组内 content 最长那条：b 的 snippet 更长 → snippet 来自 b
    expect(kept[0]!.snippet).toBe('deploy the api to production now');
    expect(kept[0]!.title).toBe('部署');
  });

  it('陈旧低信任命中被 shouldForget 过滤（updatedAt 很早 + now 很大）', () => {
    const stale = cand({ sessionId: 'old', updatedAt: 0, source: 'message' });

    const kept = consolidateRecall([stale], { now: 100 * 86_400_000, halfLifeMs: 86_400_000, minTrust: 0.1 });

    expect(kept).toEqual([]);
  });

  it('高信任新命中保留（summary 源 + 短时间距）', () => {
    const fresh = cand({ sessionId: 'new', updatedAt: 9_900_000, source: 'summary' });

    const kept = consolidateRecall([fresh], { now: 10_000_000, halfLifeMs: 86_400_000, minTrust: 0.1 });

    expect(kept).toHaveLength(1);
    expect(kept[0]!.sessionId).toBe('new');
  });

  it('空输入返回空数组', () => {
    expect(consolidateRecall([], { now: 1, halfLifeMs: 1, minTrust: 0 })).toEqual([]);
  });

  it('不修改入参数组', () => {
    const a = cand({ sessionId: 'a' });
    const b = cand({ sessionId: 'b', snippet: 'deploy the api to production now' });
    const input = [a, b];
    const snapshot = [{ ...a }, { ...b }];

    consolidateRecall(input, { now: 10_000, halfLifeMs: 86_400_000, minTrust: 0.1 });

    expect(input).toEqual(snapshot);
  });
});
