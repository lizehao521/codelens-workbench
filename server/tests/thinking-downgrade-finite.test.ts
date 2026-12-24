/**
 * 轮 49 · R49-C2 判据：decideThinkingDowngrade 的数值口径 = **有限**（算不出比例就不降档）。
 *
 * 旧守卫只写 `if (p.tokenBudget <= 0) return null;`：
 *   · `tokenBudget = NaN` → `NaN <= 0` 为 **false** → 继续算 `used / NaN = NaN` →
 *     `NaN < ratio` 也是 **false** → 落进降档分支 → **无法计算比例反而触发降档**；
 *   · 同一次调用在 agent-loop 里还会记下 `ratio = 0`（`tokenBudget > 0 ? … : 0`）的
 *     降档记录，文案变成「预算使用 0% ≥ 90%」—— 自相矛盾的证据进 runReport。
 * 语义：非有限预算 = 无预算（不触发）；比例算不出来（NaN）= 不触发（fail-closed）；
 * `used = +Infinity`（真的爆表）仍触发（往省成本方向 errs）。
 *
 * 运行：cd server && node node_modules/vitest/vitest.mjs run tests/thinking-downgrade-finite.test.ts
 */
import { describe, expect, it } from 'vitest';
import { decideThinkingDowngrade } from '../src/services/agent/budget-downgrade.js';

const base = { enabled: true, ratio: 0.9, used: 900, tokenBudget: 1000, current: 2 as const };

describe('R49-C2 · 思考档位降档：非有限预算 / 非有限比例一律不触发', () => {
  it('tokenBudget = NaN → null（旧实现 NaN <= 0 为 false → 返回降档）', () => {
    expect(decideThinkingDowngrade({ ...base, tokenBudget: Number.NaN })).toBeNull();
  });

  it('used = NaN → null（旧实现 used / budget = NaN < ratio 为 false → 返回降档）', () => {
    expect(decideThinkingDowngrade({ ...base, used: Number.NaN })).toBeNull();
  });

  it('ratio = NaN → null（旧实现任何比较对 NaN 恒 false → 返回降档）', () => {
    expect(decideThinkingDowngrade({ ...base, ratio: Number.NaN })).toBeNull();
  });

  it('tokenBudget = Infinity → null（非有限预算按「无预算」，不触发）', () => {
    expect(decideThinkingDowngrade({ ...base, tokenBudget: Number.POSITIVE_INFINITY })).toBeNull();
  });

  it('used = +Infinity 仍触发（真的爆表 → 往省成本方向 errs）', () => {
    expect(decideThinkingDowngrade({ ...base, used: Number.POSITIVE_INFINITY })).toBe(1);
  });

  it('既有契约零漂移（899 不触发 / 900 触发 / 逐档下降）', () => {
    expect(decideThinkingDowngrade({ ...base, used: 899 })).toBeNull();
    expect(decideThinkingDowngrade({ ...base, used: 900 })).toBe(1);
    expect(decideThinkingDowngrade({ ...base, current: 1 })).toBe(0);
  });
});
