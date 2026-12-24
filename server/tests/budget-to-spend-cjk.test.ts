/**
 * 判据 · 预算预扣 token 口径（R45-C1）。
 *
 * `budgetToSpend` 是治理预算的唯一换算口（gateway 预检 + 执行前原子预扣 + 未执行退款
 * 三处同源）。旧实现用 `Math.ceil(payload.length / 4)` 粗估 —— 对中文参数低估 ~4×
 * （与 DEBATE-C5 的 skill 注入预算同因：全库口径是 `estimateTextTokens`，CJK 1 token/字）。
 * 后果：中文工具调用（典型如 fs.write 的中文内容）在 token 维几乎不占预算，
 * 1M 默认预算下「预扣 → 熔断 → 拒」这条链条对中文形同虚设。
 *
 * 三条断言：① 中文下界；② ASCII 口径零漂移；③ 4096 上限保留。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/budget-to-spend-cjk.test.ts
 */
import { describe, expect, it } from 'vitest';
import { budgetToSpend } from '../src/services/governance/budget-authority.js';
import { estimateTextTokens } from '../src/services/agent/token-estimator.js';

describe('R45-C1 · budgetToSpend token 口径（CJK 1 token/字）', () => {
  it('中文参数不再按 len/4 低估：tokens ≥ 汉字数 且 == estimateTextTokens(payload)', () => {
    const content = '中'.repeat(100);
    const payload = JSON.stringify({ content });
    const spend = budgetToSpend('fs.write', { content });
    // ① 下界：100 个汉字至少 100 token（旧口径 ceil(114/4) = 29）
    expect(spend.tokens).toBeGreaterThanOrEqual(100);
    // ② 口径同源（未触顶时逐字相等）
    expect(spend.tokens).toBe(estimateTextTokens(payload));
    // ③ 旧口径被明确否掉：真 token 至少是 len/4 的两倍
    expect(spend.tokens).toBeGreaterThan(Math.ceil(payload.length / 4) * 2);
  });

  it('ASCII 参数保持 ~len/4（既有口径零漂移，protected 断言兼容）', () => {
    const args = { command: 'git status' };
    const payload = JSON.stringify(args);
    expect(budgetToSpend('sys.exec', args).tokens).toBe(Math.ceil(payload.length / 4));
    // protected governance-budget.test.ts:161 的锚点：空对象 = 1
    expect(budgetToSpend('fs.read', {}).tokens).toBe(1);
    // 类别维不变：net / exec / 普通
    expect(budgetToSpend('web.search', { q: 'x' })).toMatchObject({ costUnits: 1, toolCalls: 1, elapsedMs: 2000 });
  });

  it('4096 上限保留：超大中文参数触顶（不一口吃光预算），类别维不变', () => {
    const spend = budgetToSpend('fs.write', { content: '中'.repeat(5000) });
    expect(spend.tokens).toBe(4096);
    expect(spend).toMatchObject({ costUnits: 0, toolCalls: 1, elapsedMs: 500 });
  });
});
