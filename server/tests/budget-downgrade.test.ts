/**
 * 片6 预算降档（`budget-downgrade.ts`）纯函数契约。
 *
 * 被钉死的不变量：
 *   1. 关闭 = 与改动前完全一致（恒 null，调用点无需分支）。
 *   2. `ratio` 是**含等号**的下界（P-3）：0.899… 不降，0.9 降。
 *   3. 无预算（`tokenBudget <= 0`）不降档，且不得除零/产出 NaN。
 *   4. 每轮最多降一档、最低 0；`used` 超预算也只降一档（防止一次掉到 0 档）。
 *   5. 本期**不切模型**：`decideModelDowngrade` 恒 null（U-03 的可断言事实）。
 *
 * 突变点：
 *  - `<` 改成 `<=`（去掉等号语义）⇒ B4 的 0.9 用例变红；
 *  - 去掉 `tokenBudget <= 0` 守卫 ⇒ B2 除零（Infinity 也会触发）变红；
 *  - 返回 `current - 2` 或 `0` ⇒ B5/B7 变红；
 *  - `decideModelDowngrade` 真的返回模型名 ⇒ B8 变红。
 */

import { describe, expect, it } from 'vitest';
import {
  decideModelDowngrade,
  decideThinkingDowngrade,
  type ThinkingDowngradeInput,
} from '../src/services/agent/budget-downgrade.js';

const base: ThinkingDowngradeInput = {
  enabled: true,
  ratio: 0.9,
  used: 900,
  tokenBudget: 1000,
  current: 3,
};

describe('decideThinkingDowngrade — 关闭与无预算', () => {
  it('B1 关闭时恒 null（含「本应触发」的输入）', () => {
    expect(decideThinkingDowngrade({ ...base, enabled: false })).toBeNull();
  });

  it('B2 tokenBudget=0 或负数：不降档、不除零', () => {
    expect(decideThinkingDowngrade({ ...base, tokenBudget: 0 })).toBeNull();
    expect(decideThinkingDowngrade({ ...base, tokenBudget: -100 })).toBeNull();
    expect(decideThinkingDowngrade({ ...base, tokenBudget: 0, used: 1e9 })).toBeNull();
  });

  it('B3 current=0：已到底，无可降', () => {
    expect(decideThinkingDowngrade({ ...base, current: 0 })).toBeNull();
  });
});

describe('decideThinkingDowngrade — 比例边界', () => {
  it('B4 ratio 含等号：0.899… 不触发，0.9 触发', () => {
    expect(decideThinkingDowngrade({ ...base, used: 899 })).toBeNull();
    expect(decideThinkingDowngrade({ ...base, used: 900 })).toBe(2);
  });

  it('B4b 自定义阈值同样含等号', () => {
    expect(decideThinkingDowngrade({ ...base, ratio: 0.5, used: 499 })).toBeNull();
    expect(decideThinkingDowngrade({ ...base, ratio: 0.5, used: 500 })).toBe(2);
  });

  it('B5 每档只降 1：3→2、2→1、1→0', () => {
    expect(decideThinkingDowngrade({ ...base, current: 3 })).toBe(2);
    expect(decideThinkingDowngrade({ ...base, current: 2 })).toBe(1);
    expect(decideThinkingDowngrade({ ...base, current: 1 })).toBe(0);
  });

  it('B7 used 远超预算：仍只降一档，不直接掉到 0', () => {
    expect(decideThinkingDowngrade({ ...base, used: 100_000 })).toBe(2);
  });
});

describe('decideModelDowngrade — 本期不切模型', () => {
  it('B8 开关打开也不返回模型（U-03）', () => {
    expect(decideModelDowngrade({ enabled: true })).toBeNull();
    expect(decideModelDowngrade({ enabled: false })).toBeNull();
  });
});