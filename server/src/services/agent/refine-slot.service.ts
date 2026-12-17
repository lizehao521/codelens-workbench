/**
 * Refine 槽位服务：产出「任务书」→ 供执行模型消费。
 *
 * 边界（design §2.1.2）：
 *  - 非流式单次调用，独立超时；
 *  - 不写 RunState、不改主循环状态、不抛异常；
 *  - 失败只返回 ok:false，由调用方决定降级与可见提示；
 *  - 用户中止（aborted）单列，**不计降级**（R-8：中止不是槽位坏了）。
 */

import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { UpstreamMessage } from '../../types/index.js';
import { parseRefinedBrief, type RefinedBrief } from './refined-brief.schema.js';
import { emptySlotUsage, mergeSlotUsage, type SlotUsage } from './slot-usage.js';

export interface RefineSlotInput {
  message: string;
  slot: { provider: string; model: string; baseUrl: string; apiKey: string };
  thinkingLevel: 0 | 1 | 2 | 3;
  /** 已 link 到 run 级信号的 signal（用户中止时随之中止）。 */
  signal: AbortSignal;
  timeoutMs: number;
}

export type RefineOutcome =
  | { ok: true; brief: RefinedBrief; usage: SlotUsage; durationMs: number }
  | {
      ok: false;
      reason: 'timeout' | 'upstream_error' | 'invalid_json' | 'schema_invalid' | 'aborted';
      detail: string;
      usage: SlotUsage;
    };

/** 修饰提示词：明确要求纯 JSON，且只允许契约字段。 */
export function buildRefineMessages(message: string): UpstreamMessage[] {
  return [
    {
      role: 'system',
      content: [
        '你是任务规划器。把用户请求整理成一份可执行任务书，只输出一个 JSON 对象，不要输出任何解释或 markdown。',
        'JSON 必须且只能包含以下字段：',
        '{"version":1,"goal":"一句话目标","constraints":["约束"],"steps":["步骤"],"acceptance":["验收标准"],"openQuestions":["待澄清问题"],"sourceModel":"占位"}',
        '要求：goal 非空≤500字；constraints≤20项；steps 至少1项；acceptance 至少1项；openQuestions 可为空数组。',
      ].join('\n'),
    },
    { role: 'user', content: message },
  ];
}

export class RefineSlotService {
  constructor(private readonly adapter: OpenAICompatibleAdapter) {}

  async run(input: RefineSlotInput): Promise<RefineOutcome> {
    const { slot, signal, timeoutMs } = input;
    // 入口即已中止：addEventListener 对已 abort 信号是 no-op，本地 controller 不会被 abort，
    // 会白白发出一次上游调用。这里短路返回，中止态不进降级（R-8）。
    if (signal.aborted) {
      return { ok: false, reason: 'aborted', detail: '任务已中止', usage: emptySlotUsage() };
    }
    // 用本地 controller 同时承接「用户中止」与「槽位超时」，再用 timedOut 区分二者：
    // 直接依赖底层错误的形态不可靠（各 fetch 实现对 abort 的报错并不一致）。
    const controller = new AbortController();
    let timedOut = false;
    let usage = emptySlotUsage();
    const forwardAbort = (): void => controller.abort();
    signal.addEventListener('abort', forwardAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const startedAt = Date.now();

    try {
      const result = await this.adapter.chat(
        {
          baseUrl: slot.baseUrl,
          apiKey: slot.apiKey,
          model: slot.model,
          messages: buildRefineMessages(input.message),
          // 规划任务需要稳定输出，温度压到 0.2；maxTokens 给足但不与执行预算共享。
          temperature: 0.2,
          maxTokens: 2000,
          stream: false,
          thinkingLevel: input.thinkingLevel,
        },
        undefined,
        controller.signal,
      );
      const durationMs = Date.now() - startedAt;
      usage = mergeSlotUsage(usage, result.usage, durationMs);
      if (!result.content.trim()) {
        return { ok: false, reason: 'invalid_json', detail: '修饰模型返回空内容', usage };
      }
      const parsed = parseRefinedBrief(result.content, `${slot.provider}/${slot.model}`);
      if (!parsed.ok) {
        return { ok: false, reason: parsed.reason, detail: parsed.detail, usage };
      }
      return { ok: true, brief: parsed.brief, usage, durationMs };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      // 失败也记一次调用与耗时：上游可能已经计费，且耗时是熔断判断的输入。
      usage = mergeSlotUsage(usage, { promptTokens: 0, completionTokens: 0 }, durationMs);
      if (timedOut) {
        return { ok: false, reason: 'timeout', detail: `修饰模型在 ${timeoutMs}ms 内未返回`, usage };
      }
      if (signal.aborted) {
        return { ok: false, reason: 'aborted', detail: '任务已中止', usage };
      }
      const message = err instanceof Error ? err.message : String(err);
      // 截断错误文本：上游报错体可能很长，不能原样灌进 SSE / 日志。
      return { ok: false, reason: 'upstream_error', detail: message.slice(0, 300), usage };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}