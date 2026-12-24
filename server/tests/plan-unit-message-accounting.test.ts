/**
 * 判据 · plan 模式逐交付物 user 消息的 token/消息计数（R31-C2 · 修复）。
 *
 * 诊断（轮 31 · 静态）：`executionMode='plan'` + `PLAN_DAG_ENABLED=true` 时，
 * `runPlanBranch` 的 `host.insertMessage` 只 `messages.insert(...)`，漏掉与主入口
 * （agent-loop.service.ts:464 `bumpCounters(session.id, 1, userMsg.tokens)`）同款的
 * `sessions.bumpCounters` → `sessions.message_count` / `total_tokens` 少记每条交付物的
 * user 消息（同时也让 `maybeUpdateSummary` 的消息水位偏低）。
 *
 * 本文件钉住：2 条交付物的 plan run 结束后，sessions 计数器必须等于 messages 表的
 * 真实计数 / 合计（修复前 message_count=3 而真实行数=5，total_tokens 少 2 条 user 消息）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/plan-unit-message-accounting.test.ts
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
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r31-plan-acct-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r31-plan-acct.db') });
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
    apiKey: 'test-key-r31-plan',
    message,
    channelMode: 'auto',
    tools: ['fs.write'],
    temperature: 0.2,
    maxTokens: 512,
    executionMode: 'plan',
  };
}

describe('R31-C2 · plan 模式 unit user 消息计入 sessions 计数器', () => {
  it('2 条交付物：message_count / total_tokens 与 messages 表真实值一致（修复前少 2 条）', { timeout: 60_000 }, async () => {
    const prev = config.planDagEnabled;
    config.planDagEnabled = true;
    try {
      fake.script([{ text: '第一件事已完成。' }, { text: '第二件事已完成。' }]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, planBody('1. 调研模块\n2. 编写测试'), (e) => {
        events.push(e);
      }, []);
      expect(status).toBe(200);
      // 前提：plan 分支确实接管（2 条交付物各产生一次上游调用）
      expect(fake.requests.filter((r) => r.stream === true)).toHaveLength(2);

      const session = runtime.db.get<{ id: string; message_count: number; total_tokens: number }>(
        'SELECT id, message_count, total_tokens FROM sessions',
      );
      expect(session).toBeTruthy();
      const agg = runtime.db.get<{ n: number; t: number | null }>(
        'SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS t FROM messages WHERE session_id = ?',
        [session!.id],
      );
      expect(agg!.n).toBe(5); // 主 user + 2 unit user + 2 assistant
      expect(session!.message_count).toBe(agg!.n);
      expect(session!.total_tokens).toBe(Number(agg!.t ?? 0));
    } finally {
      config.planDagEnabled = prev;
    }
  });
});
