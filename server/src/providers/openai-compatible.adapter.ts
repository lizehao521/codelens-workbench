/**
 * OpenAI-compatible adapter: 一个实现覆盖注册表全部 provider。流式 tool_call 分片由
 * tool-call-normalizer 累积（旧实现拼进可见正文并丢 id/name/index）；tools/tool_choice
 * 按能力表条件发出；probeToolSupport() = AC-01 探测。
 */

import { appendFileSync } from 'node:fs';
import { Agent, EnvHttpProxyAgent, fetch as undiciFetch, type Dispatcher } from 'undici';
import { acquireRateLimitRace } from './rate-limit.js'; import { flushSseTail } from './sse-tail.js'; import { finiteTokenCount } from './usage-number.js';
import { runToolSupportProbe } from './probe-tool-support.js';
import { AppError, ErrorCode } from '../utils/errors.js';
import type {
  NormalizedToolCall,
  ProviderToolSpec,
  UpstreamEvent,
  UpstreamMessage,
  Usage,
} from '../types/index.js';
import type { ProviderCapabilities } from '../types/index.js';
import {
  accumulate,
  createToolCallAccumulator,
  finalize,
  type ToolCallAccumulator,
} from './tool-call-normalizer.js';
import { createIdleWatchdog } from './stream-idle-watchdog.js';
import { assertBufferWithinLimit, assertDataEventWithinLimit, idleWatchdogOptions } from './sse-oom-guard.js';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface ChatParams {
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: UpstreamMessage[];
  temperature: number;
  maxTokens: number;
  stream: boolean;
  /** Provider wire-format tool specs (wire names only). */
  tools?: ProviderToolSpec[];
  toolChoice?: 'auto' | 'none' | 'required' | string;
  parallelToolCalls?: boolean;
  toolStream?: boolean;
  /**
   * R3：上游返回响应头（已"响应"）时回调一次。用于发 upstream_first_byte 阶段，
   * 与「首个内容块」区分：有些模型会先回 200 再长时间不吐 token。
   */
  onResponseStart?: () => void;
  /** 思考档位：0=直觉(单次生成)/1=推理(显式CoT)/2=深度(多轮自问自答)/3=专家(外部工具验证+多视角)。默认 1。 */
  thinkingLevel?: 0 | 1 | 2 | 3;
}

export interface ChatResult {
  content: string;
  finishReason: string;
  usage: Usage;
  toolCalls: NormalizedToolCall[];
}

export interface AdapterOptions {
  fetchFn?: FetchLike;
  timeoutMs?: number;
  /**
   * 连接类失败的重试次数（默认 0）。只重试「未拿到响应头」的网络错误；
   * 超时与 HTTP 4xx 不重试——超时重试会把用户等待翻倍，401 重试只是重复失败。
   */
  retries?: number;
  /**
   * 失败自动切换的兜底 API Key 池（有序）。仅当请求携带的 key 命中池时启用轮换；
   * BYOK 用户自带 key 不在池中，行为零变化。空/单 key = 不轮换。
   */
  apiKeyPool?: string[];
}

/**
 * 触发轮换的上游状态码：认证失效（401/403）、额度耗尽（402）、限流（429）。
 * 不含 5xx —— 那是上游故障，换 key 无意义且会放大等待。
 */
const ROTATE_ON_STATUS = new Set([401, 402, 403, 429]);

const DEFAULT_TIMEOUT_MS = 60_000;
// 长流式超时放宽：550B 等慢模型在思考期常长时间不吐 chunk，Node 内置 fetch（undici）默认
// bodyTimeout=300s 会误断长连接。单连接 body 超时放宽到 30 分钟；首字节仍由 headersTimeout(300s) 兜底。
//
// 代理：Node 的 fetch 不读 HTTP_PROXY/HTTPS_PROXY 环境变量（Python/curl 会读），
// 在需要经 egress 代理出网的沙箱/企业网络下会表现为「直接连不上上游」。
// 存在代理变量时改用 EnvHttpProxyAgent（自动遵循 NO_PROXY），否则保持直连 Agent。
const DISPATCHER_OPTIONS = { bodyTimeout: 30 * 60 * 1000, headersTimeout: 300_000 };
const PROXY_ENV = [
  process.env.HTTPS_PROXY,
  process.env.https_proxy,
  process.env.HTTP_PROXY,
  process.env.http_proxy,
].find((v) => typeof v === 'string' && v.trim() !== '');
const LONG_STREAM_DISPATCHER: Dispatcher = PROXY_ENV
  ? (new EnvHttpProxyAgent(DISPATCHER_OPTIONS) as Dispatcher)
  : new Agent(DISPATCHER_OPTIONS);
const ERROR_BODY_MAX_CHARS = 500;

export type ProbeOutcome =
  | { status: 'supported'; evidence: 'tool_calls_returned' }
  | { status: 'unsupported'; evidence: 'text_response' | 'tools_param_rejected' }
  /**
   * `probe_truncated`：探测请求被 max_tokens 截断（推理型模型的思维链会吃掉预算），
   * 既没拿到 tool_calls 也没拿到明确拒绝。这属于「没测出来」，必须与
   * 「测出来不支持」区分开——否则能力表里会留下一个错误的否定结论。
   */
  | { status: 'failed'; evidence: 'network' | 'auth' | 'probe_truncated'; detail: string }
  /**
   * `cancelled`：调用方中止（用户停止 / 服务关闭）。这不是能力结论，也不代表
   * 网络故障——上层既不能落库，也不能把它当 error 报给用户。
   */
  | { status: 'cancelled'; evidence: 'aborted' };

/**
 * 所有需要脱敏的密钥（兜底池 + 请求 key）。注册到模块级集合后，任意错误报文
 * 里的任一池 key 都会被遮蔽——避免「用 key A 请求失败、错误体回显 key B」时泄露。
 */
const MASKED_KEYS = new Set<string>();
function registerMaskedKeys(keys: string[]): void {
  for (const key of keys) {
    if (key && key.length > 0) MASKED_KEYS.add(key);
  }
}
function maskKey(text: string, apiKey: string): string {
  let out = text;
  if (apiKey) out = out.split(apiKey).join('***');
  for (const key of MASKED_KEYS) {
    if (key && key !== apiKey) out = out.split(key).join('***');
  }
  return out;
}

/** 从上游错误报文中提取 relay 网关给出的 key 指纹（形如「指纹 0207eaa1」）。 */
function extractKeyFingerprint(text: string): string | null {
  const m = /(?:指纹|fingerprint)\s*[:：]?\s*([0-9a-fA-F]{4,64})/.exec(text);
  return m?.[1] ?? null;
}

/** 只取主机名用于错误诊断：不泄露路径/查询串，也绝不带 key。 */
function upstreamHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return baseUrl;
  }
}

/**
 * 把上游 JSON 错误翻译成人能直接照做的话术。
 * 认证类（401/403）最常见也最容易被一坨 JSON 糊住，单独产出可执行引导。
 */
export function describeHttpError(status: number, raw: string, apiKey: string, baseUrl?: string): string {
  const safe = maskKey(raw, apiKey);
  const host = baseUrl ? upstreamHost(baseUrl) : '';
  const label = host ? `上游（${host}）` : '上游';
  let parsed: { message?: string; code?: string; type?: string } = {};
  try {
    const json = JSON.parse(safe) as {
      error?: { message?: string; code?: string; type?: string };
      message?: string;
      code?: string;
      type?: string;
    };
    const err = json.error ?? json;
    parsed = { message: err.message, code: err.code, type: err.type };
  } catch {
    // 非 JSON（HTML/纯文本）：走通用分支
  }

  if (status === 401 || status === 403) {
    const fingerprint = extractKeyFingerprint(parsed.message ?? safe);
    const isRelayKey = parsed.code === 'invalid_key' || /relay\s*key/i.test(parsed.message ?? '');
    const lines: string[] = [];
    if (isRelayKey) {
      lines.push(`${label}认证失败（HTTP ${status}）：relay key 未被网关认可${fingerprint ? `（指纹 ${fingerprint}）` : ''}。`);
      lines.push('常见原因（按概率）：① 还在用旧 key——轮换或删除后立即作废；② 这份配置读的存储里没有这个 key——面板创建的 key 只落在它当时那份配置的数据库里，换一份配置（或换 storage.path）启动，同一台机器也认不出；③ 把上游厂商的 key 当成了 relay key。');
      lines.push('下一步：到网关 /admin →「客户 Key」页核对已签发 key 的指纹（或粘贴你手上的 key 自检），确认后回到本机 设置 → Provider 更新 API Key。');
      return lines.join('\n');
    }
    lines.push(`${label}认证失败（HTTP ${status}）：API Key 无效、已过期或无该模型权限。`);
    lines.push('下一步：到 设置 → Provider 重新填写 API Key（注意别把厂商 key 与 relay key 混用）。');
    if (parsed.message) lines.push(`上游原文：${parsed.message.slice(0, 200)}`);
    return lines.join('\n');
  }

  if (status === 404 || /model.{0,24}(not.?found|does.?not.?exist|unknown)|模型不存在|没有该模型/i.test(parsed.message ?? '')) {
    return [
      `${label}不认识这个模型（HTTP ${status}）。`,
      '可能原因：模型名拼错 / 该 key 无此模型权限 / Base URL 路径不对（应指向以 /v1 结尾的地址）。',
      '下一步：到 设置 → Provider 核对模型名与 Base URL；免费试用期间模型由服务端固定，需换模型请自带 API Key。',
      parsed.message ? `上游原文：${parsed.message.slice(0, 200)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (status === 429) {
    return [
      `${label}限速（HTTP 429）：请求超过该 key 的速率/并发上限。`,
      '下一步：稍后重试，或到 设置 → Provider 查看该模型的「调用限制」，降低并发/更换模型。',
      parsed.message ? `上游原文：${parsed.message.slice(0, 200)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const detail = safe.length > 0 ? `: ${safe}` : '';
  return `上游服务返回错误 (HTTP ${status})${detail}${host ? `；上游节点 ${host}` : ''}`;
}

/** R9：在**全量**错误体上粗判「工具参数被拒」。截断窗口可能切掉关键措辞，
 *  命中则给消息打稳定标记，供 ChannelRouter.shouldDegrade 不依赖截断窗口。 */
export function looksLikeToolParamRejection(fullBody: string): boolean {
  if (!fullBody) return false;
  return /\btools?\b/i.test(fullBody)
    && /\b(?:not supported|unsupported|not allowed|not (?:a )?valid|invalid|unrecognized|not recognized|unexpected|unknown)\b/i.test(fullBody);
}

async function readErrorBody(response: Response, apiKey: string, baseUrl?: string): Promise<string> {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }
  // R9：展示层仍截 500；但先在全量体上识别工具参数拒绝，命中补稳定标记。
  const marker = looksLikeToolParamRejection(raw) ? ' [tool-parameter-rejected]' : '';
  return describeHttpError(response.status, raw.slice(0, ERROR_BODY_MAX_CHARS), apiKey, baseUrl) + marker;
}

function extractContent(message: unknown): string {
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    return message
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        if (part && typeof part === 'object' && 'content' in part) {
          return extractContent((part as { content?: unknown }).content);
        }
        return '';
      })
      .join('');
  }
  if (message && typeof message === 'object') {
    const content = (message as { content?: unknown }).content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return extractContent(content);
  }
  return '';
}

/** Raw delta.tool_calls entries. Items without `index` are kept (folded into slot 0). */
function extractToolCallDeltas(message: unknown): Array<{ index?: number; id?: string; function?: { name?: string; arguments?: unknown } }> {
  if (!message || typeof message !== 'object') return [];
  const toolCalls = (message as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(toolCalls)) return [];
  const result: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: unknown } }> = [];
  for (const item of toolCalls) {
    if (!item || typeof item !== 'object') continue;
    const call = item as { index?: number; id?: string; function?: { name?: string; arguments?: unknown } };
    if (call.function === undefined && call.id === undefined) continue;
    result.push(call);
  }
  return result;
}

/** 上游 SSE 字节流 → 归一化事件（工具调用分片累积后一次性在 done 前发出；含无 [DONE] 的异常结束）。 */
export async function* parseUpstreamSSE(
  body: ReadableStream<Uint8Array>,
  idle?: { idleTimeoutMs?: number; onIdle?: () => void },
): AsyncGenerator<UpstreamEvent> {
  const reader = body.getReader();
  const watchdog = createIdleWatchdog(reader, idle?.idleTimeoutMs, idle?.onIdle);
  const decoder = new TextDecoder();
  let buffer = '';
  let finishReason = '';
  let usage: Usage = { promptTokens: 0, completionTokens: 0 };
  const acc: ToolCallAccumulator = createToolCallAccumulator();

  const readUsage = (source: unknown): void => {
    if (!source || typeof source !== 'object') return;
    const u = source as Record<string, unknown>;
    usage = { // R47-C2：口径 = 有限非负（脏数字当「没给」，与「非数字」同语义：保留已累计值）
      promptTokens: finiteTokenCount(u.prompt_tokens, usage.promptTokens),
      completionTokens: finiteTokenCount(u.completion_tokens, usage.completionTokens),
    };
  };

  const handleData = (data: string): UpstreamEvent[] => {
    // 诊断开关（默认关）：把上游原始 data 行落盘。只看归一化事件猜不出「计费 N token 但零 delta」。
    const dump = process.env.RSI_UPSTREAM_DUMP;
    if (dump) {
      try {
        appendFileSync(dump, data + '\n');
      } catch {
        /* 诊断失败不影响主流程 */
      }
    }
    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return [];
    }
    if (!payload || typeof payload !== 'object') return [];
    const root = payload as Record<string, unknown>;
    readUsage(root.usage);

    const choices = root.choices;
    if (!Array.isArray(choices) || choices.length === 0) return [];
    const choice = choices[0] as Record<string, unknown>;
    readUsage(choice.usage);
    if (typeof choice.finish_reason === 'string' && choice.finish_reason.length > 0) {
      finishReason = choice.finish_reason;
    }
    // 实测 Cloudflare Workers AI /ai/v1（长 prompt + tools）即使 stream:true 也回 message
    // 而非 delta；只认 delta 会静默丢正文（计费 94 token、SSE 零 delta）。
    const delta = (choice.delta ?? choice.message) as Record<string, unknown> | undefined;
    if (!delta) return [];

    const events: UpstreamEvent[] = [];
    // Reasoning chains (DeepSeek/Kimi thinking mode) are a separate event.
    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0) {
      events.push({ type: 'reasoning', text: delta.reasoning_content });
    }
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      events.push({ type: 'delta', text: delta.content });
    } else if (Array.isArray(delta.content)) {
      const text = extractContent(delta.content);
      if (text.length > 0) events.push({ type: 'delta', text });
    }
    // Tool-call fragments produce NO frontend events: accumulate silently.
    const toolCalls = extractToolCallDeltas(delta);
    if (toolCalls.length > 0) {
      accumulate(acc, toolCalls as Parameters<typeof accumulate>[1]);
    }
    return events;
  };

  const emitToolCalls = function* (): Generator<UpstreamEvent> {
    const calls = finalize(acc);
    if (calls.length > 0) yield { type: 'tool_calls', calls };
  };

  try {
    for (;;) {
      const { done, value } = await watchdog.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      assertBufferWithinLimit(buffer.length, idle?.onIdle);
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.length === 0 || !trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        assertDataEventWithinLimit(data.length, idle?.onIdle);
        if (data === '[DONE]') {
          yield* emitToolCalls();
          yield { type: 'done', finishReason: finishReason || 'stop', usage };
          return;
        }
        for (const event of handleData(data)) yield event;
      }
    }
  } catch (err) {
    // P0-1：半途断流的上游已计费（prompt + 已到的 completion）。把累计 usage 挂到逃逸
    // 错误上，供 agent loop 记账，避免静默丢 token。
    if (usage.promptTokens > 0 || usage.completionTokens > 0) {
      (err as { partialUsage?: Usage }).partialUsage = usage;
    }
    throw err;
  } finally {
    watchdog.dispose();
    reader.releaseLock();
  }
  // 补齐 decoder 尾部与无换行残留帧，否则末段正文/usage/工具参数会静默丢失。
  if (yield* flushSseTail(buffer, decoder, handleData, emitToolCalls, usage, finishReason, idle?.onIdle)) return;
  // Abnormal ending (no [DONE]): still finalize so calls are never lost.
  yield* emitToolCalls(); yield { type: 'done', finishReason: finishReason || 'stop', usage };
}

/**
 * NVIDIA 兼容：其 /v1/chat/completions 拒绝 `role:"system"`，会返回
 * 400 "Conversation roles must alternate"。把 system 提示词折叠进首条 user
 * 消息（前置拼接）；若全程无 user 消息，则把累积的 system 作为一条 user 发出。
 * 仅当 caps.supportsSystemRole === false 时调用，其他 provider 不受影响。
 */
function foldSystemRole(messages: UpstreamMessage[]): UpstreamMessage[] {
  const out: UpstreamMessage[] = [];
  let sysAcc: string[] = [];
  for (const m of messages) {
    if (m.role !== 'system') {
      if (m.role === 'user' && sysAcc.length > 0 && typeof m.content === 'string') {
        const sys = sysAcc.join('\n\n');
        sysAcc = [];
        out.push({ ...m, content: `${sys}\n\n${m.content}` });
        continue;
      }
      out.push(m);
      continue;
    }
    if (typeof m.content === 'string') sysAcc.push(m.content);
  }
  if (sysAcc.length > 0) {
    out.push({ role: 'user', content: sysAcc.join('\n\n') });
  }
  return out;
}

/** Conditional body assembly per the capability table (architecture 7.3). */
export function buildChatBody(params: ChatParams, caps?: ProviderCapabilities): Record<string, unknown> {
  const messages =
    caps?.supportsSystemRole === false ? foldSystemRole(params.messages) : params.messages;

  // Map thinkingLevel to reasoning_effort for providers that support it (OpenAI, Anthropic, etc.)
  // Level 0: intuition (no reasoning_effort, single pass)
  // Level 1: reasoning (low reasoning_effort)
  // Level 2: deep (medium reasoning_effort)
  // Level 3: expert (high reasoning_effort)
  const reasoningEffortMap: Record<number, 'low' | 'medium' | 'high'> = {
    0: 'low', // Will be omitted for level 0
    1: 'low',
    2: 'medium',
    3: 'high',
  };

  const body: Record<string, unknown> = {
    model: params.model,
    messages,
    temperature: params.temperature,
    max_tokens: params.maxTokens,
    stream: params.stream,
    // Use request-level thinkingLevel > env AGENT_REASONING_EFFORT
    ...(params.thinkingLevel !== undefined && params.thinkingLevel > 0
      ? { reasoning_effort: reasoningEffortMap[params.thinkingLevel] }
      : process.env.AGENT_REASONING_EFFORT
        ? { reasoning_effort: process.env.AGENT_REASONING_EFFORT }
        : {}),
  };
  if (params.stream) {
    body.stream_options = { include_usage: true };
  }
  if (params.tools && params.tools.length > 0 && caps?.nativeTools !== false) {
    body.tools = params.tools;
    body.tool_choice = params.toolChoice ?? 'auto'; // the only value all 5 providers accept
    if (params.parallelToolCalls === true && caps?.explicitParallelToolCalls === true) {
      body.parallel_tool_calls = true;
    }
    if (params.toolStream === true && caps?.requireToolStreamFlag === true) {
      body.tool_stream = true;
    }
  }
  return body;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 超时也要说清「是哪个上游 + 等了多久 + 下一步」，避免只剩一句「请稍后重试」。 */
function describeTimeout(baseUrl: string, timeoutMs: number): string {
  const host = upstreamHost(baseUrl);
  // 保留一位小数：1.5s 的配置不该被四舍五入成「2s」，否则用户按文案调参会对不上。
  const seconds = String(Math.round(timeoutMs / 100) / 10);
  return `上游（${host}）在 ${seconds}s 内没有响应（超时）。可稍后重试；若频繁超时请更换上游，或调大环境变量 UPSTREAM_TIMEOUT_MS。`;
}

/** 连接类失败（可重试）：与「上游明确回了 4xx/5xx」区分开，只有前者值得再试。 */
class UpstreamNetworkError extends AppError {
  constructor(message: string) {
    super(ErrorCode.UPSTREAM_ERROR, message);
  }
}

export class OpenAICompatibleAdapter {
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private readonly retries: number;
  /** 兜底 key 轮换池；空/单 key 时轮换逻辑自动退化为原行为。 */
  private readonly apiKeyPool: string[];

  constructor(options: AdapterOptions = {}) {
    this.fetchFn =
      options.fetchFn ??
      ((url: string, init?: RequestInit) =>
        undiciFetch(url, { ...(init ?? {}), dispatcher: LONG_STREAM_DISPATCHER } as unknown as Parameters<typeof undiciFetch>[1]));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retries = Math.max(0, Math.min(3, options.retries ?? 0));
    this.apiKeyPool = [...new Set((options.apiKeyPool ?? []).filter((k) => typeof k === 'string' && k.length > 0))];
    registerMaskedKeys(this.apiKeyPool);
  }

  /**
   * 为本次请求计算候选 key 序列。
   *
   * 仅在「请求 key 命中轮换池」时启用轮换（服务端兜底场景）：从该 key 起、
   * 按池顺序轮一圈。BYOK 用户自带 key 不在池中 → 返回单元素数组，行为零变化，
   * 严守 BYOK「绝不拿服务端 key 顶替用户 key」的边界。
   */
  private candidateKeys(requestKey: string): string[] {
    if (this.apiKeyPool.length < 2 || !this.apiKeyPool.includes(requestKey)) return [requestKey];
    const start = this.apiKeyPool.indexOf(requestKey);
    return [...this.apiKeyPool.slice(start), ...this.apiKeyPool.slice(0, start)];
  }

  private async post(
    params: ChatParams,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const candidates = this.candidateKeys(params.apiKey);
    let lastStatus = -1;

    for (let ki = 0; ki < candidates.length; ki += 1) {
      const key = candidates[ki]!;
      const isLast = ki === candidates.length - 1;
      const keyParams: ChatParams = { ...params, apiKey: key };
      try {
        const response = await this.postWithRetries(keyParams, body, signal);
        const rotating = candidates.length > 1;
        if (response.ok || !ROTATE_ON_STATUS.has(response.status) || signal?.aborted) {
          return response;
        }
        if (isLast) {
          // 轮换模式下最后一个 key 也失败：读掉错误体，落到下方汇总错误，
          // 避免上层 readErrorBody 给出「去设置填 key」这种兜底场景下无意义的引导。
          if (rotating) {
            await response.body?.cancel().catch(() => {});
            lastStatus = response.status;
            break;
          }
          return response; // 单 key / BYOK：原样交上层报错，行为零变化。
        }
        // 认证/额度/限流失败且还有候选：读掉并丢弃本次错误体，换下一个 key。
        await response.body?.cancel().catch(() => {});
        lastStatus = response.status;
      } catch (err) {
        // 网络类错误已经由 postWithRetries 在单 key 内重试过；继续换 key 会重复等待，
        // 因此非轮换状态下原样抛出。中止也直接抛出。
        if (err instanceof AppError || signal?.aborted || candidates.length === 1) throw err;
        lastStatus = 0;
      }
    }
    // 所有候选都失败：抛出一个汇总错误（不泄露 key，maskKey 覆盖全池）。
    const status = lastStatus >= 0 ? `HTTP ${lastStatus}` : '未知错误';
    throw new AppError(
      ErrorCode.UPSTREAM_ERROR,
      maskKey(
        `全部 ${candidates.length} 个 API Key 均不可用（最后一个：${status}）。请检查兜底 Key 池是否有效，或在 设置 → Provider 填写自己的 API Key。`,
        params.apiKey,
      ),
    );
  }

  /** 单 key 的连接类重试（原有语义，原样保留）。 */
  private async postWithRetries(
    params: ChatParams,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.postOnce(params, body, signal);
      } catch (err) {
        lastError = err;
        // 外部主动中止 / 鉴权失败 / 超时都不重试：重复失败只会延长用户等待。
        const retryable = err instanceof UpstreamNetworkError && !signal?.aborted;
        if (!retryable || attempt === this.retries) throw err;
        await delay(300 * (attempt + 1));
      }
    }
    throw lastError;
  }

  private async postOnce(
    params: ChatParams,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    const controller = new AbortController();
    const onExternalAbort = (): void => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const combined = controller.signal;

    let timeoutHandle: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        reject(new AppError(ErrorCode.UPSTREAM_TIMEOUT, describeTimeout(params.baseUrl, this.timeoutMs)));
      }, this.timeoutMs);
      timeoutHandle.unref();
    });
    timeoutPromise.catch(() => {});

    try {
      // 统一出网限速：NVIDIA 等端点按分钟限流，所有服务端 LLM 请求共用同一 host 计数闸门。
      if (!(await acquireRateLimitRace(params.baseUrl, combined, timeoutPromise))) throw new AppError(signal?.aborted ? ErrorCode.UPSTREAM_ERROR : ErrorCode.UPSTREAM_TIMEOUT, signal?.aborted ? '任务已取消（连接已中止）' : describeTimeout(params.baseUrl, this.timeoutMs));
      const fetchPromise = this.fetchFn(`${params.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: combined,
      });
      fetchPromise.catch(() => {});
      return await Promise.race([fetchPromise, timeoutPromise]);
    } catch (err) {
      // 外部取消优先：如果把用户中止误报成“超时”，用户会以为上游有问题。
      if (signal?.aborted) throw new AppError(ErrorCode.UPSTREAM_ERROR, '任务已取消（连接已中止）');
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError(ErrorCode.UPSTREAM_TIMEOUT, describeTimeout(params.baseUrl, this.timeoutMs));
      }
      throw new UpstreamNetworkError(
        `无法连接上游（${upstreamHost(params.baseUrl)}）：${maskKey(err instanceof Error ? err.message : String(err), params.apiKey)}。请检查网络/代理，或改用可访问的 Base URL。`,
      );
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      // FIX(M-8): 非流式请求返回前摘除 run 级 abort 监听，避免"轮换×重试×探测"叠加泄漏；
      // 流式请求必须保留监听（R5 实测：提前解绑会让流式中止退化成等上游自己结束）。
      if (body.stream !== true && signal) signal.removeEventListener('abort', onExternalAbort);
    }
  }

  /** Non-streaming completion (used by the ReAct channel and probes). */
  async chat(params: ChatParams, caps?: ProviderCapabilities, signal?: AbortSignal): Promise<ChatResult> {
    const response = await this.post(params, buildChatBody({ ...params, stream: false }, caps), signal);
    if (!response.ok) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, await readErrorBody(response, params.apiKey, params.baseUrl));
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, '上游响应解析失败');
    }
    const root = (payload ?? {}) as Record<string, unknown>;
    const choices = root.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, '上游响应缺少 choices 字段');
    }
    const choice = choices[0] as Record<string, unknown>;
    const message = (choice.message ?? {}) as Record<string, unknown>;
    const content = extractContent(message);
    const finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason : 'stop';
    const rawUsage = (root.usage ?? {}) as Record<string, unknown>;
    const usage: Usage = { // R47-C2：同口径（有限非负）——脏数字按 0，不进账本
      promptTokens: finiteTokenCount(rawUsage.prompt_tokens, 0),
      completionTokens: finiteTokenCount(rawUsage.completion_tokens, 0),
    };
    const toolCalls = extractToolCallDeltas(message);
    const acc = createToolCallAccumulator();
    accumulate(acc, toolCalls as Parameters<typeof accumulate>[1]);
    return { content, finishReason, usage, toolCalls: finalize(acc) };
  }

  /** Streaming completion: yields meta/delta/reasoning/tool_calls/done events. */
  async *stream(
    params: ChatParams,
    providerId: string,
    caps?: ProviderCapabilities,
    signal?: AbortSignal,
  ): AsyncGenerator<UpstreamEvent> {
    const idle = new AbortController();
    const relayAbort = (): void => idle.abort();
    if (signal?.aborted) idle.abort();
    else signal?.addEventListener('abort', relayAbort, { once: true });
    try {
      yield { type: 'meta', provider: providerId, model: params.model };
      const response = await this.post(params, buildChatBody({ ...params, stream: true }, caps), idle.signal);
      // 阶段语义：拿到响应头即「上游已响应」，无论状态码——非 2xx 也说明它不是连不上。
      params.onResponseStart?.();
      if (!response.ok) {
        throw new AppError(ErrorCode.UPSTREAM_ERROR, await readErrorBody(response, params.apiKey, params.baseUrl));
      }
      if (!response.body) {
        throw new AppError(ErrorCode.UPSTREAM_ERROR, '上游未返回响应体');
      }
      // S-1 无 chunk 超时：显式传经 clamp 的阈值，onIdle abort 上游（超时由看门狗抛出）；推理预算耗尽的重试归 agent-loop，本层不重复。
      yield* parseUpstreamSSE(response.body, idleWatchdogOptions(relayAbort));
    } finally {
      signal?.removeEventListener('abort', relayAbort);
    }
  }

  /** AC-01 探测；判定/重试在 `probe-tool-support.ts`：「没测出来」绝不写 unsupported（会被缓存钉死 ReAct）。 */
  async probeToolSupport(params: ChatParams, signal?: AbortSignal): Promise<ProbeOutcome> {
    return runToolSupportProbe(
      {
        post: (p, body, s) => this.post(p, body, s),
        buildBody: (p, tool, maxTokens, toolChoice) =>
          buildChatBody({ ...p, stream: false, tools: [tool], toolChoice, maxTokens }, undefined),
        redact: (message) => maskKey(message, params.apiKey),
      },
      params,
      signal,
    );
  }
}
