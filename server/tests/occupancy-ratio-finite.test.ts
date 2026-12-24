/**
 * 轮 49 · R49-C1 判据：occupancyRatio 的数值口径 = **有限非负**（把「clamped to [0,2]」的契约落到实处）。
 *
 * 旧实现只挡 `contextWindow <= 0`：
 *   · `occupancyRatio(500, NaN)`：`NaN <= 0` 为 false → `500 / NaN` = NaN → **返回 NaN**；
 *   · `occupancyRatio(NaN, 1000)` → **NaN**；
 *   · `occupancyRatio(-5, 1000)` → **-0.005**（越出 [0,2]）。
 * NaN 占用率是**静默 fail-open**：写闸投影 `occupancy >= 0.9` 与压缩触发
 * `occupancy > 0.75` 对 NaN 恒 false → 该拦的写入不拦、该压的不压；硬限文案
 * `Math.round(NaN * 100)` 打出「NaN%」。
 *
 * 与 R46-C2（usage_json 读侧）/ R47-C1（校准地板）/ R47-C2（adapter 入口）/
 * R48-C1（试用探测）同口径：只认有限值，其余按 0；唯一的例外是
 * `estimatedTokens = +Infinity` —— 保持顶格 2（errs high：宁可多压一次，不可漏压）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/occupancy-ratio-finite.test.ts
 */
import { describe, expect, it } from 'vitest';
import { occupancyRatio } from '../src/services/agent/token-estimator.js';
import { writeOccupancyForTurn } from '../src/services/agent/write-occupancy.js';
import type { TurnIR } from '../src/services/agent/turn-ir.js';

const turnWith = (promptTokens: number, completionTokens = 0): TurnIR => ({
  text: '',
  reasoning: '',
  toolCalls: [],
  finishReason: 'stop',
  warnings: [],
  usage: { promptTokens, completionTokens },
});

describe('R49-C1 · occupancyRatio：非有限 / 负值不得产出 NaN 或负数', () => {
  it('estimatedTokens = NaN → 0（旧实现返回 NaN）', () => {
    expect(occupancyRatio(Number.NaN, 1000)).toBe(0);
  });

  it('contextWindow = NaN → 0（旧实现 NaN <= 0 为 false → 除出 NaN）', () => {
    expect(occupancyRatio(500, Number.NaN)).toBe(0);
  });

  it('负的 estimatedTokens → 0（旧实现返回负数，越出 [0,2]）', () => {
    expect(occupancyRatio(-5, 1000)).toBe(0);
  });

  it('非有限窗口（+Infinity / -Infinity）→ 0（不可算即 0，不伪造高占用）', () => {
    expect(occupancyRatio(500, Number.POSITIVE_INFINITY)).toBe(0);
    expect(occupancyRatio(500, Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('estimatedTokens = +Infinity 仍顶格 2（errs high：宁可多压一次）', () => {
    expect(occupancyRatio(Number.POSITIVE_INFINITY, 1000)).toBe(2);
  });

  it('写闸投影下游：turn usage 的 NaN 不得把占用率顶成 NaN（否则 occupancy >= 0.9 恒 false = fail-open）', () => {
    const view = { occupancy: 0.2, estimatedTokens: 10, contextWindow: 1000 };
    expect(writeOccupancyForTurn(view, turnWith(Number.NaN))).toBe(0.2);
  });

  it('正常契约零漂移（0.5 / 顶格 2 / 零窗口 0 / 零占用 0）', () => {
    expect(occupancyRatio(100, 200)).toBe(0.5);
    expect(occupancyRatio(500, 200)).toBe(2);
    expect(occupancyRatio(10, 0)).toBe(0);
    expect(occupancyRatio(0, 1000)).toBe(0);
  });
});
