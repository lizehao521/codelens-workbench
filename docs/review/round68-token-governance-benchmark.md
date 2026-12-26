# 轮 68 · token 治理对标差距表（CodeLens ↔ 守护方基线 · v4.1 §四协议）

> 生成：轮 68（2026-12-26）· 执行单 `docs/review/round68-token-governance-order.md` §四。
> 分工：守护方给对标基线（5 个对标物），本表给「本项目现状（文件:行）+ 差距判定 + 本轮处理」。
> 规则：差距必须落到 `文件:行` 证据；「不处理」必须写替代成本档位（§0.5 口径：零=照原样干活 / 低=30 秒内补回 / 高=只能放弃）；
> **不把「我们也有个 budget 文件」当「已对标」**——逐条比的是做法，不是文件名。
> 证据采集：`docs/review/_r68_wiring.mjs` / `_r68_tests.mjs` / `_r68_bench_evidence.mjs` / `_r68_usage_chain.mjs`（全部只读探针，输出见轮 68 主日志）。

## 一、逐项对标表

| # | 对标物 | 对标做法（守护方基线） | 本项目现状（文件:行） | 差距 | 本轮处理 |
|---|---|---|---|---|---|
| 1 | OpenAI Usage/Costs API | 按 project/api_key/model 聚合 token 与美元；bucket_width 分桶；用量与成本两个端点分离 | **用量账已有**：逐消息 `usage_json` 落库（`server/src/services/memory/message.repository.ts:145,158`，schema `server/src/repositories/schema.ts:48`）+ 会话累计 `total_tokens`（`schema.ts:19`、`session.repository.ts:60,74`）+ run 级 13 字段成本记录（`server/src/services/agent/run-cost-caliber.ts:22-40` sanitizeCost，含执行/review/refine/reasoner 四路分账）。**成本（美元）账没有**：全仓 `costUnits` 只在预算守卫里作抽象单位（`server/src/services/governance/budget-guard.ts:16`「最小货币单位如分」；`budget-authority.ts:227-233` budgetToSpend 对 web/exec 类恒记 1、其余恒 0），无 model→单价表、无美元换算、无按时间桶聚合端点 | **部分**（用量✔ / 美元成本✘ / 时间分桶✘） | **不处理**（立 deferred 观察，不占本轮 ≤6 配额）。理由：BYOK 架构下账单在 provider 侧，本地美元账需要维护各 provider 价目表（易漂移）；替代成本=**低**（用户开 provider 控制台看账单，30 秒级）。写入 §二问题 1 交守护方复议 |
| 2 | Anthropic Token Counting API | 请求前预演计数（messages.count_tokens），不消耗配额，预算前置判定 | **预演位置对、精度是估算**：发请求前用字符启发式估 token（`server/src/services/agent/token-estimator.ts:17-42` estimateTextTokens，CJK 1 token/字）+ 上一笔真实账单做地板校准（`token-estimator.ts:98-110` latestPromptUsage → `context-manager.service.ts:137` `Math.max(estimated, latestPromptUsage(live))`）；预算 preflight 也在调用前（`server/src/services/governance/budget-guard.ts:97-124` preflight；`budget-authority.ts:139-146` reserveForTool 原子预扣）。**provider 侧 count API 未接**：全 server/src `count_tokens/countTokens` 0 命中（`_r68_bench_evidence.mjs` 实测） | **部分**（前置✔ / provider 精确计数✘） | **不处理**。理由：count API 本身要发网络请求（Anthropic 免费但有速率限制；OpenAI 无此端点需 tiktoken 本地库），且现有「估算+真实账单地板」已把误差收敛到安全方向（errs high）；替代成本=**低**（估算偏差由 latestPromptUsage 地板兜底）。写入 §二问题 2 |
| 3 | LiteLLM Proxy | 每 key/team max_budget + budget_duration（日/月时间窗）+ 超限拒绝；spend 落库可查 | **上限+超限动作已有**：四维 Budget（tokens/costUnits/toolCalls/wallClockMs，`budget-guard.ts:12-21`）+ preflight 分级 allow/degrade/pause/terminate（`budget-guard.ts:97-124`）+ 熔断（velocityBreaker `budget-guard.ts:135-143`）+ 委托衰减（attenuateBudget `budget-guard.ts:166-176`）。**时间窗语义不同**：会话账本只有「空闲 TTL 24h 淘汰后重签=用量清零」（`server/src/services/governance/session-governance.ts:33` BUDGET_LEDGER_IDLE_TTL_MS、`budget-authority.ts:180-189` pruneIdle），不是「日/月滚动窗口」；**spend 不落库**：ledgers 是进程内 Map（`budget-authority.ts:52`），重启即失；run 级用量另由 RunState 落盘（`run-state.service.ts:185-193` cost 写队列）但那是 run 口径不是会话预算口径 | **部分**（上限/拒绝✔ / 滚动时间窗✘ / 预算 spend 持久化✘） | **不处理**。理由：单人本地工作台，会话=自然预算窗，24h 空闲重签已覆盖「新的一天重新计费」的主场景；持久化预算账本需要 DB 迁移+并发恢复语义（改动面大）；替代成本=**低**（run 汇报卡已落盘每 run 用量，跨 run 汇总可手工加总）。写入 §二问题 3 |
| 4 | Helicone / Langfuse | 逐请求 span（prompt/completion token、cache hit、延迟、成本），可按 session 追溯 | **session/run 归属已通**：消息行带 session_id+seq+usage_json（`message.repository.ts:133-160` insertWithSeq）；run 级 SSE span 留痕（`agent-loop.service.ts:1200` recordSpan 注释段）+ 每轮 token 采样进熔断窗（`agent-loop.service.ts:1160,1180` noteTurnTokens）；槽位用量独立分账防混入执行预算（`server/src/services/agent/slot-usage.ts:1-44` 全文件，消费方 reasoner/refine-slot.service 各 2 处）。**缺**：cache hit 字段（全仓 usage 结构只有 promptTokens/completionTokens，`providers/upstream-sse-parser.ts:26,34-35`）；无独立 trace 查询 UI/端点（数据在 SQLite，查询靠 sessions.controller） | **部分**（归属✔ / cache-hit✘ / trace 视图✘） | **不处理**。理由：cache-hit 依赖 provider 返回 cached_tokens 字段（OpenAI 有、多数兼容端点没有），加了也常空；trace 视图属外循环新功能，按 §13.1 止损口径（外部使用方=不做对外）不优先；替代成本=**低**（sqlite 直查 messages.usage_json 即可复盘）。deferred 观察 |
| 5 | OpenTelemetry GenAI semconv | 标准属性名 gen_ai.usage.input_tokens / output_tokens / gen_ai.request.model / gen_ai.operation.name | **自有命名**：promptTokens/completionTokens（`providers/upstream-sse-parser.ts:26`、`types/run-state.ts` RunCostRecord、`message.repository.ts` usage_json 序列化），全 server/src `gen_ai.` 0 命中（`_r68_bench_evidence.mjs` 实测）；无 OTel exporter | **无**（未采用标准名） | **不处理**。理由：改字段名=破坏性契约变更（DB 存量 usage_json、SSE 事件、client 类型三处联动），收益只在「导出到外部 observability 工具」——而本项目已明确「不做对外」（defects.jsonl R68-STOPLOSS-1）；替代成本=**零**（不导出就没有任何损失）→ 按 §0.5 判断句「替代成本=零 → 也不该立项」，**不立项**，仅在本表登记差距事实 |

## 二、向守护方的对标问题（≤3，答不出写「无结论」）

1. **美元成本账**：BYOK 场景下本地维护 model→单价表必然滞后于 provider 调价。你们认为「本地美元账」值得做吗，还是应该只做「token 用量账 + 跳转 provider 账单链接」？（本项目现判：替代成本=低，不处理）
2. **provider 计数 API**：我们的估算已有「上一笔真实账单做地板」校准（token-estimator.ts:98）。引入 Anthropic count_tokens / tiktoken 的边际收益是否只剩首轮精度？对 OpenAI 系（无 count 端点）你们怎么补齐？
3. **预算时间窗**：LiteLLM 的 budget_duration 是滚动日/月窗。单人本地工作台用「会话 + 24h 空闲 TTL 重签」近似，是否存在你们见过的真实翻车场景（如长驻会话跨月累计吃穿预算）？若有，最小修补是什么？

## 三、结论摘要

- 5 项对标：**部分 4 / 无 1 / 已齐 0**。token 链的「计量→前置闸→归属→留痕」骨架与业界同构（这是轮 31-57 三十余轮治理的存量成果），差距集中在**美元定价、精确预计数、滚动时间窗、标准导出**四个「对外产品才必需」的面。
- 本轮 0 项「改」：全部差距的替代成本为 零/低，且项目止损口径已写「不做对外」——按 v4.1 §0.5「替代成本=零 → 不立项」与 §13.1「不按产品路线投入」，不为对标而对标。差距事实全部留档本表，供守护方复验与后续窗口复议。