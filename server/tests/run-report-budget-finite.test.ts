/**
 * 轮 53 · R53-C2 判据：RunState.budget 记录的投影数值口径（有限非负 + kind 白名单）。
 *
 * 口径与 R50-C1/C2 的 `sanitizeCost` 同源（复用 `finiteTokenCount`）：`state.budget`
 * 与 `state.cost` 是同一类「legacy / 篡改 state_json 会带进脏数字」的记录，R50/R52
 * 只收口了成本账，预算记录（limit / used / atStep / triggeredAt）仍直读：
 *  - legacy `used: null`（旧版把 NaN 落 JSON → null）→ `budgetReason` 打出「null/40000」；
 *  - 负值 / ±Infinity 不被拦；
 *  - 未知 kind → `BUDGET_LABEL[kind]` undefined → 「undefined在第 null 步触发」。
 */
import { describe, expect, it } from 'vitest';
import { buildRunReport } from '../src/services/agent/run-state-report.js';
import { sanitizeBudgetRecord } from '../src/services/agent/run-budget-caliber.js';
import type { RunBudgetRecord, RunCostRecord, RunStateData } from '../src/types/run-state.js';

function cost(over: Partial<RunCostRecord> = {}): RunCostRecord {
  return {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
    ...over,
  };
}

function state(over: Partial<RunStateData> = {}): RunStateData {
  return {
    runId: 'run_r53', sessionId: 'se_r53', provider: 'p', model: 'm', channel: null,
    startedAt: 0, endedAt: 1000, status: 'ok', finishReason: 'stop',
    stages: [], tools: [], approvals: [], fileChanges: [], errors: [],
    cost: cost(), budget: null, budgetAdjustments: [], cutoff: null,
    ...over,
  };
}

/** 构造一张「脏」预算记录（模拟 legacy / 篡改 state_json 的 JSON 反序列化结果）。 */
function dirtyBudget(over: Record<string, unknown> = {}): RunBudgetRecord {
  return { kind: 'tokens', limit: 40000, used: null, atStep: null, triggeredAt: null, ...over } as unknown as RunBudgetRecord;
}

describe('R53-C2 · 预算记录数值口径（有限非负）', () => {
  it('legacy null（NaN 落 JSON）：used/atStep/triggeredAt → 0，原因不打 null', () => {
    const report = buildRunReport(state({ budget: dirtyBudget() }), { everyRun: false });
    expect(report.budget).toMatchObject({ kind: 'tokens', limit: 40000, used: 0, atStep: 0, triggeredAt: 0 });
    expect(report.outcome).toBe('budget_exhausted');
    expect(report.statusCode).toBe('RUN_BUDGET_TOKENS');
    expect(report.reason).toContain('0/40000');
    expect(report.reason).not.toContain('null');
    expect(report.reason).not.toContain('NaN');
  });

  it('负值 / ±Infinity 一律按 0（不得把「-5/40000」或 Infinity 写进汇报卡）', () => {
    const report = buildRunReport(
      state({ budget: dirtyBudget({ limit: Number.POSITIVE_INFINITY, used: -5, atStep: Number.NaN, triggeredAt: Number.NEGATIVE_INFINITY }) }),
      { everyRun: false },
    );
    expect(report.budget).toMatchObject({ limit: 0, used: 0, atStep: 0, triggeredAt: 0 });
    expect(report.reason).toContain('0/0');
    expect(report.reason).not.toContain('-5');
    expect(JSON.parse(JSON.stringify(report)).budget.used).toBe(0);
  });

  it('未知 kind：不冒充预算触顶（回落 finishReason 判定，report.budget = null）', () => {
    const report = buildRunReport(
      state({ budget: dirtyBudget({ kind: 'unknown_kind' }) }),
      { everyRun: false },
    );
    expect(report.budget).toBeNull();
    expect(report.outcome).toBe('completed');
    expect(report.statusCode).toBe('RUN_COMPLETED');
    expect(report.reason).toBeNull();
  });

  it('正常值零漂移：{iterations,12,12,12} 逐字不变（原因文案 / statusCode / budget 对象）', () => {
    const budget: RunBudgetRecord = { kind: 'iterations', limit: 12, used: 12, atStep: 12, triggeredAt: 1700 };
    const report = buildRunReport(state({ budget }), { everyRun: false });
    expect(report.budget).toEqual(budget);
    expect(report.outcome).toBe('budget_exhausted');
    expect(report.statusCode).toBe('RUN_BUDGET_ITERATIONS');
    expect(report.reason).toContain('迭代轮数预算在第 12 步触发（12/12 次）');
  });

  it('sanitizeBudgetRecord 直测：null / undefined / 非对象 → null；有限值原样', () => {
    expect(sanitizeBudgetRecord(null)).toBeNull();
    expect(sanitizeBudgetRecord(undefined)).toBeNull();
    expect(sanitizeBudgetRecord({ kind: 'wall_clock', limit: 1800000, used: 1800000, atStep: 7, triggeredAt: 99 }))
      .toEqual({ kind: 'wall_clock', limit: 1800000, used: 1800000, atStep: 7, triggeredAt: 99 });
  });
});
