/**
 * 轮 12 · 治理层判据（预算守卫内核 + 预算权威装配层 + 预算叠加闸）。
 *
 * 测试目的：钉住 B-F1..F5 的可测面 —— pre-flight 分级反应 / fail-closed 非法输入 /
 * 串行原子扣减（并发不超支）/ 熔断与半开探测 / 委托记账不放大；并覆盖 R12-C6
 * （delegateBudget 拒绝负数/NaN 子预算，此前会把 usage 写成负数毒化账本）。
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  attenuateBudget, consume, coolDown, isExhausted, isValidBudget, loopDetector, preflight,
  remaining, usageRatio, velocityBreaker, type Budget, type Usage,
} from '../src/services/governance/budget-guard.js';
import { BudgetAuthority, budgetToSpend } from '../src/services/governance/budget-authority.js';
import { applyBudgetGate } from '../src/services/governance/budget-gate.js';

const FULL: Budget = { tokens: 100, costUnits: 100, toolCalls: 100, wallClockMs: 100 };
const ZERO: Usage = { tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 };
const req = (tokens: number) => ({ tokens, costUnits: 0, toolCalls: 0, elapsedMs: 0 });

describe('budget-guard：内核纯函数', () => {
  it('remaining / isExhausted / usageRatio 的口径', () => {
    expect(remaining(FULL, { ...ZERO, tokens: 30 })).toEqual({ tokens: 70, costUnits: 100, toolCalls: 100, wallClockMs: 100 });
    expect(isExhausted(FULL, { ...ZERO, toolCalls: 100 })).toBe(true);
    expect(isExhausted(FULL, ZERO)).toBe(false);
    expect(usageRatio(FULL, { ...ZERO, tokens: 50 })).toBe(0.5);
    expect(usageRatio({ ...FULL, tokens: 0 }, { ...ZERO, tokens: 1 })).toBe(Infinity);
    expect(usageRatio({ ...FULL, tokens: 0 }, ZERO)).toBe(0);
  });

  it('preflight 分级：allow → degrade(≥80%) → pause(超剩余) → terminate(耗尽/非法)', () => {
    expect(preflight(FULL, ZERO, req(1))).toMatchObject({ kind: 'allow', block: false });
    expect(preflight(FULL, { ...ZERO, tokens: 75 }, req(5))).toMatchObject({ kind: 'degrade', block: false });
    expect(preflight(FULL, { ...ZERO, tokens: 80 }, req(30))).toMatchObject({ kind: 'pause', block: true });
    expect(preflight(FULL, { ...ZERO, tokens: 100 }, req(0))).toMatchObject({ kind: 'terminate', block: true });
    expect(preflight({ ...FULL, tokens: Number.NaN }, ZERO, req(1))).toMatchObject({ kind: 'terminate', block: true });
    expect(preflight(FULL, { ...ZERO, tokens: -1 }, req(1))).toMatchObject({ kind: 'terminate', block: true });
    expect(isValidBudget(FULL)).toBe(true);
    expect(isValidBudget({ ...FULL, tokens: 1.5 })).toBe(false);
  });

  it('consume 累加；非法输入返回 null（不记账）', () => {
    expect(consume(ZERO, req(7))).toEqual({ tokens: 7, costUnits: 0, toolCalls: 0, elapsedMs: 0 });
    expect(consume(ZERO, { ...req(1), tokens: -1 })).toBeNull();
  });

  it('velocityBreaker：空窗闭合 / 高热占比跳闸 / 非法样本与非法阈值 fail-closed', () => {
    expect(velocityBreaker([], 0.5, 100)).toBe('closed');
    expect(velocityBreaker([100, 100, 0, 0], 0.4, 100)).toBe('open');
    expect(velocityBreaker([100, 0, 0, 0], 0.4, 100)).toBe('closed');
    expect(velocityBreaker([Number.NaN], 0.5, 100)).toBe('open');
    expect(velocityBreaker([1], Number.NaN, 100)).toBe('open');
  });

  it('coolDown：非 open 原样；冷却中保持 open；探测成功闭合、失败重开', () => {
    expect(coolDown('closed', 1000, 0, 1000, true)).toBe('closed');
    expect(coolDown('open', 1500, 1000, 1000, true)).toBe('open');
    expect(coolDown('open', 2000, 1000, 1000, true)).toBe('closed');
    expect(coolDown('open', 2000, 1000, 1000, false)).toBe('open');
    expect(coolDown('open', 2000, 1000, -1, true)).toBe('open');
  });

  it('loopDetector 与 attenuateBudget：重复签名判循环；子预算不得放大', () => {
    expect(loopDetector(['a', 'a', 'a'])).toBe(true);
    expect(loopDetector(['a', 'b', 'a'])).toBe(false);
    expect(loopDetector(['a', 'a'])).toBe(false);
    expect(attenuateBudget(FULL, ZERO, { tokens: 10, costUnits: 10, toolCalls: 10, wallClockMs: 10 }))
      .toEqual({ tokens: 10, costUnits: 10, toolCalls: 10, wallClockMs: 10 });
    expect(attenuateBudget(FULL, ZERO, { tokens: 101, costUnits: 1, toolCalls: 1, wallClockMs: 1 })).toBeNull();
    expect(attenuateBudget(FULL, ZERO, { tokens: -1, costUnits: 1, toolCalls: 1, wallClockMs: 1 })).toBeNull();
  });
});

describe('budget-authority：串行原子 / 熔断 / 委托', () => {
  it('未签发 → 无账本、gateFor undefined、reserve null；签发后 gateFor 出上下文', async () => {
    const ba = new BudgetAuthority({ now: () => 1000 });
    expect(ba.hasBudget('s')).toBe(false);
    expect(ba.gateFor('s', 'fs.read', { path: 'a' })).toBeUndefined();
    await expect(ba.reserve('s', req(1))).resolves.toBeNull();
    ba.issueBudget('s', FULL);
    const ctx = ba.gateFor('s', 'fs.read', { path: 'a' })!;
    expect(ctx.circuit).toBe('closed');
    expect(ctx.now).toBe(1000);
    expect(ctx.request.toolCalls).toBe(1);
    expect(ba.circuitState('s')).toBe('closed');
  });

  it('B-F1 原子扣减：并发两笔各 60 tokens（预算 100）→ 只放行一笔', async () => {
    const ba = new BudgetAuthority({ now: () => 1000 });
    ba.issueBudget('s', FULL);
    const [a, b] = await Promise.all([ba.reserve('s', req(60)), ba.reserve('s', req(60))]);
    expect([a, b].filter((x) => x !== null)).toHaveLength(1);
    expect(ba.usageOf('s')?.tokens).toBe(60);
  });

  it('B-F2 探测去重：并发 probe 只放一个；冷却后探测成功才闭合', async () => {
    let clock = 1000;
    const ba = new BudgetAuthority({ now: () => clock });
    ba.issueBudget('s', FULL);
    ba.recordVelocity('s', [100, 100, 100, 0]);
    expect(ba.circuitState('s')).toBe('open');
    const [p1, p2] = await Promise.all([ba.probe('s'), ba.probe('s')]);
    expect(p1).toBe(false); // 冷却中（openedAt=1000, now=1000）
    expect(p2).toBe(false); // 去重挡回
    clock = 1500;
    await expect(ba.probe('s')).resolves.toBe(false);
    clock = 2000;
    await expect(ba.probe('s')).resolves.toBe(true);
    expect(ba.circuitState('s')).toBe('closed');
  });

  it('clearWindow 复位；trip 手动跳闸', () => {
    const ba = new BudgetAuthority({ now: () => 1000 });
    ba.issueBudget('s', FULL);
    ba.trip('s');
    expect(ba.circuitState('s')).toBe('open');
    ba.clearWindow('s');
    expect(ba.circuitState('s')).toBe('closed');
  });

  it('R15-C1 手动 trip 记录跳闸时刻：冷却窗内 probe 不闭合（此前 openedAt=0 → 立刻闭合）', async () => {
    let clock = 1000;
    const ba = new BudgetAuthority({ now: () => clock });
    ba.issueBudget('s', FULL);
    ba.trip('s');
    expect(ba.circuitState('s')).toBe('open');
    await expect(ba.probe('s')).resolves.toBe(false); // 冷却窗内（now - openedAt = 0 < 1000）
    clock = 1500;
    await expect(ba.probe('s')).resolves.toBe(false); // 窗未满
    clock = 2000;
    await expect(ba.probe('s')).resolves.toBe(true); // 窗满且探测成功 → 闭合
    expect(ba.circuitState('s')).toBe('closed');
  });

  it('B-F5 委托记账：从父额度扣减、超额拒绝、深度上限拒绝', () => {
    const ba = new BudgetAuthority({ now: () => 1000 });
    ba.issueBudget('s', FULL);
    const child = ba.delegateBudget('s', { tokens: 10, costUnits: 10, toolCalls: 10, wallClockMs: 10 });
    expect(child).toEqual({ tokens: 10, costUnits: 10, toolCalls: 10, wallClockMs: 10 });
    expect(ba.usageOf('s')).toEqual({ tokens: 10, costUnits: 10, toolCalls: 10, elapsedMs: 10 });
    expect(ba.delegateBudget('s', { tokens: 95, costUnits: 1, toolCalls: 1, wallClockMs: 1 })).toBeNull();
    ba.issueBudget('deep', FULL, 5);
    expect(ba.delegateBudget('deep', { tokens: 1, costUnits: 1, toolCalls: 1, wallClockMs: 1 })).toBeNull();
  });

  it('R12-C6：delegateBudget 拒绝负数/NaN 子预算，账本保持可继续消费', async () => {
    const ba = new BudgetAuthority({ now: () => 1000 });
    ba.issueBudget('s', FULL);
    expect(ba.delegateBudget('s', { tokens: -50, costUnits: -50, toolCalls: -50, wallClockMs: -50 })).toBeNull();
    expect(ba.delegateBudget('s', { tokens: Number.NaN, costUnits: 1, toolCalls: 1, wallClockMs: 1 })).toBeNull();
    expect(ba.usageOf('s')).toEqual({ tokens: 0, costUnits: 0, toolCalls: 0, elapsedMs: 0 });
    await expect(ba.reserve('s', req(1))).resolves.not.toBeNull(); // 账本未被毒化
  });

  it('budgetToSpend：按工具类别估四维消耗（net / exec / 普通）', () => {
    const net = budgetToSpend('web.search', { q: 'x' });
    expect(net).toMatchObject({ costUnits: 1, toolCalls: 1, elapsedMs: 2000 });
    expect(net.tokens).toBeGreaterThan(0);
    expect(budgetToSpend('sys.exec', { command: 'git status' })).toMatchObject({ costUnits: 1, elapsedMs: 5000 });
    expect(budgetToSpend('fs.read', { path: 'a' })).toMatchObject({ costUnits: 0, elapsedMs: 500, toolCalls: 1 });
    expect(budgetToSpend('fs.read', {}).tokens).toBe(1);
  });
});

describe('budget-gate：叠加闸 fail-closed', () => {
  const base = { ok: true as const };

  it('无 ctx 透传；熔断 open 拒绝；耗尽拒绝（BUDGET_DENIED）', () => {
    expect(applyBudgetGate(base)).toBe(base);
    const open = applyBudgetGate(base, { budget: FULL, usage: ZERO, request: req(1), now: 1, circuit: 'open' }) as { ok: boolean; code?: string; reason?: string };
    expect(open.ok).toBe(false);
    expect(open.code).toBe('BUDGET_DENIED');
    expect(open.reason).toBe('circuit_open');
    const done = applyBudgetGate(base, { budget: FULL, usage: { ...ZERO, tokens: 100 }, request: req(0), now: 1 }) as { ok: boolean; reason?: string };
    expect(done.ok).toBe(false);
    expect(done.reason).toBe('terminate'); // reason = preflight.kind
  });

  it('degrade 是软信号（放行）；非法输入 → 拒绝', () => {
    expect(applyBudgetGate(base, { budget: FULL, usage: { ...ZERO, tokens: 75 }, request: req(5), now: 1 })).toBe(base);
    const bad = applyBudgetGate(base, {
      budget: { ...FULL, tokens: Number.NaN }, usage: ZERO, request: req(1), now: 1,
    }) as { ok: boolean };
    expect(bad.ok).toBe(false);
  });
});
