/**
 * A 刀 · Refine 槽位端到端（真实 HTTP + 可编程 fake 上游）。
 *
 * 单元测试已经回答「判定对不对」；这里回答「接进主循环后，线真的通了吗」：
 *  - 启用槽位时，上游先收到一次非流式规划请求，执行请求的 system prompt 带任务书；
 *  - 规划失败时，SSE 出 slot_degraded，执行模型仍按原 prompt 跑完（降级可见且不阻断）；
 *  - 不启用槽位时，上游只收到执行请求，且两次运行的请求体逐字节一致（缺省零回归）。
 *
 * fake 上游的 script 是 FIFO：refine（非流式）先消耗一个 step，执行轮（流式）再消耗。
 * 能力探测（tools 含 __probe__）不消耗 step，但会进 requests，故断言前统一过滤。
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

const validBrief = {
  version: 1,
  goal: '整理任务书',
  constraints: [],
  steps: ['第一步'],
  acceptance: ['完成'],
  openQuestions: [],
};

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-refine-e2e-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'refine.db') });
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

/** 执行轮 = 流式、非探测。 */
function execRequests(): Array<Record<string, any>> {
  return fake.requests.filter((r) => r.stream === true && !isProbe(r));
}

/** 修饰槽 = 非流式、非探测。 */
function refineRequests(): Array<Record<string, any>> {
  return fake.requests.filter((r) => r.stream !== true && !isProbe(r) && Array.isArray(r.messages));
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
    apiKey: 'test-key-refine',
    message,
    channelMode: 'auto',
    tools: [],
    maxIterations: 2,
    temperature: 0.2,
    maxTokens: 512,
    ...extra,
  };
}

async function runOnce(body: Record<string, unknown>): Promise<SseEvent[]> {
  const events: SseEvent[] = [];
  const { status } = await runAgentStream(base, body, (event) => {
    events.push(event);
  });
  expect(status).toBe(200);
  return events;
}

describe('A 刀 Refine 槽位 · 端到端', () => {
  it('启用槽位：执行请求的 system prompt 注入任务书段，且无降级帧', async () => {
    fake.script([{ text: JSON.stringify(validBrief) }, { text: '已根据任务书完成。' }]);

    const events = await runOnce(
      agentBody('帮我做事', { refineProvider: 'custom', refineModel: 'fake-refine' }),
    );

    expect(refineRequests()).toHaveLength(1);
    expect(execRequests()).toHaveLength(1);
    expect(systemOf(execRequests()[0]!)).toContain('【任务书');
    expect(systemOf(execRequests()[0]!)).toContain('整理任务书');
    expect(events.map((e) => e.name)).not.toContain('slot_degraded');
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
  });

  it('规划失败：出 slot_degraded(invalid_json)，执行模型按原 prompt 继续跑完', async () => {
    fake.script([{ text: '这不是 JSON' }, { text: '仍然完成任务。' }]);

    const events = await runOnce(
      agentBody('帮我做事', { refineProvider: 'custom', refineModel: 'fake-refine' }),
    );

    const degraded = events.find((e) => e.name === 'slot_degraded');
    expect(degraded).toBeDefined();
    expect(degraded!.data).toMatchObject({ slot: 'refine', reason: 'invalid_json' });
    // 闸门-2 的核心：坏产物绝不进入执行 prompt。
    expect(systemOf(execRequests()[0]!)).not.toContain('【任务书');
    expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
  });

  it('缺省零回归：不启用时无规划请求、无降级帧，且两次运行请求体逐字节一致', async () => {
    fake.script([{ text: '第一次。' }]);
    const firstEvents = await runOnce(agentBody('同一请求'));

    fake.script([{ text: '第二次。' }]);
    const secondEvents = await runOnce(agentBody('同一请求'));

    expect(refineRequests()).toHaveLength(0);
    expect(firstEvents.map((e) => e.name)).not.toContain('slot_degraded');
    expect(secondEvents.map((e) => e.name)).not.toContain('slot_degraded');

    const execs = execRequests();
    expect(execs).toHaveLength(2);
    // 确定性：缺省路径的请求体不因 run 而变化（无随机字段、无槽位痕迹）。
    expect(JSON.stringify(execs[0])).toBe(JSON.stringify(execs[1]));
    expect(systemOf(execs[0]!)).not.toContain('【任务书');
  });

  it('成对校验：只给 refineProvider 不给 refineModel → 400', async () => {
    const res = await fetch(`${base}/api/v1/agent/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(agentBody('x', { refineProvider: 'custom' })),
    });
    expect(res.status).toBe(400);
    await res.body?.cancel();
  });
});