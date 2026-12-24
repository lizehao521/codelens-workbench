/**
 * 最终答案分型（C1·Judge）：把「stop 但只有推理、没有正文」判成不可交付，
 * 不再让接口/通道故障以「模型什么都没做」的形态静默落库。纯函数，无 IO。
 */
import type { TurnIR } from './turn-ir.js';

/** 只针对最终答案判定；工具轮没有正文是合法的，不得当成空回答。 */
export function finalAnswerProblem(turn: Pick<TurnIR, 'text' | 'reasoning' | 'finishReason'>):
  'UPSTREAM_EMPTY' | 'UPSTREAM_NO_ANSWER' | null {
  if (turn.text.trim()) return null;
  if (!turn.reasoning.trim()) return 'UPSTREAM_EMPTY';
  // length 已由续写/预算分支处理；stop 却没有正文，不能冒充成功。
  return turn.finishReason === 'stop' ? 'UPSTREAM_NO_ANSWER' : null;
}
