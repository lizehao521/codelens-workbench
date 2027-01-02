/**
 * attribution=human
 * R151 BLK-C1 判据：调度器 DEFAULT_CONFIG.modelRotation 盖过 env 选出的主模型。
 * 主模型恒为 MODEL_ROTATION[0]，propose-gaps 才不会打到上游不服务的旧模型 ID。
 */
import { describe, expect, it } from 'vitest';
import { ensurePrimaryFirst, filterServableRotation } from '../../scripts/lib/dispatch-fidelity.mjs';

const STALE = [
  'nvidia/nemotron-3-ultra-550b-a55b',
  'deepseek-ai/deepseek-v4.1-flash',
  'moonshotai/kimi-k2.6',
  'nvidia/nemotron-3-super-120b-a12b',
];

describe('ensurePrimaryFirst：主模型置顶', () => {
  it('调度默认旧模型表不再抢占首位（BLK-C1 回归）', () => {
    const rot = ensurePrimaryFirst('group/group', STALE);
    expect(rot[0]).toBe('group/group');
    expect(rot.slice(1)).toEqual(STALE);
  });

  it('主模型已在列表中时只置顶、不重复', () => {
    expect(ensurePrimaryFirst('group/group', ['a/m1', 'group/group', 'b/m2']))
      .toEqual(['group/group', 'a/m1', 'b/m2']);
  });

  it('空白与非字符串条目被清洗', () => {
    expect(ensurePrimaryFirst(' group/group ', ['', null, ' a/m1 ', 42, 'a/m1']))
      .toEqual(['group/group', 'a/m1']);
  });

  it('空主模型时只返回清洗后的候选', () => {
    expect(ensurePrimaryFirst('', [' a/m1 ', 'b/m2'])).toEqual(['a/m1', 'b/m2']);
    expect(ensurePrimaryFirst(undefined, undefined)).toEqual([]);
  });
});

describe('与换模型过滤联动', () => {
  it('上游只服务主模型时，置顶后保留主模型并剔除旧后备', () => {
    const rot = ensurePrimaryFirst('group/group', STALE);
    expect(filterServableRotation(rot, ['group/group']))
      .toEqual({ kept: ['group/group'], dropped: STALE, verified: true });
  });
});
