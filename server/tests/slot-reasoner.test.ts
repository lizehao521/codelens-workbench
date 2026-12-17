/**
 * C 刀 · Reasoner 槽位与熔断器（闸门-3）。
 *
 * 覆盖四类判据（G3-1 ~ G3-4）：
 *  - G3-1：连续失败达阈值 → 熔断打开，下一次短路且不调用上游，降级 reason=circuit_open；
 *  - G3-2：冷却后半开放行，成功即清零；
 *  - G3-3：单次超时 → 主链路不中断、返回空规划，degraded 记录 + cost.reasonerDegraded=true；
 *  - G3-4：trace span kind 必须是既有白名单内的 'update'（未扩白名单也能落 span；
 *          把 kind 改成非法值，本用例必须转红）。
 *
 * 另验证正交性：thinkingLevel 原样透传给思考模型，不被槽位覆盖。
 */

import { afterEach, describe, expect, it } from 'vitest';
import type { OpenAICompatibleAdapter } from '../src/providers/openai-compatible.adapter.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';
import type { RunStateService } from '../src/services/agent/run-state.service.js';
import type { TraceSpanKind } from '../src/services/observability/trace.service.js';
import { SlotCircuitBreaker } from '../src/services/agent/slot-circuit-breaker.js';
import { ReasonerSlotService, buildReasonerMessages } from '../src/services/agent/reasoner-slot.service.js';
import { runReasonerSlot } from '../src/services/agent/run-reasoner-slot.js';
import { resolveReasonerSlot, resolveReasonerTimeoutMs } from '../src/services/agent/slot-config.js';

const slot = { provider: 'custom', model: 'fake-reasoner', baseUrl: 'https://x/v1', apiKey: 'k' };

function stubAdapter(
  reply: (params: Record<string, unknown>, signal: AbortSignal) => Promise<{ content: string; usage: { promptTokens: number; completionTokens: number } }>,
): OpenAICompatibleAdapter {
  // chat(params, caps, signal)：signal 在第三参，接错位会让 abort 不被感知。
  return { chat: (params: unknown, _caps: unknown, signal: AbortSignal) => reply(params as Record<string, unknown>, signal) } as unknown as OpenAICompatibleAdapter;
}

// ── 熔断器 ────────────────────────────────────────────────────────────────────

function breakerAt(nowRef: { t: number }) {
  return new SlotCircuitBreaker({ threshold: 3, cooldownMs: 60_000, now: () => nowRef.t });
}

describe('SlotCircuitBreaker · 闸门-3', () => {
  it('连续 3 次失败才打开，前两次仍放行（G3-1）', () => {
    const now = { t: 1_000 };
    const cb = breakerAt(now);
    const key = 's1:reasoner';
    cb.recordFailure(key);
    cb.recordFailure(key);
    expect(cb.check(key).open).toBe(false);
    cb.recordFailure(key);
    expect(cb.check(key)).toEqual({ open: true, retryAfterMs: 60_000 });
  });

  it('冷却结束后半开；成功一次即清零（G3-2）', () => {
    const now = { t: 0 };
    const cb = breakerAt(now);
    const key = 's1:reasoner';
    for (let i = 0; i < 3; i++) cb.recordFailure(key);
    now.t = 60_000;
    expect(cb.check(key).open).toBe(false); // 半开放行
    cb.recordSuccess(key);
    expect(cb.check(key).open).toBe(false);
    // 清零后再失败两次不应立刻打开（证明计数真的被清掉了）。
    cb.recordFailure(key);
    cb.recordFailure(key);
    expect(cb.check(key).open).toBe(false);
  });

  it('半开试探再次失败 → 立即重新打开并刷新冷却', () => {
    const now = { t: 0 };
    const cb = breakerAt(now);
    const key = 's1:reasoner';
    for (let i = 0; i < 3; i++) cb.recordFailure(key);
    now.t = 60_000;
    expect(cb.check(key).open).toBe(false);
    cb.recordFailure(key);
    expect(cb.check(key).open).toBe(true);
    expect(cb.check(key).retryAfterMs).toBe(60_000);
  });

  it('不同 key 互不牵连（会话隔离）', () => {
    const cb = breakerAt({ t: 0 });
    for (let i = 0; i < 3; i++) cb.recordFailure('a:reasoner');
    expect(cb.check('a:reasoner').open).toBe(true);
    expect(cb.check('b:reasoner').open).toBe(false);
  });

  it('半开态并发试探只放行一个（在途 probe 拦下后续）', () => {
    const now = { t: 0 };
    const cb = breakerAt(now);
    const key = 's1:reasoner';
    for (let i = 0; i < 3; i++) cb.recordFailure(key);
    now.t = 60_000;
    expect(cb.check(key).open).toBe(false); // 第一次放行并登记 in-flight
    expect(cb.check(key).open).toBe(true); // 在途期间并发调用方被拦
    cb.recordSuccess(key); // probe 成功 → 清零
    expect(cb.check(key).open).toBe(false);
  });

  it('半开 probe 失败后重新打开，且 in-flight 登记被清除', () => {
    const now = { t: 0 };
    const cb = breakerAt(now);
    const key = 's1:reasoner';
    for (let i = 0; i < 3; i++) cb.recordFailure(key);
    now.t = 60_000;
    expect(cb.check(key).open).toBe(false); // 放行一次
    cb.recordFailure(key); // probe 失败
    expect(cb.check(key).open).toBe(true);
    now.t = 120_000; // 冷却再次结束
    expect(cb.check(key).open).toBe(false); // 又能放行一个新的 probe
    expect(cb.check(key).open).toBe(true); // 该 probe 在途时并发仍被拦
  });
});

// ── ReasonerSlotService ───────────────────────────────────────────────────────

describe('ReasonerSlotService · 失败分类与正交性', () => {
  it('正常返回 → ok，并原样透传 thinkingLevel（档位与槽位互不覆盖）', async () => {
    let seen: Record<string, unknown> = {};
    const svc = new ReasonerSlotService(
      stubAdapter(async (params) => {
        seen = params;
        return { content: '1. 读取需求\n2. 实施', usage: { promptTokens: 21, completionTokens: 9 } };
      }),
    );
    const out = await svc.plan({ slot, taskSummary: '做什么', thinkingLevel: 3, phase: 'plan', signal: new AbortController().signal, timeoutMs: 5_000 });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.planText).toContain('1. 读取需求');
    expect(seen.thinkingLevel).toBe(3);
    expect(seen.model).toBe('fake-reasoner');
  });

  it('空内容 → empty（空计划不是有效规划）', async () => {
    const svc = new ReasonerSlotService(stubAdapter(async () => ({ content: '   ', usage: { promptTokens: 1, completionTokens: 0 } })));
    const out = await svc.plan({ slot, taskSummary: 'x', thinkingLevel: 1, phase: 'plan', signal: new AbortController().signal, timeoutMs: 5_000 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('empty');
  });

  it('超时 → timeout', async () => {
    const svc = new ReasonerSlotService(
      stubAdapter((_p, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))),
    );
    const out = await svc.plan({ slot, taskSummary: 'x', thinkingLevel: 1, phase: 'plan', signal: new AbortController().signal, timeoutMs: 20 });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('timeout');
  });

  it('用户中止 → aborted（不算槽位故障）', async () => {
    const ac = new AbortController();
    const svc = new ReasonerSlotService(
      stubAdapter((_p, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))),
    );
    const pending = svc.plan({ slot, taskSummary: 'x', thinkingLevel: 1, phase: 'plan', signal: ac.signal, timeoutMs: 5_000 });
    setTimeout(() => ac.abort(), 10);
    const out = await pending;
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('aborted');
  });

  it('入口即已中止 → 立即返回 aborted，不发出上游调用', async () => {
    let calls = 0;
    const ac = new AbortController();
    ac.abort(); // 进入槽位前信号已 abort
    const svc = new ReasonerSlotService(
      stubAdapter(async () => {
        calls++;
        return { content: 'plan', usage: { promptTokens: 1, completionTokens: 1 } };
      }),
    );
    const out = await svc.plan({ slot, taskSummary: 'x', thinkingLevel: 1, phase: 'plan', signal: ac.signal, timeoutMs: 5_000 });
    expect(calls).toBe(0);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toBe('aborted');
  });

  it('buildReasonerMessages 区分 plan / reflect，且 user 段是摘要', () => {
    const plan = buildReasonerMessages('摘要', 'plan');
    expect(String(plan[0]!.content)).toContain('可执行计划');
    expect(plan[1]).toMatchObject({ role: 'user', content: '摘要' });
    const reflect = buildReasonerMessages('摘要', 'reflect');
    expect(String(reflect[0]!.content)).toContain('复盘');
  });
});

// ── 编排层（runReasonerSlot） ─────────────────────────────────────────────────

interface Harness {
  events: Array<{ name: string; payload: any }>;
  stages: string[];
  costs: Array<Record<string, unknown>>;
  degraded: Array<Record<string, unknown>>;
  spans: Array<{ kind: TraceSpanKind; name: string; status?: string }>;
  args: Parameters<typeof runReasonerSlot>[0];
}

function harness(adapter: OpenAICompatibleAdapter, breaker = breakerAt({ t: 0 }), extra: Record<string, unknown> = {}): Harness {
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

describe('runReasonerSlot · 编排与降级可见', () => {
  it('未配置 reasoner → 零调用、零事件、零记账（缺省零回归）', async () => {
    const h = harness(stubAdapter(async () => ({ content: 'plan', usage: { promptTokens: 1, completionTokens: 1 } })), undefined, {
      reasonerProvider: undefined,
      reasonerModel: undefined,
    });
    const out = await runReasonerSlot(h.args);
    expect(out).toBe('');
    expect(h.events).toHaveLength(0);
    expect(h.stages).toHaveLength(0);
    expect(h.costs).toHaveLength(0);
  });

  it('成功 → 返回规划段、发 planning 阶段、记 reasoner 用量、span=update（G3-4）', async () => {
    const h = harness(stubAdapter(async () => ({ content: '1. 规划', usage: { promptTokens: 5, completionTokens: 3 } })));
    const out = await runReasonerSlot(h.args);
    expect(out).toContain('规划');
    expect(h.stages).toContain('planning');
    expect(h.costs[0]).toMatchObject({ reasonerCalls: 1, reasonerDegraded: false });
    expect(h.spans.filter((s) => s.name === 'slot:reason')[0]!.kind).toBe('update');
    expect(h.events).toHaveLength(0);
  });

  it('单次超时 → 主链路继续（返回空串）且降级可见（G3-3）', async () => {
    // 编排层超时来自 readSlotSettings，用 env 压到 20ms，避免真实 25s 等待。
    process.env.REASONER_TIMEOUT_MS = '20';
    const svcTimeout = stubAdapter((_p, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))));
    const h = harness(svcTimeout);
    const out = await runReasonerSlot(h.args);
    expect(out).toBe('');
    expect(h.events[0]).toMatchObject({ name: 'slot_degraded', payload: { slot: 'reasoner', reason: 'timeout' } });
    expect(h.costs[0]).toMatchObject({ reasonerDegraded: true });
    expect(h.spans.filter((s) => s.name === 'slot:reason')[0]!.status).toBe('error');
  });

  it('连续超时达阈值 → 下一次短路为 circuit_open 且不再调用上游（G3-1）', async () => {
    process.env.REASONER_TIMEOUT_MS = '20';
    let calls = 0;
    const failing = stubAdapter((_p, signal) => {
      calls++;
      return new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const breaker = breakerAt({ t: 0 });
    const h = harness(failing, breaker);
    for (let i = 0; i < 3; i++) await runReasonerSlot(h.args);
    const before = calls;
    const out = await runReasonerSlot(h.args);
    expect(out).toBe('');
    expect(calls).toBe(before); // 第 4 次没有触达上游
    const last = h.events.at(-1)!;
    expect(last).toMatchObject({ name: 'slot_degraded', payload: { reason: 'circuit_open' } });
  });

  it('用户中止不记熔断、不发降级帧（R-8）', async () => {
    const ac = new AbortController();
    const h = harness(
      stubAdapter((_p, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))),
      breakerAt({ t: 0 }),
      { signal: ac.signal },
    );
    const pending = runReasonerSlot(h.args);
    setTimeout(() => ac.abort(), 10);
    await pending;
    expect(h.events).toHaveLength(0);
    expect(h.degraded).toHaveLength(0);
    // R-8 的审计口径：中止不构成「槽位降级」，reasonerDegraded 必须仍为 false。
    expect(h.costs[0]).toMatchObject({ reasonerCalls: 1, reasonerDegraded: false });
  });

  // [attribution=human] 5.5：试用/兜底 Key 模式下槽位必须可见降级，且不产生调用。
  it('试用态（isFallback）→ 只发 slot_unavailable_in_trial 帧，不调用上游（5.5）', async () => {
    let calls = 0;
    const h = harness(
      stubAdapter(async () => {
        calls++;
        return { content: 'plan', usage: { promptTokens: 1, completionTokens: 1 } };
      }),
      breakerAt({ t: 0 }),
      { isFallback: true },
    );
    const out = await runReasonerSlot(h.args);
    expect(out).toBe('');
    expect(calls).toBe(0);
    expect(h.stages).toHaveLength(0);
    expect(h.events[0]).toMatchObject({
      name: 'slot_degraded',
      payload: { slot: 'reasoner', reason: 'slot_unavailable_in_trial' },
    });
  });
});

// [attribution=human] 5.5：解析层四态（关闭 / 可用 / 试用降级 / 跨 Provider 降级）中的后两态。
describe('resolveReasonerSlot · 试用与跨 Provider（5.5）', () => {
  const base = {
    provider: 'custom',
    reasonerProvider: 'custom',
    reasonerModel: 'r1',
    apiKey: 'k',
    execProvider: 'custom',
    baseUrlOf: () => 'https://x/v1',
    isFallback: false,
    trialDisabled: true,
  };

  it('兜底 Key 试用 → degraded(slot_unavailable_in_trial)', () => {
    const out = resolveReasonerSlot({ ...base, isFallback: true });
    expect(out.mode).toBe('degraded');
    if (out.mode === 'degraded') expect(out.reason).toBe('slot_unavailable_in_trial');
  });

  it('跨 Provider（无独立密钥）→ degraded(missing_slot_key)（A-1）', () => {
    const out = resolveReasonerSlot({ ...base, reasonerProvider: 'other' });
    expect(out.mode).toBe('degraded');
    if (out.mode === 'degraded') expect(out.reason).toBe('missing_slot_key');
  });

  // [attribution=human] v1.1：自带密钥的跨 Provider 思考槽（用户自己的 Key，与执行模型解耦）。
  it('自带密钥跨 Provider → active，且用槽位自己的 Base URL 与 Key', () => {
    const out = resolveReasonerSlot({ ...base, reasonerProvider: 'xfyun', slotApiKey: 'ak-own', slotBaseUrl: 'https://xf/v2' });
    expect(out.mode).toBe('active');
    if (out.mode === 'active') {
      expect(out.target.provider).toBe('xfyun');
      expect(out.target.baseUrl).toBe('https://xf/v2');
      expect(out.target.apiKey).toBe('ak-own');
    }
  });

  it('自带密钥时不受试用态限制（用的是用户自己的 Key，不是兜底额度）', () => {
    const out = resolveReasonerSlot({ ...base, isFallback: true, reasonerProvider: 'xfyun', slotApiKey: 'ak-own' });
    expect(out.mode).toBe('active');
  });

  // [attribution=human] NEW40 B-5：锁死顺序——slotApiKey 分支必须先于跨 Provider 分支，否则跨 Provider+自带密钥会被误降级 missing_slot_key。
  it('跨 Provider + 自带密钥 → active（顺序锁死）', () => {
    const out = resolveReasonerSlot({ ...base, execProvider: 'xfyun', reasonerProvider: 'magpie', slotApiKey: 'k', slotBaseUrl: 'https://magpie/v1' });
    expect(out.mode).toBe('active');
    if (out.mode === 'active') expect(out.target.apiKey).toBe('k');
  });
});

// [attribution=human] 审计 P2：按模型超时覆盖（推理模型首字慢，静态 25s 易误判）。
describe('resolveReasonerTimeoutMs · 按模型超时（审计 P2）', () => {
  const savedEnv = process.env.REASONER_TIMEOUT_BY_MODEL;
  afterEach(() => {
    if (savedEnv === undefined) delete process.env.REASONER_TIMEOUT_BY_MODEL;
    else process.env.REASONER_TIMEOUT_BY_MODEL = savedEnv;
  });

  it('内置表：magpie 45s / spark 60s / 550b 90s，其余回落静态值', () => {
    delete process.env.REASONER_TIMEOUT_BY_MODEL;
    expect(resolveReasonerTimeoutMs('auto/deepseek-v4.1-flash-1017', 25_000)).toBe(45_000);
    expect(resolveReasonerTimeoutMs('spark-x2.6', 25_000)).toBe(60_000);
    expect(resolveReasonerTimeoutMs('nvidia/nemotron-3-ultra-550b-a55b', 25_000)).toBe(90_000);
    expect(resolveReasonerTimeoutMs('some/unknown-model', 25_000)).toBe(25_000);
    expect(resolveReasonerTimeoutMs('', 25_000)).toBe(25_000);
  });

  it('env 覆盖优先于内置表；env JSON 损坏时回落内置表', () => {
    process.env.REASONER_TIMEOUT_BY_MODEL = JSON.stringify({ 'auto/deepseek-v4.1-flash-1017': 30_000 });
    expect(resolveReasonerTimeoutMs('auto/deepseek-v4.1-flash-1017', 25_000)).toBe(30_000);
    process.env.REASONER_TIMEOUT_BY_MODEL = '{broken json';
    expect(resolveReasonerTimeoutMs('auto/deepseek-v4.1-flash-1017', 25_000)).toBe(45_000);
  });
});

// 环境变量恢复：超时/阈值用例通过 env 控制，避免真实 25s 等待。
const savedTimeout = process.env.REASONER_TIMEOUT_MS;
afterEach(() => {
  if (savedTimeout === undefined) delete process.env.REASONER_TIMEOUT_MS;
  else process.env.REASONER_TIMEOUT_MS = savedTimeout;
});