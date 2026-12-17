/**
 * C 刀 · 模型编排端到端（真实 HTTP + 可编程 fake 上游）。
 *
 * 回答「接进主循环后线真的通了吗」：
 *  - 启用思考槽：上游先收到一次非流式规划请求，执行 system prompt 带规划段；
 *  - 规划失败：SSE 出 slot_degraded(reasoner)，执行模型继续跑完；
 *  - 缺省：不产生思考槽请求（缺省零回归）；
 *  - 多槽位同时降级：各发一帧、degradedSlots 两条、主链路仍以单模型完成（spec §5.6.3.1）。
 *
 * fake script 是 FIFO：Refine（非流式）→ Reasoner（非流式）→ 执行轮（流式）。
 * 能力探测（tools 含 __probe__）不消耗 step，断言前统一过滤。
 */

import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

const validBrief = { version: 1, goal: '整理任务书', constraints: [], steps: ['第一步'], acceptance: ['完成'], openQuestions: [] };

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-orch-e2e-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'orch.db') });
  const app = createApp({ runtime, autoStartModelSync: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake = await FakeLlm.start();
});

afterEach(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await fake.close();
  await runtime.close();
  try {
    rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* best-effort 清理 */
  }
});

function isProbe(r: Record<string, any>): boolean {
  return Array.isArray(r.tools) && r.tools.some((t: any) => t?.function?.name === '__probe__');
}

/** 非流式槽位请求（Refine / Reasoner 共用过滤，按 prompt 区分）。 */
function slotRequests(): Array<Record<string, any>> {
  return fake.requests.filter((r) => r.stream !== true && !isProbe(r) && Array.isArray(r.messages));
}

function reasonerRequests(): Array<Record<string, any>> {
  return slotRequests().filter((r) => systemOf(r).includes('任务规划器'));
}

function execRequests(): Array<Record<string, any>> {
  return fake.requests.filter((r) => r.stream === true && !isProbe(r));
}

function systemOf(req: Record<string, any>): string {
  const sys = (req.messages as any[]).find((m) => m?.role === 'system');
  return String(sys?.content ?? '');
}

function agentBody(message: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    provider: 'custom',
    customBaseUrl: fake.baseUrl,
    model: 'fake-exec',
    apiKey: 'test-key-orch',
    message,
    channelMode: 'auto',
    tools: [],
    temperature: 0.2,
    maxTokens: 512,
    ...extra,
  };
}

async function runOnce(body: Record<string, unknown>): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  // run_report 在 finish() 的 Promise.then 里补发，晚于 done；传空 stopAfter
  // 让读取器读到流自然结束，否则断言 slotCost/degradedSlots 时报告帧还没到。
  const { status } = await runAgentStream(base, body, (event) => events.push(event), []);
  expect(status).toBe(200);
  return events;
}

const reasonerOn = { reasonerProvider: 'custom', reasonerModel: 'fake-reasoner' };

describe('C 刀 Reasoner 槽位 · 端到端', () => {
  it('启用思考槽：执行 system prompt 注入规划段，且无降级帧', async () => {
    fake.script([{ text: '1. 读取需求\n2. 实施' }, { text: '已按规划完成。' }]);

    const events = await runOnce(agentBody('做个功能', reasonerOn));

    expect(reasonerRequests()).toHaveLength(1);
    expect(execRequests()).toHaveLength(1);
    expect(systemOf(execRequests()[0]!)).toContain('规划（由思考模型产出');
    expect(events.map((e) => e.name)).not.toContain('slot_degraded');
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
    // 阶段条应看到 planning。
    expect(events.filter((e) => e.name === 'stage').map((e) => e.data.stage)).toContain('planning');
  });

  it('思考槽返回空 → slot_degraded(empty)，执行模型继续跑完', async () => {
    fake.script([{ text: '   ' }, { text: '仍然完成任务。' }]);

    const events = await runOnce(agentBody('做个功能', reasonerOn));

    const degraded = events.find((e) => e.name === 'slot_degraded');
    expect(degraded).toBeDefined();
    expect(degraded!.data).toMatchObject({ slot: 'reasoner', reason: 'empty', stage: 'plan' });
    expect(systemOf(execRequests()[0]!)).not.toContain('规划（由思考模型产出');
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
  });

  it('缺省零回归：不启用时无思考槽请求，请求体逐字节一致', async () => {
    fake.script([{ text: '第一次。' }]);
    await runOnce(agentBody('同一请求'));
    fake.script([{ text: '第二次。' }]);
    await runOnce(agentBody('同一请求'));

    expect(reasonerRequests()).toHaveLength(0);
    const execs = execRequests();
    expect(execs).toHaveLength(2);
    expect(JSON.stringify(execs[0])).toBe(JSON.stringify(execs[1]));
    expect(systemOf(execs[0]!)).not.toContain('规划（由思考模型产出');
  });

  it('成对校验：只给 reasonerProvider 不给 reasonerModel → 400', async () => {
    const res = await fetch(`${base}/api/v1/agent/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(agentBody('x', { reasonerProvider: 'custom' })),
    });
    expect(res.status).toBe(400);
    await res.body?.cancel();
  });

  it('多槽位同时降级：两帧 slot_degraded、degradedSlots 两条、主链路完成（§5.6.3.1）', async () => {
    fake.script([{ text: '这不是 JSON' }, { text: '   ' }, { text: '单模型仍然完成。' }]);

    const events = await runOnce(
      agentBody('做个功能', { ...reasonerOn, refineProvider: 'custom', refineModel: 'fake-refine' }),
    );

    const slots = events.filter((e) => e.name === 'slot_degraded').map((e) => e.data.slot);
    expect(slots).toContain('refine');
    expect(slots).toContain('reasoner');
    const report = events.find((e) => e.name === 'run_report')!.data;
    const degradedSlots = (report.degradedSlots ?? []).map((d: any) => d.slot);
    expect(degradedSlots).toEqual(expect.arrayContaining(['refine', 'reasoner']));
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
  });

  it('Refine 成功 + Reasoner 成功：两段都进 system prompt，且 slotCost 两列都有', async () => {
    fake.script([{ text: JSON.stringify(validBrief) }, { text: '1. 先读后写' }, { text: '完成。' }]);

    const events = await runOnce(
      agentBody('做个功能', { ...reasonerOn, refineProvider: 'custom', refineModel: 'fake-refine' }),
    );

    const sys = systemOf(execRequests()[0]!);
    expect(sys).toContain('【任务书');
    expect(sys).toContain('规划（由思考模型产出');
    expect(events.map((e) => e.name)).not.toContain('slot_degraded');
    // 无降级/无实质变化时汇报卡默认不发（hasMaterialChange=false），
    // 记账仍必须落库 —— 直接从 agent_runs 的 report_json 回查。
    const runId = events.find((e) => e.name === 'stage')!.data.runId as string;
    const row = runtime.db.get<{ report_json: string | null }>('SELECT report_json FROM agent_runs WHERE run_id = ?', [runId]);
    const report = JSON.parse(row!.report_json!);
    expect(report.slotCost?.refine?.calls).toBe(1);
    expect(report.slotCost?.reasoner?.calls).toBe(1);
    expect(report.slotCost?.reasoner?.degraded).toBe(false);
  });
});