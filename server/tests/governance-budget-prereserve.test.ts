/**
 * 判据 · 预算执行前原子预扣（R34-C2 · 修复 · 轮 33 剩余风险 #3 结算）。
 *
 * 诊断（轮 34 · 双循环互审 → 实测）：
 *  - 结算在「执行后」：gateway 的 `applyBudgetGate` 只是 usage 快照预检；4 并发 chunk
 *    内多条调用各自通过同一快照，然后才 `reserve`（返回 null 被静默丢弃）→
 *    超发窗口 ≤ 并发批大小（预算 toolCalls=2 时 4 条并发可以全跑）。
 *
 * 本文件钉住：
 *  1. 预扣在执行前：handler 运行时 usage 已含本次消费（一次调用一次扣，执行后不重复）；
 *  2. 并发 4 条（同一 chunk）只放行预算内的 2 条：超出的在执行前被拒（handler 不跑）；
 *  3. 被拒 outcome 形态：status failed / errorKind security / SSE TOOL_BUDGET_DENIED / 落账 failed；
 *  4. 未签发会话 / 未注入权威：不预扣、照常执行（向后兼容）；
 *  5. reserveForTool：未签发 → true 且不建账本；已签发耗尽 → false 且不再扣。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-prereserve.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { ToolExecutor, type ExecuteItemInput } from '../src/services/tools/executor.service.js';
import { argsDigest } from '../src/utils/digest.js';
import type { ToolDefinition } from '../src/types/tool.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';

function echoTool(hits: string[]): ToolDefinition {
  return {
    name: 'test.echo',
    wireName: 'test_echo',
    displayName: '回显',
    category: 'compute',
    description: '测试用回显（只计数不落盘）',
    inputSchema: { type: 'object', properties: {} },
    timeoutMs: 1000,
    risk: 'low',
    approvalMode: 'none',
    source: 'builtin',
    idempotent: true,
    maxResultChars: 500,
    enabled: () => true,
    handler: async (_args, ctx) => {
      hits.push(ctx.callId);
      return { ok: true, summary: `echo ${ctx.callId}`, data: { ok: true } };
    },
  };
}

function toolCallRow(over: Partial<ToolCallRow> = {}): ToolCallRow {
  return {
    id: 'tc-r34', session_id: 'sess-r34', message_id: null, call_id: 'call-r34',
    tool_name: 'test.echo', tool_wire_name: 'test_echo', display_name: '回显',
    category: 'compute', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: 'd',
    status: 'pending', created_at: Date.now(),
    ...over,
  } as unknown as ToolCallRow;
}

interface Captured {
  executor: ToolExecutor;
  finished: Array<{ id: string; patch: Record<string, unknown> }>;
  events: Array<{ name: string; payload: Record<string, unknown> }>;
}

function makeExecutor(authority: BudgetAuthority | undefined): Captured {
  const finished: Captured['finished'] = [];
  const events: Captured['events'] = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (row: ToolCallRow) => row,
      markRunning: () => undefined,
      markFinished: (id: string, patch: Record<string, unknown>) => { finished.push({ id, patch }); },
      listBySession: () => [],
    } as never,
    toolResults: { insert: (f: object) => ({ id: 'tr-r34', created_at: Date.now(), ...f }) } as never,
    approvals: { hasSessionGrant: () => true, requestApproval: async () => 'allow_once' } as never,
    sse: { emit: (name: string, payload: Record<string, unknown>) => { events.push({ name, payload }); } } as never,
    sandboxRoot: process.cwd(),
    allowedDirs: [],
    canRetry: () => false,
    onRetryConsumed: () => undefined,
    budgetAuthority: authority,
  });
  return { executor, finished, events };
}

function itemFor(sessionId: string, callId: string, def: ToolDefinition): ExecuteItemInput {
  return {
    toolCall: toolCallRow({ id: `tc-${callId}`, session_id: sessionId, call_id: callId }),
    definition: def,
    args: {},
    digest: argsDigest({}),
    verdict: { risk: 'low', approvalMode: 'none' },
    channel: 'native',
    iteration: 1,
  };
}

describe('R34-C2 · reserveForTool（执行前原子预扣）', () => {
  it('未签发 → true 且不建账本；已签发 → 预扣成功 true、耗尽 false 且不再扣', async () => {
    const ba = new BudgetAuthority();
    expect(await ba.reserveForTool('nope', 'test.echo', {})).toBe(true);
    expect(ba.hasBudget('nope')).toBe(false);
    ba.issueBudget('s', { tokens: 100, costUnits: 10, toolCalls: 1, wallClockMs: 60_000 });
    expect(await ba.reserveForTool('s', 'test.echo', {})).toBe(true);
    expect(ba.usageOf('s')?.toolCalls).toBe(1);
    expect(await ba.reserveForTool('s', 'test.echo', {})).toBe(false);
    expect(ba.usageOf('s')?.toolCalls).toBe(1); // 被拒不再扣
  });
});

describe('R34-C2 · 执行前预扣（并发超发窗口关闭）', () => {
  it('并发 4 条（同一 chunk）只放行预算内的 2 条：超出的不执行，落 TOOL_BUDGET_DENIED', async () => {
    const hits: string[] = [];
    const def = echoTool(hits);
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-c', { tokens: 100, costUnits: 10, toolCalls: 2, wallClockMs: 60_000 });
    const { executor, finished, events } = makeExecutor(ba);
    const out = await executor.executeBatch([
      itemFor('sess-c', 'c1', def),
      itemFor('sess-c', 'c2', def),
      itemFor('sess-c', 'c3', def),
      itemFor('sess-c', 'c4', def),
    ]);
    expect(hits.sort()).toEqual(['c1', 'c2']); // 只有预算内的两条真跑了
    expect(ba.usageOf('sess-c')?.toolCalls).toBe(2); // 没有超发
    expect(out.get('c1')?.status).toBe('success');
    expect(out.get('c2')?.status).toBe('success');
    expect(out.get('c3')?.status).toBe('failed');
    expect(out.get('c3')?.errorKind).toBe('security');
    expect(out.get('c3')?.summary).toContain('预算守卫拒绝');
    expect(out.get('c3')?.observation).toContain('未执行');
    expect(out.get('c4')?.status).toBe('failed');
    const denied = events.filter(
      (e) => e.name === 'tool_result' && (e.payload.error as { code?: string } | undefined)?.code === 'TOOL_BUDGET_DENIED',
    );
    expect(denied).toHaveLength(2);
    expect(denied[0]?.payload.error).toMatchObject({ code: 'TOOL_BUDGET_DENIED', kind: 'security' });
    expect(finished.filter((f) => f.patch.errorKind === 'security')).toHaveLength(2);
  });

  it('预扣发生在执行前：handler 运行时 usage 已含本次消费（执行后不重复结算）', async () => {
    const hits: string[] = [];
    const def = echoTool(hits);
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-pre', { tokens: 100, costUnits: 10, toolCalls: 5, wallClockMs: 60_000 });
    const seen: Array<number | undefined> = [];
    const original = def.handler;
    def.handler = async (args, ctx) => {
      seen.push(ba.usageOf('sess-pre')?.toolCalls);
      return original(args, ctx);
    };
    const { executor } = makeExecutor(ba);
    const out = await executor.executeBatch([itemFor('sess-pre', 'p1', def)]);
    expect(out.get('p1')?.status).toBe('success');
    expect(seen).toEqual([1]); // 执行时已扣 1 次
    expect(ba.usageOf('sess-pre')?.toolCalls).toBe(1); // 执行后不再重复结算
  });

  it('向后兼容：未签发会话 / 未注入权威 → 不预扣、照常执行', async () => {
    const hits1: string[] = [];
    const ba = new BudgetAuthority();
    const { executor: ex1 } = makeExecutor(ba);
    const out1 = await ex1.executeBatch([itemFor('sess-unissued', 'u1', echoTool(hits1))]);
    expect(out1.get('u1')?.status).toBe('success');
    expect(ba.hasBudget('sess-unissued')).toBe(false);
    expect(hits1).toEqual(['u1']);

    const hits2: string[] = [];
    const { executor: ex2 } = makeExecutor(undefined);
    const out2 = await ex2.executeBatch([itemFor('sess-unissued', 'u2', echoTool(hits2))]);
    expect(out2.get('u2')?.status).toBe('success');
    expect(hits2).toEqual(['u2']);
  });
});
