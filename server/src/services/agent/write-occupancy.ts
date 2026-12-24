/**
 * 写闸占用投影（C1·Act）：buildView 在生成前运行，工具轮刚产出的 token 必须计入
 * 写入前判定，否则 80% 瘦身后的视图永远到不了 90% 阈值。纯函数，无 IO。
 */
import type { ContextView } from './context-manager.service.js';
import type { TurnIR } from './turn-ir.js';
import { estimateAssistantTokens, occupancyRatio } from './token-estimator.js';

/** buildView 在上游生成前运行；写闸须看见工具轮刚产出的正文/推理/参数。 */
export function writeOccupancyForTurn(
  view: Pick<ContextView, 'occupancy' | 'estimatedTokens' | 'contextWindow'>,
  turn: Pick<TurnIR, 'text' | 'reasoning' | 'toolCalls' | 'usage'>,
): number {
  const projected = Math.max(view.estimatedTokens, turn.usage.promptTokens) +
    Math.max(turn.usage.completionTokens, estimateAssistantTokens(
      turn.text, turn.reasoning, turn.toolCalls.length > 0 ? JSON.stringify(turn.toolCalls) : null,
    ));
  return Math.max(view.occupancy, occupancyRatio(projected, view.contextWindow));
}
