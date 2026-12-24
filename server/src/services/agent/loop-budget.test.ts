/**
 * Unit tests for loop-budget.
 *
 * 2026-12-03 预算语义：迭代数、token、墙钟与工具调用数都不是主循环的停止条件；
 * 主循环只响应 abort（用户明确「预算最大」）。这些用例锁定该语义，不要改回硬停。
 */

import { describe, it, expect } from 'vitest';
import {
  DEFAULT_MAX_RETRIES,
  createBudget,
  canRetry,
  consumeRetry,
  checkTermination,
  circuitOpenTermination,
} from './loop-budget.js';

describe('loop-budget · constants & helpers', () => {
  it('documents the 5 retry budget', () => {
    expect(DEFAULT_MAX_RETRIES).toBe(5);
  });

  it('createBudget fills documented defaults', () => {
    const b = createBudget();
    expect(b.iteration).toBe(0);
    expect(b.maxRetries).toBe(5);
    expect(b.aborted).toBe(false);
  });

  it('createBudget honours overrides', () => {
    const b = createBudget({ aborted: true });
    expect(b.aborted).toBe(true);
  });
});

describe('loop-budget · retry budget helpers', () => {
  it('canRetry is true while under the cap', () => {
    expect(canRetry(createBudget({ retriesUsed: 0, maxRetries: 5 }))).toBe(true);
  });

  it('canRetry is false exactly at the cap', () => {
    expect(canRetry(createBudget({ retriesUsed: 5, maxRetries: 5 }))).toBe(false);
  });

  it('consumeRetry increments the used counter', () => {
    const b = createBudget({ retriesUsed: 0, maxRetries: 5 });
    consumeRetry(b);
    expect(b.retriesUsed).toBe(1);
  });
});

describe('loop-budget · checkTermination', () => {
  it('continues when no remaining limit is met', () => {
    expect(checkTermination(createBudget()).kind).toBe('continue');
  });

  it('does not stop on iteration count, token usage or wall-clock time', () => {
    const b = createBudget({ iteration: 1000, tokenBudget: 1, startedAt: Date.now() - 10_000_000 });
    expect(checkTermination(b, 999_999).kind).toBe('continue');
  });

  it('显式硬闸只在阈值处触发，且记录真实预算种类/分母', () => {
    const byIterations = createBudget({ iteration: 11, maxIterations: 12 });
    expect(checkTermination(byIterations).kind).toBe('continue');
    byIterations.iteration = 12;
    const iter = checkTermination(byIterations);
    expect(iter.kind === 'stop' && iter.budget).toEqual({ kind: 'iterations', limit: 12, used: 12, atStep: 12 });

    const byTime = createBudget({ startedAt: 1000, hardWallClockMs: 30_000 });
    expect(checkTermination(byTime, 0, 0, 30_999).kind).toBe('continue');
    const time = checkTermination(byTime, 0, 0, 31_000);
    expect(time.kind === 'stop' && time.budget).toEqual({ kind: 'wall_clock', limit: 30_000, used: 30_000, atStep: 0 });

    const byTokens = createBudget({ hardTokenBudget: 40_000 });
    expect(checkTermination(byTokens, 39_999).kind).toBe('continue');
    const tokens = checkTermination(byTokens, 40_000);
    expect(tokens.kind === 'stop' && tokens.budget).toEqual({ kind: 'tokens', limit: 40_000, used: 40_000, atStep: 0 });
    expect(tokens.kind === 'stop' && tokens.finishReason).toBe('budget_exhausted');
  });

  it('0 关闭硬闸；abort 优先级高于三个硬闸', () => {
    expect(checkTermination(createBudget({ iteration: 999, startedAt: 0, maxIterations: 0, hardWallClockMs: 0, hardTokenBudget: 0 }), 999_999, 0, 999_999)).toEqual({ kind: 'continue' });
    const result = checkTermination(createBudget({ iteration: 99, aborted: true, maxIterations: 1, hardWallClockMs: 1, hardTokenBudget: 1 }), 100, 0, 1_000);
    expect(result.kind === 'stop' && result.finishReason).toBe('aborted');
  });

  it('stops on user abort', () => {
    const t = checkTermination(createBudget({ aborted: true }));
    expect(t.kind).toBe('stop');
    if (t.kind === 'stop') expect(t.finishReason).toBe('aborted');
  });

  it('does not stop when the tool-call count is large', () => {
    expect(checkTermination(createBudget({ iteration: 3, maxToolCalls: 40 }), 0, 40).kind).toBe('continue');
  });

  it('金丝雀：工具调用 39/40 时同样继续', () => {
    expect(checkTermination(createBudget({ iteration: 3, maxToolCalls: 40 }), 0, 39).kind).toBe('continue');
  });
});

describe('loop-budget · circuitOpenTermination', () => {
  it('returns stop with circuit_open and names the tool', () => {
    const t = circuitOpenTermination('sys.exec');
    expect(t.kind).toBe('stop');
    if (t.kind === 'stop') {
      expect(t.finishReason).toBe('circuit_open');
      expect(t.detail).toContain('sys.exec');
    }
  });
});
