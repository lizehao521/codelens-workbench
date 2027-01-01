/**
 * 判据 · 预扣被拒即停批次（fail-fast）+ 无回执系统提示护栏（R37-C2 · 增强 · 轮 37 剩余风险 #4 结算）。
 *
 * 诊断（轮 37 · 双循环互审 → 实测）：
 *  - R34-C2 把结算挪到「执行前原子预扣」后，被拒（`reserveForTool === false`）落
 *    `budgetDeniedOutcome`（status=failed / security / TOOL_BUDGET_DENIED）→ `executeBatch` 的
 *    `failed` 即停语义 → 后续 chunk 既不执行、也没有 outcome（fail-fast，登记知悉）。
 *  - 这个口径**没有任何判据钉住**：既有 `governance-budget-prereserve.test.ts` 只覆盖「同一
 *    chunk 内 4 条只放行 2 条」（4 条都在同一 chunk，不涉及 break 之后的下一 chunk）；
 *    `agent-loop` 里兜底「无回执 → 补一条系统提示（P-19，防上游 400）」的代码路径 0 判据
 *    （全仓 grep「本批次前序调用失败」= 0 命中）。
 *
 * 本文件钉住（不改源码，锁既有行为）：
 *  1. 预扣被拒 → failed / security / TOOL_BUDGET_DENIED 的 outcome，handler 不跑、不二次扣费；
 *  2. fail-fast：chunk 1 内出现被拒（failed）→ 后续 chunk 不执行且没有 outcome
 *     （outcomes 只有 chunk 1 的 4 条；第 5 条 `has === false`；hits 只含真正跑的那条）；
 *  3. 预算 toolCalls=0（整批被拒）：chunk 1 全拒 → 4 条 failed outcome，第 5 条无回执、usage 0；
 *  4. agent-loop 的 P-19 兜底（`if (!outcome)` → 系统提示「本批次前序调用失败，该调用未执行」→ continue）静态护栏。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-batch-failfast.test.ts
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
    id: 'tc-r37', session_id: 'sess-r37', message_id: null, call_id: 'call-r37',
    tool_name: 'test.echo', tool_wire_name: 'test_echo', display_name: '回显',
    category: 'compute', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: 'd',
    status: 'pending', created_at: Date.now(),
    ...over,
  } as unknown as ToolCallRow;
}

interface Captured {
  executor: ToolExecutor;
  events: Array<{ name: string; payload: Record<string, unknown> }>;
}

function makeExecutor(authority: BudgetAuthority | undefined): Captured {
  const events: Captured['events'] = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (row: ToolCallRow) => row,
      markRunning: () => undefined,
      markFinished: () => undefined,
      listBySession: () => [],
    } as never,
    toolResults: { insert: (f: object) => ({ id: 'tr-r37', created_at: Date.now(), ...f }) } as never,
    approvals: { hasSessionGrant: () => true, requestApproval: async () => 'allow_once' } as never,
    sse: { emit: (name: string, payload: Record<string, unknown>) => { events.push({ name, payload }); } } as never,
    sandboxRoot: process.cwd(),
    allowedDirs: [],
    canRetry: () => false,
    onRetryConsumed: () => undefined,
    budgetAuthority: authority,
  });
  return { executor, events };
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

describe('R37-C2 · 预扣被拒即停批次（fail-fast：后续 chunk 无回执）', () => {
  it('chunk 1 内被拒（预算 toolCalls=1）→ 只跑 1 条；后续 chunk（c5）不执行且无 outcome；被拒不扣费', async () => {
    const hits: string[] = [];
    const def = echoTool(hits);
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-ff', { tokens: 100, costUnits: 10, toolCalls: 1, wallClockMs: 60_000 });
    const { executor, events } = makeExecutor(ba);
    const out = await executor.executeBatch([
      itemFor('sess-ff', 'c1', def), itemFor('sess-ff', 'c2', def), itemFor('sess-ff', 'c3', def),
      itemFor('sess-ff', 'c4', def), itemFor('sess-ff', 'c5', def),
    ]);
    expect(hits).toEqual(['c1']); // 只有预算内的 c1 真跑了
    expect(out.size).toBe(4); // c5 在下一 chunk：失败即停 → 没有 outcome（由 agent-loop P-19 兜底）
    expect(out.has('c5')).toBe(false);
    expect(out.get('c1')?.status).toBe('success');
    for (const id of ['c2', 'c3', 'c4']) {
      expect(out.get(id)?.status).toBe('failed');
      expect(out.get(id)?.errorKind).toBe('security');
      expect(out.get(id)?.observation).toContain('未执行');
    }
    expect(ba.usageOf('sess-ff')?.toolCalls).toBe(1); // 被拒不扣费（预扣未发生 → 无需退款）
    const denied = events.filter(
      (e) => e.name === 'tool_result' && (e.payload.error as { code?: string } | undefined)?.code === 'TOOL_BUDGET_DENIED',
    );
    expect(denied).toHaveLength(3);
  });

  it('预算 toolCalls=0（整批被拒）→ chunk 1 全拒 4 条；c5 无回执；usage 仍 0', async () => {
    const hits: string[] = [];
    const def = echoTool(hits);
    const ba = new BudgetAuthority();
    ba.issueBudget('sess-zero', { tokens: 100, costUnits: 10, toolCalls: 0, wallClockMs: 60_000 });
    const { executor } = makeExecutor(ba);
    const out = await executor.executeBatch([
      itemFor('sess-zero', 'z1', def), itemFor('sess-zero', 'z2', def), itemFor('sess-zero', 'z3', def),
      itemFor('sess-zero', 'z4', def), itemFor('sess-zero', 'z5', def),
    ]);
    expect(hits).toEqual([]);
    expect(out.size).toBe(4);
    expect(out.has('z5')).toBe(false);
    for (const id of ['z1', 'z2', 'z3', 'z4']) {
      expect(out.get(id)?.status).toBe('failed');
      expect(out.get(id)?.errorKind).toBe('security');
    }
    expect(ba.usageOf('sess-zero')?.toolCalls).toBe(0);
  });

  it('agent-loop P-19 兜底静态护栏：无 outcome → 系统提示「本批次前序调用失败」→ continue（防上游 400）', () => {
    // R148-T3-C3（attribution=human）：executeToolRound 实现体迁至 agent-loop-tool-round.ts，判据跟随实现体。
    const src = [
      fileURLToPath(new URL('../src/services/agent/agent-loop.service.ts', import.meta.url)),
      fileURLToPath(new URL('../src/services/agent/agent-loop-tool-round.ts', import.meta.url)),
    ]
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    expect(src).toContain('if (!outcome)');
    // R148-T3-C3 二次拆分（attribution=human）：逐条处理移入 handleToolItem，循环内 continue 语义
    // 变为「记录系统提示后 return false 跳过本条」，主循环继续下一条。
    expect(src).toMatch(/if \(!outcome\) \{[\s\S]{0,400}?本批次前序调用失败，该调用未执行（未真正调用工具）[\s\S]{0,120}?return false;/);
    const executorSrc = readFileSync(
      fileURLToPath(new URL('../src/services/tools/executor.service.ts', import.meta.url)),
      'utf8',
    );
    expect(executorSrc).toContain('if (failed) break;'); // fail-fast 语义本体（后续 chunk 无回执的成因）
  });
});
