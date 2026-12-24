/**
 * RunBudgetRecord 的数值口径（轮 53 · R53-C2）：**有限非负** + kind 白名单。
 *
 * 为什么：`state.budget` 与 `state.cost` 是同一类「legacy / 篡改 state_json 会带进
 * 脏数字」的记录。R50-C1/C2 与 R52-C3 已把成本账收口为 `sanitizeCost`（13 个数值
 * 字段 + 投影侧同源），但预算记录（limit / used / atStep / triggeredAt）仍是**直读**：
 *  - legacy 行里 `used` 可能是 null（旧版把 NaN 落 JSON → null）→ `budgetReason`
 *    打出「null/40000 token」；
 *  - 负值 / ±Infinity 同样不被拦（`（-5/40000 token）`）；
 *  - 未知 `kind` 会让 `BUDGET_LABEL[kind]` / `BUDGET_STATUS_CODE[kind]` 变 undefined
 *    → 汇报卡出现「undefined在第 null 步触发」且 statusCode 缺字。
 *
 * 口径与 `finiteTokenCount`（providers/usage-number.ts）同源：只认有限非负，脏数字
 * 按 0。未知 kind = 不是可归因的预算记录 → 返回 null（不冒充「预算触顶」终态，
 * 回到按 finishReason 判定 —— fail-closed 的方向是「不把读不动的记录当闸门证据」）。
 */
import type { RunBudgetRecord } from '../../types/run-state.js';
import { finiteTokenCount } from '../../providers/usage-number.js';

const BUDGET_KINDS = new Set(['iterations', 'tool_calls', 'tokens', 'wall_clock']);

export function sanitizeBudgetRecord(record: RunBudgetRecord | null | undefined): RunBudgetRecord | null {
  if (!record || typeof record !== 'object') return null;
  if (!BUDGET_KINDS.has(record.kind)) return null;
  return {
    kind: record.kind,
    limit: finiteTokenCount(record.limit, 0),
    used: finiteTokenCount(record.used, 0),
    atStep: finiteTokenCount(record.atStep, 0),
    triggeredAt: finiteTokenCount(record.triggeredAt, 0),
  };
}
