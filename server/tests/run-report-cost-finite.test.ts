/**
 * 轮 50 · R50-C1 / R50-C3 判据：RunState 成本账的「投影侧」token 数值口径 + 成本超阈值触发。
 *
 * 口径 = **有限非负**（与 R45–R49 同源，复用 `providers/usage-number.ts::finiteTokenCount`）：
 *  - 投影侧（buildRunReport）：账本里的脏数字（NaN / ±Infinity / 负数）不得把汇报卡
 *    打成「token NaN」「耗时 NaN s」，也不得让 JSON.stringify 把 Infinity 变成 null；
 *  - 成本超阈值触发（R50-C3 接线）：`costTokenThreshold` 此前是**死配置**
 *    （构造时 `?? 8000` 存进私有字段后从未读取）—— `RunReport.triggers` 与
 *    `agent-finish.ts` 注释都声明了「成本超阈值」这一条，实现缺席。
 */
import { describe, expect, it } from 'vitest';
import { buildRunReport } from '../src/services/agent/run-state-report.js';
import type { RunCostRecord, RunStateData } from '../src/types/run-state.js';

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
    runId: 'run_r50', sessionId: 'se_r50', provider: 'p', model: 'm', channel: null,
    startedAt: 0, endedAt: 2500, status: 'ok', finishReason: 'stop',
    stages: [], tools: [], approvals: [], fileChanges: [], errors: [],
    cost: cost(), budget: null, budgetAdjustments: [], cutoff: null,
    ...over,
  };
}

describe('R50-C1 · 汇报卡成本投影（有限非负）', () => {
  it('NaN / Infinity / 负值不得进汇报卡：summary 不出现 NaN，负值不冲减合计', () => {
    const report = buildRunReport(state({
      cost: cost({
        promptTokens: Number.NaN, completionTokens: 10,
        reviewPromptTokens: Number.POSITIVE_INFINITY, reviewCompletionTokens: -5,
        durationMs: Number.NaN,
      }),
    }), { everyRun: false });
    expect(report.promptTokens).toBe(0);
    expect(report.completionTokens).toBe(10);
    expect(report.durationMs).toBe(0);
    expect(report.summary).toContain('token 10（复核 0）');
    expect(report.summary).toContain('耗时 0.0s');
    expect(report.summary).not.toContain('NaN');
  });

  it('正常值零漂移：2518 / 复核 18 / 2.5s 逐字不变', () => {
    const report = buildRunReport(state({
      cost: cost({
        promptTokens: 2000, completionTokens: 500, reviewPromptTokens: 11, reviewCompletionTokens: 7, durationMs: 2500,
      }),
    }), { everyRun: false });
    expect(report.promptTokens).toBe(2000);
    expect(report.completionTokens).toBe(500);
    expect(report.durationMs).toBe(2500);
    expect(report.summary).toContain('token 2518（复核 18）');
    expect(report.summary).toContain('耗时 2.5s');
  });

  it('分槽成本同样有限非负（refine / reasoner / execute 三账）', () => {
    const report = buildRunReport(state({
      cost: cost({
        refineCalls: 1, refinePromptTokens: Number.NaN, refineCompletionTokens: 30, refineDurationMs: -2,
        reasonerCalls: 1, reasonerPromptTokens: 40, reasonerCompletionTokens: Number.POSITIVE_INFINITY, reasonerDurationMs: 5,
      }),
    }), { everyRun: false });
    expect(report.slotCost?.refine).toMatchObject({ promptTokens: 0, completionTokens: 30, calls: 1, durationMs: 0 });
    expect(report.slotCost?.reasoner).toMatchObject({ promptTokens: 40, completionTokens: 0, calls: 1, durationMs: 5 });
    expect(report.slotCost?.execute).toEqual({ promptTokens: 0, completionTokens: 0 });
  });

  it('JSON 往返不把脏数字变成 null（Infinity / NaN → 0，不是 null）', () => {
    const report = buildRunReport(state({
      cost: cost({ promptTokens: Number.POSITIVE_INFINITY, completionTokens: Number.NaN }),
    }), { everyRun: false });
    const round = JSON.parse(JSON.stringify(report)) as { promptTokens: unknown; completionTokens: unknown };
    expect(round.promptTokens).toBe(0);
    expect(round.completionTokens).toBe(0);
  });
});

describe('R50-C3 · 成本超阈值触发（接线 · 只算 prompt+completion）', () => {
  it('≥ 阈值即算实质变化：8500+500=9000 ≥ 8000 → triggers 含 成本超阈值', () => {
    const report = buildRunReport(state({ cost: cost({ promptTokens: 8500, completionTokens: 500 }) }), {
      everyRun: false, costTokenThreshold: 8000,
    });
    expect(report.triggers).toContain('成本超阈值');
    expect(report.hasMaterialChange).toBe(true);
  });

  it('未达阈值 / 阈值缺省 / 非有限 / ≤0 一律不触发（保持「无实质变化不出卡」）', () => {
    const under = state({ cost: cost({ promptTokens: 7999, completionTokens: 0 }) });
    expect(buildRunReport(under, { everyRun: false, costTokenThreshold: 8000 }).triggers).toEqual([]);
    expect(buildRunReport(under, { everyRun: false }).triggers).toEqual([]);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
      const r = buildRunReport(under, { everyRun: false, costTokenThreshold: bad });
      expect(r.triggers).not.toContain('成本超阈值');
      expect(r.hasMaterialChange).toBe(false);
    }
  });

  it('阈值只算 prompt+completion（复核 / 槽位用量不计入）', () => {
    const report = buildRunReport(state({
      cost: cost({
        promptTokens: 100, completionTokens: 100,
        reviewPromptTokens: 99999, refineCalls: 3, refinePromptTokens: 99999,
      }),
    }), { everyRun: false, costTokenThreshold: 8000 });
    expect(report.triggers).not.toContain('成本超阈值');
    expect(report.hasMaterialChange).toBe(false);
  });
});
