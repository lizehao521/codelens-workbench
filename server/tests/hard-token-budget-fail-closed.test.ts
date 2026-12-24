/**
 * R51-C1 · 硬 token 闸 fail-closed（`loop-budget.ts::checkTermination`）。
 *
 * 缺口（轮 51 诊断 A2 / B1）：`hardTokenBudget > 0` 且 `usedTokens` 非有限（NaN）时
 * `NaN >= limit` 恒 false → `continue` —— 闸门缺参即静默放行（`RSI-REVIEW-LOG-NEW-AUTO.md`
 * 2026-12-21 / 12-23 两次自动审查同一处；人工复核「稳健性问题成立」）。
 *
 * 本文件钉死两条：
 *  1. 启用硬闸 + 用量不可读 → 一律按已耗尽收口（fail-closed，`budget.used` 用 limit 占位）；
 *  2. 未启用硬闸时非有限用量不得引发任何停止（防误杀既有「预算最大」语义）。
 */
import { describe, expect, it } from 'vitest';
import { checkTermination, createBudget } from '../src/services/agent/loop-budget.js';

describe('R51-C1 · 硬 token 闸 fail-closed（usedTokens 非有限）', () => {
  it('NaN 用量 + 启用硬闸 → stop budget_exhausted（不再 fail-open）', () => {
    const b = createBudget({ hardTokenBudget: 40_000 });
    const term = checkTermination(b, Number.NaN);
    expect(term.kind).toBe('stop');
    if (term.kind !== 'stop') return;
    expect(term.finishReason).toBe('budget_exhausted');
    // used 用 limit 占位（按已耗尽），不把 NaN 写进 RunState.budget
    expect(term.budget).toEqual({ kind: 'tokens', limit: 40_000, used: 40_000, atStep: 0 });
    expect(term.detail).toContain('用量不可读');
  });

  it('Infinity / -Infinity 用量同样按不可读收口（result.used 不为非有限）', () => {
    const b = createBudget({ hardTokenBudget: 40_000 });
    for (const bad of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const term = checkTermination(b, bad);
      expect(term.kind).toBe('stop');
      if (term.kind !== 'stop') continue;
      expect(term.finishReason).toBe('budget_exhausted');
      expect(term.budget?.used).toBe(40_000);
    }
  });

  it('未启用硬闸（缺省 / 0）时 NaN 用量不触发任何停止（不得误杀）', () => {
    expect(checkTermination(createBudget(), Number.NaN).kind).toBe('continue');
    const off = createBudget({ hardTokenBudget: 0, startedAt: Date.now() - 10_000_000 });
    expect(checkTermination(off, Number.NaN).kind).toBe('continue');
  });

  it('有限用量走原阈值语义（39999 continue / 40000 stop）', () => {
    const b = createBudget({ hardTokenBudget: 40_000 });
    expect(checkTermination(b, 39_999).kind).toBe('continue');
    const term = checkTermination(b, 40_000);
    expect(term.kind).toBe('stop');
    if (term.kind !== 'stop') return;
    expect(term.budget).toEqual({ kind: 'tokens', limit: 40_000, used: 40_000, atStep: 0 });
  });

  it('缺省 usedTokens（=0）在启用硬闸时仍 continue（既有语义不动）', () => {
    const b = createBudget({ hardTokenBudget: 40_000 });
    expect(checkTermination(b).kind).toBe('continue');
  });

  it('负的有限用量不越线（有限即可读，未达上限才停）', () => {
    const b = createBudget({ hardTokenBudget: 40_000 });
    expect(checkTermination(b, -1).kind).toBe('continue');
  });
});
