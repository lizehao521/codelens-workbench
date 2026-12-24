/**
 * 判据 · plan 模式端到端（R30-C3 · 修复：plan 分支收口 trace 状态）。
 *
 * 诊断（轮 30 · 探针实测）：`executionMode='plan'` + `PLAN_DAG_ENABLED=true` 时，
 * agent-loop 走 `runPlanBranch` 逐交付物执行；2 个 unit 都 done(stop)，
 * 但 `agent_traces.status` 仍为 `error` —— 因为早返回分支跳过了
 * `traceStatus = runStatus.value`（traceStatus 悲观初值 'error'）。
 * 可观测面因此对成功的 plan run 撒谎（span 全 ok、trace 却 error）。
 *
 * 本文件钉住：
 *  1. 计划模式真的逐交付物执行：2 条交付物 → 2 次上游生成、plan:unit 阶段
 *     按 unit-0/unit-1 running/done 出现、每条 unit 落一条 user 消息；
 *  2. 成功收口后 trace 状态必须是 ok（修复前红）；
 *  3. 单行消息不触发 plan 分支：回落普通循环（1 次上游、1 个 done、trace ok）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plan-mode-e2e.test.ts
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { config } from '../src/config/env.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r30-plan-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r30-plan.db'), observabilityEnabled: true });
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
    /* 清理 best-effort：不影响判定 */
  }
});

function planBody(message: string): Record<string, unknown> {
  return {
    provider: 'custom',
    customBaseUrl: fake.baseUrl,
    model: 'fake-model-1',
    apiKey: 'test-key-r30',
    message,
    channelMode: 'auto',
    tools: ['fs.write'],
    maxIterations: 4,
    temperature: 0.2,
    maxTokens: 512,
    executionMode: 'plan',
  };
}

describe('R30-C3 · plan 模式端到端（trace 真值 + 逐交付物执行）', () => {
  it('executionMode=plan + planDagEnabled：2 条交付物逐条执行，trace 状态=ok（修复前恒 error）', { timeout: 60_000 }, async () => {
    const prev = config.planDagEnabled;
    config.planDagEnabled = true;
    try {
      fake.script([{ text: '第一件事已完成。' }, { text: '第二件事已完成。' }]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, planBody('1. 调研模块\n2. 编写测试'), (e) => { events.push(e); }, []);
      expect(status).toBe(200);
      expect(fake.requests.filter((r) => r.stream === true)).toHaveLength(2);
      const unitStages = events
        .filter((e) => e.name === 'stage' && e.data.stage === 'plan:unit')
        .map((e) => e.data.detail);
      expect(unitStages).toEqual(['unit-0:running', 'unit-0:done', 'unit-1:running', 'unit-1:done']);
      const users = runtime.db.all<{ content: string }>("SELECT content FROM messages WHERE role = 'user' ORDER BY seq");
      expect(users.map((m) => m.content)).toEqual(['1. 调研模块\n2. 编写测试', '调研模块', '编写测试']);
      const traces = runtime.db.all<{ status: string }>('SELECT status FROM agent_traces');
      expect(traces).toHaveLength(1);
      expect(traces[0].status).toBe('ok');
    } finally {
      config.planDagEnabled = prev;
    }
  });

  it('单行消息不触发 plan 分支：回落普通循环（1 次上游 + 1 个 done + trace ok）', { timeout: 60_000 }, async () => {
    const prev = config.planDagEnabled;
    config.planDagEnabled = true;
    try {
      fake.script([{ text: '普通回答。' }]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, planBody('一句话任务'), (e) => { events.push(e); }, []);
      expect(status).toBe(200);
      expect(fake.requests.filter((r) => r.stream === true)).toHaveLength(1);
      expect(events.filter((e) => e.name === 'done')).toHaveLength(1);
      expect(events.some((e) => e.name === 'stage' && e.data.stage === 'plan:unit')).toBe(false);
      const traces = runtime.db.all<{ status: string }>('SELECT status FROM agent_traces');
      expect(traces).toHaveLength(1);
      expect(traces[0].status).toBe('ok');
    } finally {
      config.planDagEnabled = prev;
    }
  });
});
