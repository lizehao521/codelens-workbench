/**
 * Memory 飞轮：巩固 + 遗忘 的纯函数用例。
 */

import { describe, expect, it } from 'vitest';

import type { MemoryRecord } from '../src/services/memory/retention-policy.js';
import {
  consolidate,
  decayTrust,
  shouldForget,
  type ForgetPolicy,
} from '../src/services/memory/memory-consolidation.js';

function makeRecord(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: 'r1',
    tier: 'semantic',
    content: 'deploy the api to production',
    tokens: 10,
    createdAt: 1_000,
    trust: 0.8,
    ...overrides,
  };
}

describe('consolidate', () => {
  it('同 tier 两条近似内容被合并成一条，mergedGroups 记录被并掉的 id', () => {
    const a = makeRecord({ id: 'a', createdAt: 1_000 });
    const b = makeRecord({ id: 'b', createdAt: 2_000, content: 'deploy the api to production now' });

    const { records, mergedGroups } = consolidate([a, b]);

    expect(records).toHaveLength(1);
    expect(records[0]!.id).toBe('a');
    expect(mergedGroups).toEqual([['a', 'b']]);
  });

  it('不同 tier 即使内容相同也不合并', () => {
    const same = 'deploy the api to production';
    const a = makeRecord({ id: 'a', tier: 'procedural', content: same });
    const b = makeRecord({ id: 'b', tier: 'episodic', content: same });

    const { records, mergedGroups } = consolidate([a, b]);

    expect(records).toHaveLength(2);
    expect(records.map((r: MemoryRecord) => r.tier).sort()).toEqual(['episodic', 'procedural']);
    expect(mergedGroups).toEqual([]);
  });

  it('合并后 trust 取最大值、createdAt 取最早', () => {
    const a = makeRecord({ id: 'a', createdAt: 5_000, trust: 0.9, tokens: 12 });
    const b = makeRecord({ id: 'b', createdAt: 1_000, trust: 0.4, tokens: 7 });

    const { records } = consolidate([a, b]);

    expect(records).toHaveLength(1);
    expect(records[0]!.trust).toBe(0.9);
    expect(records[0]!.createdAt).toBe(1_000);
    expect(records[0]!.tokens).toBe(12);
    expect(records[0]!.id).toBe('b');
  });

  it('不修改入参数组', () => {
    const a = makeRecord({ id: 'a' });
    const b = makeRecord({ id: 'b', content: 'deploy the api to production now' });
    const snapshot: MemoryRecord[] = [
      { ...a, pinned: undefined },
      { ...b, pinned: undefined },
    ];

    consolidate([a, b]);

    expect([a, b]).toEqual(snapshot);
  });

  it('无合并时 mergedGroups 为空且记录原样保留', () => {
    const a = makeRecord({ id: 'a', content: 'completely different topic here' });
    const b = makeRecord({ id: 'b', content: 'rotate the database credentials weekly' });

    const { records, mergedGroups } = consolidate([a, b]);

    expect(records).toEqual([a, b]);
    expect(mergedGroups).toEqual([]);
  });
});

describe('decayTrust', () => {
  it('经过一个半衰期后约为原值一半（容差 0.01）', () => {
    const record = makeRecord({ createdAt: 0, trust: 0.8 });
    const halfLife = 86_400_000;

    expect(decayTrust(record, halfLife, halfLife)).toBeCloseTo(0.4, 2);
  });

  it('halfLifeMs <= 0 时原样返回 trust', () => {
    const record = makeRecord({ createdAt: 0, trust: 0.7 });

    expect(decayTrust(record, 10_000, 0)).toBe(0.7);
    expect(decayTrust(record, 10_000, -1)).toBe(0.7);
  });

  it('now 早于 createdAt 时按 age=0 计算，结果夹在 [0, 1]', () => {
    const record = makeRecord({ createdAt: 1_000, trust: 0.6 });

    expect(decayTrust(record, 500, 1_000)).toBe(0.6);
    expect(decayTrust({ ...record, trust: 5 }, 1_000, 1_000)).toBe(1);
    expect(decayTrust({ ...record, trust: -2 }, 1_000, 1_000)).toBe(0);
  });
});

describe('shouldForget', () => {
  const policy: ForgetPolicy = { now: 10_000, halfLifeMs: 1_000, minTrust: 0.5 };

  it('pinned 记录即使 trust 很低也不被遗忘', () => {
    const pinned = makeRecord({ createdAt: 0, trust: 0.01, pinned: true });

    expect(shouldForget(pinned, policy)).toBe(false);
  });

  it('非 pinned 低 trust 被遗忘', () => {
    const stale = makeRecord({ id: 'stale', createdAt: 0, trust: 0.4 });

    expect(shouldForget(stale, policy)).toBe(true);
  });

  it('高信任新记忆不被遗忘', () => {
    const fresh = makeRecord({ createdAt: 9_800, trust: 0.9 });

    expect(shouldForget(fresh, policy)).toBe(false);
  });
});
