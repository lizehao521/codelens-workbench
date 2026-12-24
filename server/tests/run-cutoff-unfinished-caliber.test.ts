/**
 * 轮 54 · R54-C2 判据：RunState `cutoff.unfinished` 口径（未知 kind / 脏结构 → []）。
 *
 * R53-C2 只把报告侧的预算记录收口（`sanitizeBudgetRecord`）；`finish()` 的
 * `state.cutoff.unfinished` 仍拿**未净化**的 `state.budget` 调 `budgetUnfinished` ——
 * switch 无 default → legacy / 篡改 state_json 的未知 kind 返回 undefined →
 * JSON.stringify 直接丢字段。同时 `budgetReason` 直读
 * `state.cutoff?.unfinished.length / .join('、')`：非数组脏值（字符串 / null / 数字）
 * 会让 `buildRunReport` 抛 TypeError → 收尾失败、汇报卡建不出来。
 *
 * 本轮口径：`cutoff.unfinished` 恒为字符串数组 ——
 *   1) 未知 kind → []（不 undefined）；
 *   2) `finish()` 走 `sanitizeBudgetRecord`（与报告侧同源：未知 kind → null，回落 finishReason）；
 *   3) 投影侧非数组 → []；非字符串项丢弃；正常数组逐字不变（budgetReason / notDone 同源）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { RunStateService } from '../src/services/agent/run-state.service.js';
import { buildRunReport } from '../src/services/agent/run-state-report.js';
import { budgetUnfinished } from '../src/services/agent/run-budget-copy.js';
import type {
  RunBudgetRecord,
  RunCostRecord,
  RunCutoffRecord,
  RunStateData,
} from '../src/types/run-state.js';

let db: Db;

function cost(): RunCostRecord {
  return {
    promptTokens: 0, completionTokens: 0, reviewPromptTokens: 0, reviewCompletionTokens: 0, durationMs: 0,
    refinePromptTokens: 0, refineCompletionTokens: 0, refineCalls: 0, refineDurationMs: 0,
    reasonerPromptTokens: 0, reasonerCompletionTokens: 0, reasonerCalls: 0, reasonerDurationMs: 0,
    reasonerDegraded: false,
  };
}

function state(over: Partial<RunStateData> = {}): RunStateData {
  return {
    runId: 'run_r54', sessionId: 'se_r54', provider: 'p', model: 'm', channel: null,
    startedAt: 0, endedAt: 1000, status: 'ok', finishReason: 'stop',
    stages: [], tools: [], approvals: [], fileChanges: [], errors: [],
    cost: cost(), budget: null, budgetAdjustments: [], cutoff: null,
    ...over,
  };
}

/** legacy / 篡改 state_json 的脏 cutoff（字段类型不保证）。 */
function dirtyCutoff(over: Record<string, unknown>): RunCutoffRecord {
  return { lastStage: null, completedToolCalls: 0, completedFileChanges: 0, unfinished: [], ...over } as unknown as RunCutoffRecord;
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
});

afterEach(() => {
  db.close();
});

describe('R54-C2 · cutoff.unfinished 口径', () => {
  it('budgetUnfinished 未知 kind → []（旧实现跌出 switch 返回 undefined）', () => {
    const out = budgetUnfinished({ kind: 'bogus', limit: 1, used: 1, atStep: 1, triggeredAt: 0 } as unknown as RunBudgetRecord);
    expect(out).toEqual([]);
  });

  it('finish()：legacy 未知 kind 预算 → cutoff.unfinished 是数组（state_json 不丢字段），终态回落 finishReason', async () => {
    const svc = new RunStateService(db);
    svc.start({ runId: 'run_bogus', sessionId: 'se_54', provider: 'p', model: 'm', channel: null });
    svc.budget('run_bogus', { kind: 'bogus', limit: 10, used: 5, atStep: 1, triggeredAt: 123 } as unknown as RunBudgetRecord);
    const report = await svc.finish('run_bogus', 'ok', 'stop', { promptTokens: 10, completionTokens: 2 });

    expect(report!.outcome).toBe('completed');
    expect(report!.budget).toBeNull();
    expect(report!.notDone).toEqual([]);
    const st = svc.get('run_bogus');
    expect(st!.cutoff!.unfinished).toEqual([]);
    const row = db.get<{ state_json: string }>('SELECT state_json FROM agent_runs WHERE run_id = ?', ['run_bogus']);
    const parsed = JSON.parse(row!.state_json) as { cutoff?: { unfinished?: unknown } };
    expect(Array.isArray(parsed.cutoff?.unfinished)).toBe(true);
    expect(st!.budget).toBeNull();
  });

  it('buildRunReport：cutoff.unfinished 非数组（legacy 脏结构）不炸，按「后续步骤未执行」兜底', () => {
    const budget: RunBudgetRecord = { kind: 'tokens', limit: 40000, used: 40000, atStep: 3, triggeredAt: 1 };
    const str = buildRunReport(state({ budget, cutoff: dirtyCutoff({ unfinished: 'oops' }) }), { everyRun: false });
    expect(str.reason).toContain('后续步骤未执行');
    expect(str.reason).not.toContain('oops');
    expect(str.notDone).toEqual([]);

    const nul = buildRunReport(state({ budget, cutoff: dirtyCutoff({ unfinished: null }) }), { everyRun: false });
    expect(nul.notDone).toEqual([]);
    expect(nul.reason).toContain('后续步骤未执行');
  });

  it('正常路径零漂移：字符串数组原样保留（budgetReason 与 notDone 同源）', () => {
    const budget: RunBudgetRecord = { kind: 'tokens', limit: 40000, used: 40000, atStep: 3, triggeredAt: 1 };
    const unfinished = ['后续轮次因 token 上限未执行'];
    const report = buildRunReport(state({ budget, cutoff: dirtyCutoff({ unfinished }) }), { everyRun: false });
    expect(report.outcome).toBe('budget_exhausted');
    expect(report.notDone).toEqual(unfinished);
    expect(report.reason).toContain('后续轮次因 token 上限未执行');
  });

  it('脏数组：非字符串项丢弃，只留字符串项（不把 7 / null 拼进原因）', () => {
    const budget: RunBudgetRecord = { kind: 'iterations', limit: 12, used: 12, atStep: 12, triggeredAt: 1 };
    const report = buildRunReport(
      state({ budget, cutoff: dirtyCutoff({ unfinished: ['保留项', 7, null, { x: 1 }] }) }),
      { everyRun: false },
    );
    expect(report.notDone).toEqual(['保留项']);
    expect(report.reason).toContain('保留项');
    expect(report.reason).not.toContain('7');
  });
});
