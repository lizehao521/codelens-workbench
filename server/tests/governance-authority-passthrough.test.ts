/**
 * 判据 · 治理权威装配漏传修复（R35-C2 · 修复 · 轮 35 诊断新发现）。
 *
 * 诊断（轮 35 · 双循环互审 → 实测）：
 *  - `runtime.ts:354` 已把 `contractAuthority` / `budgetAuthority` 注入 `AgentLoopDeps`（agent-loop:209 声明），
 *    但 `run()` 调用 `prepareRun({...})` 的 deps 字面量（agent-loop:408-414）**没有传**这两个字段
 *    （`sessions` 同样未传，R35-C4 需要）→ `prepareRun` 内 `ensureSessionGovernance(undefined)` /
 *    `ensureSessionBudget(undefined)` 恒 false，`executor` / `call-resolver` 的 gateFor 恒 undefined
 *    → 开关开了也**假启用**（R32/R33 的判据只直接调 prepareRun 传入了权威，绕过了真实调用点）。
 *
 * 本文件钉住：
 *  1. 端到端：开 GOVERNANCE_GATE_ENABLED → 真实 run 后会话已签根契约；开 GOVERNANCE_BUDGET_ENABLED →
 *     已签预算账本且执行器真预扣（usage.toolCalls ≥ 1）——两者在修复前恒 false；
 *  2. 默认关（缺省）→ 不签发（向后兼容红线）；
 *  3. 静态护栏：prepareRun 实参必须含 sessions / contractAuthority / budgetAuthority（防漏传回潮）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-authority-passthrough.test.ts
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRuntime, type Runtime } from '../src/runtime.js';
import { config } from '../src/config/env.js';
import type { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import type { ContractAuthority } from '../src/services/governance/contract-authority.js';
import { FakeLlm, type SseEvent } from './fixtures/fake-llm.js';
import { postJson, runAgentStream } from './fixtures/agent-http.js';

interface GovDeps {
  budgetAuthority: BudgetAuthority;
  contractAuthority: ContractAuthority;
}

let fake: FakeLlm;
let runtime: Runtime;
let server: http.Server;
let base: string;
let tmpRoot: string;

beforeEach(async () => {
  tmpRoot = mkdtempSync(path.join(tmpdir(), 'codelens-r35-pass-'));
  runtime = createRuntime({ dbPath: path.join(tmpRoot, 'r35-pass.db') });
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

async function newSession(title: string): Promise<{ id: string; deviceToken: string }> {
  const created = await postJson(base, '/api/v1/sessions', { provider: 'custom', model: 'fake-model-1', title });
  expect(created.status).toBe(201);
  return { id: String(created.body.session.id), deviceToken: String(created.body.deviceToken) };
}

function govDeps(): GovDeps {
  return (runtime.loop as unknown as { deps: GovDeps }).deps;
}

describe('R35-C2 · 治理权威装配漏传（agent-loop → prepareRun）', () => {
  it('端到端：开关开 → 真实 run 签根契约 + 签预算账本 + 执行器真预扣；开关关 → 均不签发', { timeout: 60_000 }, async () => {
    mkdirSync(path.join(runtime.sandboxRoot, 'r35'), { recursive: true });
    writeFileSync(path.join(runtime.sandboxRoot, 'r35', 'pass.txt'), 'passthrough probe', 'utf8');
    const prevGate = config.governanceGateEnabled;
    const prevBudget = config.governanceBudgetEnabled;
    config.governanceGateEnabled = true;
    config.governanceBudgetEnabled = true;
    try {
      const s1 = await newSession('r35-pass-on');
      fake.script([
        { toolCall: { id: 'call_r35p_1', name: 'fs_read', arguments: JSON.stringify({ path: 'r35/pass.txt' }) } },
        { text: '已完成。' },
      ]);
      const events: SseEvent[] = [];
      const { status } = await runAgentStream(base, agentBody('读 r35/pass.txt', s1.id), (e) => { events.push(e); }, [], s1.deviceToken);
      expect(status).toBe(200);
      expect(events.some((e) => e.name === 'error')).toBe(false);
      const deps = govDeps();
      expect(deps.contractAuthority.hasContract(s1.id)).toBe(true); // 修复前 false（权威漏传 → ensureSessionGovernance(undefined)）
      expect(deps.budgetAuthority.hasBudget(s1.id)).toBe(true); // 修复前 false（ensureSessionBudget(undefined)）
      expect(deps.budgetAuthority.usageOf(s1.id)?.toolCalls).toBe(1); // 预扣真发生（executor 也拿到了权威）
    } finally {
      config.governanceGateEnabled = prevGate;
      config.governanceBudgetEnabled = prevBudget;
    }
    // 默认关（上面 finally 已还原缺省 false）：新会话不签发（向后兼容红线）
    const s2 = await newSession('r35-pass-off');
    fake.script([{ text: '无需工具。' }]);
    const off = await runAgentStream(base, agentBody('你好', s2.id), () => undefined, [], s2.deviceToken);
    expect(off.status).toBe(200);
    const deps = govDeps();
    expect(deps.contractAuthority.hasContract(s2.id)).toBe(false);
    expect(deps.budgetAuthority.hasBudget(s2.id)).toBe(false);
  });

  it('静态护栏：prepareRun 实参含 sessions / contractAuthority / budgetAuthority（防漏传回潮）', () => {
    const src = readFileSync(path.resolve(process.cwd(), 'src/services/agent/agent-loop.service.ts'), 'utf8');
    const at = src.indexOf('= prepareRun(');
    expect(at).toBeGreaterThan(0);
    const args = src.slice(at, src.indexOf(');', at));
    expect(args).toContain('sessions: this.deps.sessions');
    expect(args).toContain('contractAuthority: this.deps.contractAuthority');
    expect(args).toContain('budgetAuthority: this.deps.budgetAuthority');
  });
});
