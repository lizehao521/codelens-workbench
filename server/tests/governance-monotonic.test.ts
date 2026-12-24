/**
 * 轮 12 · 治理层判据（单调接受护栏 + 评分折算 + 单调门接线 + 跨代对账）。
 *
 * 测试目的：钉住 CFE 单调接受内核的 7 条 fail-closed 拒因（零行为变化的设计面）、
 * 三态评分折算口径（criterionScore 单一来源）、单调门「无 ctx 透传 / 有 ctx 结构化拒绝」、
 * 投毒隔离（enforce 历史回归 → 不落盘）与跨代两阶段对账/回滚。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-monotonic.test.ts
 */
import { describe, expect, it, vi } from 'vitest';
import { acceptCandidate, buildCandidate, rollbackPlan } from '../src/services/governance/monotonic-accept.js';
import {
  applyMonotonicGate, createMonotonicApplyHook, DEFAULT_CRITICAL_CRITERIA, isMonotonicRejected,
} from '../src/services/governance/monotonic-gate.js';
import {
  buildHeldout, detectCriticalRegression, historyScores, verdictsToScores,
} from '../src/services/governance/monotonic-gate.scoring.js';
import {
  policyContentEqual, reconcileCrossGenerationRollback, rollbackByVersion,
} from '../src/services/governance/crossgen-reconcile.js';

const BASE = { version: 2, thresholds: { t: 1 }, lessons: ['l1'] };
const cand = (opts: { baseVersion?: number; digest?: string; edits?: Record<string, unknown> } = {}) => buildCandidate(
  opts.baseVersion ?? BASE.version,
  (opts.edits ?? { addedLessons: ['l2'], thresholdDeltas: {} }) as never,
  7,
  opts.digest,
);

describe('monotonic-accept：七道 fail-closed 拒因 + 唯一接受路径', () => {
  it('合法提升 → accept（分数对齐 scoreBefore/scoreAfter）', () => {
    const d = acceptCandidate(BASE, cand(), { base: { a: 0.5 }, candidate: { a: 0.9 } }, new Set(['a']));
    expect(d.decision).toBe('accept');
    expect(d.reason).toBe('MONOTONIC_IMPROVEMENT');
    expect(d.scoreBefore).toBeCloseTo(0.5);
    expect(d.scoreAfter).toBeCloseTo(0.9);
  });

  it('证据摘要 / 版本漂移 / NO_OP 三条入口拒因', () => {
    const held = { base: { a: 0.5 }, candidate: { a: 0.9 } };
    expect(acceptCandidate(BASE, cand({ digest: 'd1' }), held, new Set(['a']), 'd2').reason).toBe('EVIDENCE_DIGEST_MISMATCH');
    expect(acceptCandidate(BASE, cand({ baseVersion: 1 }), held, new Set(['a'])).reason).toBe('BASE_VERSION_DRIFT');
    expect(acceptCandidate(BASE, cand({ edits: { addedLessons: [], thresholdDeltas: {} } }), held, new Set(['a'])).reason).toBe('NO_OP');
  });

  it('critical 空集 / heldout 空 / 键集错 / 缺键 / 非法分 / 越界分', () => {
    const held = { base: { a: 0.5 }, candidate: { a: 0.9 } };
    expect(acceptCandidate(BASE, cand(), held, new Set()).reason).toBe('CRITICAL_CRITERIA_EMPTY');
    expect(acceptCandidate(BASE, cand(), { base: {}, candidate: {} }, new Set(['a'])).reason).toBe('HELDOUT_EMPTY');
    expect(acceptCandidate(BASE, cand(), { base: { a: 0.5 }, candidate: { a: 0.9, b: 0.5 } }, new Set(['a'])).reason).toBe('HELDOUT_KEY_SET_MISMATCH');
    expect(acceptCandidate(BASE, cand(), { base: { a: 0.5 }, candidate: { b: 0.9 } }, new Set(['a'])).reason).toBe('HELDOUT_MISSING_KEY:a');
    expect(acceptCandidate(BASE, cand(), { base: { a: Number.NaN }, candidate: { a: 0.9 } }, new Set(['a'])).reason).toBe('HELDOUT_INVALID_SCORE:a');
    expect(acceptCandidate(BASE, cand(), { base: { a: 1.5 }, candidate: { a: 0.9 } }, new Set(['a'])).reason).toBe('HELDOUT_SCORE_OUT_OF_RANGE:a');
  });

  it('关键判据必在 heldout 内、不得回归；持平不得接受', () => {
    const held = { base: { a: 0.5 }, candidate: { a: 0.9 } };
    expect(acceptCandidate(BASE, cand(), held, new Set(['z'])).reason).toBe('CRITICAL_CRITERIA_NOT_IN_HELDOUT:z');
    const reg = acceptCandidate(BASE, cand(), { base: { a: 0.9 }, candidate: { a: 0.5 } }, new Set(['a']));
    expect(reg.reason).toBe('CRITICAL_REGRESSION:a');
    expect(reg.criticalRegressions).toEqual(['a']);
    expect(acceptCandidate(BASE, cand(), { base: { a: 0.5 }, candidate: { a: 0.5 } }, new Set(['a'])).reason).toBe('NO_STRICT_IMPROVEMENT');
  });

  it('buildCandidate 深拷贝输入（后续变异不回流）；rollbackPlan 目标恒为 baseVersion', () => {
    const added = ['x'];
    const c = buildCandidate(4, { addedLessons: added, thresholdDeltas: { t: 2 } }, 9);
    added.push('y');
    expect(c.edits.addedLessons).toEqual(['x']);
    const p = rollbackPlan(c, 'WHY');
    expect(p).toMatchObject({ action: 'restore', targetVersion: 4, candidateId: c.id });
    expect(p.reason).toContain('WHY');
  });
});

describe('monotonic-gate.scoring：三态折算单一口径', () => {
  const v = (criterion: string, status: string, score?: number, weightExcluded?: boolean) => ({
    layer: 'L0', criterion, status, ...(score !== undefined ? { score } : {}),
    ...(weightExcluded ? { weightExcluded: true } : {}),
  }) as never;

  it('verdictsToScores 用 criterionScore：量化取连续分、无分取二值、unexec/weightExcluded 不计', () => {
    expect(verdictsToScores([v('a', 'pass', 0.61), v('b', 'fail'), v('c', 'unexec'), v('d', 'pass', 0.9, true)]))
      .toEqual({ a: 0.61, b: 0 });
  });

  it('buildHeldout 键集对齐（缺键补 0）；historyScores 取历次均分；detectCriticalRegression 缺基线不判', () => {
    expect(buildHeldout([v('a', 'pass', 0.5)], [v('a', 'pass', 0.7), v('b', 'fail')]))
      .toEqual({ base: { a: 0.5, b: 0 }, candidate: { a: 0.7, b: 0 } });
    expect(historyScores([[v('a', 'pass', 0.8)], [v('a', 'pass', 0.4)]]).a).toBeCloseTo(0.6);
    expect(detectCriticalRegression({ a: 0.4 }, { a: 0.6 }, new Set(['a', 'b']))).toEqual(['a']);
    expect(detectCriticalRegression({ a: 0.4 }, {}, new Set(['a']))).toEqual([]);
  });

  it('DEFAULT_CRITICAL_CRITERIA 非空（空集曾被判 fail-open）', () => {
    expect(DEFAULT_CRITICAL_CRITERIA.size).toBe(5);
  });
});

describe('monotonic-gate：无 ctx 透传 / 有 ctx 结构化拒绝', () => {
  const next = { version: 3 };
  const ctx = (heldout: { base: Record<string, number>; candidate: Record<string, number> }) => ({
    basePolicy: BASE, edits: { addedLessons: ['l'], thresholdDeltas: {} }, judgeRunId: 7,
    heldout, criticalCriteria: new Set(['a']),
  });

  it('无 ctx 返回原对象（既有调用零行为变化）', () => {
    expect(applyMonotonicGate(next)).toBe(next);
  });

  it('accept → {ok:true,value}；reject → {ok:false, rollback(targetVersion=base)}', () => {
    const ok = applyMonotonicGate(next, ctx({ base: { a: 0.5 }, candidate: { a: 0.9 } }));
    expect(ok).toMatchObject({ ok: true, value: next });
    const bad = applyMonotonicGate(next, ctx({ base: { a: 0.9 }, candidate: { a: 0.5 } }));
    expect(isMonotonicRejected(bad)).toBe(true);
    expect((bad as { rollback: { targetVersion: number } }).rollback.targetVersion).toBe(2);
  });

  it('createMonotonicApplyHook：observe 透传 / 无经验 skip / enforce 历史回归 → 隔离不落盘', () => {
    const applyFromJudge = vi.fn(() => ({ v: 1 }));
    const seen: string[] = [];
    const mk = (mode: 'observe' | 'enforce', lessons: string[], history: unknown[]) => createMonotonicApplyHook({
      getCurrentPolicy: () => BASE, lessonsFor: () => lessons, applyFromJudge: applyFromJudge as never,
      mode, historyVerdicts: () => history as never, criticalCriteria: new Set(['a']),
      onDecision: (i) => seen.push(i.outcome),
    });
    const run = { verdicts: [{ layer: 'L0', criterion: 'a', status: 'fail', score: 0.1 }] } as never;
    const policyApi = { applyFromJudge: () => null } as never;
    expect(mk('observe', ['l'], []) (policyApi, run, 3)).toEqual({ v: 1 });
    expect(mk('observe', [], []) (policyApi, run, 3)).toBeNull();
    applyFromJudge.mockClear();
    expect(mk('enforce', ['l'], [[{ layer: 'L0', criterion: 'a', status: 'pass', score: 0.9 }]])
      (policyApi, run, 3)).toBeNull(); // 关键判据 0.1 < 历史 0.9 → 隔离
    expect(applyFromJudge).not.toHaveBeenCalled();
    expect(mk('enforce', ['l'], []) (policyApi, run, 3)).toEqual({ v: 1 }); // 冷启动放行
    expect(seen).toContain('reject');
  });
});

describe('crossgen-reconcile：内容相等 / 跨代对账 / 回滚', () => {
  it('policyContentEqual：lessons 与 thresholds 逐项一致（lessonStatus 不参与）', () => {
    expect(policyContentEqual({ lessons: ['a'], thresholds: { t: 1 } }, { lessons: ['a'], thresholds: { t: 1 }, lessonStatus: { a: 'x' } })).toBe(true);
    expect(policyContentEqual({ lessons: ['a'], thresholds: {} }, { lessons: ['b'], thresholds: {} })).toBe(false);
    expect(policyContentEqual({ lessons: [], thresholds: { t: 1 } }, { lessons: [], thresholds: { t: 2 } })).toBe(false);
  });

  it('reconcileCrossGenerationRollback：not_improved/refused 且仍是当前版 → 回滚到父版', () => {
    const rows = [
      { version: 1, parentVersion: null, sourceJudgment: 'judge:run:1' },
      { version: 2, parentVersion: 1, sourceJudgment: 'judge:run:9:auto' },
    ];
    const calls: number[] = [];
    const port = (current: number) => ({
      listVersions: () => rows, currentVersion: () => current, rollbackTo: (v: number) => calls.push(v),
    });
    const r1 = reconcileCrossGenerationRollback(port(2), () => 'not_improved');
    expect(r1).toMatchObject({ rolledBack: true, judgeRunId: 9, version: 2 });
    expect(calls).toEqual([1]);
    expect(reconcileCrossGenerationRollback(port(2), () => 'improved').rolledBack).toBe(false);
    expect(reconcileCrossGenerationRollback(port(3), () => 'refused').rolledBack).toBe(false); // 已被后续版本覆盖
    expect(reconcileCrossGenerationRollback(port(2), () => 'undecidable').rolledBack).toBe(false);
    expect(reconcileCrossGenerationRollback(port(2), () => null).rolledBack).toBe(false);
  });

  it('rollbackByVersion：只回滚当前版；跳过已判 reject 的祖先；全坏不回滚', () => {
    const rows = [
      { version: 1, parentVersion: null, sourceJudgment: null },
      { version: 2, parentVersion: 1, sourceJudgment: null },
      { version: 3, parentVersion: 2, sourceJudgment: null },
    ];
    const calls: number[] = [];
    const port = (current: number) => ({
      listVersions: () => rows, currentVersion: () => current, rollbackTo: (v: number) => calls.push(v),
    });
    const r = rollbackByVersion(port(3), 3, { isRejectedVersion: (v) => v === 2 });
    expect(r.rolledBack).toBe(true);
    expect(calls).toEqual([1]); // 2 已判 reject → 跳过到 1
    expect(rollbackByVersion(port(4), 3).rolledBack).toBe(false); // 已被覆盖
    const none = rollbackByVersion(port(3), 3, { isRejectedVersion: () => true });
    expect(none).toMatchObject({ rolledBack: false, reason: 'NO_CLEAN_ANCESTOR' });
  });
});
