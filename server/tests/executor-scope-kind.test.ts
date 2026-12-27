/**
 * R84-C2 判据 —— 执行器级写范围准入拒绝的落账口径必须区分「范围越界」与「熔断」。
 *
 * 背景：轮 84（R82-C2）把**工具层**写闸拒绝的口径收敛成「越界 → security、熔断 → circuit_open」，
 * 但 `executor.service.ts:592` 的**执行器级**前置准入（`preAdmitWriteIntent` 拒）仍一律标
 * `kind: 'circuit_open'`。于是同一次「写范围越界」在账本里有两个口径：
 *   · 工具层（`fs-write.tool.ts:116` / `tool-forge-shared.ts:29`）→ `tool_calls.error_kind = 'security'`
 *   · 执行器层（`executor.service.ts:592`）→ `tool_calls.error_kind = 'circuit_open'`
 * 熔断计数与观测面因此被越界拒绝污染（与 R82-C2 修的是同一个病，但属**另一调用面**）。
 *
 * 约束（沿用 R82-C2 的 typecheck 实证）：`ToolErrorKind` 是 LOCKED 的 10 值枚举（ADR-023），
 * **不得为区分而增第 11 个值**；区分走既有枚举内的语义 —— 越界 = 被安全策略拒绝 → `security`。
 *
 * 判据：
 *   ① 执行器级 scope 拒绝 → `errorKind === 'security'`（不再 circuit_open）；
 *   ② 真值：`executeBatch` 之后 `tool_calls.error_kind` 也必须是 `security`（账本口径一致）；
 *   ③ 拒绝语义不变：`WRITE_GATE_CLOSED` / `retryable: false` / summary 保留「写范围」理由；
 *   ④ 不新造契约：kind 必须在 LOCKED 枚举内，且枚举仍是 10 个；
 *   ⑤ 范围口径：两个层（工具层 vs 执行器层）同因同口径 —— 必须一致，不许一边 security 一边 circuit_open；
 *   ⑥ 不回归：未声明写范围时一律放行（向后兼容，不误拒）。
 *
 * 之所以单开文件：`executor.service.test.ts` 受行数棘轮钉死（上限 368 行，只许降不许升）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolExecutor, type ExecuteItemInput, type ExecutionOutcome } from '../src/services/tools/executor.service.js';
import type { ToolCallRow } from '../src/services/memory/tool-call.repository.js';
import type { ApprovalService } from '../src/services/agent/approval.service.js';
import type { SseWriter } from '../src/services/agent/sse-writer.js';
import type { ToolDefinition, ToolOutcome } from '../src/types/tool.js';
import { TOOL_ERROR_KIND } from '../src/types/error-kind.js';
import { gateRejectionOutcome, writeScopeFor } from '../src/services/agent/write-guard.js';
import { argsDigest } from '../src/utils/digest.js';

const ALL_KINDS = Object.values(TOOL_ERROR_KIND) as string[];
let sandboxRoot: string;

beforeEach(() => {
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-exec-scope-kind-'));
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

/** 跑一次执行器批次；返回 outcome、tool_calls 落账行、SSE 事件。 */
async function run(
  definition: ToolDefinition,
  args: Record<string, unknown>,
  allow?: string[],
): Promise<{ outcome: ExecutionOutcome | null; rows: ToolCallRow[]; events: Array<{ name: string; data: unknown }> }> {
  const events: Array<{ name: string; data: unknown }> = [];
  const rows: ToolCallRow[] = [];
  const executor = new ToolExecutor({
    toolCalls: {
      insert: (r: ToolCallRow) => { rows.push(r); return r; },
      listBySession: () => rows,
      markRunning: () => undefined,
      markFinished: (id: string, patch: Partial<ToolCallRow>) => {
        const r = rows.find((x) => x.id === id);
        if (!r) return;
        // 仓储的 patch 用驼峰键名（errorKind / errorMsg …），行本身是下划线列名 —— 桩必须映射，
        // 否则断言 `row.error_kind` 永远读到 null（会假红）。
        Object.assign(r, patch);
        if (patch.errorKind !== undefined) (r as unknown as Record<string, unknown>).error_kind = patch.errorKind;
        if (patch.errorMsg !== undefined) (r as unknown as Record<string, unknown>).error_msg = patch.errorMsg;
        if (patch.resultSummary !== undefined) (r as unknown as Record<string, unknown>).result_summary = patch.resultSummary;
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
  return { outcome: out.get('c1') ?? null, rows, events };
}

const SCOPE = ['server/src'];

describe('R84-C2 · 执行器级写范围准入拒绝的 kind 必须区分越界与熔断', () => {
  it('① 执行器级 scope 拒绝 → errorKind 是 security，不再是 circuit_open', async () => {
    const { outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/leak.md' }, SCOPE);
    expect(outcome?.status).toBe('failed');
    expect(outcome?.errorKind).toBe('security');
    expect(outcome?.errorKind).not.toBe('circuit_open');
  });

  it('② 真值：tool_calls.error_kind 也必须落成 security（账本口径一致）', async () => {
    const { rows, outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/leak.md' }, SCOPE);
    // 审计行是 markFinished 的 patch（键名为驼峰 errorKind），outcome.errorKind 与它必须同口径
    expect(outcome?.errorKind).toBe('security');
    expect(rows[0].error_kind).toBe('security');
    expect(rows[0].status).toBe('failed');
  });

  it('③ 拒绝语义不变：WRITE_GATE_CLOSED / retryable false / summary 保留写范围理由', async () => {
    const { events, outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/leak.md' }, SCOPE);
    const ev = events.find((e) => e.name === 'tool_result');
    expect(JSON.stringify(ev?.data)).toContain('WRITE_GATE_CLOSED');
    expect(JSON.stringify(ev?.data)).toContain('"retryable":false');
    expect(outcome?.summary).toContain('写范围');
  });

  it('④ LOCKED 枚举守卫：kind 在 TOOL_ERROR_KIND 内，且枚举仍是 10 个（ADR-023 不增第 11 值）', async () => {
    expect(ALL_KINDS.length).toBe(10);
    expect(ALL_KINDS).toContain('security');
    expect(ALL_KINDS).toContain('circuit_open');
    const { outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/leak.md' }, SCOPE);
    expect(ALL_KINDS).toContain(outcome?.errorKind as string);
  });

  it('⑤ 同因同口径：执行器层与工具层（gateRejectionOutcome）必须一致，不许一边 security 一边 circuit_open', async () => {
    const v = writeScopeFor('docs/leak.md', SCOPE);
    expect(v.allowed).toBe(false);
    const toolLayerKind = gateRejectionOutcome(v.reason, 'scope_violation').error.kind;
    const { outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/leak.md' }, SCOPE);
    expect(toolLayerKind).toBe('security');
    expect(outcome?.errorKind).toBe(toolLayerKind);
  });

  it('⑥ 不回归：未声明写范围 → 放行，不误拒（向后兼容）', async () => {
    const { outcome, rows } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'docs/ok.md' });
    expect(outcome?.status).toBe('success');
    expect(rows[0].error_kind).toBeNull();
  });

  it('⑦ 范围内路径照常放行（不得为改口径而收紧）', async () => {
    const { outcome } = await run(def('fs_write', async () => ({ ok: true, summary: '已写入' })), { path: 'server/src/a.ts' }, SCOPE);
    expect(outcome?.status).toBe('success');
  });
});
