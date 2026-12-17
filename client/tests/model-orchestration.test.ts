/**
 * A 刀 · 模型编排前端回归。
 *
 * 三件事必须被自动化：
 *  1. 未启用槽位时，请求体**不出现任何 refine\* 键**（缺省零回归的前端落点）；
 *  2. `slot_degraded` SSE 帧能路由到 handler（否则降级对用户不可见）；
 *  3. runStore 的降级记录按槽位去重、并可由 run_report 补齐。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { parseAgentSSE } from '../src/services/stream';
import { useOrchestrationStore, withOrchestration } from '../src/stores/orchestrationStore';
import { useRunStore } from '../src/stores/runStore';
import type { RunReport } from '../src/types';

/** 与 reasoning-stream.test.ts 同款 reader 桩：覆盖解析逻辑即可。 */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let i = 0;
  const stream = {
    getReader: () => ({
      read: async () => (i < chunks.length ? { done: false, value: encoder.encode(chunks[i++]) } : { done: true, value: undefined }),
    }),
  } as unknown as ReadableStream<Uint8Array>;
  return { body: stream } as unknown as Response;
}

beforeEach(() => {
  useOrchestrationStore.getState().setRefine(null);
  // 思考槽同样要归零：store 会把配置写回 localStorage，不清理会跨用例串味。
  useOrchestrationStore.getState().setReasoner(null);
  useRunStore.getState().reset();
});

describe('withOrchestration · 思考槽三态', () => {
  it("'follow' 与 null 都不写 reasoner 键（后端两者等价）", () => {
    useOrchestrationStore.getState().setReasoner('follow');
    const follow = withOrchestration({ thinkingLevel: 1 });
    expect('reasonerProvider' in follow).toBe(false);
    expect('reasonerModel' in follow).toBe(false);

    useOrchestrationStore.getState().setReasoner(null);
    const off = withOrchestration({ thinkingLevel: 1 });
    expect('reasonerProvider' in off).toBe(false);
    expect('reasonerModel' in off).toBe(false);
  });

  it('指定模型时成对写入 reasonerProvider / reasonerModel', () => {
    useOrchestrationStore.getState().setReasoner({ provider: 'p2', model: 'think-1' });
    expect(withOrchestration({ thinkingLevel: 2 })).toEqual({
      thinkingLevel: 2,
      reasonerProvider: 'p2',
      reasonerModel: 'think-1',
    });
  });

  it('两槽互不覆盖：设思考不丢修饰，设修饰不丢思考', () => {
    const store = useOrchestrationStore.getState();
    store.setRefine({ provider: 'p1', model: 'r1' });
    store.setReasoner('follow');
    expect(useOrchestrationStore.getState().refine).toEqual({ provider: 'p1', model: 'r1' });

    useOrchestrationStore.getState().setRefine(null);
    expect(useOrchestrationStore.getState().reasoner).toBe('follow');
  });
});

describe('withOrchestration · 缺省零回归', () => {
  it('未启用时不写任何 refine 键，也不覆盖已有 patch', () => {
    const patch = withOrchestration({ thinkingLevel: 2 });
    expect(patch).toEqual({ thinkingLevel: 2 });
    expect('refineProvider' in patch).toBe(false);
    expect('refineModel' in patch).toBe(false);
  });

  it('启用时成对写入 refineProvider / refineModel', () => {
    useOrchestrationStore.getState().setRefine({ provider: 'custom', model: 'refine-1' });
    expect(withOrchestration({ thinkingLevel: 1 })).toEqual({
      thinkingLevel: 1,
      refineProvider: 'custom',
      refineModel: 'refine-1',
    });
  });

  it('残缺配置（空 model）视为未启用', () => {
    useOrchestrationStore.getState().setRefine({ provider: 'custom', model: '   ' });
    expect(withOrchestration()).toEqual({});
    expect(useOrchestrationStore.getState().refine).toBeNull();
  });
});

describe('parseAgentSSE · slot_degraded 路由', () => {
  it('降级帧分发到 onSlotDegraded，且字段完整', async () => {
    const seen: any[] = [];
    const frame = {
      runId: 'run-1',
      slot: 'refine',
      reason: 'invalid_json',
      stage: 'refine',
      detail: '不是合法 JSON',
      at: 1,
    };
    await parseAgentSSE(sseResponse([`event: slot_degraded\ndata: ${JSON.stringify(frame)}\n\n`]), {
      onSlotDegraded: (data) => seen.push(data),
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ slot: 'refine', reason: 'invalid_json', detail: '不是合法 JSON' });
  });
});

describe('runStore · 降级记录', () => {
  it('applySlotDegraded 按槽位去重，保留最近一条', () => {
    const store = useRunStore.getState();
    store.applySlotDegraded({ slot: 'refine', reason: 'timeout', detail: '第一次' });
    store.applySlotDegraded({ slot: 'refine', reason: 'invalid_json', detail: '第二次' });
    expect(useRunStore.getState().degradedSlots).toEqual([
      { slot: 'refine', reason: 'invalid_json', detail: '第二次' },
    ]);
  });

  it('不同槽位并存，互不覆盖（为 C 刀留位）', () => {
    const store = useRunStore.getState();
    store.applySlotDegraded({ slot: 'refine', reason: 'timeout' });
    store.applySlotDegraded({ slot: 'reasoner', reason: 'circuit_open' });
    expect(useRunStore.getState().degradedSlots.map((d) => d.slot)).toEqual(['refine', 'reasoner']);
  });

  it('applyRunReport 用报告里的降级事实补齐', () => {
    const report = {
      runId: 'run-2',
      degradedSlots: [{ slot: 'refine', reason: 'schema_invalid' }],
    } as unknown as RunReport;
    useRunStore.getState().applyRunReport(report);
    expect(useRunStore.getState().degradedSlots).toEqual([{ slot: 'refine', reason: 'schema_invalid' }]);
  });
});