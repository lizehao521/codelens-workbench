/**
 * 判据 · 中途失败的部分用量也进 token-velocity 熔断窗口（R36-C2 · 增强 · 轮 36 裸奔 B2）。
 *
 * 诊断（轮 36 · 双循环互审 → 实测）：
 *  - `runTurn` 的 catch 分支在 err 带 `partialUsage`（上游已计费后断流/中止）时把用量累加进 `usage`，
 *    但**不调用** `noteTurnTokens` —— R35-C1 的熔断采样只挂在成功返回的 turn 上。
 *  - 后果：连续「大用量后断流/中止」的轮次在 token-velocity 窗口里是空白 → 熔断看不见这轮消耗
 *    （半途被中止的高消耗 run 永远不跳闸）。
 *
 * 本文件钉住：
 *  1. e2e：先喂 1 个高消耗样本（closed，样本 < 2 不判）；随后上游发 usage 后 stall、用户中止
 *     → partialUsage(555+7) 被采样进窗口 → 2/2 高消耗 → circuitState = 'open'；
 *  2. 静态护栏：`runTurn` 的 partial 分支必须调 `noteTurnTokens`（防回归）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/token-velocity-partial-usage.test.ts
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { postJson, runAgentStream } from './fixtures/agent-http.js';

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r36-partial-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r36-partial.db') });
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
  try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* 清理 best-effort */ }
});

function agentBody(message: string, sessionId: string): Record<string, unknown> {
  return {
    sessionId, provider: 'custom', customBaseUrl: fake.baseUrl, model: 'fake-model-1',
    apiKey: 'test-key-r36', message, channelMode: 'auto', tools: ['fs.read'],
    temperature: 0.2, maxTokens: 512,
  };
}

describe('R36-C2 · partialUsage 采样进熔断窗口', () => {
  it('上游发 usage 后 stall + 用户中止：partialUsage 被采样 → 窗口 [130, 562] → open', { timeout: 60_000 }, async () => {
    const created = await postJson(base, '/api/v1/sessions', { provider: 'custom', model: 'fake-model-1', title: 'r36-partial' });
    expect(created.status).toBe(201);
    const sessionId = String(created.body.session.id);
    const deps = (runtime.loop as unknown as { deps: { budgetAuthority: BudgetAuthority } }).deps;
    deps.budgetAuthority.issueBudget(sessionId, { tokens: 1000, costUnits: 100, toolCalls: 10, wallClockMs: 60_000 });
    // 先喂 1 个高消耗样本（≥ 预算 10% = 100）：样本 < 2 不判定 → closed
    deps.budgetAuthority.noteTurnTokens(sessionId, 130);
    expect(deps.budgetAuthority.circuitState(sessionId)).toBe('closed');

    fake.script([{ hang: true }]); // usage chunk 555/7 后永不断流
    let abortSent = false;
    const events: SseEvent[] = [];
    const { status } = await runAgentStream(base, agentBody('做一个耗时的任务', sessionId), async (event) => {
      events.push(event);
      if (event.name === 'delta' && !abortSent) {
        abortSent = true;
        // X2：带归属会话的 abort 需属主令牌（与 stream 同一条校验链）
        const abortRes = await fetch(`${base}/api/v1/agent/abort`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Device-Token': String(created.body.deviceToken) },
          body: JSON.stringify({ sessionId }),
        });
        const aborted = { status: abortRes.status, body: await abortRes.json() as Record<string, unknown> };
        expect(aborted.status).toBe(200);
        expect(aborted.body.aborted).toBe(true);
      }
    }, [], String(created.body.deviceToken));

    expect(status).toBe(200);
    expect(abortSent).toBe(true);
    const done = events.find((e) => e.name === 'done')!;
    expect(done.data.finishReason).toBe('aborted');
    // 修复前：partialUsage 只进 usage 总数，不进熔断窗口 → 仍是 1 个样本 → closed
    expect(deps.budgetAuthority.circuitState(sessionId)).toBe('open');
  });

  it('静态护栏：runTurn 的 partial 分支调用 noteTurnTokens', () => {
    const src = readFileSync(path.join(process.cwd(), 'src/services/agent/agent-loop.service.ts'), 'utf8');
    const idx = src.indexOf('const partial = (err as { partialUsage?: Usage }).partialUsage;');
    expect(idx).toBeGreaterThan(-1);
    const window = src.slice(idx, idx + 700);
    expect(window).toContain('noteTurnTokens(session.id, partial.promptTokens + partial.completionTokens)');
  });
});
