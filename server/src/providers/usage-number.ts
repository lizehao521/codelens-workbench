/**
 * 上游 usage 数字入口的数值口径（轮 47 · R47-C2）：**有限非负**。
 *
 * 上游是外部不可信数据：`{"prompt_tokens":-5}`（合法 JSON 的非法数值）与
 * `{"prompt_tokens":1e999}`（JSON.parse → Infinity）都不是账单。
 * 与 R46-C2 的 usage_json 读侧（`usageBySession`：有限非负）同口径——只认
 * `Number.isFinite(v) && v >= 0`，其余一律当「没给」，由调用方回落旧值 / 0。
 *
 * 为什么必须在入口挡：这些数字会进 agent-loop 的账本累计
 * (`usage.promptTokens += ...`) 与 `BudgetAuthority.noteTurnTokens` 的熔断采样窗——
 * 负样本到 `velocityBreaker` 直接 fail-closed 跳闸（整会话
 * `BUDGET_DENIED(circuit_open)`），Infinity 进 usage 汇总后于 `JSON.stringify`
 * 变成 null（账目凭空消失）。脏数据不得进账本。
 *
 * R48-C1：试用探测读侧（`TrialHealthService.readUsage` → `GET /agent/trial-status`
 * 的 `trialUpstream.health.tokens`）同口径复用本函数。
 */
export function finiteTokenCount(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}
