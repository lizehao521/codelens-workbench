/**
 * C · Reasoner 槽位的运行编排：熔断检查 → 调用 → 记账 → trace → 降级可见。
 *
 * 为什么独立成模块（沿用 R-3）：主循环只应处理「拿到规划段 → 拼进 system prompt」。
 * 熔断/超时/降级帧/trace 全是副作用，留在 agent-loop 会让主循环迅速逼近行数上限。
 *
 * 缺省零回归：reasoner 未配置时 resolve 返回 disabled，本函数直接返回空串，
 * 不产生任何上游调用、不写 cost、不发事件。
 */

import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { TraceSpanKind } from '../observability/trace.service.js';
import type { SseWriter } from './sse-writer.js';
import type { RunStateService } from './run-state.service.js';
import type { SlotCircuitBreaker } from './slot-circuit-breaker.js';
import { readSlotSettings, resolveReasonerSlot, resolveReasonerTimeoutMs } from './slot-config.js';
import { ReasonerSlotService } from './reasoner-slot.service.js';
import type { SseSlotDegradedPayload } from '../../types/agent-events.js';

export interface RunReasonerSlotInput {
  adapter: OpenAICompatibleAdapter;
  sse: SseWriter;
  runId: string;
  sessionId: string;
  message: string;
  provider: string;
  customBaseUrl?: string;
  reasonerProvider?: string;
  reasonerModel?: string;
  /** v1.1：跨 Provider 思考槽自带的 Base URL 与密钥（与执行模型解耦）。 */
  reasonerBaseUrl?: string;
  reasonerApiKey?: string;
  apiKey: string;
  isFallback: boolean;
  thinkingLevel: 0 | 1 | 2 | 3;
  signal: AbortSignal;
  providerBaseUrl: (provider: string, customBaseUrl?: string) => string;
  runState?: RunStateService;
  traceId: string | null;
  breaker: SlotCircuitBreaker;
  recordSpan: (span: {
    kind: TraceSpanKind;
    name: string;
    status?: 'ok' | 'error';
    detail?: string;
    durationMs?: number;
  }) => void;
}

/** 槽位降级统一出口：协议帧 + 报告证据 + 日志。用户中止不算降级（R-8）。 */
function degrade(p: RunReasonerSlotInput, reason: SseSlotDegradedPayload['reason'], detail: string): void {
  p.sse.emit('slot_degraded', { runId: p.runId, slot: 'reasoner', reason, stage: 'plan', detail, at: Date.now() });
  void p.runState?.slotDegraded(p.runId, { slot: 'reasoner', reason, detail });
  console.warn(`[slot] reasoner degraded: ${reason} (${detail})`);
}

/**
 * 执行一次规划槽。
 * @returns 可拼进 system prompt 的规划段（仅本轮注入）；未启用 / 熔断 / 失败 / 中止时为空串。
 */
export async function runReasonerSlot(p: RunReasonerSlotInput): Promise<string> {
  const settings = readSlotSettings();
  const slot = resolveReasonerSlot({
    provider: p.provider,
    reasonerProvider: p.reasonerProvider,
    reasonerModel: p.reasonerModel,
    slotApiKey: p.reasonerApiKey,
    slotBaseUrl: p.reasonerBaseUrl,
    apiKey: p.apiKey,
    execProvider: p.provider,
    baseUrlOf: () => p.providerBaseUrl(p.provider, p.customBaseUrl),
    isFallback: p.isFallback,
    trialDisabled: settings.trialDisabled,
  });
  // 「关闭」与「跟随执行模型」在后端等价：都不产生独立调用。
  if (slot.mode === 'disabled') return '';
  if (slot.mode === 'degraded') {
    degrade(p, slot.reason, slot.detail);
    return '';
  }

  const key = `${p.sessionId}:reasoner`;
  const gate = p.breaker.check(key);
  if (gate.open) {
    // 熔断短路：明确告知「本 run 改用执行模型自行规划」，而不是静默少一段。
    degrade(p, 'circuit_open', `槽位熔断中，${Math.ceil(gate.retryAfterMs / 1000)}s 后重试`);
    return '';
  }

  p.sse.emitStage('planning');
  void p.runState?.stage(p.runId, 'planning');
  const startedAt = Date.now();
  const outcome = await new ReasonerSlotService(p.adapter).plan({
    slot: slot.target,
    // 摘要截断：规划只需要目标与约束，不把整段工具正文灌给思考模型。
    taskSummary: p.message.slice(0, 4000),
    thinkingLevel: p.thinkingLevel,
    phase: 'plan',
    signal: p.signal,
    // 审计 P2：按模型超时覆盖（推理模型首字慢），缺省回落静态 REASONER_TIMEOUT_MS。
    // NEW40 A-4：回落不再静默——miss 落 trace（slot:timeout-miss），可回查「表没命中」。
    timeoutMs: resolveReasonerTimeoutMs(slot.target.model, settings.reasonerTimeoutMs, {
      onMiss: (detail) => p.recordSpan({ kind: 'update', name: 'slot:timeout-miss', detail }),
    }),
  });
  if (outcome.usage.calls > 0) {
    void p.runState?.cost(p.runId, {
      reasonerPromptTokens: outcome.usage.promptTokens,
      reasonerCompletionTokens: outcome.usage.completionTokens,
      reasonerCalls: outcome.usage.calls,
      reasonerDurationMs: outcome.usage.durationMs,
      // R-8：用户中止不是槽位故障，不能记进 reasonerDegraded（否则审计面把中止误标为「槽位坏了」）。
      reasonerDegraded: !outcome.ok && outcome.reason !== 'aborted',
    });
  }

  if (outcome.ok) {
    p.breaker.recordSuccess(key);
    p.recordSpan({
      kind: 'update',
      name: 'slot:reason',
      status: 'ok',
      detail: `model=${slot.target.model}; phase=plan`,
      durationMs: outcome.durationMs,
    });
    return `## 规划（由思考模型产出，仅本轮有效）\n${outcome.planText}`;
  }

  // 用户主动中止不是槽位故障：不记熔断、不发降级帧。
  if (outcome.reason === 'aborted') {
    // 若本次是半开放行的 in-flight 试探，中止意味着「没探出结果」——释放登记，
    // 让下次调用还能再放行一次试探；否则熔断器会永远停在半开在途态。
    p.breaker.releaseProbe(key);
    p.recordSpan({ kind: 'update', name: 'slot:reason', status: 'error', detail: 'aborted', durationMs: Date.now() - startedAt });
    return '';
  }
  p.breaker.recordFailure(key);
  degrade(p, outcome.reason, outcome.detail);
  p.recordSpan({
    kind: 'update',
    name: 'slot:reason',
    status: 'error',
    detail: `${outcome.reason}: ${outcome.detail}`,
    durationMs: Date.now() - startedAt,
  });
  return '';
}