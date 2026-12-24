/**
 * 判据 · resume 回退（deleteAfter）的计数器回落（R33-C2 · 修复 · token 计量面）。
 *
 * 诊断（轮 33 · 双循环互审 → 实测；轮 32 Q7 入册）：
 *  - `message.repository.ts:211` 的 `deleteAfter` 只删消息并返回条数 —— 不回 token 合计；
 *  - `agent-loop.service.ts:451` 的 resume 回退只调 `deleteAfter`，**不回落**
 *    `sessions.message_count` / `total_tokens` → 计数器只增不减；
 *  - 同族：轮 32 R32-C2（continuation / resume 4 处漏 bumpCounters）。
 *  后果：回退重跑后 `sessions` 统计 > messages 表真实值（`maybeUpdateSummary` 水位失真）。
 *
 * 本文件钉住：
 *  1. 单测：`deleteAfter` 返回 `{ removed, tokens }`（被删行数与 token 合计）；空/未命中返回零值；
 *     `bumpCounters` 负值夹取到 0（不会把计数器减成负数）；
 *  2. 端到端：FakeLlm 走一轮工具调用 → 带 `resumeFromCallId` 重跑 → 收尾后
 *     `sessions.message_count` / `total_tokens` 与 messages 表真实值一致（修复前 7 ≠ 5）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-accounting-rewind.test.ts
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { createDb } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { SessionRepository } from '../src/services/memory/session.repository.js';
import { MessageRepository } from '../src/services/memory/message.repository.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

describe('R33-C2 · deleteAfter 的返回值与计数器夹取', () => {
  it('返回 { removed, tokens }；未命中/空返回零值；bumpCounters 负值夹取到 0', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codelens-r33-rewind-'));
    const db = createDb(path.join(dir, 'rewind.db'));
    try {
      db.exec(SCHEMA_SQL);
      const sessions = new SessionRepository(db);
      const messages = new MessageRepository(db);
      const session = sessions.create({ provider: 'custom', model: 'fake-model-1' });

      const m1 = messages.insert({ sessionId: session.id, role: 'user', content: 'q', tokens: 5 });
      messages.insert({ sessionId: session.id, role: 'assistant', content: 'a', tokens: 7 });
      const m3 = messages.insert({ sessionId: session.id, role: 'user', content: 'q2', tokens: 9 });
      sessions.bumpCounters(session.id, 3, 5 + 7 + 9);

      const out = messages.deleteAfter(session.id, m1.id);
      expect(out).toEqual({ removed: 2, tokens: 16 });
      expect(messages.listBySession(session.id).map((r) => r.id)).toEqual([m1.id]);

      // 空 / 未命中：零值，不删任何行
      expect(messages.deleteAfter(session.id, null)).toEqual({ removed: 0, tokens: 0 });
      expect(messages.deleteAfter(session.id, m3.id)).toEqual({ removed: 0, tokens: 0 });

      // 回退同款回落：3-2=1 条、21-16=5 tokens
      sessions.bumpCounters(session.id, -out.removed, -out.tokens);
      const after = sessions.get(session.id)!;
      expect(after.message_count).toBe(1);
      expect(after.total_tokens).toBe(5);

      // 负值夹取：不会减成负数
      sessions.bumpCounters(session.id, -10, -10);
      const guarded = sessions.get(session.id)!;
      expect(guarded.message_count).toBe(0);
      expect(guarded.total_tokens).toBe(0);
    } finally {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* 清理 best-effort：不影响判定 */
      }
    }
  });
});

// ── 端到端：FakeLlm + 真 HTTP ────────────────────────────────────────────────

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r33-rewind-e2e-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r33-rewind.db') });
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

function agentBody(message: string): Record<string, unknown> {
  return {
    provider: 'custom',
    customBaseUrl: fake.baseUrl,
    model: 'fake-model-1',
    apiKey: 'test-key-r33-rewind',
    message,
    channelMode: 'auto',
    tools: ['time.now'],
    maxIterations: 8,
    temperature: 0.2,
    maxTokens: 512,
  };
}

describe('R33-C2 · resume 回退端到端对账', () => {
  it('resumeFromCallId 回退 → sessions 计数器 = messages 表真实值（修复前 7 ≠ 5）', { timeout: 60_000 }, async () => {
    fake.script([
      { toolCall: { id: 'call_r33_rewind', name: 'time.now', arguments: '{}' } },
      { text: '时间已取到。' },
    ]);
    let sessionId = '';
    const first = await runAgentStream(base, agentBody('现在几点'), (event: SseEvent) => {
      if (event.name === 'meta') sessionId = String(event.data.sessionId);
    });
    expect(first.status).toBe(200);
    expect(sessionId).not.toBe('');
    expect(first.events.find((e) => e.name === 'done')?.data.finishReason).toBe('stop');

    const agg1 = runtime.db.get<{ n: number; t: number }>(
      'SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS t FROM messages WHERE session_id = ?',
      [sessionId],
    )!;
    expect(agg1.n).toBe(4); // user + assistant(tool_calls) + tool + assistant
    const s1 = runtime.db.get<{ message_count: number; total_tokens: number }>(
      'SELECT message_count, total_tokens FROM sessions WHERE id = ?', [sessionId])!;
    expect(s1.message_count).toBe(4);
    expect(s1.total_tokens).toBe(Number(agg1.t));

    // 回退到最后一次工具调用：删掉其后的 tool 消息 + final assistant，再重放该步骤
    fake.script([{ text: '已从该步骤恢复。' }]);
    const resumed = await runAgentStream(
      base,
      { ...agentBody('从该步骤重跑'), sessionId, resumeFromCallId: 'call_r33_rewind' },
      () => undefined,
    );
    expect(resumed.status).toBe(200);
    expect(resumed.events.find((e) => e.name === 'done')?.data.finishReason).toBe('stop');

    const agg2 = runtime.db.get<{ n: number; t: number }>(
      'SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS t FROM messages WHERE session_id = ?',
      [sessionId],
    )!;
    const s2 = runtime.db.get<{ message_count: number; total_tokens: number }>(
      'SELECT message_count, total_tokens FROM sessions WHERE id = ?', [sessionId])!;
    expect(agg2.n).toBe(5); // 回退后 2 + 重放 tool + 新 user + 新 assistant
    expect(s2.message_count).toBe(agg2.n);
    expect(s2.total_tokens).toBe(Number(agg2.t));
  });
});
