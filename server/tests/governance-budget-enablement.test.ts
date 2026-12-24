/**
 * 判据 · 治理层预算面最小可行启用（R33-C1 · 增强/接线 · D-02 预算面）。
 *
 * 诊断（轮 33 · 双循环互审 → 实测）：
 *  - `BudgetAuthority` 的 issueBudget / reserve / probe / recordVelocity / delegateBudget 生产 0 调用
 *    （检索只命中定义行）；`gateFor()` 在 agent-loop / approval / call-resolver 4 处调用恒 undefined
 *    → `applyBudgetGate` 原样透传 → 预算闸默认休眠（轮 32 登记「预算面仍休眠」）。
 *  - 只签发不结算 = 假启用：usage 恒 0 → preflight 恒 allow → 闸永远不拦。结算必须在
 *    工具执行后（主路径与 resume 路径同一咽喉：executor.executeBatch）。
 *  - `GOVERNANCE_BUDGET_ENABLED` 默认空 = 关闭 → 不签发、不结算 → 行为逐字不变（向后兼容红线）。
 *
 * 本文件钉住：
 *  1. 开关缺省 false；ensureSessionBudget 关 / 无权威 → false 不签发；开 → 签发；重复调用不重置已用（幂等）；
 *  2. prepareRun 开关 on/off 接线（hasBudget）；
 *  3. 执行器结算：工具执行后 reserve 记账（usage 累加同口径）；未注入权威 / 未签发会话跳过；
 *  4. 结算后预算闸真拒绝（BUDGET_DENIED）：gateFor → applyBudgetGate 在 gateway 处拦住下一次调用。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-enablement.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BudgetAuthority, budgetToSpend } from '../src/services/governance/budget-authority.js';
import { DEFAULT_SESSION_BUDGET, ensureSessionBudget } from '../src/services/governance/session-governance.js';
import { prepareRun } from '../src/services/agent/run-assembly.js';
import { createBudget } from '../src/services/agent/loop-budget.js';
import { config } from '../src/config/env.js';
import { timeNowTool } from '../src/tools/builtin/time-now.tool.js';
import { ToolExecutor, type ExecuteItemInput } from '../src/services/tools/executor.service.js';
import { runGateway } from '../src/services/tools/security-gateway.js';
import { argsDigest } from '../src/utils/digest.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';

function toolCallRow(over: Partial<ToolCallRow> = {}): ToolCallRow {
  return {
    id: 'tc-r33', session_id: 'sess-r33', message_id: null, call_id: 'call-r33',
    tool_name: 'time.now', tool_wire_name: 'time_now', display_name: '当前时间',
    category: 'compute', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: 'd',
    status: 'pending', created_at: Date.now(),
    ...over,
  } as unknown as ToolCallRow;
}

function makeExecutor(authority?: BudgetAuthority): ToolExecutor {
  return new ToolExecutor({
    toolCalls: {
      insert: (row: ToolCallRow) => row,
      markRunning: () => undefined,
      markFinished: () => undefined,
      listBySession: () => [],
    } as never,
    toolResults: { insert: (f: object) => ({ id: 'tr-r33', created_at: Date.now(), ...f }) } as never,
    approvals: { hasSessionGrant: () => true, requestApproval: async () => 'allow_once' } as never,
    sse: { emit: () => undefined } as never,
    sandboxRoot: process.cwd(),
    allowedDirs: [],
    canRetry: () => false,
    onRetryConsumed: () => undefined,
    budgetAuthority: authority,
  });
}

function itemFor(sessionId: string, callId: string): ExecuteItemInput {
  return {
    toolCall: toolCallRow({ session_id: sessionId, call_id: callId }),
    definition: timeNowTool,
    args: {},
    digest: argsDigest({}),
    verdict: { risk: 'low', approvalMode: 'none' },
    channel: 'native',
    iteration: 1,
  };
}

describe('R33-C1 · 治理预算面开关（默认保守）', () => {
  it('GOVERNANCE_BUDGET_ENABLED 缺省为 false；默认预算四维均为正整数', () => {
    expect(config.governanceBudgetEnabled).toBe(false);
    expect(DEFAULT_SESSION_BUDGET.tokens).toBeGreaterThan(0);
    expect(DEFAULT_SESSION_BUDGET.costUnits).toBeGreaterThan(0);
    expect(DEFAULT_SESSION_BUDGET.toolCalls).toBeGreaterThan(0);
    expect(DEFAULT_SESSION_BUDGET.wallClockMs).toBeGreaterThan(0);
  });

  it('ensureSessionBudget：无权威 / 开关关 → false 不签发；开 → 签发；重复调用不重置已用（幂等）', async () => {
    const ba = new BudgetAuthority();
    expect(ensureSessionBudget(undefined, 's1', true)).toBe(false);
    expect(ensureSessionBudget(ba, 's1', false)).toBe(false);
    expect(ba.hasBudget('s1')).toBe(false);

    expect(ensureSessionBudget(ba, 's1', true)).toBe(true);
    expect(ba.hasBudget('s1')).toBe(true);
    expect(ba.usageOf('s1')?.toolCalls).toBe(0);

    await ba.reserve('s1', budgetToSpend('time.now', {}));
    expect(ba.usageOf('s1')?.toolCalls).toBe(1);
    // 幂等：不重新 issueBudget（否则 usage 被清零 = 预算可被无限刷新）
    expect(ensureSessionBudget(ba, 's1', true)).toBe(true);
    expect(ba.usageOf('s1')?.toolCalls).toBe(1);
  });
});

describe('R33-C1 · prepareRun 接线（开关 on/off）', () => {
  it('开关关不签发预算账本；开关开则为会话签发默认预算', () => {
    const ba = new BudgetAuthority();
    const deps = {
      toolCalls: {}, toolResults: {}, registry: { list: () => [] },
      messages: {}, adapter: {}, sandboxRoot: process.cwd(), budgetAuthority: ba,
    } as never;
    const p = {
      approvals: {}, channelRouter: {}, sse: {}, req: { model: 'fake' },
      budget: createBudget(), runId: 'run-r33', turnSignal: new AbortController().signal,
      reviewCtx: {}, baseUrl: 'http://127.0.0.1', apiKey: 'k', allowedDirs: [], sessionId: 'sess-r33',
    } as never;
    const prev = config.governanceBudgetEnabled;
    try {
      config.governanceBudgetEnabled = false;
      prepareRun(deps, p);
      expect(ba.hasBudget('sess-r33')).toBe(false);
      config.governanceBudgetEnabled = true;
      prepareRun(deps, p);
      expect(ba.hasBudget('sess-r33')).toBe(true);
      expect(ba.gateFor('sess-r33', 'time.now', {})).toBeTruthy();
    } finally {
      config.governanceBudgetEnabled = prev;
    }
  });
});

describe('R33-C1 · 执行器结算（reserve）与预算闸真拒绝', () => {
  it('执行后 usage 按 budgetToSpend 同口径记账；未签发会话跳过（无账本、不抛）', async () => {
    const ba = new BudgetAuthority();
    ensureSessionBudget(ba, 'sess-a', true);
    const executor = makeExecutor(ba);

    const out = await executor.executeBatch([itemFor('sess-a', 'call-a1')]);
    expect(out.get('call-a1')?.status).toBe('success');
    const spend = budgetToSpend('time.now', {});
    expect(ba.usageOf('sess-a')?.toolCalls).toBe(1);
    expect(ba.usageOf('sess-a')?.tokens).toBe(spend.tokens);
    expect(ba.usageOf('sess-a')?.elapsedMs).toBe(spend.elapsedMs);
    expect(ba.usageOf('sess-a')?.costUnits).toBe(spend.costUnits);

    // 未签发会话：reserve 无账本 → null，不抛错、不建账本
    const out2 = await executor.executeBatch([itemFor('sess-unissued', 'call-b1')]);
    expect(out2.get('call-b1')?.status).toBe('success');
    expect(ba.hasBudget('sess-unissued')).toBe(false);

    // 未注入权威（旧调用方）：照常执行，行为不变
    const plain = makeExecutor(undefined);
    const out3 = await plain.executeBatch([itemFor('sess-a', 'call-a2')]);
    expect(out3.get('call-a2')?.status).toBe('success');
    expect(ba.usageOf('sess-a')?.toolCalls).toBe(1);
  });

  it('预算耗尽后网关真拒绝（BUDGET_DENIED）：结算 → gateFor → applyBudgetGate', async () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-z', { tokens: 1000, costUnits: 100, toolCalls: 1, wallClockMs: 60_000 });
    const executor = makeExecutor(ba);
    const seen = (): ReturnType<typeof runGateway> =>
      runGateway(timeNowTool, {}, { sandboxRoot: process.cwd(), budgetGate: ba.gateFor('sess-z', 'time.now', {}) });

    expect(seen().ok).toBe(true);
    const out = await executor.executeBatch([itemFor('sess-z', 'call-z1')]);
    expect(out.get('call-z1')?.status).toBe('success');
    expect(ba.usageOf('sess-z')?.toolCalls).toBe(1);

    const denied = seen();
    expect(denied.ok).toBe(false);
    expect((denied as { code?: string }).code).toBe('BUDGET_DENIED');
  });
});
