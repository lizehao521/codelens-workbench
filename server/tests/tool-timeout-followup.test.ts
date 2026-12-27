/**
 * 工具超时收尾的 4 条遗留改进 — 判据（2026-12-20）。
 *
 * 上一轮把「工具调用永久 running」钉死了（withDeadline + 批次硬闸 + 陈旧行自愈），
 * 这一轮钉它留下的 4 条缝，每条都必须能在**行为**上转红，不是文案：
 *   ① 长任务工具看 `ctx.signal` 早退：code.search 的 walk/读盘循环在建线程后仍
 *      照扫不误 → 超时后第一遍继续扫盘、重试又开一遍，fs 长尾被放大（本次事故助燃剂）。
 *   ② 超时不再自动重试：一次 code.search 曾 2×15s=30s 才落终态。
 *   ③ 审批 park / 不可逆复核也套上界：两处都是无上限 await（批次硬闸兜得住 run，
 *      但兜不到「这一条调用」）。上界必须大于正常等待，否则把正常审批判成过期。
 *   ④ `ToolCallRepository.listPendingBySession` 全仓无调用者，已删除；sweeper 的 SQL
 *      是唯一 recovery 读取端（这里把「删掉之后仓库仍能构造」也顺带钉住）。
 *
 * 运行方式：`cd server && npx vitest run tests/tool-timeout-followup.test.ts`
 * 预期结果：全绿。反向校验：把 code.search 的 `if (ctx.signal.aborted) …break/return`
 *   去掉 → ①的「中途中止」转红；把 runAndRecord 里 `kind !== 'timeout'` 去掉 → ②转红；
 *   把两处 withDeadlineKeepingReject 去掉 → ③两条在窗口内不返回（用例超时转红）。
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'; import { applyCamelToSnake } from './fixtures/mark-finished-camel-snake.js';

import { codeSearchTool } from '../src/tools/builtin/code-search.tool.js';
import { ToolExecutor } from '../src/services/tools/executor.service.js';
import {
  APPROVAL_PARK_GRACE_MS,
  REVIEW_SYNC_DEADLINE_MS,
  approvalParkBoundMs,
  withDeadlineKeepingReject,
} from '../src/services/tools/tool-deadline.js';
import { APPROVAL_TTL_MS } from '../src/utils/hmac.js';
import { argsDigest } from '../src/utils/digest.js';

type Item = Parameters<typeof ToolExecutor.prototype.executeBatch>[0][number];

// ── ① code.search 看 ctx.signal 早退 ────────────────────────────────────────
describe('① code.search signal 早退', () => {
  const FILE_COUNT = 120;
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'codelens-sig-'));
    for (let i = 0; i < FILE_COUNT; i += 1) {
      writeFileSync(path.join(root, `f${i}.ts`), `// needle ${i}\nexport const v${i} = ${i};\n`, 'utf8');
    }
  });
  afterEach(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* 宿主删除守卫 */ } });

  const ctxOf = (signal: AbortSignal) => ({
    sessionId: 's', toolCallId: 't', callId: 'c', iteration: 1,
    sandboxRoot: root, allowedDirs: [], signal, reportProgress: () => undefined,
  });
  const run = async (signal: AbortSignal) =>
    (await codeSearchTool.handler({ pattern: 'needle', maxResults: 500 }, ctxOf(signal) as never)) as {
      ok: boolean; data: { aborted: boolean; filesScanned: number; hits: unknown[] };
    };

  it('未中止：整棵树扫完，aborted=false', async () => {
    const r = await run(new AbortController().signal);
    expect(r.ok).toBe(true);
    expect(r.data.filesScanned).toBe(FILE_COUNT);
    expect(r.data.aborted).toBe(false);
  });

  it('signal 一开始就是 aborted：一次都不扫，返回部分结果并标注 aborted', async () => {
    const c = new AbortController();
    c.abort();
    const t0 = Date.now();
    const r = await run(c.signal);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(r.ok).toBe(true);
    expect(r.data.aborted).toBe(true);
    expect(r.data.filesScanned).toBe(0);
    expect(r.data.hits).toEqual([]);
  });

  it('遍历中途 aborted：walk 与排队中的读盘都停，只回已扫到的部分', async () => {
    // 「读若干次后翻成 aborted」的 signal：把早退判据钉在行为上，不用 sleep 竞速。
    let reads = 0;
    const signal = { get aborted() { reads += 1; return reads > 6; } } as unknown as AbortSignal;
    const r = await run(signal);
    expect(r.ok).toBe(true);
    expect(r.data.aborted).toBe(true);
    expect(r.data.filesScanned).toBeLessThan(FILE_COUNT);
  });
});

// ── ②③ executor：超时不重试 / 审批 park 与复核的上界 ─────────────────────────
interface HarnessOpts {
  canRetry?: boolean;
  approvalDecision?: string;
  approvalHang?: boolean;
  approvalDeadline?: number;
  reviewHang?: boolean;
  calls?: { n: number };
}

function harness(opts: HarnessOpts = {}) {
  const finished: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const events: Array<{ name: string; data: any }> = [];
  const rows = new Map<string, any>();
  const calls = opts.calls ?? { n: 0 };
  const executor = new ToolExecutor({
    toolCalls: {
      listBySession: () => [...rows.values()],
      markRunning: (id: string) => { const r = rows.get(id); if (r) r.status = 'running'; },
      markFinished: (id: string, patch: Record<string, unknown>) => {
        finished.push({ id, patch });
        const r = rows.get(id);
        if (r) { Object.assign(r, patch); applyCamelToSnake(r, patch as unknown as Record<string, unknown>); }
      },
    } as never,
    toolResults: { insert: () => ({ id: 'tr_1' }) } as never,
    approvals: {
      hasSessionGrant: () => false,
      requestApproval: opts.approvalHang
        ? () => new Promise(() => {})
        : async () => opts.approvalDecision ?? 'allow_once',
    } as never,
    sse: { emit: (name: string, data: unknown) => events.push({ name, data }) } as never,
    sandboxRoot: tmpdir(), allowedDirs: [],
    canRetry: () => opts.canRetry ?? false,
    onRetryConsumed: () => undefined,
    approvalDeadline: opts.approvalDeadline,
    reviewIrreversible: opts.reviewHang ? () => new Promise(() => {}) : undefined,
  });

  const item = (
    id: string,
    handler: () => Promise<unknown>,
    timeoutMs: number,
    extra: { approvalMode?: 'none' | 'hard'; irreversible?: boolean } = {},
  ): Item => {
    const verdict: any = {
      risk: 'low',
      approvalMode: extra.approvalMode ?? 'none',
      effect: extra.irreversible
        ? { reversible: false, summary: '删除 sandbox 根', items: [], itemCount: 1, recoverable: false, recoveryNote: null }
        : undefined,
    };
    const row: any = {
      id, session_id: 'sess_1', message_id: 'msg_1', call_id: `call_${id}`,
      tool_name: 'code.search', tool_wire_name: 'code_search', display_name: '按内容查找代码',
      category: 'file', source: 'builtin', risk: 'low', approval_mode: 'none',
      channel: 'native', iteration: 1, args_json: '{}', args_digest: argsDigest({}),
      status: 'pending', error_kind: null, error_msg: null, result_ref: null,
      result_summary: null, truncated: 0, started_at: null, ended_at: null, duration_ms: 0,
      created_at: Date.now(),
    };
    rows.set(id, row);
    return {
      toolCall: row,
      definition: {
        name: 'code.search', wireName: 'code_search', displayName: '按内容查找代码', category: 'file',
        description: 'test', inputSchema: { type: 'object' },
        handler: async () => { calls.n += 1; return handler(); },
        timeoutMs, risk: 'low', approvalMode: 'none', enabled: () => true, source: 'builtin',
        idempotent: true, maxResultChars: 8000,
      } as never,
      args: {}, digest: argsDigest({}), verdict, channel: 'native', iteration: 1,
    };
  };
  return { executor, item, finished, events, calls };
}

describe('② 超时不再自动重试', () => {
  it('重试预算可用 + 幂等工具：超时也只跑一遍，落终态为 timeout', async () => {
    const calls = { n: 0 };
    const h = harness({ canRetry: true, calls });
    const t0 = Date.now();
    const outcomes = await h.executor.executeBatch([h.item('tc_to', () => new Promise(() => {}), 150)]);

    expect(outcomes.get('call_tc_to')?.status).toBe('timeout');
    expect(calls.n).toBe(1); // 15s 的工具不该被放大成 2×15s
    expect(h.events.some((e) => e.name === 'tool_progress' && e.data.stage === 'retrying')).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2_000);
  }, 20_000);

  it('对照：立即可判的失败（upstream）仍会自动重试一次', async () => {
    const calls = { n: 0 };
    const h = harness({ canRetry: true, calls });
    const outcomes = await h.executor.executeBatch([
      h.item('tc_up', async () => {
        if (calls.n === 1) {
          return { ok: false, summary: '上游 500', error: { code: 'TOOL_UPSTREAM', kind: 'upstream', message: 'HTTP 500', retryable: true } };
        }
        return { ok: true, summary: '重试成功', data: {} };
      }, 5_000),
    ]);

    expect(calls.n).toBe(2);
    expect(outcomes.get('call_tc_up')?.status).toBe('success');
  }, 20_000);
});

describe('③ 审批 park 与不可逆复核套上界', () => {
  it('审批 park 永挂 → 在 park 上界内按 expired 收口，调用未执行（skipped）', async () => {
    vi.useFakeTimers();
    try {
      const calls = { n: 0 };
      const h = harness({ approvalHang: true, approvalDeadline: Date.now(), calls });
      const pending = h.executor.executeBatch([
        h.item('tc_park', async () => ({ ok: true, summary: '不该执行', data: {} }), 5_000, { approvalMode: 'hard' }),
      ]);
      await vi.advanceTimersByTimeAsync(APPROVAL_PARK_GRACE_MS + 100);
      const outcomes = await pending;

      expect(outcomes.get('call_tc_park')?.status).toBe('skipped');
      expect(outcomes.get('call_tc_park')?.errorKind).toBe('approval_expired');
      expect(h.finished.at(-1)?.patch.status).toBe('skipped');
      expect(calls.n).toBe(0); // 审批没结论 → handler 一次都没跑
    } finally {
      vi.useRealTimers();
    }
  }, 20_000);

  it('正常审批等待（结论及时返回）不受上界影响', async () => {
    const calls = { n: 0 };
    const h = harness({ approvalDecision: 'allow_once', approvalDeadline: Date.now() + 180_000, calls });
    const outcomes = await h.executor.executeBatch([
      h.item('tc_allow', async () => ({ ok: true, summary: '放行后执行', data: {} }), 5_000, { approvalMode: 'hard' }),
    ]);
    expect(outcomes.get('call_tc_allow')?.status).toBe('success');
    expect(calls.n).toBe(1);
  }, 20_000);

  it('不可逆复核永挂 → 在复核上界内按「未复核」继续，handler 仍然执行', async () => {
    vi.useFakeTimers();
    try {
      const calls = { n: 0 };
      const h = harness({ reviewHang: true, calls });
      const pending = h.executor.executeBatch([
        h.item('tc_rev', async () => ({ ok: true, summary: '复核对不上也要往前走', data: {} }), 5_000, { irreversible: true }),
      ]);
      await vi.advanceTimersByTimeAsync(REVIEW_SYNC_DEADLINE_MS + 100);
      const outcomes = await pending;

      expect(calls.n).toBe(1);
      expect(outcomes.get('call_tc_rev')?.status).toBe('success');
      expect(h.finished.at(-1)?.patch.status).toBe('success');
    } finally {
      vi.useRealTimers();
    }
  }, 20_000);

  it('上界算术：有 approvalDeadline 用剩余时间，没有则退化为审批 TTL', () => {
    const now = 1_000_000;
    expect(approvalParkBoundMs(now + 180_000, now)).toBe(180_000 + APPROVAL_PARK_GRACE_MS);
    expect(approvalParkBoundMs(now - 5_000, now)).toBe(APPROVAL_PARK_GRACE_MS); // 已过 deadline：只剩宽容窗
    expect(approvalParkBoundMs(undefined, now)).toBe(APPROVAL_TTL_MS + APPROVAL_PARK_GRACE_MS);
  });

  it('withDeadlineKeepingReject 只兜挂住，不吞 reject（与裸 await 行为一致）', async () => {
    const boom = new Error('审批写入失败');
    await expect(withDeadlineKeepingReject(Promise.reject(boom), 50, () => 'fallback')).rejects.toBe(boom);
    await expect(withDeadlineKeepingReject(new Promise(() => {}), 30, () => 'timeout-fallback')).resolves.toBe('timeout-fallback');
    await expect(withDeadlineKeepingReject(new Promise<string>(() => {}), 30, () => 'x')).resolves.toBe('x');
  });
});

// ── ④ 死代码 ────────────────────────────────────────────────────────────────
describe('④ listPendingBySession 已删除（sweeper 的 SQL 是唯一 recovery 读取端）', () => {
  it('ToolCallRepository 不再暴露死方法；sweeper 仍能独立结案', async () => {
    const { ToolCallRepository } = await import('../src/services/memory/tool-call.repository.js');
    expect((ToolCallRepository.prototype as unknown as Record<string, unknown>).listPendingBySession).toBeUndefined();
    const { sweepStaleRuns } = await import('../src/services/agent/stale-run-sweeper.js');
    expect(typeof sweepStaleRuns).toBe('function');
  });
});
