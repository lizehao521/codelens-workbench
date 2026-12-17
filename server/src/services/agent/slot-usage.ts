/**
 * 分槽用量累计（纯模块，不落库、不发网络请求）。
 *
 * 为什么单独一个模块：Refine / Reasoner 的用量必须与「执行模型」的 usage 分开记，
 * 否则任务 token 预算会把槽位的额外调用也算进去（等于槽位偷偷吃执行预算）。
 * 这里只做纯累加，供 RunReport.slotCost 汇总；持久化由 run-state.service 负责。
 *
 * 另一个职责：回答「本次 run 是否启用了任一槽位」——这是 R-2 的裁决依据
 * （缺省路径不输出 slotCost，保证 run_report 逐字节可比）。
 */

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

/** 累加一次槽位调用；返回新对象，避免调用方误共享引用。 */
export function mergeSlotUsage(
  acc: SlotUsage,
  part: { promptTokens: number; completionTokens: number },
  durationMs: number,
): SlotUsage {
  return {
    promptTokens: acc.promptTokens + (Number.isFinite(part.promptTokens) ? part.promptTokens : 0),
    completionTokens: acc.completionTokens + (Number.isFinite(part.completionTokens) ? part.completionTokens : 0),
    calls: acc.calls + 1,
    durationMs: acc.durationMs + (Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0),
  };
}

/**
 * 是否启用任一槽位（R-2 判定口）。
 *
 * 只有 `active` 算启用：`degraded`（例如试用禁用、缺密钥）没有产生额外调用，
 * 不应让 run_report 多出 slotCost —— 否则「缺省零回归」在降级路径上被悄悄破坏。
 */
export function isAnySlotActive(...modes: Array<'disabled' | 'follow' | 'active' | 'degraded'>): boolean {
  return modes.some((mode) => mode === 'active');
}