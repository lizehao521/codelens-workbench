/**
 * RunState 成本账的数值口径（轮 50 · R50-C1/C2）：**有限非负**。
 *
 * `state.cost` 是汇报卡里每个 token / 调用数 / 时长的唯一来源（DL：「汇报卡里的
 * 每个数字都从 RunState 读，不在收尾时另起一套统计」）。写入侧
 * （`RunStateService.cost` / `addReviewCost` / `finish`）与投影侧
 * （`buildRunReport`）共用本函数，口径与 R47-C2 的 `finiteTokenCount` 同源：
 *
 *  - 脏数字（NaN / ±Infinity / 负数）一律按 0 —— 不得入账，也不得把汇报卡打成
 *    「token NaN」「耗时 NaN s」；旧实现 `JSON.stringify(NaN/Infinity)` 还会把
 *    账本写成 null（数字凭空消失，读侧 `null + x` 又变成另一笔数）；
 *  - `reasonerDegraded` 是布尔，只认 `=== true`（旧 data 缺省按 false）；
 *  - 缺字段（旧 state_json / `Partial` 部分写）按 0 补齐，形状归一化到完整记录。
 *
 * 为什么不直接改 `finiteTokenCount`：那是 usage 入口的「有限非负」标量口径；
 * 这里多了一层「记录形状 + 缺省字段」的归一化，且要一次覆盖 13 个数值字段。
 */
import type { RunCostRecord } from '../../types/run-state.js';
import { finiteTokenCount } from '../../providers/usage-number.js';

/** 归一化一条成本记录（允许缺省 / 部分字段：缺字段按 0）。 */
export function sanitizeCost(record: Partial<RunCostRecord> | null | undefined): RunCostRecord {
  const r = record ?? {};
  return {
    promptTokens: finiteTokenCount(r.promptTokens, 0),
    completionTokens: finiteTokenCount(r.completionTokens, 0),
    reviewPromptTokens: finiteTokenCount(r.reviewPromptTokens, 0),
    reviewCompletionTokens: finiteTokenCount(r.reviewCompletionTokens, 0),
    durationMs: finiteTokenCount(r.durationMs, 0),
    refinePromptTokens: finiteTokenCount(r.refinePromptTokens, 0),
    refineCompletionTokens: finiteTokenCount(r.refineCompletionTokens, 0),
    refineCalls: finiteTokenCount(r.refineCalls, 0),
    refineDurationMs: finiteTokenCount(r.refineDurationMs, 0),
    reasonerPromptTokens: finiteTokenCount(r.reasonerPromptTokens, 0),
    reasonerCompletionTokens: finiteTokenCount(r.reasonerCompletionTokens, 0),
    reasonerCalls: finiteTokenCount(r.reasonerCalls, 0),
    reasonerDurationMs: finiteTokenCount(r.reasonerDurationMs, 0),
    reasonerDegraded: r.reasonerDegraded === true,
  };
}
