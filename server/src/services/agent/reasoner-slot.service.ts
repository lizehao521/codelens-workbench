/**
 * Reasoner 槽位服务：为「规划 / 反思」阶段提供独立的思考模型。
 *
 * 与 Refine 槽位的共同边界（design §2.1.2）：
 *  - 非流式单次调用、独立超时、不写 RunState、不抛异常；
 *  - 失败只返回 ok:false，由编排层决定降级可见与熔断计数。
 *
 * 与 Refine 的关键差异 —— **正交性**：`thinkingLevel` 原样透传给思考模型。
 * 档位回答「想多深」，槽位回答「由谁想」，二者分别进入不同模型的请求体，互不覆盖。
 */

import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { UpstreamMessage } from '../../types/index.js';
import { emptySlotUsage, mergeSlotUsage, type SlotUsage } from './slot-usage.js';

export interface ReasonerSlotInput {
  slot: { provider: string; model: string; baseUrl: string; apiKey: string };
  /** message + 会话摘要压缩后的任务摘要（不含工具正文）。 */
  taskSummary: string;
  thinkingLevel: 0 | 1 | 2 | 3;
  phase: 'plan' | 'reflect';
  /** 已 link 到 run 级信号的 signal。 */
  signal: AbortSignal;
  timeoutMs: number;
}

export type ReasonerOutcome =
  | { ok: true; planText: string; usage: SlotUsage; durationMs: number }
  | {
      ok: false;
      reason: 'timeout' | 'upstream_error' | 'empty' | 'aborted';
      detail: string;
      usage: SlotUsage;
    };

/** 规划/反思提示词：只产出短计划，不产出正文，避免挤占执行预算。 */
export function buildReasonerMessages(taskSummary: string, phase: 'plan' | 'reflect'): UpstreamMessage[] {
  const system =
    phase === 'plan'
      ? [
          '你是任务规划器。针对用户请求给出一份简洁的可执行计划。',
          '只输出计划本身：3~8 条编号步骤，指出关键约束与风险；不要输出代码、不要复述请求全文。',
        ]
      : [
          '你是任务复盘器。基于当前进展给出下一步建议。',
          '只输出 3 条以内的补充或纠偏要点；不要重复已完成的工作。',
        ];
  return [
    { role: 'system', content: system.join('\n') },
    { role: 'user', content: taskSummary },
  ];
}

export class ReasonerSlotService {
  constructor(private readonly adapter: OpenAICompatibleAdapter) {}

  async plan(input: ReasonerSlotInput): Promise<ReasonerOutcome> {
    const { slot, signal, timeoutMs } = input;
    // 入口即已中止：addEventListener 对已 abort 信号是 no-op，本地 controller 不会被 abort，
    // 会白白发出一次上游调用。这里短路返回，中止态不进降级（R-8）。
    if (signal.aborted) {
      return { ok: false, reason: 'aborted', detail: '任务已中止', usage: emptySlotUsage() };
    }
    // 本地 controller 同时承接用户中止与槽位超时，用 timedOut 区分：
    // 各 fetch 实现对 abort 的报错形态不一致，不能靠错误文本判断。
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
          messages: buildReasonerMessages(input.taskSummary, input.phase),
          temperature: 0.3,
          maxTokens: 2000,
          stream: false,
          // 正交性落地：档位原样交给思考模型。
          thinkingLevel: input.thinkingLevel,
        },
        undefined,
        controller.signal,
      );
      const durationMs = Date.now() - startedAt;
      usage = mergeSlotUsage(usage, result.usage, durationMs);
      const text = result.content.trim();
      if (!text) {
        return { ok: false, reason: 'empty', detail: '思考模型返回空内容', usage };
      }
      return { ok: true, planText: text, usage, durationMs };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      usage = mergeSlotUsage(usage, { promptTokens: 0, completionTokens: 0 }, durationMs);
      if (timedOut) {
        return { ok: false, reason: 'timeout', detail: `思考模型在 ${timeoutMs}ms 内未返回`, usage };
      }
      if (signal.aborted) {
        return { ok: false, reason: 'aborted', detail: '任务已中止', usage };
      }
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, reason: 'upstream_error', detail: message.slice(0, 300), usage };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}