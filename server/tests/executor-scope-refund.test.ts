/**
 * R85-C1 判据 —— 执行器级写范围准入拒绝**必须置 `notExecuted`**（预扣要退回）。
 *
 * 背景：`executeBatch` 在调用前原子预扣（R34-C2），执行后按 `outcome.notExecuted` 退回（R35-C3）。
 * 审批拒绝 / 过期 / 中止 / 改参未过审 / 后继缺失 五条拒绝路径都置了 `notExecuted: true`，
 * 唯独 `runHandler` 里的**执行器级写范围前置准入**（`preAdmitWriteIntent` 拒，executor.service.ts:588-594）
 * 返回 `{ ok: false, ... }` 后走 `recordFailure`，而 `recordFailure` 的返回值**没有** `notExecuted`
 * （实测该字段为 undefined，见轮 85 判据自修记录）。
 * 于是：写范围越界被拒 = 工具**从未执行**，但它的预扣不退回 → 预算被一次没发生的写吃掉，
 * 连续越界会把预算耗光（把安全闸变成自我耗尽器）。
 *
 * 判据：
 *   ① 执行器级 scope 拒绝 → `outcome.notExecuted === true`；
 *   ② 真值（账本口径）：注入 BudgetAuthority 时 `refundForTool` 必须被调用恰好一次，
 *      且发生在 `reserveForTool` 之后（先预扣再退回，顺序不能反）；
 *   ③ 对照不回归：范围内的写成功 → `notExecuted` 不为真，`refundForTool` **不得**被调用；
 *   ④ 对照不回归：未声明写范围（放行）→ `notExecuted` 不为真，`refundForTool` 不得被调用；
 *   ⑤ 口径不变：`errorKind` 仍是 `security`（R84-C2），`summary` 仍保留「写范围」理由；
 *   ⑥ 不滥用：普通 handler 失败（非准入拒绝）仍不带 `notExecuted`（不许为省事给所有失败贴标签）。
 *
 * 之所以单开文件：`executor.service.test.ts` 受行数棘轮钉死（上限 368 行，只许降不许升）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolExecutor, type ExecuteItemInput, type ExecutionOutcome } from '../src/services/tools/executor.service.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';
import type { ApprovalService } from '../src/services/agent/approval.service.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';
import type { ToolDefinition, ToolOutcome } from '../src/types/tool.js';
import type { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { argsDigest } from '../src/utils/digest.js';

let sandboxRoot: string;

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-exec-scope-refund-'));
});

afterEach(() => {
  try {
    rmSync(sandboxRoot, { recursive: true, force: true });
  } catch {
    /* best-effort：清理失败不影响结论 */
  }
});

function def(wireName: string, handler: () => Promise<ToolOutcome>, approvalMode: 'none' | 'soft' | 'hard' = 'soft'): ToolDefinition {
  return {
    name: wireName.replace('_', '.'),
    wireName,
    displayName: wireName,
    category: 'file',
    description: 'test',
    inputSchema: { type: 'object' },
    handler,
    timeoutMs: 5000,
    risk: 'medium',
    approvalMode,
    enabled: () => true,
    source: 'builtin',
    idempotent: true,
    maxResultChars: 100_000,
  } as unknown as ToolDefinition;
}

function row(callId: string): ToolCallRow {
  return {
    id: `tc_${callId}`, session_id: 's', message_id: 'm', call_id: callId,
    tool_name: 'fs_write', tool_wire_name: 'fs_write', display_name: 'fs_write', category: 'file', source: 'builtin',
    risk: 'medium', approval_mode: 'soft', channel: 'native', iteration: 1,
    args_json: '{}', args_digest: argsDigest({}), status: 'pending',
    error_kind: null, error_msg: null, result_ref: null, result_summary: null,
    truncated: 0, started_at: null, finished_at: null, duration_ms: null, created_at: Date.now(),
  } as unknown as ToolCallRow;
}

interface BudgetProbe {
  authority: BudgetAuthority;
  reserve: ReturnType<typeof vi.fn>;
  refund: ReturnType<typeof vi.fn>;
  /** 调用顺序流水：'reserve' / 'refund' */
  order: string[];
}

function budgetProbe(reserveResult = true): BudgetProbe {
  const order: string[] = [];
  const reserve = vi.fn(async () => {
    order.push('reserve');
    return reserveResult;
  });
  const refund = vi.fn(async () => {
    order.push('refund');
    return true;
  });
  return {
    authority: { reserveForTool: reserve, refundForTool: refund } as unknown as BudgetAuthority,
    reserve,
    refund,
    order,
  };
}

/** 跑一次执行器批次；返回 outcome 与预算探针。 */
async function run(
  definition: ToolDefinition,
  args: Record<string, unknown>,
  opts: { allow?: string[]; budget?: BudgetProbe } = {},
): Promise<{ outcome: ExecutionOutcome | null; budget: BudgetProbe }> {
  const budget = opts.budget ?? budgetProbe();
  const rows: ToolCallRow[] = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (r: ToolCallRow) => { rows.push(r); return r; },
      listBySession: () => rows,
      markRunning: () => undefined,
      markFinished: (id: string, patch: Partial<ToolCallRow>) => {
        const r = rows.find((x) => x.id === id);
        if (!r) return;
        Object.assign(r, patch);
        if (patch.errorKind !== undefined) (r as unknown as Record<string, unknown>).error_kind = patch.errorKind;
      },
    } as never,
    toolResults: { insert: (f: Record<string, unknown>) => ({ id: 'tr_1', created_at: Date.now(), ...f }) } as never,
    approvals: { hasSessionGrant: () => false, requestApproval: async () => 'allow_once' } as unknown as ApprovalService,
    sse: { emit: () => undefined } as unknown as SseWriter,
    sandboxRoot,
    writeScope: opts.allow ? { allow: opts.allow } : undefined,
    canRetry: () => false,
    onRetryConsumed: () => undefined,
    budgetAuthority: budget.authority,
  });
  rows.push(row('c1'));
  const out = await executor.executeBatch([{
    toolCall: rows[0], definition, args, digest: argsDigest(args),
    verdict: { risk: 'low', approvalMode: 'none' }, channel: 'native', iteration: 1,
  } as ExecuteItemInput]);
  return { outcome: out.get('c1') ?? null, budget };
}

const SCOPE = ['server/src'];
const okHandler = async (): Promise<ToolOutcome> => ({ ok: true, summary: '已写入' });

describe('R85-C1 · 执行器级写范围准入拒绝必须置 notExecuted（预扣退回）', () => {
  it('① 执行器级 scope 拒绝 → outcome.notExecuted 必须为 true', async () => {
    const { outcome } = await run(def('fs_write', okHandler), { path: 'docs/leak.md' }, { allow: SCOPE });
    expect(outcome?.status).toBe('failed');
    expect(outcome?.notExecuted).toBe(true);
  });

  it('② 真值：预算账本必须收到一次 refundForTool，且排在 reserveForTool 之后', async () => {
    const budget = budgetProbe();
    const { outcome } = await run(def('fs_write', okHandler), { path: 'docs/leak.md' }, { allow: SCOPE, budget });
    expect(outcome?.notExecuted).toBe(true);
    expect(budget.reserve).toHaveBeenCalledTimes(1);
    expect(budget.refund).toHaveBeenCalledTimes(1);
    expect(budget.order).toEqual(['reserve', 'refund']);
  });

  it('③ 对照：范围内写成功 → 不带 notExecuted，且 refundForTool 不得被调用', async () => {
    const budget = budgetProbe();
    const { outcome } = await run(def('fs_write', okHandler), { path: 'server/src/a.ts' }, { allow: SCOPE, budget });
    expect(outcome?.status).toBe('success');
    expect(outcome?.notExecuted).not.toBe(true);
    expect(budget.refund).not.toHaveBeenCalled();
  });

  it('④ 对照：未声明写范围（放行）→ 不带 notExecuted，refundForTool 不得被调用', async () => {
    const budget = budgetProbe();
    const { outcome } = await run(def('fs_write', okHandler), { path: 'docs/ok.md' }, { budget });
    expect(outcome?.status).toBe('success');
    expect(outcome?.notExecuted).not.toBe(true);
    expect(budget.refund).not.toHaveBeenCalled();
  });

  it('⑤ 口径不变：kind 仍是 security，summary 保留「写范围」理由', async () => {
    const { outcome } = await run(def('fs_write', okHandler), { path: 'docs/leak.md' }, { allow: SCOPE });
    expect(outcome?.errorKind).toBe('security');
    expect(outcome?.summary).toContain('写范围');
  });

  it('⑥ 不滥用：普通 handler 失败（非准入拒绝）仍不带 notExecuted', async () => {
    const budget = budgetProbe();
    const { outcome } = await run(
      def('fs_write', async () => ({ ok: false, summary: '写入失败：磁盘只读', error: { code: 'FS_WRITE_FAILED', kind: 'internal', message: '磁盘只读', retryable: false } })),
      { path: 'server/src/a.ts' },
      { allow: SCOPE, budget },
    );
    expect(outcome?.status).toBe('failed');
    expect(outcome?.notExecuted).not.toBe(true);
    expect(budget.refund).not.toHaveBeenCalled();
  });
});
