/**
 * R4-B′（v2.85.1）—— `scopeUnverifiable` 必须被消费（红队 B-2）。
 *
 * 红队原话：该标记全仓只有「类型 / 置位 / 测试断言」三处，执行器、SSE、observation、审计都不读。
 * 本文件钉住它落到两处真正被读到的出口：
 *   ① `outcome.summary`（→ `tool_result` SSE + 模型看到的 observation）；
 *   ② `tool_result` 事件体（→ `tool_calls.result_summary` 审计行的同一来源）。
 * 反例：argsPath 类在范围内放行时**不得**带该标记 —— 不许给已验证的调用贴"不可验证"标签。
 *
 * 之所以单开文件：`executor.service.test.ts` 受行数棘轮钉死（上限 368 行，只许降不许升）。
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest'; import { applyCamelToSnake } from './fixtures/mark-finished-camel-snake.js';
import { ToolExecutor, type ExecuteItemInput, type ExecutionOutcome } from '../src/services/tools/executor.service.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';
import type { ApprovalService } from '../src/services/agent/approval.service.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';
import type { ToolDefinition, ToolOutcome } from '../src/types/tool.js';
import { argsDigest } from '../src/utils/digest.js';

let sandboxRoot: string;

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-scope-marker-'));
});

afterEach(() => {
  try {
    rmSync(sandboxRoot, { recursive: true, force: true });
  } catch {
    /* best-effort：清理失败不影响结论 */
  }
});

interface Ev { name: string; data: any }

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
    tool_name: 'x', tool_wire_name: 'x', display_name: 'x', category: 'file', source: 'builtin',
    risk: 'medium', approval_mode: 'soft', channel: 'native', iteration: 1,
    args_json: '{}', args_digest: argsDigest({}), status: 'pending',
    error_kind: null, error_msg: null, result_ref: null, result_summary: null,
    truncated: 0, started_at: null, finished_at: null, duration_ms: null, created_at: Date.now(),
  } as unknown as ToolCallRow;
}

async function run(definition: ToolDefinition, args: Record<string, unknown>, allow?: string[]): Promise<{ outcome: ExecutionOutcome | null; events: Ev[] }> {
  const events: Ev[] = [];
  const rows: ToolCallRow[] = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (r: ToolCallRow) => { rows.push(r); return r; },
      listBySession: () => rows,
      markRunning: () => undefined,
      markFinished: (id: string, patch: Partial<ToolCallRow>) => {
        const r = rows.find((x) => x.id === id);
        if (r) { Object.assign(r, patch); applyCamelToSnake(r, patch as unknown as Record<string, unknown>); }
      },
    } as never,
    toolResults: { insert: (f: Record<string, unknown>) => ({ id: 'tr_1', created_at: Date.now(), ...f }) } as never,
    approvals: { hasSessionGrant: () => false, requestApproval: async () => 'allow_once' } as unknown as ApprovalService,
    sse: { emit: (name: string, data: unknown) => { events.push({ name, data }); } } as unknown as SseWriter,
    sandboxRoot,
    writeScope: allow ? { allow } : undefined,
    canRetry: () => false,
    onRetryConsumed: () => undefined,
  });
  rows.push(row('c1'));
  const out = await executor.executeBatch([{
    toolCall: rows[0], definition, args, digest: argsDigest(args),
    verdict: { risk: 'low', approvalMode: 'none' }, channel: 'native', iteration: 1,
  } as ExecuteItemInput]);
  return { outcome: out.get('c1') ?? null, events };
}

describe('R4-B′ · scopeUnverifiable 被消费', () => {
  it('opaque 写入（code_merge）在声明写范围时放行，但标记落到 summary 与 tool_result 事件', async () => {
    const { outcome, events } = await run(def('code_merge', async () => ({ ok: true, summary: '合并完成' })), { resultId: 'r1' }, ['server/src']);
    expect(outcome?.status).toBe('success');
    expect(outcome?.summary).toContain('写范围不可验证');
    const ev = events.find((e) => e.name === 'tool_result');
    expect(JSON.stringify(ev?.data)).toContain('写范围不可验证');
  });

  it('argsPath 类在范围内放行时不带该标记（不许给已验证的调用贴不可验证标签）', async () => {
    const { outcome, events } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'server/src/a.ts' }, ['server/src']);
    expect(outcome?.status).toBe('success');
    expect(outcome?.summary).not.toContain('写范围不可验证');
    expect(JSON.stringify(events.find((e) => e.name === 'tool_result')?.data)).not.toContain('写范围不可验证');
  });

  it('未声明写范围 → 不带标记（向后兼容，不误标）', async () => {
    const { outcome } = await run(def('code_merge', async () => ({ ok: true, summary: '合并完成' })), { resultId: 'r1' });
    expect(outcome?.summary).not.toContain('写范围不可验证');
    expect(existsSync(sandboxRoot)).toBe(true);
  });
});
