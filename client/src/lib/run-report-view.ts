/**
 * 历史汇报卡的展示层清洗：**已废弃**的旧预算标签不再作为风险项展示。
 *
 * R2-C1（v2.80.1）：`成本超阈值` 已不是废弃标签 —— 服务端 R50-C3 把它接线成真实触发器
 * （`server/src/services/agent/run-state-report.ts:89` 命中 `costTokenThreshold` 即 push），
 * 契约见 `server/src/types/run-state.ts:217`。旧词表把它连同两条已废弃标签一起滤掉，
 * 导致「成本超阈值」徽标永远看不见（名实不符：服务端发、前端吞）。
 * 保留的两条是**真的**旧口径：预算已改走硬闸 + 自适应扩展历史，不再产这两个词。
 */
const LEGACY_BUDGET_TRIGGERS = new Set(['预算耗尽', '预算自适应']);

export function visibleTriggers(triggers: readonly string[]): string[] {
  return triggers.filter((trigger) => !LEGACY_BUDGET_TRIGGERS.has(trigger));
}
