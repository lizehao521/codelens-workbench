/**
 * 轮 12 · 治理层判据（π′ 独立评估 HeldoutService + 打分器 + 探针轮换）。
 *
 * 测试目的：钉住 undecidable fail-open（U1..U5 六类信号一律不误回滚）/ 幂等 /
 * 降级窗口 / 探针轮换可复现；并覆盖 R12-C7（undecidable 重评必须覆盖旧行 ——
 * 此前唯一索引让重评 INSERT 必抛 UNIQUE → 永远落成 PERSIST_FAILED、DB 留旧结论）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-heldout.test.ts
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  HeldoutRepository, HeldoutService, scoreProbeExecutions,
  type ProbeExecution, type ProbeTask,
} from '../src/services/governance/heldout-service.js';
import { DEFAULT_PROBE_TASKS, selectProbeTasks } from '../src/services/governance/heldout-probe-tasks.js';

function memDb() {
  const raw = new DatabaseSync(':memory:');
  return {
    exec: (sql: string) => raw.exec(sql),
    run: (sql: string, params?: unknown) => raw.prepare(sql).run(...((params as never[]) ?? [])),
    get: (sql: string, params?: unknown) => raw.prepare(sql).get(...((params as never[]) ?? [])),
    all: (sql: string, params?: unknown) => raw.prepare(sql).all(...((params as never[]) ?? [])),
  };
}

const TASK: ProbeTask = {
  id: 't1', taskKind: 'chat', message: 'hi', criticalCriteria: ['task.terminal'], maxTokens: 64,
};
const ok = (over: Partial<ProbeExecution> = {}): ProbeExecution => ({
  taskId: 't1', toolSuccessRate: 1, terminal: true, semanticScore: 0.8, tokensUsed: 1, maxTokens: 64, ...over,
});

function makeSvc(opts: {
  tasks?: ProbeTask[]; budgetTokens?: number;
  run: (version: number, task: ProbeTask) => ProbeExecution | Promise<ProbeExecution>;
}) {
  const repo = new HeldoutRepository(memDb() as never);
  const calls: number[] = [];
  const svc = new HeldoutService({
    repo, tasks: opts.tasks ?? [TASK], budgetTokens: opts.budgetTokens,
    executor: { async run(task, version) { calls.push(version); return opts.run(version, task); } },
  });
  return { svc, repo, calls };
}

describe('heldout 打分器与探针集', () => {
  it('scoreProbeExecutions：逐判据取均值、clamp 到 0..1、预算判据按 tokensUsed<=maxTokens', () => {
    const s = scoreProbeExecutions(
      [ok({ semanticScore: 0.8, tokensUsed: 10, maxTokens: 10 }), ok({ toolSuccessRate: 0.5, semanticScore: 0.4, tokensUsed: 12, maxTokens: 10 })],
      [ok({ toolSuccessRate: 2, semanticScore: 0.2, tokensUsed: 1, maxTokens: 10 })],
    );
    expect(s.base['tool.success_rate']).toBeCloseTo(0.75);
    expect(s.candidate['tool.success_rate']).toBe(1); // 2 clamp 到 1
    expect(s.base['semantic.completion']).toBeCloseTo(0.6);
    expect(s.base['budget.efficiency']).toBe(0.5);
    expect(s.candidate['budget.efficiency']).toBe(1);
    expect(Object.keys(s.base).sort()).toEqual(Object.keys(s.candidate).sort());
  });

  it('DEFAULT_PROBE_TASKS 三个固定探针；selectProbeTasks 同种子可复现且不超量', () => {
    expect(DEFAULT_PROBE_TASKS).toHaveLength(3);
    const corpus = Array.from({ length: 7 }, (_, i) => ({ ...TASK, id: `c${i}` }));
    const a = selectProbeTasks(corpus, 42, 2).map((t) => t.id);
    const b = selectProbeTasks(corpus, 42, 2).map((t) => t.id);
    expect(a).toEqual(b);
    expect(a).toHaveLength(2);
    expect(selectProbeTasks([], 42, 2)).toEqual([]);
    expect(selectProbeTasks(corpus, 42, 0)).toEqual([]);
    expect(selectProbeTasks(corpus, 42, 99)).toHaveLength(7);
  });
});

describe('HeldoutService：判定与 fail-open', () => {
  it('无关键回归 → accept，并落库；完全一致幂等（不重跑执行器）', async () => {
    const { svc, repo, calls } = makeSvc({ run: (v) => ok({ semanticScore: v === 5 ? 0.9 : 0.5 }) });
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 5, baseVersion: 4 });
    expect(r.verdict).toBe('accept');
    expect(r.reason).toBe('MONOTONIC_IMPROVEMENT');
    expect(repo.findByCandidate(5)?.verdict).toBe('accept');
    const before = calls.length;
    const again = await svc.evaluate({ judgeRunId: 2, candidateVersion: 5, baseVersion: 4 });
    expect(again.verdict).toBe('accept');
    expect(calls.length).toBe(before); // 幂等锁死
  });

  it('关键判据回归 → reject（CRITICAL_REGRESSION）', async () => {
    const { svc } = makeSvc({ run: (v) => ok({ terminal: v !== 5 }) });
    const r = await svc.evaluate({ judgeRunId: 1, candidateVersion: 5, baseVersion: 4 });
    expect(r.verdict).toBe('reject');
    expect(r.reason).toContain('CRITICAL_REGRESSION:task.terminal');
  });

  it('U1 执行器抛错 / U2 预算 / U3 无探针 / U4 评估器缺失 / U5 关键判据未打分 → undecidable', async () => {
    const u1 = await makeSvc({ run: () => { throw new Error('boom'); } }).svc.evaluate({ judgeRunId: 1, candidateVersion: 1, baseVersion: 0 });
    expect(u1.verdict).toBe('undecidable');
    expect(u1.reason).toContain('HELDOUT_U1_PROBE_ERROR');
    const u2 = await makeSvc({ run: () => ok(), budgetTokens: 0 }).svc.evaluate({ judgeRunId: 1, candidateVersion: 2, baseVersion: 0 });
    expect(u2.reason).toContain('HELDOUT_U2_BUDGET');
    const u3 = await makeSvc({ tasks: [], run: () => ok() }).svc.evaluate({ judgeRunId: 1, candidateVersion: 3, baseVersion: 0 });
    expect(u3.reason).toContain('HELDOUT_U3_INCOMPLETE:no-probes');
    const u4 = await makeSvc({ run: () => ok({ semanticScore: null }) }).svc.evaluate({ judgeRunId: 1, candidateVersion: 4, baseVersion: 0 });
    expect(u4.reason).toContain('HELDOUT_U4_ASSESSOR');
    const u5 = await makeSvc({ tasks: [{ ...TASK, criticalCriteria: ['ghost.criterion'] }], run: () => ok() })
      .svc.evaluate({ judgeRunId: 1, candidateVersion: 6, baseVersion: 0 });
    expect(u5.reason).toContain('HELDOUT_U5_KEYSET:unscored-critical:ghost.criterion');
  });

  it('isDegraded：样本不足 5 次不降级；连续 undecidable 达窗口阈值即降级', async () => {
    const { svc } = makeSvc({ run: () => { throw new Error('boom'); } });
    expect(svc.isDegraded()).toBe(false);
    for (let v = 1; v <= 5; v++) await svc.evaluate({ judgeRunId: v, candidateVersion: v, baseVersion: v - 1 });
    expect(svc.isDegraded()).toBe(true);
  });

  it('R12-C7：undecidable 恢复后重评 → 覆盖旧行（不再 PERSIST_FAILED / DB 不滞留在 undecidable）', async () => {
    let fail = true;
    const { svc, repo } = makeSvc({ run: () => { if (fail) throw new Error('boom'); return ok(); } });
    const r1 = await svc.evaluate({ judgeRunId: 1, candidateVersion: 7, baseVersion: 6 });
    expect(r1.verdict).toBe('undecidable');
    fail = false;
    const r2 = await svc.evaluate({ judgeRunId: 2, candidateVersion: 7, baseVersion: 6 });
    expect(r2.verdict).toBe('accept');
    expect(r2.reason).not.toContain('PERSIST_FAILED');
    expect(repo.findByCandidate(7)?.verdict).toBe('accept');
  });
});
