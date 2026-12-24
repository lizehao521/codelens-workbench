/**
 * 判据 · 治理预算熔断面接线（R35-C1 · 增强/接线 · 轮 34 剩余风险 #1 结算）。
 *
 * 诊断（轮 35 · 双循环互审 → 实测）：
 *  - `BudgetAuthority.recordVelocity` / `probe` 生产 0 调用（仅定义行命中）；`gateFor()` 的
 *    `circuit` 恒 'closed' → `applyBudgetGate` 的 `ctx.circuit === 'open'` 分支永不触达
 *    → 熔断层写了没人用（D-02 预算面只启用了签发+预扣，熔断仍休眠）。
 *
 * 本文件钉住：
 *  1. `noteTurnTokens`：滑动窗口（最近 4 轮）；高消耗线 = 会话 token 预算 10%（≥1）；
 *     样本 < 2 不判定（单轮大用量 ≠ 持续高速度）；未签发不建账本；
 *  2. 窗口内高消耗过半（strict > 0.5）→ `circuitState='open'` → `gateFor().circuit='open'`
 *     → `applyBudgetGate` 拒 `BUDGET_DENIED(reason=circuit_open)`；
 *  3. `recordVelocity` 缺省口径保持（0.5 / 100）——既有判据零回归；
 *  4. `probe` 冷却窗内不闭合、冷却过闭合并清窗（需重新累计）；`ensureSessionBudget`
 *     是 `probe` 的生产调用点（熔断 open 且冷却过 → 装配期闭合；开关关不触碰）；
 *  5. 端到端：真实 agent loop 每轮采样 → 第二轮工具调用被 gateway 熔断拒绝
 *     （TOOL_BUDGET_DENIED / security），run 以 stop 正常收尾。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-velocity-breaker.test.ts
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BudgetAuthority,
  TOKEN_VELOCITY_HIGH_RATIO,
  TOKEN_VELOCITY_MIN_SAMPLES,
  TOKEN_VELOCITY_WINDOW,
} from '../src/services/governance/budget-authority.js';
import { applyBudgetGate } from '../src/services/governance/budget-gate.js';
import { ensureSessionBudget } from '../src/services/governance/session-governance.js';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { config } from '../src/config/env.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { postJson, runAgentStream } from './fixtures/agent-http.js';

const BUDGET = { tokens: 1000, costUnits: 100, toolCalls: 10, wallClockMs: 60_000 };

describe('R35-C1 · noteTurnTokens（窗口 / 阈值 / 样本下限）', () => {
  it('未签发不建账本；常量口径：窗口 4 / 高消耗线 10% / 样本下限 2', () => {
    const ba = new BudgetAuthority();
    ba.noteTurnTokens('nope', 999_999);
    expect(ba.hasBudget('nope')).toBe(false);
    expect(TOKEN_VELOCITY_WINDOW).toBe(4);
    expect(TOKEN_VELOCITY_HIGH_RATIO).toBe(0.1);
    expect(TOKEN_VELOCITY_MIN_SAMPLES).toBe(2);
  });

  it('单轮大用量不跳闸（样本 < 2）；连续两轮高消耗（≥ 预算 10%）→ open', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', BUDGET); // tokens 1000 → 高消耗线 100
    ba.noteTurnTokens('s', 500);
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 500); // 窗口 [500,500] → 2/2 → open
    expect(ba.circuitState('s')).toBe('open');
  });

  it('阈值以下 / 恰好 50% 不跳闸（strict >）；第三轮再高 → open', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', BUDGET);
    ba.noteTurnTokens('s', 50); ba.noteTurnTokens('s', 50); // 0/2
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 150); // [50,50,150] → 1/3
    expect(ba.circuitState('s')).toBe('closed');
    const ba2 = new BudgetAuthority();
    ba2.issueBudget('s', BUDGET);
    ba2.noteTurnTokens('s', 150); ba2.noteTurnTokens('s', 50); // 1/2 = 0.5 不 > 0.5
    expect(ba2.circuitState('s')).toBe('closed');
    ba2.noteTurnTokens('s', 150); // [150,50,150] → 2/3 → open
    expect(ba2.circuitState('s')).toBe('open');
  });

  it('滑动窗口：旧高消耗被挤出后回到阈值内不误跳', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', BUDGET);
    ba.noteTurnTokens('s', 50); ba.noteTurnTokens('s', 50);
    ba.noteTurnTokens('s', 150); ba.noteTurnTokens('s', 150); // 2/4 = 0.5 → closed
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 150); // 窗口 [50,150,150,150] → 3/4 → open
    expect(ba.circuitState('s')).toBe('open');
  });

  it('熔断后 gateway 真拒绝（BUDGET_DENIED / reason=circuit_open）', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', BUDGET);
    ba.noteTurnTokens('s', 500); ba.noteTurnTokens('s', 500);
    const ctx = ba.gateFor('s', 'fs.read', {});
    expect(ctx?.circuit).toBe('open');
    const res = applyBudgetGate({ ok: true }, ctx) as { ok: boolean; code?: string; reason?: string };
    expect(res.ok).toBe(false);
    expect(res.code).toBe('BUDGET_DENIED');
    expect(res.reason).toBe('circuit_open');
  });

  it('recordVelocity 缺省口径保持（0.5 / 100，既有判据零回归）', () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('s', BUDGET);
    ba.recordVelocity('s', [100, 100, 100, 0]);
    expect(ba.circuitState('s')).toBe('open');
  });
});

describe('R35-C1 · probe 闭合（冷却窗）+ ensureSessionBudget 生产调用点', () => {
  it('冷却窗内 probe 不闭合；冷却过 → 闭合且清窗（重新累计 2 样本才再跳）', async () => {
    let now = 1_000_000;
    const ba = new BudgetAuthority({ now: () => now });
    ba.issueBudget('s', BUDGET);
    ba.noteTurnTokens('s', 500); ba.noteTurnTokens('s', 500);
    expect(ba.circuitState('s')).toBe('open');
    expect(await ba.probe('s')).toBe(false); // now - openedAt = 0 < 1000 冷却窗内
    expect(ba.circuitState('s')).toBe('open');
    now += 1000;
    expect(await ba.probe('s')).toBe(true); // 冷却过 → 闭合
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 500); // 样本已清 → 1 个样本不跳
    expect(ba.circuitState('s')).toBe('closed');
    ba.noteTurnTokens('s', 500);
    expect(ba.circuitState('s')).toBe('open');
  });

  it('ensureSessionBudget：熔断 open 且冷却过 → 装配期 probe 闭合（开关关不触碰）', async () => {
    let now = 2_000_000;
    const ba = new BudgetAuthority({ now: () => now });
    ba.issueBudget('s', BUDGET);
    ba.noteTurnTokens('s', 500); ba.noteTurnTokens('s', 500);
    now += 1500;
    expect(ensureSessionBudget(ba, 's', false)).toBe(false); // 开关关：不 probe
    await new Promise((r) => setImmediate(r));
    expect(ba.circuitState('s')).toBe('open');
    expect(ensureSessionBudget(ba, 's', true)).toBe(true);
    await new Promise((r) => setImmediate(r));
    expect(ba.circuitState('s')).toBe('closed');
  });
});

// ── 端到端：真实 agent loop 每轮采样（R35-C1 接线）─────────────────────────

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r35-vel-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r35-vel.db') });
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
    apiKey: 'test-key-r35', message, channelMode: 'auto', tools: ['fs.read'],
    temperature: 0.2, maxTokens: 512,
  };
}

describe('R35-C1 · 端到端（每轮 noteTurnTokens → 熔断 → gateway 拒）', () => {
  it('连续两轮高消耗 → 第二轮工具调用被拒（TOOL_BUDGET_DENIED），run 以 stop 正常收尾', { timeout: 60_000 }, async () => {
    const created = await postJson(base, '/api/v1/sessions', { provider: 'custom', model: 'fake-model-1', title: 'r35-vel' });
    expect(created.status).toBe(201);
    const sessionId = String(created.body.session.id);
    const deps = (runtime.loop as unknown as { deps: { budgetAuthority: BudgetAuthority } }).deps;
    deps.budgetAuthority.issueBudget(sessionId, { tokens: 1000, costUnits: 100, toolCalls: 10, wallClockMs: 60_000 });
    mkdirSync(path.join(runtime.sandboxRoot, 'r35'), { recursive: true });
    writeFileSync(path.join(runtime.sandboxRoot, 'r35', 'note.txt'), 'velocity probe', 'utf8');
    const prev = config.governanceBudgetEnabled;
    config.governanceBudgetEnabled = true;
    try {
      fake.script([
        { toolCall: { id: 'call_r35v_1', name: 'fs_read', arguments: JSON.stringify({ path: 'r35/note.txt' }) }, usage: { prompt_tokens: 100, completion_tokens: 30 } },
        { toolCall: { id: 'call_r35v_2', name: 'fs_read', arguments: JSON.stringify({ path: 'r35/note.txt' }) }, usage: { prompt_tokens: 100, completion_tokens: 30 } },
        { text: '已完成。' },
      ]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(
        base, agentBody('读 r35/note.txt 然后停止', sessionId),
        (e) => { events.push(e); }, [], String(created.body.deviceToken),
      );
      expect(status).toBe(200);
      expect(events.some((e) => e.name === 'error')).toBe(false);
      const denied = events.filter((e) => e.name === 'tool_result' && e.data?.error?.code === 'TOOL_BUDGET_DENIED');
      expect(denied).toHaveLength(1);
      expect(denied[0]!.data.error.kind).toBe('security');
      expect(String(denied[0]!.data.summary)).toContain('熔断');
      expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop');
    } finally {
      config.governanceBudgetEnabled = prev;
    }
  });
});
