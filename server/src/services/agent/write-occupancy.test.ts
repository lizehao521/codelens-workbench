/** 判据（C1·Act）：占用投影取估算与上游账单的较大值，窗口未知时不伪造高占用。 */
import { describe, expect, it } from 'vitest';
import { writeOccupancyForTurn } from './write-occupancy.js';
import type { TurnIR } from './turn-ir.js';

const toolTurn = (completionTokens: number, promptTokens = 0): TurnIR => ({
  text: '', reasoning: '', toolCalls: [], finishReason: 'stop', warnings: [],
  usage: { promptTokens, completionTokens },
});

describe('写闸读取工具轮生成后的真实占用', () => {
  it('压缩后视图不足 80%，本轮生成将占用推过 90% 时拒写依据必须可见', () => {
    const view = { occupancy: 0.78, estimatedTokens: 78, contextWindow: 100 };
    expect(writeOccupancyForTurn(view, toolTurn(12))).toBe(0.9);
    expect(writeOccupancyForTurn(view, toolTurn(11))).toBe(0.89);
  });
  it('上游报告的 prompt 用量高于估算时取高者，不用推理内容替代正文', () => {
    const view = { occupancy: 0.3, estimatedTokens: 30, contextWindow: 100 };
    expect(writeOccupancyForTurn(view, toolTurn(10, 85))).toBe(0.95);
    expect(writeOccupancyForTurn(view, { ...toolTurn(0), text: 'x'.repeat(80) })).toBe(0.5);
  });
  it('窗口未知时维持现有占用值，缺省不因无法计算而伪造高占用', () => {
    expect(writeOccupancyForTurn({ occupancy: 0, estimatedTokens: 50, contextWindow: 0 }, toolTurn(10))).toBe(0);
  });
});
