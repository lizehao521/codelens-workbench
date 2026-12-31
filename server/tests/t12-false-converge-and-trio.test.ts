/**
 * T-12 回归判据（下）：假收敛拦截 + 全失败终态失败三件套覆盖 + 压缩失败续跑口径。
 */
import { describe, expect, it, vi } from 'vitest';
import { buildRunReport } from '../src/services/agent/run-state-report.js';
import { buildFailureTrio } from '../src/services/agent/failure-trio.js';
import { checkConvergence } from '../src/services/agent/agent-tool-round.js';
import { ConvergenceDetector } from '../src/services/agent/convergence-detector.js';
import { WRITE_GATE_FINISH_REASONS } from '../src/services/agent/write-guard.js';
import { ContextManager } from '../src/services/agent/context-manager.service.js';
import { SUMMARY_SECTIONS } from '../src/services/agent/fidelity-checker.js';
import type { MessageRow } from '../src/services/memory/message.repository.js';
import type { RunBudgetRecord, RunStateData, RunToolRecord } from '../src/types/run-state.js';

function baseState(over: Partial<RunStateData> = {}): RunStateData {
  return {
    runId: 'r1', sessionId: 's1', status: 'ok', provider: 'p', model: 'm', channel: 'native',
    startedAt: 1000, endedAt: 2000, finishReason: 'stop', stages: [], tools: [], approvals: [],
    fileChanges: [], errors: [], budget: null, cutoff: null,
    cost: { promptTokens: 10, completionTokens: 5, reviewPromptTokens: 0, reviewCompletionTokens: 0,
      refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
      reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
      reasonerDegraded: false, executePromptTokens: 10, executeCompletionTokens: 5, durationMs: 1000 } as unknown as RunStateData['cost'],
    ...over,
  } as RunStateData;
}
function budgetRec(): RunBudgetRecord {
  return { kind: 'tokens', limit: 1000, used: 1000, atStep: 4, triggeredAt: 1500 };
}
function failedTool(it: number): RunToolRecord {
  return { callId: `c${it}`, name: 'fs_write', iteration: it, status: 'failed', startedAt: 1, durationMs: 1,
    risk: 'low', approvalMode: 'none', effectReversible: null, resultSummary: null, errorCode: null };
}

describe('T-12 · 失败4 假收敛拦截（checkConvergence 层，不改 ConvergenceDetector 契约）', () => {
  it('连续多轮相同结果且全程 0 文件改动 → 拦截 converged，改判 stalled + RUN_FALSE_CONVERGED', () => {
    const st = { tools: [failedTool(1)].map((t) => ({ ...t, status: 'success' as const })), fileChanges: [] };
    const detector = new ConvergenceDetector(2);
    const run = () => checkConvergence({
      runState: { get: () => st as unknown as RunStateData }, runId: 'r', convergence: detector,
      toolOffset: 0, fileOffset: 0, rounds: 2,
    });
    expect(run().kind).toBeNull();
    run(); const third = run();
    expect(third.kind).toBe('stalled');
    const report = buildRunReport(baseState({ finishReason: 'stalled', status: 'ok' }), { everyRun: false, detail: third.message });
    expect(report.failure?.code).toBe('RUN_FALSE_CONVERGED');
    expect(report.outcome).toBe('stalled');
    expect(report.hasMaterialChange).toBe(true);
  });

  it('结构化 cause：stallCause=no_progress 走 RUN_FALSE_CONVERGED，tool_failures 不受文案影响', () => {
    const noProgress = buildRunReport(
      baseState({ finishReason: 'stalled', status: 'ok', stallCause: 'no_progress' }),
      { everyRun: false, detail: '任意不含该关键字样的文案' },
    );
    expect(noProgress.failure?.code).toBe('RUN_FALSE_CONVERGED');
    const toolFailures = buildRunReport(
      baseState({ finishReason: 'stalled', status: 'ok', stallCause: 'tool_failures' }),
      { everyRun: false, detail: '文案里即使出现假收敛字样也不该误判' },
    );
    expect(toolFailures.failure?.code).toBe('RUN_STALLED');
  });

  it('反向：有真实文件改动的无变化轮仍判真收敛 converged，且不出 failure 三件套', () => {
    const st = {
      tools: [{ ...failedTool(1), status: 'success' as const }],
      fileChanges: [{ path: 'a.ts', step: 1, checkpointId: null, beforeSha256: null, afterSha256: null, added: 1, removed: 0 }],
    };
    const detector = new ConvergenceDetector(2);
    const run = (offset: number) => checkConvergence({
      runState: { get: () => st as unknown as RunStateData }, runId: 'r', convergence: detector,
      toolOffset: 0, fileOffset: offset, rounds: 2,
    });
    run(0); run(1); const last = run(1);
    expect(last.kind).toBe('converged');
    const report = buildRunReport(baseState({
      finishReason: 'converged', fileChanges: st.fileChanges as RunStateData['fileChanges'],
    }), { everyRun: false });
    expect(report.outcome).toBe('converged');
    expect(report.failure).toBeUndefined();
  });

  it('ConvergenceDetector.record 返回形状严格为 {streak, converged}（不破坏既有契约）', () => {
    const d = new ConvergenceDetector(2);
    const v = d.record({ filesDelta: 0, resultDigest: 'x', allFailed: false, hasNoSignal: false });
    expect(Object.keys(v).sort()).toEqual(['converged', 'streak']);
  });
});

describe('T-12 · 失败三件套（buildFailureTrio + buildRunReport 全终态覆盖）', () => {
  it('全部 8 类非完成终态：failure 非空、含原因/下一步/恢复指令，且报告强制出卡', () => {
    const cases: Array<{ finishReason: string; status: RunStateData['status']; expectCode: string; expectOutcome: string }> = [
      { finishReason: 'stalled', status: 'ok', expectCode: 'RUN_STALLED', expectOutcome: 'stalled' },
      { finishReason: 'context_full', status: 'error', expectCode: 'RUN_CONTEXT_FULL', expectOutcome: 'error' },
      { finishReason: 'stream_interrupted', status: 'error', expectCode: 'RUN_STREAM_INTERRUPTED', expectOutcome: 'error' },
      { finishReason: 'circuit_open', status: 'error', expectCode: 'RUN_CIRCUIT_OPEN', expectOutcome: 'error' },
      { finishReason: 'budget_exhausted', status: 'ok', expectCode: 'RUN_BUDGET_EXHAUSTED', expectOutcome: 'budget_exhausted' },
      { finishReason: 'max_iterations', status: 'ok', expectCode: 'RUN_MAX_ITERATIONS', expectOutcome: 'max_iterations' },
      { finishReason: 'aborted', status: 'aborted', expectCode: 'RUN_ABORTED', expectOutcome: 'aborted' },
      { finishReason: null, status: 'error', expectCode: 'RUN_ERROR', expectOutcome: 'error' },
    ];
    for (const c of cases) {
      const st = baseState({ finishReason: c.finishReason, status: c.status });
      if (c.finishReason === 'budget_exhausted') st.budget = budgetRec();
      const r = buildRunReport(st, { everyRun: false });
      expect(r.outcome, c.finishReason).toBe(c.expectOutcome);
      expect(r.failure?.code, c.finishReason).toBe(c.expectCode);
      expect(r.failure?.reason.length).toBeGreaterThan(5);
      expect(r.failure?.nextStep.length).toBeGreaterThan(5);
      expect(r.failure?.recovery.kind).toBe('resume_text');
      expect(r.failure?.recovery.prompt.length).toBeGreaterThan(5);
      expect(r.hasMaterialChange, c.finishReason).toBe(true);
    }
  });

  it('写闸黑名单包含 stalled 与全部异常收尾原因，反向 stop / converged 不触发写闸', () => {
    for (const fr of ['context_full', 'circuit_open', 'budget_exhausted', 'max_iterations', 'aborted', 'stream_interrupted', 'stalled']) {
      expect(WRITE_GATE_FINISH_REASONS.has(fr)).toBe(true);
    }
    expect(WRITE_GATE_FINISH_REASONS.has('stop')).toBe(false);
    expect(WRITE_GATE_FINISH_REASONS.has('converged')).toBe(false);
  });

  it('优先级反向：max_iterations / aborted 并存 budget 记录时不错标为 RUN_BUDGET_EXHAUSTED', () => {
    const base = { status: 'ok' as const, budget: budgetRec(), fileChangeCount: 0, tools: [] };
    expect(buildFailureTrio({ ...base, finishReason: 'max_iterations', outcome: 'max_iterations' })?.code).toBe('RUN_MAX_ITERATIONS');
    expect(buildFailureTrio({ ...base, finishReason: 'aborted', outcome: 'aborted' })?.code).toBe('RUN_ABORTED');
  });

  it('干净 stop 完成态：failure 为 undefined、hasMaterialChange=false（报告逐字节兼容）', () => {
    const r = buildRunReport(baseState(), { everyRun: false });
    expect(r.outcome).toBe('completed');
    expect(r.failure).toBeUndefined();
    expect('failure' in r).toBe(false);
    expect(r.hasMaterialChange).toBe(false);
    expect(r.triggers).toEqual([]);
  });

  it('受保护兼容红线：converged 终态仍保留 outcome/statusCode/triggers 三键原语义', () => {
    const r = buildRunReport(baseState({ finishReason: 'converged' }), { everyRun: false });
    expect(r.outcome).toBe('converged');
    expect(r.statusCode).toBe('RUN_CONVERGED');
    expect(r.triggers).toContain('收敛判定');
  });
});

describe('T-12 · 失败1 压缩失败（保留 BUGFIX2 会话与产物契约，修正 context_full 误导口径）', () => {
  function makeRows(n: number): MessageRow[] {
    return Array.from({ length: n }, (_, i) => ({
      id: `m${i}`, session_id: 's', seq: i + 1, role: i % 2 === 0 ? 'user' : 'assistant',
      content: `第${i}条甲乙丙丁戊己庚辛`, segments_json: null, reasoning_content: null,
      tool_calls_json: null, tool_call_id: null, finish_reason: null, usage_json: null,
      tokens: 0, is_summary: 0, created_at: 1,
    }));
  }
  function mgr(summarize: (...args: string[]) => Promise<string>) {
    return new ContextManager({
      messages: { listBySession: () => makeRows(30), insertAt: vi.fn() } as never,
      resolveContextWindow: () => 100,
      sse: { emit: () => undefined } as never,
      summarize,
    });
  }

  it('缺段自检失败带缺失反馈重试一次成功（summarize 恰好 2 次）', async () => {
    const full = SUMMARY_SECTIONS.map((s) => `${s}：内容完整`).join('\n');
    const summarize = vi.fn().mockResolvedValueOnce('只有任务目标一段').mockResolvedValueOnce(full);
    const view = await mgr(summarize).buildView('s', 'p', 'm', '系统提示');
    expect(view.compacted).toBe(true);
    expect(summarize).toHaveBeenCalledTimes(2);
    expect(String(summarize.mock.calls[1]![1])).toContain('缺失');
  });

  it('双失败后 overBudget 触发 context_full：reason/prompt 明确会话与产物保留、不劝新建会话、可一键续跑', async () => {
    const summarize = vi.fn().mockResolvedValue('永远只有一段不合格摘要');
    const view = await mgr(summarize).buildView('s', 'p', 'm', '系统提示');
    expect(view.compacted).toBe(false);
    expect(summarize).toHaveBeenCalledTimes(2);
    // 生产 agent-loop 在 view.overBudget 时把 view.resumeHint 作为 detail 传给 finish
    const detail = view.resumeHint;
    const report = buildRunReport(baseState({ finishReason: 'context_full', status: 'error' }), { everyRun: false, detail: detail ?? null });
    const text = `${report.reason} ${report.failure?.reason} ${report.failure?.recovery.prompt}`;
    expect(text).not.toContain('任务已安全回退');
    expect(text).not.toContain('建议：新建会话');
    expect(report.failure?.code).toBe('RUN_CONTEXT_FULL');
    expect(report.failure?.recovery.prompt).toContain('产物');
    expect(report.failure?.recovery.prompt).toContain('不要重建会话');
    expect(report.hasMaterialChange).toBe(true);
  });
});
