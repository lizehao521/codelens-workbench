/**
 * R1-X1 回归：rollback 的判决正文必须与命中闸一致。
 *
 * 缺陷背景：G1 在 verdict=refused/error 时 onFail='rollback'，但不写
 * rollbackReasons，旧实现 headline 取 rollbackReasons[0]，只有在别的闸也
 * push 过理由时才会说对；一旦没有其它理由就退回闸名（尚可），但只要
 * rollbackReasons 里有陈旧条目就会被顶替——账本 99 条 infra 行因此显示
 * 「必须回滚：跨代判定为 improved」，与 actual「verdict = error」矛盾。
 */
import { describe, expect, it } from 'vitest';
import { evaluateIteration, type IterationInput } from './iteration-gate.js';

function baseInput(overrides: Partial<IterationInput>): IterationInput {
  return {
    iterationId: 't#1',
    trigger: 'manual',
    domain: 'D1',
    attempts: 1,
    maxAttempts: 3,
    verdict: 'improved',
    gates: [{ id: 'g1', status: 'pass' }],
    guardRegressed: 0,
    coverage: 1,
    outOfScopeChanges: 0,
    humanApproved: false,
    ...overrides,
  };
}

describe('evaluateIteration — rollback 正文自洽（R1-X1）', () => {
  it('verdict=error 的单闸失败：正文说事实，不复诵阈值「improved」', () => {
    const out = evaluateIteration(baseInput({ verdict: 'error' }));
    expect(out.decision).toBe('rollback');
    expect(out.headline).toContain('本轮没有被真正评估');
    expect(out.headline).not.toContain('improved');
    // 结构数据也要有理由，不能只靠正文
    expect(out.rollbackReasons.length).toBeGreaterThan(0);
    expect(out.rollbackReasons[0]).toContain('verdict = error');
  });

  it('verdict=refused：正文指向「尺子自己不可信」，也不复诵 improved', () => {
    const out = evaluateIteration(baseInput({ verdict: 'refused' }));
    expect(out.decision).toBe('rollback');
    expect(out.headline).toContain('refused');
    expect(out.headline).not.toContain('improved');
    expect(out.rollbackReasons[0]).toContain('refused');
  });

  it('G1 与 G2 同时命中：G2（护栏）自己的理由保留在结构数据里', () => {
    const out = evaluateIteration(baseInput({ verdict: 'error', guardRegressed: 2 }));
    expect(out.decision).toBe('rollback');
    // 两条理由都在，审计能同时看到「没被真评估」和「护栏变差」
    expect(out.rollbackReasons.some((r) => r.includes('条护栏指标变差'))).toBe(true);
    expect(out.rollbackReasons.some((r) => r.includes('verdict = error'))).toBe(true);
    // 正文取第一条（G1 先登记），不借用他闸文案
    expect(out.headline).toContain('本轮没有被真正评估');
  });

  it('improved 且全绿 → continue，不产生 rollback 理由', () => {
    const out = evaluateIteration(baseInput({}));
    expect(out.decision).toBe('continue');
    expect(out.rollbackReasons).toEqual([]);
  });
});
