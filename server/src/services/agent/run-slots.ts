/**
 * A · Refine 槽位的运行编排：解析 → 调用 → 降级可见 → 记账 → trace。
 *
 * 为什么独立成模块（设计 R-3）：主循环只应负责「拿到任务书段 → 拼进 system prompt」。
 * 把提示词构造、JSON 校验、超时、降级帧都留在 agent-loop 里，会让主循环每加一个槽位
 * 就膨胀一截，且行数棘轮很快见底。这里收敛全部副作用，agent-loop 的净增只剩一次调用。
 */

import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { TraceSpanKind } from '../observability/trace.service.js';
import type { SseWriter } from './sse-writer.js';
import type { RunStateService } from './run-state.service.js';
import { readSlotSettings, resolveRefineSlot } from './slot-config.js';
import { RefineSlotService } from './refine-slot.service.js';
import { formatBriefSection } from './refined-brief.schema.js';
import type { SseSlotDegradedPayload } from '../../types/agent-events.js';

export interface RunRefineSlotInput {
  adapter: OpenAICompatibleAdapter;
  sse: SseWriter;
  runId: string;
  message: string;
  provider: string;
  customBaseUrl?: string;
  refineProvider?: string;
  refineModel?: string;
  apiKey: string;
  isFallback: boolean;
  thinkingLevel: 0 | 1 | 2 | 3;
  signal: AbortSignal;
  providerBaseUrl: (provider: string, customBaseUrl?: string) => string;
  runState?: RunStateService;
  traceId: string | null;
  recordSpan: (span: {
    kind: TraceSpanKind;
    name: string;
    status?: 'ok' | 'error';
    detail?: string;
    durationMs?: number;
  }) => void;
}

/** trace detail 上限 500（spec §5.7.3.1）：goal 最长 500，拼上 model 后必然超限。 */
const DETAIL_MAX = 500;

function clip(text: string): string {
  return text.length <= DETAIL_MAX ? text : `${text.slice(0, DETAIL_MAX)}…`;
}

/**
 * 槽位降级统一出口：协议帧 + 报告证据 + 日志，三处一次写全。
 * 只有「真的发生降级」才走这里；用户主动中止不算降级（R-8）。
 */
function degrade(
  p: RunRefineSlotInput,
  reason: SseSlotDegradedPayload['reason'],
  detail: string,
): void {
  p.sse.emit('slot_degraded', {
    runId: p.runId,
    slot: 'refine',
    reason,
    stage: 'refine',
    detail,
    at: Date.now(),
  });
  void p.runState?.slotDegraded(p.runId, { slot: 'refine', reason, detail });
  console.warn(`[slot] refine degraded: ${reason} (${detail})`);
}

/**
 * 执行一次修饰槽。
 * @returns 可拼进 system prompt 的任务书段；未启用 / 失败 / 中止时为空串。
 */
export async function runRefineSlot(p: RunRefineSlotInput): Promise<string> {
  const settings = readSlotSettings();
  const slot = resolveRefineSlot({
    provider: p.provider,
    refineProvider: p.refineProvider,
    refineModel: p.refineModel,
    apiKey: p.apiKey,
    execProvider: p.provider,
    baseUrlOf: () => p.providerBaseUrl(p.provider, p.customBaseUrl),
    isFallback: p.isFallback,
    trialDisabled: settings.trialDisabled,
  });
  if (slot.mode === 'disabled') return '';
  if (slot.mode === 'degraded') {
    degrade(p, slot.reason, slot.detail);
    return '';
  }

  p.sse.emitStage('refining');
  void p.runState?.stage(p.runId, 'refining');
  const startedAt = Date.now();
  const outcome = await new RefineSlotService(p.adapter).run({
    message: p.message,
    slot: slot.target,
    thinkingLevel: p.thinkingLevel,
    signal: p.signal,
    timeoutMs: settings.refineTimeoutMs,
  });
  // 槽位用量单独记账：不并入执行 usage，避免槽位挤占任务 token 预算。
  void p.runState?.cost(p.runId, {
    refinePromptTokens: outcome.usage.promptTokens,
    refineCompletionTokens: outcome.usage.completionTokens,
    refineCalls: outcome.usage.calls,
    refineDurationMs: outcome.usage.durationMs,
  });

  if (outcome.ok) {
    p.recordSpan({
      kind: 'update',
      name: 'slot:refine',
      status: 'ok',
      detail: clip(`model=${outcome.brief.sourceModel}; goal=${outcome.brief.goal}`),
      durationMs: outcome.durationMs,
    });
    return formatBriefSection(outcome.brief);
  }
  // aborted 是用户主动中止，不是槽位故障：不发降级帧、不计入 degradedSlots。
  if (outcome.reason !== 'aborted') {
    degrade(p, outcome.reason, outcome.detail);
    p.recordSpan({
      kind: 'update',
      name: 'slot:refine',
      status: 'error',
      detail: clip(`${outcome.reason}: ${outcome.detail}`),
      durationMs: Date.now() - startedAt,
    });
  }
  return '';
}