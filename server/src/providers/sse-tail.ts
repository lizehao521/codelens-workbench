/** SSE 尾帧补齐：流在最后一帧后直接断开（无尾随换行）时解析 decoder 残留。 */
import type { UpstreamEvent, Usage } from '../types/index.js';
import { assertDataEventWithinLimit } from './sse-oom-guard.js';

export function* flushSseTail(
  buffer: string,
  decoder: TextDecoder,
  handleData: (data: string) => UpstreamEvent[],
  emitToolCalls: () => Generator<UpstreamEvent>,
  usage: Usage,
  finishReason: string,
  onIdle?: () => void,
): Generator<UpstreamEvent, boolean> {
  for (const line of (buffer + decoder.decode()).split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || !trimmed.startsWith('data:')) continue;
    const data = trimmed.slice(5).trim();
    assertDataEventWithinLimit(data.length, onIdle);
    if (data === '[DONE]') {
      yield* emitToolCalls();
      yield { type: 'done', finishReason: finishReason || 'stop', usage };
      return true;
    }
    for (const event of handleData(data)) yield event;
  }
  return false;
}
