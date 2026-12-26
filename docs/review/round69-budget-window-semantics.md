# 轮 69 · 预算时间窗语义结论（R69-C1 · 精炼 · 文档级 · 零行为变化）

> 来源：docs/review/round69-budget-window-order.md §二 E1–E6 + §三 R69-C1。
> 本文只固定**语义边界**，不改任何代码；所有行号为轮 69 实测（基线 commit 快照 = 本轮开工时工作区）。
> 守护方轮 68 Q3「窗口键与 TTL 解耦」建议基于「无日历窗」假设——该假设被本轮证伪（见 §2）。

## 1. 治理会话账本 = idle-TTL 窗（不是日历窗）

- `server/src/services/governance/session-governance.ts:34` `BUDGET_LEDGER_IDLE_TTL_MS = 24h`；
  `:38` 注释「幂等：已有账本直接复用（不重置已用——否则预算可被无限刷新）」；
  `:47` `pruneIdle(TTL)` 生产调用点（run-assembly.ts:75 → ensureSessionBudget）。
- `budget-authority.ts:68` reserve 即续期（touchedAt）；`:180-188` pruneIdle 只清「距上次活动 > TTL」的账本。
- **活跃会话永不过期、已用永不重置**；闲置 24h 后下次 run 重新签发（usage 从 0 起）。
  「floor(now/window) 窗口键」对本层不适用：它不是周期配额，是防内存泄漏的闲置淘汰。
- velocity 熔断窗 = **轮级滑动窗**（非时间窗）：`budget-authority.ts:27-29`
  `TOKEN_VELOCITY_WINDOW=4 / HIGH_RATIO=0.1 / MIN_SAMPLES=2`；`:109-118` noteTurnTokens。
- 契约 24h 过期 = **绝对期限窗**（签发时刻 + 24h，到期重签）：`contract-authority.ts:123`
  `expiresAt ?? now + 24*3600*1000`；消费点 `decision-audit.ts:186`（EXPIRED）、
  `permission-contract.ts:108`（isActive）、`contract-authority.ts` ensureRoot（过期重签 renewed=true）。

## 2. 日历窗存在（驳回「无日历窗」假设）

- **本地日窗**：`server/src/services/proactive/budget.service.ts:35-41` `localDayWindow`
  （[今日 00:00, 明日 00:00)），`:63-83` `readDailyBudget` 按 messages.tokens 当日合计判
  `ROUTINE_DAILY_TOKEN_BUDGET`（默认 50000，0=不限）。生产消费：routine.service.ts:142,150,178、
  work-proposal.service.ts:115,179。**这就是 daily 重置的日历窗**。
- **UTC 日窗**：`server/src/services/agent/fallback-budget.service.ts:75-77`
  `dayStart = Math.floor(now / DAY_MS) * DAY_MS`（正是 floor(now/window) 形态），SQLite
  fallback_usage 持久化、进程重启不丢；三级闸（全局日 token / per-IP 日 token / 单任务）+
  试用次数。生产消费：agent-loop.service.ts:291（reserve）、:594-596（perTask 覆盖）、
  :809（recordUsage，finally 收口含 partial）。仅兜底 Key 生效，BYOK 不闸。
- 结论：**治理会话账本层无日历窗（有意设计），但系统整体存在两种日历窗**。
  R69-C3「引入 windowKey」不立项：需要的地方已经有了，不需要的地方（idle-TTL 账本）加了反而破坏
  「不重置已用」防线。

## 3. 四层预算结构（谁管什么）

| 层 | 载体 | 窗口语义 | 计量口径 |
|---|---|---|---|
| L1 治理会话账本 | budget-authority.ts（进程内 Map） | idle-TTL 24h + velocity 4 轮滑窗 | budgetToSpend 估算（tokens=min(4096,max(1,estimateTextTokens(JSON args)))，budget-authority.ts:221-236）；LLM 真实用量只进熔断采样（noteTurnTokens），不进 usage.tokens |
| L2 兜底 Key 日预算 | fallback-budget.service.ts（SQLite） | UTC 日历窗 | 上游真实账单（usage.promptTokens+completionTokens，agent-loop:809） |
| L3 主动型日预算 | proactive/budget.service.ts（messages 表查询） | 本地日历窗 | 当日 messages.tokens 合计（含手动 run，有意） |
| L4 任务级硬闸 | loop-budget.ts checkTermination 等 | 单 run（迭代/墙钟/token） | RunState 累计（R51/R52 fail-closed 已收口） |

## 4. 重试与 partial 的计费边界（E3/E4）

- 工具层自动重试：executor.service.ts:501-523 runAttempt 递归，attempt===1 且 canAutoRetry
  （:530-537，幂等/GET/HEAD/mcp 安全闸）才重试一次；**预扣只在 executeBatch:214 发生一次**，
  重试不再 reserveForTool → 无重复扣（物理两次执行计一次预算，偏松方向，登记不处理）。
  任务级重试预算 5 次（executor.service.ts:42-44 canRetry/onRetryConsumed）。
- agent 层 partial：agent-loop.service.ts:1157-1161 catch 里 partialUsage 累加 + noteTurnTokens
  （R36-C2）；正常轮 :1179-1180 每轮采样。partialUsage 唯一产地 =
  providers/openai-compatible.adapter.ts:275（parseUpstreamSSE catch，P0-1）。
- provider 层丢弃路径（未覆盖，量级≈0）：postWithRetries（adapter:484-499）只重试
  UpstreamNetworkError（未拿到响应头 → 无 usage 可计）；key 轮换 ROTATE_ON_STATUS
  {401,402,403,429}（adapter:74）在**响应头阶段**换 key，discardResponseBody（:392,:471）
  丢弃错误体——这些请求未开始生成，token 计费≈0（prompt 是否计费依上游而定，无观测）。
  **不构成可观测的漏记缺口**；若上游对 4xx 请求计 prompt 费，属上游账单口径，本地无从取证。

## 5. 已知边界（登记不处理）

- pruneIdle 只删不记（budget-authority.ts:185）：淘汰前 usage 不留痕。但 L1 usage 是**估算口径**
  且真实 token 账单已持久化在 messages.usage_json / sessions.total_tokens / fallback_usage，
  跨窗审计可从 DB 回算 → 替代成本=低，R69-C2 不立项（见主日志轮 69 节 §0.5 三问）。
- 进程重启 L1 归零：单机本地工作台，重启=新会话；L2/L3 持久化不受影响 → R69-D1 deferred。
- budgetToSpend 估算 vs 实际：只估**参数负载**不含工具输出（输出经 observation-render 截断
  ≤OBSERVATION_MAX_TOKENS 回喂），单次偏差可达数倍但方向不定；L1 tokens 上限 1M、单次夹 4096，
  系统性风险被上限吸收 → R69-D2 deferred（校准需真实遥测，当前无观测）。