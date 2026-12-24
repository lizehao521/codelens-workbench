/**
 * 分槽用量累计（纯模块，不落库、不发网络请求）。
 *
 * 为什么单独一个模块：Refine / Reasoner 的用量必须与「执行模型」的 usage 分开记，
 * 否则任务 token 预算会把槽位的额外调用也算进去（等于槽位偷偷吃执行预算）。
 * 这里只做纯累加，供 RunReport.slotCost 汇总；持久化由 run-state.service 负责。
 *
 * R-2「缺省路径不输出 slotCost」的判定在消费侧（run-state-report.ts 按调用计数/降级位），
 * 本模块只提供累加与数据结构，不判断是否启用槽位。
 */

import { finiteTokenCount } from '../../providers/usage-number.js';

export interface SlotUsage {
  promptTokens: number;
  completionTokens: number;
  /** 调用次数；超时/失败也算一次（上游已收到请求，成本已发生）。 */
  calls: number;
  durationMs: number;
}

export function emptySlotUsage(): SlotUsage {
  return { promptTokens: 0, completionTokens: 0, calls: 0, durationMs: 0 };
}

/**
 * 累加一次槽位调用；返回新对象，避免调用方误共享引用。
 *
 * R49-C3：token 口径 = **有限非负**，统一走 R47-C2 的 `finiteTokenCount`（单一事实源）。
 * 旧守卫只判 `Number.isFinite`：负值会**冲减**已累计的槽位用量（calls 仍加 1，账却变小），
 * 与 R46-C2 / R47-C1 / R47-C2 / R48-C1 已收口的同口径不一致。
 */
export function mergeSlotUsage(
  acc: SlotUsage,
  part: { promptTokens: number; completionTokens: number },
  durationMs: number,
): SlotUsage {
  return {
    promptTokens: acc.promptTokens + finiteTokenCount(part.promptTokens, 0),
    completionTokens: acc.completionTokens + finiteTokenCount(part.completionTokens, 0),
    calls: acc.calls + 1,
    durationMs: acc.durationMs + (Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0),
  };
}