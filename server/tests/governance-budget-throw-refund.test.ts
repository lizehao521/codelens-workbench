/**
 * 判据 · 执行抛错时的预扣退款（R36-C3 · 增强 · 轮 36 空转 Q3 / 裸奔 B3）。
 *
 * 诊断（轮 36 · 双循环互审 → 实测）：
 *  - R35-C3 只在「outcome.notExecuted」时退款；`executeBatch` 的 `await this.executeOne(item, signal)`
 *    若抛异常（例如审批服务内部故障），Promise.all 整体 reject → 预扣已经扣过（reserveForTool 成功），
 *    却没有任何路径退回 → 一次没走完的调用白吃会话预算（悬空扣费）。
 *
 * 本文件钉住：
 *  1. executeOne 抛错 → executeBatch 仍 reject（不改既有错误语义）；
 *  2. 但预扣的 tokens / toolCalls 被 refundForTool 退回（usage 归零）；
 *  3. 对照：同一场景在修复前 usage.toolCalls 停在 1（悬空扣费）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-throw-refund.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { ToolExecutor, type ExecuteItemInput } from '../src/services/tools/executor.service.js';
import { argsDigest } from '../src/utils/digest.js';
import type { ToolDefinition } from '../src/types/tool.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';

const BUDGET = { tokens: 1000, costUnits: 100, toolCalls: 5, wallClockMs: 60_000 };

function makeTool(): ToolDefinition {
  return {
    name: 'test.echo', wireName: 'test_echo', displayName: '回显', category: 'compute',
    description: '抛错退款判据用回显工具', inputSchema: { type: 'object', properties: {} },
    timeoutMs: 1000, risk: 'low', approvalMode: 'none', source: 'builtin', idempotent: true,
    maxResultChars: 500, enabled: () => true,
    handler: async () => ({ ok: true, summary: 'echo', data: { ok: true } }),
  };
}

function toolCallRow(): ToolCallRow {
  return {
    id: 'tc-r36', session_id: 'sess-r36', message_id: null, call_id: 'call-r36',
    tool_name: 'test.echo', tool_wire_name: 'test_echo', display_name: '回显',
    category: 'compute', source: 'builtin', risk: 'low', approval_mode: 'hard',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: 'd',
    status: 'pending', created_at: Date.now(),
  } as unknown as ToolCallRow;
}

describe('R36-C3 · executeOne 抛错 → 预扣退回（不悬空扣费）', () => {
  it('审批服务抛错：executeBatch 仍 reject，但预扣 usage 归零', async () => {
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-r36', BUDGET);
    const executor = new ToolExecutor({
      toolCalls: {
        insert: (row: ToolCallRow) => row,
        markRunning: () => undefined,
        markFinished: () => undefined,
        listBySession: () => [],
        get: () => undefined,
      } as never,
      toolResults: { insert: (f: object) => ({ id: 'tr-r36', created_at: Date.now(), ...f }) } as never,
      approvals: {
        // approvalMode='hard' → mustChallenge 评估会先问 hasSessionGrant；此处模拟审批服务内部故障
        hasSessionGrant: () => { throw new Error('boom-approval'); },
        requestApproval: async () => 'allow_once',
      } as never,
      sse: { emit: () => undefined } as never,
      sandboxRoot: process.cwd(),
      allowedDirs: [],
      canRetry: () => false,
      onRetryConsumed: () => undefined,
      budgetAuthority: ba,
    });
    const item: ExecuteItemInput = {
      toolCall: toolCallRow(),
      definition: makeTool(),
      args: {},
      digest: argsDigest({}),
      verdict: { risk: 'low', approvalMode: 'hard' },
      channel: 'native',
      iteration: 1,
    };
    await expect(executor.executeBatch([item])).rejects.toThrow('boom-approval');
    // 修复前：reserveForTool 已扣 1 次 toolCall 且无人退回 → toolCalls 停在 1
    expect(ba.usageOf('sess-r36')).toEqual({ tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 });
  });
});
