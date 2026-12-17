/**
 * A 刀 · runRefineSlot 编排一致性（降级帧 / span / 记账三处一次写全）。
 *
 * 为什么单测这一层：真实 e2e 只能看到「SSE 有没有 slot_degraded」，
 * 而 R-2/R-8 还要求「缺省不写槽位成本」「中止不进 degradedSlots」。
 * 这些副作用靠 spy 才看得清，且不依赖 DB 与 observability 开关。
 */

import { describe, expect, it } from 'vitest';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import { runRefineSlot, type RunRefineSlotInput } from '../src/services/agent/run-slots.js';

const validBrief = {
  version: 1,
  goal: '整理任务书',
  constraints: [],
  steps: ['第一步'],
  acceptance: ['完成'],
  openQuestions: [],
};

/** chat 的 signal 在第三参——接错位会把 abort 监听挂到 params 上。 */
function stubAdapter(
  reply: (signal: AbortSignal) => Promise<{ content: string; usage: { promptTokens: number; completionTokens: number } }>,
): OpenAICompatibleAdapter {
  return {
    chat: (_params: unknown, _caps: unknown, signal: AbortSignal) => reply(signal),
  } as unknown as OpenAICompatibleAdapter;
}

interface FakeSse {
  events: Array<{ name: string; data: any }>;
  stages: string[];
  emit: (name: string, data: unknown) => void;
  emitStage: (stage: string) => void;
}

function makeSse(): FakeSse {
  const events: FakeSse['events'] = [];
  const stages: string[] = [];
  return { events, stages, emit: (name, data) => events.push({ name, data }), emitStage: (stage) => stages.push(stage) };
}

function makeRunState() {
  const calls = { stage: [] as any[], cost: [] as any[], slotDegraded: [] as any[] };
  return {
    calls,
    stage: (...a: any[]) => calls.stage.push(a),
    cost: (...a: any[]) => calls.cost.push(a),
    slotDegraded: (...a: any[]) => calls.slotDegraded.push(a),
  };
}

function slotInput(over: Partial<RunRefineSlotInput>) {
  const spans: any[] = [];
  const sse = makeSse();
  const rs = makeRunState();
  const input: RunRefineSlotInput = {
    adapter: stubAdapter(async () => ({ content: JSON.stringify(validBrief), usage: { promptTokens: 3, completionTokens: 4 } })),
    sse: sse as unknown as RunRefineSlotInput['sse'],
    runId: 'run-1',
    message: '用户请求',
    provider: 'custom',
    refineProvider: 'custom',
    refineModel: 'refine-model',
    apiKey: 'k',
    isFallback: false,
    thinkingLevel: 0,
    signal: new AbortController().signal,
    providerBaseUrl: (p, custom) => custom ?? `https://${p}.example/v1`,
    runState: rs as unknown as RunRefineSlotInput['runState'],
    traceId: 'trace-1',
    recordSpan: (span) => spans.push(span),
    ...over,
  };
  return { input, spans, sse, rs };
}

describe('runRefineSlot · 编排一致性', () => {
  it('成功：返回任务书段、进入 refining、记 span(ok)、记 refine 用量', async () => {
    const { input, spans, sse, rs } = slotInput({});
    const section = await runRefineSlot(input);
    expect(section).toContain('【任务书');
    expect(sse.stages).toEqual(['refining']);
    expect(sse.events).toHaveLength(0); // 无降级帧
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ name: 'slot:refine', status: 'ok' });
    expect(rs.calls.cost).toHaveLength(1);
    expect(rs.calls.slotDegraded).toHaveLength(0);
  });

  // [attribution=human] 5.3：trace detail 截断 ≤500（goal 上限 500，拼上 model 必然超）。
  it('trace detail 截断到 500 字符以内（5.3）', async () => {
    const longGoal = 'x'.repeat(500);
    const { input, spans } = slotInput({
      adapter: stubAdapter(async () => ({
        content: JSON.stringify({ ...validBrief, goal: longGoal }),
        usage: { promptTokens: 1, completionTokens: 1 },
      })),
    });
    await runRefineSlot(input);
    expect(spans[0].detail.length).toBeLessThanOrEqual(501);
    expect(spans[0].detail).toContain('model=custom/refine-model');
  });

  it('未配置槽位：不调用模型、不发事件、不记 span', async () => {
    let called = false;
    const { input, spans, sse } = slotInput({
      refineProvider: undefined,
      refineModel: undefined,
      adapter: stubAdapter(async () => {
        called = true;
        return { content: '', usage: { promptTokens: 0, completionTokens: 0 } };
      }),
    });
    const section = await runRefineSlot(input);
    expect(section).toBe('');
    expect(called).toBe(false);
    expect(sse.events).toHaveLength(0);
    expect(spans).toHaveLength(0);
  });

  it('非 JSON：返回空段 + slot_degraded(invalid_json) + span(error)', async () => {
    const { input, spans, sse, rs } = slotInput({
      adapter: stubAdapter(async () => ({ content: '对不起，我做不到', usage: { promptTokens: 3, completionTokens: 4 } })),
    });
    const section = await runRefineSlot(input);
    expect(section).toBe('');
    const degraded = sse.events.find((e) => e.name === 'slot_degraded')!;
    expect(degraded.data).toMatchObject({ slot: 'refine', reason: 'invalid_json', stage: 'refine' });
    expect(rs.calls.slotDegraded).toHaveLength(1);
    expect(spans[0]).toMatchObject({ name: 'slot:refine', status: 'error' });
  });

  it('用户中止：不发降级帧、不进 degradedSlots（R-8）', async () => {
    const ac = new AbortController();
    const { input, sse, rs } = slotInput({
      signal: ac.signal,
      adapter: stubAdapter(
        (signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ),
    });
    const pending = runRefineSlot(input);
    setTimeout(() => ac.abort(), 10);
    const section = await pending;
    expect(section).toBe('');
    expect(sse.events).toHaveLength(0);
    expect(rs.calls.slotDegraded).toHaveLength(0);
  });
});