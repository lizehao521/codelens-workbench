/**
 * 上游 SSE data 行 → 归一化事件的解析器（R60 从 openai-compatible.adapter.ts 拆出）。
 *
 * 拆分动因：parseUpstreamSSE 114 行 + 内嵌 handleData 圈复杂度 19 触发 X2L 交叉热点
 * （长函数 / 高圈复杂度 / 空 catch 集中在同一函数）。解析状态收进 SseParseState，
 * 逐段拆成可独立断言的纯函数；空 catch 补 console.debug 留痕（不打印帧内容，防泄露）。
 */
import { appendFileSync } from 'node:fs';
import type { UpstreamEvent, Usage } from '../types/index.js';
import {
  accumulate,
  createToolCallAccumulator,
  type RawToolCallDelta,
  type ToolCallAccumulator,
} from './tool-call-normalizer.js';
import { finiteTokenCount } from './usage-number.js';

/** 解析期可变状态：usage / finishReason / 工具调用累积器（由 parseUpstreamSSE 持有并逐帧喂入）。 */
export interface SseParseState {
  usage: Usage;
  finishReason: string;
  acc: ToolCallAccumulator;
}

export function createSseParseState(): SseParseState {
  return { usage: { promptTokens: 0, completionTokens: 0 }, finishReason: '', acc: createToolCallAccumulator() };
}

/** 累计 usage（R47-C2 口径：有限非负——脏数字当「没给」，保留已累计值）。 */
export function readUsageInto(state: SseParseState, source: unknown): void {
  if (!source || typeof source !== 'object') return;
  const u = source as Record<string, unknown>;
  state.usage = {
    promptTokens: finiteTokenCount(u.prompt_tokens, state.usage.promptTokens),
    completionTokens: finiteTokenCount(u.completion_tokens, state.usage.completionTokens),
  };
}

/** 诊断开关（默认关）：把上游原始 data 行落盘。只看归一化事件猜不出「计费 N token 但零 delta」。 */
function dumpRawLine(data: string): void {
  const dump = process.env.RSI_UPSTREAM_DUMP;
  if (!dump) return;
  try {
    appendFileSync(dump, data + '\n');
  } catch (err) {
    console.debug(`[openai-compatible] RSI_UPSTREAM_DUMP 写入失败（诊断失败不影响主流程）: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** SSE 文本行 → data 负载；空行 / 非 data 行返回 null。 */
export function parseSseLine(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length === 0 || !trimmed.startsWith('data:')) return null;
  return trimmed.slice(5).trim();
}

/** data 负载 → JSON 对象；非法 JSON / 非对象按「无事件」处理（留痕但不打印帧内容）。 */
function parseDataObject(data: string): Record<string, unknown> | null {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    console.debug('[openai-compatible] SSE data 行不是合法 JSON，已忽略');
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  return payload as Record<string, unknown>;
}

function firstChoice(root: Record<string, unknown>): Record<string, unknown> | null {
  const choices = root.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  return choices[0] as Record<string, unknown>;
}

function noteFinishReason(state: SseParseState, choice: Record<string, unknown>): void {
  const reason = choice.finish_reason;
  if (typeof reason === 'string' && reason.length > 0) state.finishReason = reason;
}

/**
 * 实测 Cloudflare Workers AI /ai/v1（长 prompt + tools）即使 stream:true 也回 message 而非 delta；
 * 只认 delta 会静默丢正文（计费 94 token、SSE 零 delta）。
 */
function readDelta(choice: Record<string, unknown>): Record<string, unknown> | null {
  const delta = (choice.delta ?? choice.message) as Record<string, unknown> | undefined;
  return delta ?? null;
}

function extractTextEvents(delta: Record<string, unknown>): UpstreamEvent[] {
  const events: UpstreamEvent[] = [];
  // Reasoning chains (DeepSeek/Kimi thinking mode) are a separate event.
  if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
    events.push({ type: 'reasoning', text: delta.reasoning_content });
  }
  const content = delta.content;
  if (typeof content === 'string' && content.length > 0) {
    events.push({ type: 'delta', text: content });
  } else if (Array.isArray(content)) {
    const text = extractContent(content);
    if (text.length > 0) events.push({ type: 'delta', text });
  }
  return events;
}

/** 一帧 data → 归一化事件（工具调用分片静默累积，不发前端事件）。 */
export function handleSseData(state: SseParseState, data: string): UpstreamEvent[] {
  dumpRawLine(data);
  const root = parseDataObject(data);
  if (!root) return [];
  readUsageInto(state, root.usage);
  const choice = firstChoice(root);
  if (!choice) return [];
  readUsageInto(state, choice.usage);
  noteFinishReason(state, choice);
  const delta = readDelta(choice);
  if (!delta) return [];
  const events = extractTextEvents(delta);
  const toolCalls = extractToolCallDeltas(delta);
  if (toolCalls.length > 0) accumulate(state.acc, toolCalls);
  return events;
}

/** 递归取文本（string / content 数组 / 嵌套 content 对象）。 */
export function extractContent(message: unknown): string {
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.map(extractContentPart).join('');
  if (!message || typeof message !== 'object') return '';
  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return extractContent(content);
  return '';
}

function extractContentPart(part: unknown): string {
  if (!part || typeof part !== 'object') return '';
  const record = part as { text?: unknown; content?: unknown };
  if ('text' in record && typeof record.text === 'string') return record.text;
  if ('content' in record) return extractContent(record.content);
  return '';
}

/** Raw delta.tool_calls entries. Items without `index` are kept (folded into slot 0). */
export function extractToolCallDeltas(message: unknown): RawToolCallDelta[] {
  if (!message || typeof message !== 'object') return [];
  const toolCalls = (message as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(toolCalls)) return [];
  const result: RawToolCallDelta[] = [];
  for (const item of toolCalls) {
    if (!item || typeof item !== 'object') continue;
    const call = item as RawToolCallDelta;
    if (call.function === undefined && call.id === undefined) continue;
    result.push(call);
  }
  return result;
}
