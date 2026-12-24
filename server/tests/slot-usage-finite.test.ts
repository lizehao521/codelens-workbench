/**
 * 轮 49 · R49-C3 判据：mergeSlotUsage 的 token 数值口径 = **有限非负**（与 R46-C2 / R47-C2 / R48-C1 同口径）。
 *
 * 旧实现只判 `Number.isFinite`：负的 part 会**冲减**已累计的槽位用量——
 * 槽位用量是 RunReport.slotCost（refine / reasoner / execute 三账分列，DL-08「槽位不占执行预算」）
 * 的唯一来源，负数入账 = 明细失真（calls 仍加 1，账却变小）。
 * 本模块此前全仓 0 判据（`server/tests` + `server/src` 均无引用，只有 4 处生产调用）→ 一并补上。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/slot-usage-finite.test.ts
 */
import { describe, expect, it } from 'vitest';
import { emptySlotUsage, mergeSlotUsage } from '../src/services/agent/slot-usage.js';

describe('R49-C3 · 槽位用量累计：脏数字当「没给」（有限非负）', () => {
  it('负的 prompt / completion 不得冲减累计（按 0，而不是 -5 / -1）', () => {
    const next = mergeSlotUsage(emptySlotUsage(), { promptTokens: -5, completionTokens: -1 }, 10);
    expect(next.promptTokens).toBe(0);
    expect(next.completionTokens).toBe(0);
    expect(next.calls).toBe(1);
  });

  it('非有限（Infinity / NaN）按 0，同一次调用里的合法分量保留', () => {
    const next = mergeSlotUsage(
      emptySlotUsage(),
      { promptTokens: Number.POSITIVE_INFINITY, completionTokens: 2 },
      Number.NaN,
    );
    expect(next.promptTokens).toBe(0);
    expect(next.completionTokens).toBe(2);
    expect(next.durationMs).toBe(0);
  });

  it('负的 durationMs 仍夹到 0（既有口径不漂移）', () => {
    expect(mergeSlotUsage(emptySlotUsage(), { promptTokens: 0, completionTokens: 0 }, -30).durationMs).toBe(0);
  });

  it('正常累加：两次调用逐维相加 + calls 计 2', () => {
    const acc = mergeSlotUsage(emptySlotUsage(), { promptTokens: 10, completionTokens: 4 }, 100);
    const next = mergeSlotUsage(acc, { promptTokens: 7, completionTokens: 3 }, 50);
    expect(next).toEqual({ promptTokens: 17, completionTokens: 7, calls: 2, durationMs: 150 });
  });

  it('纯函数：不改写入参（acc 原值保持）', () => {
    const acc = emptySlotUsage();
    mergeSlotUsage(acc, { promptTokens: 10, completionTokens: 4 }, 100);
    expect(acc).toEqual({ promptTokens: 0, completionTokens: 0, calls: 0, durationMs: 0 });
  });
});
