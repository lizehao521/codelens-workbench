/**
 * R52-C2 · checkTermination 迭代 / 墙钟两道硬闸的入参可读性（非有限 → fail-closed）。
 *
 * R51-C1 只补了 token 硬闸的 usedTokens 一侧；同一函数另外两道硬闸仍是
 * `NaN >= limit` 恒 false → continue 的静默放行：
 *  - 迭代硬闸：state.iteration 非有限 → 继续（启用了 maxIterations 也拦不住）；
 *  - 墙钟硬闸：elapsed = now - startedAt 非有限 → 继续（时钟不可读 = 闸门失效）。
 * 本文件钉死：启用了硬闸 + 入参非有限 → stop（budget.used 占位 = limit，不写 NaN）；
 * 未启用硬闸（0 / 缺省）时非有限入参一律 continue（不误杀「预算最大」历史语义）。
 */
import { describe, expect, it } from 'vitest';
import { checkTermination, createBudget } from '../src/services/agent/loop-budget.js';

describe('R52-C2 · 硬闸入参非有限 → fail-closed', () => {
  it('墙钟硬闸：startedAt 非有限 → stop budget_exhausted（wall_clock，占位 = limit）', () => {
    for (const startedAt of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const t = checkTermination(createBudget({ hardWallClockMs: 30_000, startedAt }), 0, 0, 5_000);
      expect(t.kind).toBe('stop');
      if (t.kind !== 'stop') continue;
      expect(t.finishReason).toBe('budget_exhausted');
      expect(t.detail).toContain('时钟不可读');
      expect(t.budget).toEqual({ kind: 'wall_clock', limit: 30_000, used: 30_000, atStep: 0 });
    }
  });

  it('墙钟硬闸：now 非有限 → 同一口径 stop', () => {
    const t = checkTermination(createBudget({ hardWallClockMs: 1_000, startedAt: 0 }), 0, 0, Number.NaN);
    expect(t.kind).toBe('stop');
    if (t.kind !== 'stop') return;
    expect(t.detail).toContain('时钟不可读');
    expect(t.budget).toEqual({ kind: 'wall_clock', limit: 1_000, used: 1_000, atStep: 0 });
  });

  it('迭代硬闸：iteration 非有限 → stop max_iterations（占位 = limit）', () => {
    for (const iteration of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const t = checkTermination(createBudget({ maxIterations: 12, iteration }));
      expect(t.kind).toBe('stop');
      if (t.kind !== 'stop') continue;
      expect(t.finishReason).toBe('max_iterations');
      expect(t.detail).toContain('轮次不可读');
      expect(t.budget).toEqual({ kind: 'iterations', limit: 12, used: 12, atStep: 0 });
    }
  });

  it('未启用硬闸（0 / 缺省）时非有限入参不误杀（continue）', () => {
    const disabled = createBudget({ maxIterations: 0, hardWallClockMs: 0, hardTokenBudget: 0, iteration: Number.NaN });
    expect(checkTermination(disabled, Number.NaN, 0, Number.NaN)).toEqual({ kind: 'continue' });
  });

  it('回归：有限入参语义逐字不变（30999 继续 / 31000 停；11 继续 / 12 停）', () => {
    const byTime = createBudget({ startedAt: 1000, hardWallClockMs: 30_000 });
    expect(checkTermination(byTime, 0, 0, 30_999).kind).toBe('continue');
    const time = checkTermination(byTime, 0, 0, 31_000);
    expect(time.kind === 'stop' && time.budget).toEqual({ kind: 'wall_clock', limit: 30_000, used: 30_000, atStep: 0 });
    const iters = createBudget({ iteration: 11, maxIterations: 12 });
    expect(checkTermination(iters).kind).toBe('continue');
    iters.iteration = 12;
    const hit = checkTermination(iters);
    expect(hit.kind === 'stop' && hit.budget).toEqual({ kind: 'iterations', limit: 12, used: 12, atStep: 12 });
  });

  it('token 硬闸口径不回退（R51-C1）：非有限 usedTokens 仍 fail-closed', () => {
    const t = checkTermination(createBudget({ hardTokenBudget: 40_000 }), Number.NaN);
    expect(t.kind).toBe('stop');
    if (t.kind === 'stop') {
      expect(t.finishReason).toBe('budget_exhausted');
      expect(t.budget).toEqual({ kind: 'tokens', limit: 40_000, used: 40_000, atStep: 0 });
    }
  });
});
