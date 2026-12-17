/**
 * slot-reasoner 测试夹具：stub 适配器 / 熔断器 / runReasonerSlot 编排 harness。
 * 从 slot-reasoner.test.ts 抽出（该文件触达行数棘轮上限，抽 harness 而非抬 ceiling）。
 */
import type { OpenAICompatibleAdapter } from '../../src/providers/openai-compatible.adapter.js';
import type { SseWriter } from '../../src/services/agent/sse-writer.js';
import type { RunStateService } from '../../src/services/agent/run-state.service.js';
import type { TraceSpanKind } from '../../src/services/observability/trace.service.js';
import { SlotCircuitBreaker } from '../../src/services/agent/slot-circuit-breaker.js';
import type { runReasonerSlot } from '../../src/services/agent/run-reasoner-slot.js';

export const slot = { provider: 'custom', model: 'fake-reasoner', baseUrl: 'https://x/v1', apiKey: 'k' };

export function stubAdapter(
  reply: (params: Record<string, unknown>, signal: AbortSignal) => Promise<{ content: string; usage: { promptTokens: number; completionTokens: number } }>,
): OpenAICompatibleAdapter {
  // chat(params, caps, signal)：signal 在第三参，接错位会让 abort 不被感知。
  return { chat: (params: unknown, _caps: unknown, signal: AbortSignal) => reply(params as Record<string, unknown>, signal) } as unknown as OpenAICompatibleAdapter;
}

// ── 熔断器 ────────────────────────────────────────────────────────────────────

export function breakerAt(nowRef: { t: number }) {
  return new SlotCircuitBreaker({ threshold: 3, cooldownMs: 60_000, now: () => nowRef.t });
}

export interface Harness {
  events: Array<{ name: string; payload: any }>;
  stages: string[];
  costs: Array<Record<string, unknown>>;
  degraded: Array<Record<string, unknown>>;
  spans: Array<{ kind: TraceSpanKind; name: string; status?: string }>;
  args: Parameters<typeof runReasonerSlot>[0];
}

export function harness(adapter: OpenAICompatibleAdapter, breaker = breakerAt({ t: 0 }), extra: Record<string, unknown> = {}): Harness {
  const events: Harness['events'] = [];
  const stages: string[] = [];
  const costs: Harness['costs'] = [];
  const degraded: Harness['degraded'] = [];
  const spans: Harness['spans'] = [];
  const sse = {
    emit: (name: string, payload: unknown) => events.push({ name, payload }),
    emitStage: (stage: string) => stages.push(stage),
  } as unknown as SseWriter;
  const runState = {
    cost: (_id: string, c: Record<string, unknown>) => costs.push(c),
    slotDegraded: (_id: string, r: Record<string, unknown>) => degraded.push(r),
    stage: (_id: string, s: string) => stages.push(`state:${s}`),
  } as unknown as RunStateService;
  const args = {
    adapter, sse, runId: 'run-1', sessionId: 's1', message: '做一个功能', provider: 'custom',
    customBaseUrl: 'https://x', reasonerProvider: 'custom', reasonerModel: 'fake-reasoner',
    apiKey: 'k', isFallback: false, thinkingLevel: 1 as const, signal: new AbortController().signal,
    providerBaseUrl: () => 'https://x/v1', runState, traceId: 't1', breaker,
    recordSpan: (span: { kind: TraceSpanKind; name: string; status?: string }) => spans.push(span),
    ...extra,
  } as Parameters<typeof runReasonerSlot>[0];
  return { events, stages, costs, degraded, spans, args };
}

