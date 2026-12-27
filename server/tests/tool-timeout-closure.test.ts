/**
 * 工具结算硬闸——「永不 settle 的 handler / 永不返回的落盘」都必须被收口。
 *
 * 背景（2026-12-19 生产实证，run 5216b7eb / tool_call 3d224397）：
 * 第 6 个工具调用（code.search, timeoutMs=15000）在 DB 里永久停在 'running'，
 * 进程里没有任何 Timeout、CPU 空闲、health 照常 200 —— 说明 race 已经 settle
 * （timeout 腿的 timer 是 ref 态，若还在等就会出现在 getActiveResourcesInfo 里），
 * 但结局没写到库里：race 之后、markFinished 之前还有一次无上限的 await（结果落盘），
 * 挂住就把整条 tool_call 生命周期钉死在 running，executeBatch 的 Promise.all 永不返回，
 * 而主循环的停止条件只有 abort → run 永久 running、会话槽位不归还。
 *
 * 目的：钉住三件不变式
 *   (a) handler 永不 resolve → 在 timeoutMs 窗口内收口为 timeout（超时不再吃重试预算，只跑一遍）；
 *   (b) 结果落盘永挂 → 仍能收口，artifact 退化为 null，**不会**永久 running；
 *   (c) 执行器整批永不返回 → 批次硬闸补结局 + 收口 tool_call 行；
 *   外加：陈旧 running 行由自愈清理结案，且不误杀新鲜行。
 *
 * 运行方式：`cd server && npx vitest run tests/tool-timeout-closure.test.ts`
 * 预期结果：全绿。把 executor 里落盘的 `withDeadline(...)` 换回裸 `await`，
 *   (b) 必然挂死转红（用例超时）；把 runAndRecord 里的硬闸去掉、(a) 仍需靠 race 兜住
 *   —— 这正是「两层都不许少」的原因。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
 import { applyCamelToSnake } from './fixtures/mark-finished-camel-snake.js';

const fsState = vi.hoisted(() => ({ hangWrite: false }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: ((...args: Parameters<typeof actual.writeFile>) => {
      if (fsState.hangWrite) return new Promise<void>(() => {});
      return actual.writeFile(...args);
    }) as typeof actual.writeFile,
  };
});

const { ToolExecutor } = await import('../src/services/tools/executor.service.js');
const { executeBatchGuarded } = await import('../src/services/agent/tool-batch-deadline.js');
const { sweepStaleRuns } = await import('../src/services/agent/stale-run-sweeper.js');
const { createDb } = await import('../src/repositories/db.js');
const { SCHEMA_SQL } = await import('../src/repositories/schema.js');
const { argsDigest } = await import('../src/utils/digest.js');

type Item = Parameters<typeof ToolExecutor.prototype.executeBatch>[0][number];

let sandboxRoot: string;
beforeEach(() => { sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-deadline-')); });
afterEach(() => {
  fsState.hangWrite = false;
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* 宿主删除守卫 */ }
});

function toolCallRow(id: string) {
  return {
    id, session_id: 'sess_1', message_id: 'msg_1', call_id: `call_${id}`,
    tool_name: 'code.search', tool_wire_name: 'code_search', display_name: '按内容查找代码',
    category: 'file', source: 'builtin', risk: 'low', approval_mode: 'none',
    channel: 'native', iteration: 1, args_json: '{}', args_digest: argsDigest({}),
    status: 'pending', error_kind: null, error_msg: null, result_ref: null,
    result_summary: null, truncated: 0, started_at: null, ended_at: null,
    duration_ms: null, created_at: Date.now(),
  };
}

function definition(handler: () => Promise<unknown>, timeoutMs: number) {
  return {
    name: 'code.search', wireName: 'code_search', displayName: '按内容查找代码', category: 'file',
    description: 'test', inputSchema: { type: 'object' }, handler, timeoutMs,
    risk: 'low', approvalMode: 'none', enabled: () => true, source: 'builtin',
    idempotent: true, maxResultChars: 8000,
  };
}

function harness(opts: { canRetry?: boolean } = {}) {
  const finished: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const rows = new Map<string, ReturnType<typeof toolCallRow>>();
  const events: Array<{ name: string; data: any }> = [];
  const toolCalls = {
      listBySession: () => [...rows.values()],
      markRunning: (id: string) => { const r = rows.get(id); if (r) r.status = 'running'; },
      markFinished: (id: string, patch: Record<string, unknown>) => {
        finished.push({ id, patch });
        const r = rows.get(id);
        if (r) { Object.assign(r, patch); applyCamelToSnake(r, patch); }
      },
  };
  const executor = new ToolExecutor({
    toolCalls: {
    ...toolCalls,
    } as never,
    toolResults: { insert: () => ({ id: 'tr_1' }) } as never,
    approvals: { hasSessionGrant: () => false, requestApproval: async () => 'allow_once' } as never,
    sse: { emit: (name: string, data: unknown) => events.push({ name, data }) } as never,
    sandboxRoot, allowedDirs: [],
    canRetry: () => opts.canRetry ?? false,
    onRetryConsumed: () => undefined,
  });
  const item = (id: string, handler: () => Promise<unknown>, timeoutMs: number): Item => {
    const row = toolCallRow(id);
    rows.set(id, row);
    return {
      toolCall: row as never, definition: definition(handler, timeoutMs) as never,
      args: {}, digest: argsDigest({}), verdict: { risk: 'low', approvalMode: 'none' } as never,
      channel: 'native', iteration: 1,
    };
  };
  return { executor, finished, events, rows, item, toolCalls };
}

describe('工具结算硬闸 (a): handler 永不 resolve', () => {
  it('重试关闭：在 timeoutMs 窗口内收口为 timeout', async () => {
    const h = harness({ canRetry: false });
    const t0 = Date.now();
    const outcomes = await h.executor.executeBatch([h.item('tc_a', () => new Promise(() => {}), 150)]);

    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(outcomes.get('call_tc_a')?.status).toBe('timeout');
    expect(h.finished.at(-1)?.patch.status).toBe('timeout');
  }, 20_000);

  it('重试打开：超时不再自动重试（只跑一遍），仍收口为 timeout（不会永久 running）', async () => {
    const h = harness({ canRetry: true });
    let runs = 0;
    const t0 = Date.now();
    const outcomes = await h.executor.executeBatch([
      h.item('tc_b', () => { runs += 1; return new Promise(() => {}); }, 150),
    ]);

    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(outcomes.get('call_tc_b')?.status).toBe('timeout');
    expect(h.finished.some((f) => f.patch.status === 'timeout')).toBe(true);
    // 行一定被写成终态（不是留在 running）
    expect(h.rows.get('tc_b')?.status).toBe('timeout');
    // 2026-12-20：已超时不再自动重试 —— 一次调用只烧一个 timeoutMs 窗口（15s 不许放大成 2×15s）
    expect(runs).toBe(1);
    expect(h.events.some((e) => e.name === 'tool_progress' && e.data.stage === 'retrying')).toBe(false);
  }, 20_000);
});

describe('工具结算硬闸 (b): 结果落盘永挂（生产实证形状）', () => {
  it('writeFile 不返回时仍收口，artifact 退化为 null —— tool_call 不会永久 running', async () => {
    fsState.hangWrite = true;
    const h = harness({ canRetry: false });
    const big = { blob: 'x'.repeat(6000) }; // > INLINE_PREVIEW_CHARS → 必然走落盘
    const t0 = Date.now();
    const outcomes = await h.executor.executeBatch([
      h.item('tc_c', async () => ({ ok: true, summary: '命中很多', data: big }), 5_000),
    ]);

    // 落盘上限 5s + 结算余量；关键是它**会**回来
    expect(Date.now() - t0).toBeLessThan(12_000);
    expect(outcomes.get('call_tc_c')?.status).toBe('success');
    const fin = h.finished.at(-1);
    expect(fin?.patch.status).toBe('success');
    expect(fin?.patch.resultSummary).toBe('命中很多');
    expect(h.rows.get('tc_c')?.status).toBe('success');
  }, 30_000);
});

describe('工具结算硬闸 (c): 批次永不返回', () => {
  it('批次硬闸补 timeout 结局并收口 tool_call 行', async () => {
    const h = harness({ canRetry: false });
    const item = h.item('tc_d', () => new Promise(() => {}), 60_000);
    const stuck = { executeBatch: () => new Promise<never>(() => {}) } as never;
    const events: Array<{ name: string; data: any }> = [];
    const t0 = Date.now();
    const outcomes = await executeBatchGuarded(
      stuck,
      [item],
      new AbortController().signal,
      h.toolCalls as never,
      { emit: (name: string, data: unknown) => events.push({ name, data }) } as never,
      180_000,
      200,
    );

    expect(Date.now() - t0).toBeLessThan(3_000);
    expect(outcomes.get('call_tc_d')?.status).toBe('timeout');
    expect(h.finished.at(-1)?.patch.status).toBe('timeout');
    expect(events.some((e) => e.name === 'tool_result' && e.data.status === 'timeout')).toBe(true);
  }, 20_000);
});

describe('陈旧 running 自愈（sweepStaleRuns）', () => {
  it('陈旧行结案为 timeout/aborted，新鲜行不动', () => {
    const db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    const now = Date.now();
    db.run(
      `INSERT INTO sessions (id, title, provider, model, created_at, updated_at) VALUES ('s1','t','p','m',?,?)`,
      [now, now],
    );
    const mkRun = (id: string, status: string, startedAt: number) => db.run(
      `INSERT INTO agent_runs (run_id, session_id, status, started_at, state_json) VALUES (?,?,?,?,?)`,
      [id, 's1', status, startedAt, JSON.stringify({ runId: id, status })],
    );
    const mkCall = (id: string, status: string, startedAt: number) => db.run(
      `INSERT INTO tool_calls (id, session_id, call_id, tool_name, tool_wire_name, display_name,
         category, source, risk, approval_mode, channel, status, created_at, started_at)
       VALUES (?, 's1', ?, 'code.search', 'code_search', 'd', 'file', 'builtin', 'low', 'none', 'native', ?, ?, ?)`,
      [id, `call_${id}`, status, startedAt, startedAt],
    );
    mkRun('stale_run', 'running', now - 20 * 60_000);
    mkRun('fresh_run', 'running', now - 60_000);
    mkCall('stale_call', 'running', now - 10 * 60_000);
    mkCall('fresh_call', 'running', now - 30_000);
    mkCall('done_call', 'success', now - 60 * 60_000);

    const swept = sweepStaleRuns(db);
    expect(swept.runs).toBe(1);
    expect(swept.toolCalls).toBe(1);

    const status = (t: string, id: string, col: string) =>
      db.get<Record<string, unknown>>(`SELECT ${col} AS v FROM ${t} WHERE ${t === 'agent_runs' ? 'run_id' : 'id'} = ?`, [id])?.v;
    expect(status('agent_runs', 'stale_run', 'status')).toBe('aborted');
    expect(status('agent_runs', 'stale_run', 'ended_at')).toBeTruthy();
    expect(status('agent_runs', 'fresh_run', 'status')).toBe('running');
    expect(status('tool_calls', 'stale_call', 'status')).toBe('timeout');
    expect(status('tool_calls', 'stale_call', 'error_kind')).toBe('timeout');
    expect(status('tool_calls', 'fresh_call', 'status')).toBe('running');
    expect(status('tool_calls', 'done_call', 'status')).toBe('success');

    // 幂等：再扫一次没有任何改动
    expect(sweepStaleRuns(db)).toEqual({ runs: 0, toolCalls: 0 });
  });
});
