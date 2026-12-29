# 缺陷池（Gene Pool）

> 按 v5.2 §14.5 建立。来源：docs/review/defects.jsonl（4 条）+ 后续轮次新增。
> 与 gate 的 X2L 存量热点分开：X2L 是结构债（代码热点），不是缺陷，见 `npm run review:debt`。

---

## 活跃条目（未闭合）

| ID | 轮次 | 类型 | 来源 | 摘要 | 复检日期 | 状态 |
|---|---|---|---|---|---|---|
| R68-STOPLOSS-1 | 68 | project-stoploss | 需求#止损窗口（v4.1 §13.1） | 30 天内本人主动打开干活 ≥8 次（不含自动巡检/自升级/定时任务）；非功能维护工时 ≤3 小时/周；≥1 外部使用方，或明确写『不做对外』并接受长期不达标。任一指标连续两个窗口不达标 ⇒ 冻结功能投入，转『方法论母版』 | 2027-01-25 | 待处理 |
| R68-R11-LEDGER-MIGRATION | 68 | deferred-ticket | 需求#v4.1 §8.1 迁移说明 | CAPABILITY-LEDGER.md 老行（六列口径，主表 107 行级）批量补『30 天调用次数』『替代成本』两格并同步 check:ledger L1 断言（当前仓库无独立 check:ledger 脚本，六列断言实际落在 server/tests/scripts/scan-capabilities.test.ts『含 v4 表头』用例）。本轮只判定不搬数据：新行已按八列口径登记（见账本轮 68 节）；三条写死规则对新行先行生效。 | 2027-01-25 | 待处理 |
| R69-D1-LEDGER-PERSISTENCE | 69 | deferred-ticket | 裸奔#E5（进程内 Map 重启归零） | BudgetAuthority.ledgers 为进程内 Map（budget-authority.ts:52），重启后 L1 治理账本归零。判定：单机本地工作台重启=新会话，可接受；真实 token 账单已持久化（messages.usage_json / sessions.total_tokens / fallback_usage），L2/L3 日预算不受重启影响。§0.5：谁用=仅本人；用多少=无观测；替代成本=低（DB 可回算）。 | 2027-01-25 | 待处理 |
| R69-D2-SPEND-ESTIMATE-CALIBRATION | 69 | deferred-ticket | 裸奔#E6（budgetToSpend 估算偏差） | budgetToSpend（budget-authority.ts:221-236）只估参数负载（estimateTextTokens(JSON args)，夹 [1,4096]），不含工具输出与真实耗时；单次偏差可达数倍、方向不定。会话 tokens 上限 1M + 单次夹 4096 吸收系统性风险；velocity 熔断走真实账单采样（noteTurnTokens）不受估算影响。§0.5：谁用=仅本人；用多少=无观测；替代成本=低（上限兜底）。校准需真实遥测，当前无观测。 | 2027-01-25 | 待处理 |

---

## 闭合条目

| ID | 闭合日期 | 闭合方式 |
|---|---|---|
| （暂无） | — | — |

---

## 统计

- 活跃：4
- 已闭合：0
- 结项率：0%（H3 不判 FAIL，只要求「载体存在且逐条有状态」）

---

## 口径说明

- **来源**：`docs/review/defects.jsonl`（4 条 JSONL 记录）
- **迁入规则**：id / round / kind / source / summary / recheck_date 原样迁入，不许改写摘要
- **状态**：`deferred` 统一转为「待处理」（含义是「延后待复检」，不是「已处理」）
- **X2L 排除**：gate 的 X2L 8 条为结构债，不混入缺陷池

---

*文件创建于轮 75，首次建立缺陷池载体。*
