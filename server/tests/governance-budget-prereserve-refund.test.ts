/**
 * 判据 · 执行前预扣的退款（R35-C3 · 增强 · 轮 34 剩余风险 #2 结算）。
 *
 * 诊断（轮 35 · 双循环互审 → 实测）：
 *  - R34-C2 执行前原子预扣是「保守扣费」：调用未真正执行（审批拒绝 / 过期 / 中止 /
 *    改参未过审 / 继任行缺失）也已扣了 tokens/toolCalls/costUnits/elapsedMs ——
 *    被拒绝的调用没跑工具，却吃掉会话预算（预算维度记的是已发生支出，不是已请求支出）。
 *
 * 本文件钉住：
 *  1. `refund`：串行入队、各维夹取到 0；未签发 → null；非法请求（NaN）→ null 不退；
 *     `refundForTool` 无账本 → false 不建账本；
 *  2. 审批拒绝（reject）/ 过期（expired → skipped）/ 改参未过审（revise_failed）：
 *     outcome 标 `notExecuted` → executeBatch 退回预扣（usage 归零）；
 *  3. 真执行了但失败（handler 报错）→ **不退**（仍计费）；
 *  4. 成功 → 计费 1 次；预算被拒（budgetDenied）→ 不扣也不重复退（usage 保持已用）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-prereserve-refund.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { ToolExecutor, type ExecuteItemInput } from '../src/services/tools/executor.service.js';
import { argsDigest } from '../src/utils/digest.js';
import type { ToolDefinition } from '../src/types/tool.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';

const BUDGET = { tokens: 1000, costUnits: 100, toolCalls: 5, wallClockMs: 60_000 };

function makeTool(hits: string[], result: 'ok' | 'fail' = 'ok'): ToolDefinition {
  return {
    name: 'test.echo', wireName: 'test_echo', displayName: '回显', category: 'compute',
    description: '退款判据用回显工具', inputSchema: { type: 'object', properties: {} },
    timeoutMs: 1000, risk: 'low', approvalMode: 'none', source: 'builtin', idempotent: true,
    maxResultChars: 500, enabled: () => true,
    handler: async (_args, ctx) => {
      hits.push(ctx.callId);
      return result === 'ok'
        ? { ok: true, summary: `echo ${ctx.callId}`, data: { ok: true } }
        : { ok: false, summary: '内部失败', error: { code: 'TEST_FAIL', kind: 'internal', message: 'boom' } as never };
    },
  };
}

function toolCallRow(over: Partial<ToolCallRow> = {}): ToolCallRow {
  return {
    id: 'tc-r35', session_id: 'sess-r35', message_id: null, call_id: 'call-r35',
    tool_name: 'test.echo', tool_wire_name: 'test_echo', display_name: '回显',
    category: 'compute', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: 'd',
    status: 'pending', created_at: Date.now(),
    ...over,
  } as unknown as ToolCallRow;
}

type Decision = 'allow_once' | 'reject' | 'expired' | 'revise_failed';

function makeExecutor(authority: BudgetAuthority | undefined, decision: Decision = 'allow_once') {
  const finished: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const approvals: Array<Record<string, unknown>> = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (row: ToolCallRow) => row,
      markRunning: () => undefined,
      markFinished: (id: string, patch: Record<string, unknown>) => { finished.push({ id, patch }); },
      listBySession: () => [],
      get: () => undefined,
    } as never,
    toolResults: { insert: (f: object) => ({ id: 'tr-r35', created_at: Date.now(), ...f }) } as never,
    approvals: {
      hasSessionGrant: () => false,
      requestApproval: async (req: Record<string, unknown>) => { approvals.push(req); return decision; },
    } as never,
    sse: { emit: () => undefined } as never,
    sandboxRoot: process.cwd(),
    allowedDirs: [],
    canRetry: () => false,
    onRetryConsumed: () => undefined,
    budgetAuthority: authority,
  });
  return { executor, finished, approvals };
}

function itemFor(sessionId: string, callId: string, def: ToolDefinition, approvalMode: 'none' | 'hard' = 'none'): ExecuteItemInput {
  return {
    toolCall: toolCallRow({ id: `tc-${callId}`, session_id: sessionId, call_id: callId, tool_name: def.name, approval_mode: approvalMode }),
    definition: def,
    args: {},
    digest: argsDigest({}),
    verdict: { risk: 'low', approvalMode },
    channel: 'native',
    iteration: 1,
  };
}

describe('R35-C3 · refund / refundForTool（纯口径）', () => {
  it('未签发 → null/false 不建账本；退款夹取到 0；非法请求不退', async () => {
    const ba = new BudgetAuthority();
    expect(await ba.refund('nope', { tokens: 1, costUnits: 0, toolCalls: 1, elapsedMs: 1 })).toBeNull();
    expect(await ba.refundForTool('nope', 'test.echo', {})).toBe(false);
    expect(ba.hasBudget('nope')).toBe(false);

    ba.issueBudget('s', BUDGET);
    await ba.reserve('s', { tokens: 10, costUnits: 1, toolCalls: 1, elapsedMs: 500 });
    expect(ba.usageOf('s')).toEqual({ tokens: 10, costUnits: 1, toolCalls: 1, elapsedMs: 500 });
    // 非法请求（NaN）→ fail-closed 不退
    expect(await ba.refund('s', { tokens: Number.NaN, costUnits: 0, toolCalls: 0, elapsedMs: 0 })).toBeNull();
    expect(ba.usageOf('s')?.toolCalls).toBe(1);
    // 超量退款 → 夹取到 0（计数器不得为负）
    await ba.refund('s', { tokens: 999, costUnits: 999, toolCalls: 999, elapsedMs: 999 });
    expect(ba.usageOf('s')).toEqual({ tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 });
  });
});

describe('R35-C3 · executeBatch 未执行 → 退回预扣', () => {
  it('审批拒绝（reject）：notExecuted → usage 归零；回落 rejected', async () => {
    const hits: string[] = [];
    const ba = new BudgetAuthority();
    ba.issueBudget('s-rej', BUDGET);
    const { executor, approvals } = makeExecutor(ba, 'reject');
    const out = await executor.executeBatch([itemFor('s-rej', 'rj1', makeTool(hits), 'hard')]);
    expect(out.get('rj1')?.status).toBe('rejected');
    expect(out.get('rj1')?.notExecuted).toBe(true);
    expect(approvals).toHaveLength(1);
    expect(hits).toEqual([]); // handler 没跑
    expect(ba.usageOf('s-rej')).toEqual({ tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 });
  });

  it('审批过期（expired → skipped）与改参未过审（revise_failed）同样退回', async () => {
    const hits: string[] = [];
    const ba = new BudgetAuthority();
    ba.issueBudget('s-exp', BUDGET);
    const exp = makeExecutor(ba, 'expired');
    const out1 = await exp.executor.executeBatch([itemFor('s-exp', 'ex1', makeTool(hits), 'hard')]);
    expect(out1.get('ex1')?.status).toBe('skipped');
    expect(out1.get('ex1')?.notExecuted).toBe(true);
    expect(ba.usageOf('s-exp')?.toolCalls).toBe(0);

    const rev = makeExecutor(ba, 'revise_failed');
    const out2 = await rev.executor.executeBatch([itemFor('s-exp', 'rv1', makeTool(hits), 'hard')]);
    expect(out2.get('rv1')?.notExecuted).toBe(true);
    expect(out2.get('rv1')?.status).toBe('failed');
    expect(ba.usageOf('s-exp')?.toolCalls).toBe(0);
    expect(hits).toEqual([]);
  });

  it('真执行但失败 → 不退（仍计费）；成功 → 计费 1 次；预算被拒 → 不重复扣也不退', async () => {
    const hits: string[] = [];
    const ba = new BudgetAuthority();
    ba.issueBudget('s-run', { ...BUDGET, toolCalls: 2 });
    const { executor } = makeExecutor(ba);
    const failed = await executor.executeBatch([itemFor('s-run', 'f1', makeTool(hits, 'fail'))]);
    expect(failed.get('f1')?.status).toBe('failed');
    expect(failed.get('f1')?.notExecuted).toBeUndefined();
    expect(ba.usageOf('s-run')?.toolCalls).toBe(1); // 真跑了 → 计费
    expect(hits).toEqual(['f1']);

    const ok = await executor.executeBatch([itemFor('s-run', 'ok1', makeTool(hits))]);
    expect(ok.get('ok1')?.status).toBe('success');
    expect(ba.usageOf('s-run')?.toolCalls).toBe(2);

    const denied = await executor.executeBatch([itemFor('s-run', 'dn1', makeTool(hits))]);
    expect(denied.get('dn1')?.status).toBe('failed');
    expect(denied.get('dn1')?.errorKind).toBe('security');
    expect(ba.usageOf('s-run')?.toolCalls).toBe(2); // 被拒未扣（也不重复退）
    expect(hits).toEqual(['f1', 'ok1']);
  });
});
