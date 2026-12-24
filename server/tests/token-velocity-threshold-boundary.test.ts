/**
 * 判据 · 熔断阈值边界口径（R37-C1 · 增强 · 轮 37 剩余风险 #3 结算）。
 *
 * 诊断（轮 37 · 双循环互审 → 实测）：
 *  - 轮 35 已导出 TOKEN_VELOCITY_WINDOW / TOKEN_VELOCITY_HIGH_RATIO / TOKEN_VELOCITY_MIN_SAMPLES，
 *    但 `noteTurnTokens` 的**阈值算式本身**（`Math.max(1, Math.ceil(budget.tokens × 10%))`）
 *    的边界语义一条判据都没有：
 *      · 恰好等于高消耗线（`s >= highVelocity`）算不算高消耗？
 *      · 小数向上取整（ceil）还是向下（floor）？
 *      · 极小预算（cap × 10% < 1）与非有限预算（Infinity / NaN）的下限 1 / fail-closed 口径？
 *    → 把 ceil 改成 floor、把 >= 改成 >、去掉 max(1) 都不会被任何判据抓住（改坏了静默假绿）。
 *
 * 本文件钉住（不改源码，锁既有行为 —— BudgetAuthority.noteTurnTokens 的观察面）：
 *  1. 恰好等于高消耗线算高消耗（s >= 线）：预算 1000 → 线 100；两轮 100 → open；
 *  2. 线下一分不算：99×2 → 0/2；再 100×2 → 2/4 = 0.5 不过半（strict >）→ closed；第 5 轮 100 → 3/4 → open；
 *  3. ceil 语义：预算 1005 → 线 ceil(100.5) = 101（100 不算高消耗）；
 *  4. 极小预算下限 1：预算 5 → 线 max(1, ceil(0.5)) = 1；
 *  5. 非有限预算 fail-closed：Infinity / NaN → cap 记 0 → 线 1（任何 ≥1 的样本都算高消耗）；
 *  6. 常量关系：线 = ceil(1000 × TOKEN_VELOCITY_HIGH_RATIO)；窗口 4 / 样本下限 2。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-velocity-threshold-boundary.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  BudgetAuthority,
  TOKEN_VELOCITY_HIGH_RATIO,
  TOKEN_VELOCITY_MIN_SAMPLES,
  TOKEN_VELOCITY_WINDOW,
} from '../src/services/governance/budget-authority.js';

const budget = (tokens: number) => ({ tokens, costUnits: 100, toolCalls: 10, wallClockMs: 60_000 });

describe('R37-C1 · 熔断阈值边界（高消耗线 = max(1, ceil(会话 token 预算 × 10%))）', () => {
  it('恰好等于高消耗线算高消耗（s >= 线）：预算 1000 → 线 100；两轮 100 → open', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', budget(1000));
    ba.noteTurnTokens('s', 100);
    expect(ba.circuitState('s')).toBe('closed'); // 样本 < 2 不判
    ba.noteTurnTokens('s', 100);
    expect(ba.circuitState('s')).toBe('open'); // 2/2 高消耗
  });

  it('线下一分不算高消耗：99×2 → 0/2；100×2 → 2/4 = 0.5 不过半（strict >）→ closed；第 5 轮 100 → 3/4 → open', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', budget(1000));
    ba.noteTurnTokens('s', 99); ba.noteTurnTokens('s', 99);
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 100); ba.noteTurnTokens('s', 100);
    expect(ba.circuitState('s')).toBe('closed'); // 窗口 [99,99,100,100] → 2/4 = 0.5 → 不跳
    ba.noteTurnTokens('s', 100); // 窗口 [99,100,100,100] → 3/4 → open
    expect(ba.circuitState('s')).toBe('open');
  });

  it('ceil 语义：预算 1005 → 线 ceil(100.5) = 101（100 不算高消耗）', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', budget(1005));
    ba.noteTurnTokens('s', 100); ba.noteTurnTokens('s', 100);
    expect(ba.circuitState('s')).toBe('closed'); // 100 < 101 → 0/2
    ba.noteTurnTokens('s', 101); ba.noteTurnTokens('s', 101);
    expect(ba.circuitState('s')).toBe('closed'); // [100,100,101,101] → 2/4 = 0.5 → 不跳
    ba.noteTurnTokens('s', 101);
    expect(ba.circuitState('s')).toBe('open'); // [100,101,101,101] → 3/4
  });

  it('极小预算下限 1：预算 5 → 线 max(1, ceil(0.5)) = 1', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', budget(5));
    ba.noteTurnTokens('s', 0); ba.noteTurnTokens('s', 0);
    expect(ba.circuitState('s')).toBe('closed'); // 0 < 1
    ba.noteTurnTokens('s', 1); ba.noteTurnTokens('s', 1);
    expect(ba.circuitState('s')).toBe('closed'); // [0,0,1,1] → 2/4 = 0.5
    ba.noteTurnTokens('s', 1);
    expect(ba.circuitState('s')).toBe('open'); // [0,1,1,1] → 3/4
  });

  it('非有限预算 fail-closed：Infinity / NaN → cap 记 0 → 线 1（任何 ≥1 的样本都算高消耗）', () => {
    for (const cap of [Number.POSITIVE_INFINITY, Number.NaN]) {
      const ba = new BudgetAuthority();
      ba.issueBudget('s', budget(cap));
      ba.noteTurnTokens('s', 1); ba.noteTurnTokens('s', 1);
      expect(ba.circuitState('s')).toBe('open');
    }
  });

  it('常量关系：线 = ceil(1000 × TOKEN_VELOCITY_HIGH_RATIO)；窗口 4 / 样本下限 2', () => {
    expect(Math.ceil(1000 * TOKEN_VELOCITY_HIGH_RATIO)).toBe(100);
    expect(TOKEN_VELOCITY_WINDOW).toBe(4);
    expect(TOKEN_VELOCITY_MIN_SAMPLES).toBe(2);
  });
});
