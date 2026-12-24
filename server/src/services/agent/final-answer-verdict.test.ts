/** 判据（C1·Judge）：空响应与「只有推理」的终局分型，含 length 不误伤。 */
import { describe, expect, it } from 'vitest';
import { finalAnswerProblem } from './final-answer-verdict.js';
import type { TurnIR } from './turn-ir.js';

const verdict = (text: string, reasoning: string, finishReason = 'stop') =>
  finalAnswerProblem({ text, reasoning, finishReason: finishReason as TurnIR['finishReason'] });

describe('最终答案不可交付分型', () => {
  it('正文和推理都空时，无论计费量如何都判空响应', () => {
    expect(verdict('  ', '')).toBe('UPSTREAM_EMPTY');
  });
  it('stop + 仅有推理不是成功答案', () => {
    expect(verdict('', '思考了但没有回复')).toBe('UPSTREAM_NO_ANSWER');
    expect(verdict(' \n ', 'reasoning')).toBe('UPSTREAM_NO_ANSWER');
  });
  it('有正文的正常轮不受影响；length 仍交给原续写逻辑', () => {
    expect(verdict('答案', 'reasoning')).toBeNull();
    expect(verdict('答案', '')).toBeNull();
    expect(verdict('', 'reasoning', 'length')).toBeNull();
  });
});
