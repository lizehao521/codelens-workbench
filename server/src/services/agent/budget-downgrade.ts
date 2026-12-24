/**
 * 片6 · 预算自动降档：执行用量逼近 token 预算时，把思考档位下调一档以压低后续成本。
 *
 * 安全约束（P-2 / P-3 / P-4）：
 * - 默认关闭（AGENT_BUDGET_DOWNGRADE_ENABLED=0）；关闭时恒返回 null，行为与既有的 clamp 完全一致。
 * - 只降「思考档位」，**不切模型**：decideModelDowngrade 恒 null（本期不做，U-03）。
 * - `used` 只含执行模型用量（prompt+completion），不含槽位 token，避免槽位开销挤占降档判定。
 *
 * 为什么独立成纯函数模块：决策规则可单测、无副作用、不读 config —— 调用方（主循环）
 * 才负责把结果写回内存与 RunState，这样「关闭态零回归」在调用点即可一眼证伪。
 */

export interface ThinkingDowngradeInput {
  /** 总开关；关闭时不降档。 */
  enabled: boolean;
  /** 触发比例（0~1）；`used / tokenBudget >= ratio` 即触发（含等号，P-3）。 */
  ratio: number;
  /** 已用 token（执行模型 prompt+completion，不含槽位）。 */
  used: number;
  /** 本 run 的 token 预算；<=0 视为无预算，不触发（同时避免除零）。 */
  tokenBudget: number;
  /** 当前思考档位（已 clamp 到 0~3）。 */
  current: 0 | 1 | 2 | 3;
}

/**
 * 决策是否把思考档位下调一档。
 * @returns 新档位（`current-1`，最低 0）；不触发时返回 null。
 */
export function decideThinkingDowngrade(p: ThinkingDowngradeInput): 0 | 1 | 2 | 3 | null {
  if (!p.enabled) return null;
  // R49-C2：数值口径 = **有限**（算不出比例就不降档）。旧守卫只判 `tokenBudget <= 0`：
  // NaN 预算（`NaN <= 0` 为 false）→ `used / NaN = NaN` → `NaN < ratio` 也是 false →
  // 反而落进降档分支（调用点还记下 ratio = 0 的降档记录，文案「预算使用 0% ≥ 90%」自相矛盾）。
  if (!Number.isFinite(p.tokenBudget) || p.tokenBudget <= 0) return null; // 非有限 / 非正 = 无预算
  if (p.current <= 0) return null; // 已到底：无可降
  // `!(比例 >= ratio)`：比例算不出来（used 或 ratio 是 NaN）一律不触发（fail-closed）；
  // `used = +Infinity` 真的爆表 → 触发（往省成本方向 errs）。
  if (!(p.used / p.tokenBudget >= p.ratio)) return null;
  return Math.max(0, p.current - 1) as 0 | 1 | 2 | 3;
}

/**
 * 预留：模型降档（切更便宜模型）。本期不实现 —— 恒返回 null。
 *
 * 保留签名是为了让调用方与未来实现同构，避免届时再改动决策点结构；
 * 现在返回 null 也保证「不切模型」是一条可断言的事实，而不是口头承诺（U-03）。
 */
export function decideModelDowngrade(_p: { enabled: boolean }): string | null {
  return null;
}