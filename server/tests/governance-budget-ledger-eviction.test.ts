/**
 * 判据 · 治理层预算账本空闲淘汰（R34-C1 · 增强 · 轮 33 剩余风险 #2 结算）。
 *
 * 诊断（轮 34 · 双循环互审 → 实测）：
 *  - `BudgetAuthority.ledgers` 是进程内 Map，`issueBudget` 之后没有任何删除路径
 *    （`ledgers.delete` 0 命中）→ 开关开启的长驻进程随会话数线性增长（无 TTL / 上限）。
 *  - 该缺口无任何判据：`touchedAt` / `pruneIdle` 均不存在。
 *
 * 本文件钉住：
 *  1. TTL 常量 24h（与契约 24h 过期同口径）；
 *  2. pruneIdle 只清「空闲超过 TTL」的账本：活跃保留、被清后 gateFor undefined、返回清理条数且幂等；
 *  3. fail-closed：maxIdleMs 非有限 / 负数 → 不删（返回 0）；
 *  4. 六种活动都会续期：reserve / delegateBudget / recordVelocity / trip / clearWindow / probe；
 *  5. ensureSessionBudget 开启时顺带淘汰（生产调用点 = prepareRun 每次 run 装配）；关时不触碰账本。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-ledger-eviction.test.ts
 */
import { describe, expect, it } from 'vitest';
import { BudgetAuthority } from '../src/services/governance/budget-authority.js';
import { BUDGET_LEDGER_IDLE_TTL_MS, ensureSessionBudget } from '../src/services/governance/session-governance.js';

const BUDGET = { tokens: 1000, costUnits: 100, toolCalls: 100, wallClockMs: 60_000 };
const SPEND = { tokens: 1, costUnits: 0, toolCalls: 1, elapsedMs: 500 };
const TTL = 1_000_000;

describe('R34-C1 · 预算账本空闲淘汰（pruneIdle）', () => {
  it('TTL 常量 = 24h（与契约 24h 过期同口径）', () => {
    expect(BUDGET_LEDGER_IDLE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it('只清空闲超过 TTL 的账本；活跃账本保留；返回清理条数且幂等', async () => {
    let clock = 1_000_000;
    const ba = new BudgetAuthority({ now: () => clock });
    ba.issueBudget('stale', BUDGET);
    ba.issueBudget('fresh', BUDGET);
    clock += 600_000;
    await ba.reserve('fresh', SPEND); // 续期 fresh
    clock += 500_000; // stale 空闲 1.1M > TTL；fresh 空闲 0.5M ≤ TTL
    expect(ba.pruneIdle(TTL)).toBe(1);
    expect(ba.hasBudget('stale')).toBe(false);
    expect(ba.hasBudget('fresh')).toBe(true);
    expect(ba.gateFor('stale', 'time.now', {})).toBeUndefined();
    expect(ba.pruneIdle(TTL)).toBe(0); // 幂等：再清 0 条
  });

  it('fail-closed：maxIdleMs 非有限 / 负数 → 不删（返回 0）', () => {
    let clock = 1_000_000;
    const ba = new BudgetAuthority({ now: () => clock });
    ba.issueBudget('s', BUDGET);
    clock += 10_000_000;
    expect(ba.pruneIdle(Number.NaN)).toBe(0);
    expect(ba.pruneIdle(Number.POSITIVE_INFINITY)).toBe(0);
    expect(ba.pruneIdle(-1)).toBe(0);
    expect(ba.hasBudget('s')).toBe(true);
  });

  it('六种活动都会续期：reserve / delegateBudget / recordVelocity / trip / clearWindow / probe', async () => {
    const ops: Array<[string, (ba: BudgetAuthority, id: string) => unknown]> = [
      ['reserve', (ba, id) => ba.reserve(id, SPEND)],
      ['delegateBudget', (ba, id) => ba.delegateBudget(id, { tokens: 1, costUnits: 1, toolCalls: 1, wallClockMs: 1 })],
      ['recordVelocity', (ba, id) => ba.recordVelocity(id, [0])],
      ['trip', (ba, id) => ba.trip(id)],
      ['clearWindow', (ba, id) => ba.clearWindow(id)],
      ['probe', (ba, id) => ba.probe(id)],
    ];
    for (const [name, op] of ops) {
      let clock = 1_000_000;
      const ba = new BudgetAuthority({ now: () => clock });
      ba.issueBudget('s', BUDGET);
      clock += 600_000;
      await op(ba, 's');
      clock += 600_000; // 活动后空闲 0.6M ≤ TTL；若未续期则 1.2M > TTL 会被清
      expect(ba.pruneIdle(TTL), `${name} 应续期`).toBe(0);
      expect(ba.hasBudget('s'), `${name} 后账本仍在`).toBe(true);
    }
  });
});

describe('R34-C1 · ensureSessionBudget 顺带淘汰（生产调用点）', () => {
  it('开关开：先淘汰空闲账本再签发/复用；开关关：不触碰账本', () => {
    let clock = 1_000_000;
    const ba = new BudgetAuthority({ now: () => clock });
    ba.issueBudget('old', BUDGET);
    clock += BUDGET_LEDGER_IDLE_TTL_MS + 1;
    expect(ensureSessionBudget(ba, 'new-session', true)).toBe(true);
    expect(ba.hasBudget('old')).toBe(false);
    expect(ba.hasBudget('new-session')).toBe(true);

    ba.issueBudget('old-2', BUDGET);
    clock += BUDGET_LEDGER_IDLE_TTL_MS + 1;
    expect(ensureSessionBudget(ba, 'ignored', false)).toBe(false);
    expect(ba.hasBudget('old-2')).toBe(true);
    expect(ba.hasBudget('ignored')).toBe(false);
  });
});
