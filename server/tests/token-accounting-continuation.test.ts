/**
 * 判据 · continuation / resume 消息计入 sessions 计数器（R32-C2 · 修复 · token 计量面）。
 *
 * 诊断（轮 32 · 双循环互审 → 实测）：`output-continuation.ts` 的 `persistContinuation`
 * 落 2 条消息（被 length 截断的 assistant + 续写指令 user）、`agent-loop.service.ts`
 * 的 resume 两条路径（reExecuteStep 的工具消息 / insertResumeToolFailure）都是裸
 * `messages.insert(...)`，**漏 `sessions.bumpCounters`** —— 与主入口（458→464）、
 * tool（1003→1010）、assistant（1078→1089）、agent-tool-round（37→51）不同款。
 * 后果：`sessions.message_count` / `total_tokens` 少记，`maybeUpdateSummary` 水位偏低。
 * 同族：轮 31 R31-C2（plan 分支 unit user 消息）。
 *
 * 本文件钉住：
 *  1. 单测：persistContinuation 两条消息各 bump 一次（assistant 按估算 tokens，user 按提示估算）；
 *  2. 端到端：FakeLlm 首轮 length 截断 → 续写 → 收尾，sessions 计数器 = messages 表真实值。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-accounting-continuation.test.ts
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { persistContinuation, CONTINUATION_PROMPT } from '../src/services/agent/output-continuation.js';
import type { TurnIR } from '../src/services/agent/turn-ir.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { runAgentStream } from './fixtures/agent-http.js';

function lengthTurn(): TurnIR {
  return {
    text: '半截正文', reasoning: '推理', toolCalls: [], warnings: [],
    finishReason: 'length', usage: { promptTokens: 10, completionTokens: 20 },
  };
}

describe('R32-C2 · persistContinuation 的消息计数', () => {
  it('两条消息各自 bump 一次，且续写 user 消息带 tokens 估算（与主入口同口径）', () => {
    const inserted: Array<Record<string, unknown>> = [];
    const bumps: Array<[number, number]> = [];
    const messages = {
      insert: (m: Record<string, unknown>): unknown => { inserted.push(m); return m; },
    };
    const n = persistContinuation({
      messages,
      sse: { emitStage: () => undefined },
      sessionId: 's1',
      turn: lengthTurn(),
      next: 2048,
      retryCount: 0,
      maxRetries: 3,
      estimateTokens: (t, r) => t.length + r.length,
      bumpCounters: (count, tokens) => { bumps.push([count, tokens]); },
    });
    expect(n).toBe(2);
    expect(inserted).toHaveLength(2);
    const assistantTokens = '半截正文'.length + '推理'.length; // 4 + 2 = 6
    const promptTokens = CONTINUATION_PROMPT.length;
    expect(bumps).toEqual([[1, assistantTokens], [1, promptTokens]]);
    expect(inserted[1].tokens).toBe(promptTokens);
  });
});

// ── 端到端：FakeLlm + 真 HTTP ────────────────────────────────────────────────

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r32-cont-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r32-cont.db') });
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
    apiKey: 'test-key-r32-cont',
    message,
    channelMode: 'auto',
    tools: ['fs.read'],
    temperature: 0.2,
    maxTokens: 512,
  };
}

describe('R32-C2 · 续写锚点（length 截断）端到端对账', () => {
  it('length 截断 → 续写落 2 条消息；sessions 计数器 = messages 表真实值（修复前少 2 条）', { timeout: 60_000 }, async () => {
    fake.script([
      { text: '半截正文还没有写完', finishReason: 'length' },
      { text: '这是最终答案。' },
    ]);
    const events: SseEvent[] = [];
    const { status } = await runAgentStream(base, agentBody('写一段长文'), (e) => {
      events.push(e);
    }, []);
    expect(status).toBe(200);
    expect(events.some((e) => e.name === 'error')).toBe(false);
    // 前提：确实走了续写（2 次生成；截断正文 + 续写指令各落一条消息）
    expect(fake.requests.filter((r) => r.stream === true)).toHaveLength(2);

    const session = runtime.db.get<{ id: string; message_count: number; total_tokens: number }>(
      'SELECT id, message_count, total_tokens FROM sessions',
    );
    expect(session).toBeTruthy();
    const agg = runtime.db.get<{ n: number; t: number | null }>(
      'SELECT COUNT(*) AS n, COALESCE(SUM(tokens), 0) AS t FROM messages WHERE session_id = ?',
      [session!.id],
    );
    expect(agg!.n).toBe(4); // 主 user + 截断 assistant + 续写 user + 最终 assistant
    expect(session!.message_count).toBe(agg!.n);
    expect(session!.total_tokens).toBe(Number(agg!.t ?? 0));
  });
});
