/**
 * Channel A — native function calling: upstream stream → TurnIR.
 * Deltas/reasoning stream straight to the browser; tool_calls arrive once,
 * complete, at the end of the stream (tool-call-normalizer).
 */

import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { NormalizedToolCall, ProviderToolSpec, UpstreamMessage, Usage } from '../../types/index.js';
import type { ProviderCapabilities } from '../../types/index.js';
import type { SseWriter } from './sse-writer.js';
import type { TurnIR } from './turn-ir.js';

export interface NativeTurnContext {
  adapter: OpenAICompatibleAdapter;
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: UpstreamMessage[];
  tools: ProviderToolSpec[];
  temperature: number;
  maxTokens: number;
  capabilities: ProviderCapabilities;
  sse: SseWriter;
  signal: AbortSignal;
  /** R3：上游返回响应头时回调（阶段归因用）。 */
  onResponseStart?: () => void;
  /** B-07：上游首个内容块到达时回调一次（用于测首 token 延迟 + 阶段归因）。 */
  onFirstToken?: (kind: 'reasoning' | 'content') => void;
  /** 思考档位：0=直觉/1=推理/2=深度/3=专家。 */
  thinkingLevel?: 0 | 1 | 2 | 3;
}

/** 上游 finishReason → TurnIR 终态（upstream 优先，未知值落 'stop'）；与三元链逐字等价。 */
function normalizeNativeFinishReason(reason: string): TurnIR['finishReason'] {
  if (reason === 'tool_calls') return 'tool_calls';
  if (reason === 'length') return 'length';
  if (reason === 'content_filter') return 'content_filter';
  return 'stop';
}

/** 追加一次 tool_calls 事件：缺 id 兜底并告警；字段逐字搬运（语义不变）。 */
function appendNativeToolCalls(calls: NormalizedToolCall[], toolCalls: TurnIR['toolCalls'], warnings: string[]): void {
  for (const call of calls) {
    if (call.parseError === 'MISSING_ID') {
      warnings.push(`工具调用缺少 id，服务端已生成兜底 id（${call.name || 'unknown'}）`);
    }
    toolCalls.push({
      id: call.id || `call_${Math.random().toString(36).slice(2, 12)}`,
      name: call.name, arguments: call.arguments,
      rawArguments: call.rawArguments, channel: 'native', parseError: call.parseError,
    });
  }
}

/** 收尾终态：upstream 终态优先（stop/length/content_filter）；否则有工具调用补 'tool_calls'；INVALID_JSON 告警。 */
function finalizeNativeTurn(
  toolCalls: TurnIR['toolCalls'], finishReason: TurnIR['finishReason'], warnings: string[],
): TurnIR['finishReason'] {
  const upstreamTerminalReasons = new Set(['length', 'content_filter', 'stop']);
  let next = finishReason;
  if (toolCalls.length > 0 && !upstreamTerminalReasons.has(next)) next = 'tool_calls';
  if (toolCalls.some((call) => call.parseError === 'INVALID_JSON')) {
    warnings.push('部分工具调用的参数 JSON 不完整，已标记 parseError=INVALID_JSON 交由上层处理。建议：检查 JSON 格式（双引号、无尾随逗号、括号闭合、字符串转义），修正后重试。');
  }
  return next;
}

export async function runNativeTurn(ctx: NativeTurnContext): Promise<TurnIR> {
  let text = '';
  let reasoning = '';
  const toolCalls: TurnIR['toolCalls'] = [];
  const warnings: string[] = [];
  let finishReason: TurnIR['finishReason'] = 'stop';
  let usage: Usage = { promptTokens: 0, completionTokens: 0 };
  let firstTokenFired = false;
  const markFirstToken = (kind: 'reasoning' | 'content'): void => {
    if (!firstTokenFired) {
      firstTokenFired = true;
      ctx.onFirstToken?.(kind);
    }
  };

  const stream = ctx.adapter.stream(
    {
      baseUrl: ctx.baseUrl,
      apiKey: ctx.apiKey,
      model: ctx.model,
      messages: ctx.messages,
      temperature: ctx.temperature,
      maxTokens: ctx.maxTokens,
      stream: true,
      tools: ctx.tools,
      toolChoice: 'auto',
      parallelToolCalls: false,
      toolStream: ctx.capabilities.requireToolStreamFlag,
      onResponseStart: ctx.onResponseStart,
      thinkingLevel: ctx.thinkingLevel,
    },
    ctx.providerId,
    ctx.capabilities,
    ctx.signal,
  );

  for await (const event of stream) {
    switch (event.type) {
      case 'delta':
        markFirstToken('content');
        text += event.text;
        ctx.sse.emit('delta', { text: event.text });
        break;
      case 'reasoning':
        markFirstToken('reasoning');
        reasoning += event.text;
        ctx.sse.emit('reasoning', { text: event.text });
        break;
      case 'tool_calls':
        // A31-B-1：tool_calls 不是用户可见 token，不触发首 token 回调（避免首 token 延迟指标失真）。
        appendNativeToolCalls(event.calls, toolCalls, warnings);
        break;
      case 'done':
        finishReason = normalizeNativeFinishReason(event.finishReason);
        usage = event.usage;
        break;
      default:
        break;
    }
  }

  finishReason = finalizeNativeTurn(toolCalls, finishReason, warnings);
  return { text, reasoning, toolCalls, finishReason, warnings, usage };
}
