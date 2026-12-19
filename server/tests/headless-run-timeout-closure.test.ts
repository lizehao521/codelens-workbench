/**
 * 主动型（headless）run：工具永挂时 run 必须仍然收口，不许永久 running。
 *
 * 生产实证（run 5216b7eb / tool_call 3d224397）：runHeadless 触发的 run 在第 6 个
 * 工具调用上永久停在 'running'，agent_runs 也不收尾 —— 会话页永远「正在思考」，
 * 槽位不归还。这份用例把「run 一定会结束」钉成判据：
 *   - 假上游第 1 步回一个 tool_call，第 2 步回文本（正常收尾路径）；
 *   - 该工具 handler 是一个永不 resolve 的 promise（timeoutMs=300）；
 *   - 断言：runHeadless 在有限时间内返回、agent_runs 不是 'running'、
 *     该 tool_call 行为 'timeout' 且带 ended_at。
 *
 * 运行方式：`cd server && npx vitest run tests/headless-run-timeout-closure.test.ts`
 * 预期结果：全绿（实测 ~1.5s）。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { runHeadless } from '../src/services/agent/headless-run.service.js';
import { FakeLlm } from './fixtures/fake-llm.js';

let tmpRoot: string;
let runtime: Runtime | undefined;
let fake: FakeLlm | undefined;

beforeEach(() => { tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-headless-')); });

afterEach(async () => {
  await fake?.close();
  fake = undefined;
  await runtime?.close();
  runtime = undefined;
  try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* 宿主删除守卫 */ }
});

describe('headless run：handler 永不 resolve', () => {
  it('run 仍然在超时窗口内结束，且 tool_call / agent_run 都落到终态', async () => {
    runtime = createRuntime({ dbPath: path.join(tmpRoot, 'headless.db') });
    fake = await FakeLlm.start();
    const deps = (runtime.loop as unknown as { deps: any }).deps;

    deps.registry.register({
      name: 'test.hang', wireName: 'test_hang', displayName: '永不返回的工具', category: 'file',
      description: 'hangs forever', inputSchema: { type: 'object', properties: {} },
      handler: () => new Promise(() => {}),
      timeoutMs: 300, risk: 'low', approvalMode: 'none', enabled: () => true,
      source: 'builtin', idempotent: true, maxResultChars: 1000,
    });
    fake.script([
      { toolCall: { id: 'call_hang', name: 'test_hang', arguments: '{}' } },
      { text: '工具超时了，我先停在这里。' },
    ]);

    const session = deps.sessions.create({ provider: 'custom', model: 'fake-model-1', title: 'headless-probe' });
    const t0 = Date.now();
    const result = await runHeadless(runtime.loop, {
      sessionId: session.id,
      provider: 'custom',
      model: 'fake-model-1',
      apiKey: 'test-key',
      customBaseUrl: fake.baseUrl,
      message: '跑一下',
      channelMode: 'auto',
      tools: ['test.hang'],
      maxIterations: 4,
      temperature: 0.2,
      maxTokens: 256,
      rsiMeasure: false,
    });

    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(result.frames).toBeGreaterThan(0);

    const runs = deps.db.all<{ status: string; ended_at: number | null }>(
      'SELECT status, ended_at FROM agent_runs WHERE session_id = ?', [session.id],
    );
    expect(runs).toHaveLength(1);
    expect(runs[0].status).not.toBe('running');
    expect(runs[0].ended_at).toBeTruthy();

    const calls = deps.db.all<{ status: string; error_kind: string | null; ended_at: number | null }>(
      'SELECT status, error_kind, ended_at FROM tool_calls WHERE session_id = ?', [session.id],
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].status).toBe('timeout');
    expect(calls[0].error_kind).toBe('timeout');
    expect(calls[0].ended_at).toBeTruthy();
  }, 60_000);
});
