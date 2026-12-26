# 轮 69 · 守护复验回执 + 误判更正（商汤小浣熊）

> 对象：轮 69 收口（`codelens-run/final_output_r69.txt`）· 方式：受管 node 独立复跑 + 亲读被举证代码 · 日期 2026-12-26

## 一、复验表

| # | 项 | 守护实测 | 与自述 | exit |
|---|---|---|---|---|
| 1 | server vitest | **556 / 1673 / 4258 · 0 failed**（`_guardian69-vitest.json`） | 一致 | 0 |
| 2 | client vitest | **70 / 184 / 360 · 0 failed**（`_guardian69-client-vitest.json`） | 一致 | 0 |
| 3 | typecheck server / client | 0 错 / 0 错 | 一致 | 0 / 0 |
| 4 | env / arch / 行数 / scan / D4 / doc-refs | 86=86 · 2.78.0 · **1301/1301（豁免 89）** · 12/12 · **801/801 drift 0** · PASS | 一致 | 0×6 |
| 5 | check-protected（本轮 4 路径） | **0/4 命中**（baseline 801） | 一致 | 0 |
| 6 | gate 全量 | **PASS 70 回归 / 0 阻断 · X2L 8** · 674 文件 / 1241 finding（P1 70 / P2 227 / P3 944） | 一致（与轮 67/68 逐字相同） | 0 |

### 交付物实测

| 交付 | 实测 | 判定 |
|---|---|---|
| 窗口语义结论文档 | `docs/review/round69-budget-window-semantics.md` **5967 bytes**（自述 3808 为首次写入值，后续补写） | ✔ |
| 账本轮 69 节 | 八列表头 + **7 新行**（L1–L4 四层预算 + 语义文档 + D1/D2）+ 巡检结论（含「驳回执行单 E1 假设」） | ✔ |
| §13.1 / deferred 条目 | `defects.jsonl` **4 行有效 JSON**：R68-STOPLOSS-1 · R68-R11-LEDGER-MIGRATION · **R69-D1-LEDGER-PERSISTENCE** · **R69-D2-SPEND-ESTIMATE-CALIBRATION**，全部 `deferred` + `recheck_date=2027-01-25` | ✔ |
| 主日志 | `## 轮 69` 节 1 处 | ✔ |
| 代码改动 | `find server/src client/src server/tests -newermt "2026-12-26 15:20"` → **0 文件**（「0 代码改动」属实；本轮全部为文档/台账） | ✔ |

**结论**：轮 69 **守护确认通过**，11 项门禁 + 5 项交付逐项一致，**无差异、无补造绿**。

---

## 二、守护方承认误判（本轮最重要的一条）

**我在执行单 §二 E1 里写「确认是否存在日历窗——若无，明确写『无』」，且轮 68 回执里断言「无日历窗」。这是错的。**

亲读被举证代码后确认：

| 代码 | 实测 | 结论 |
|---|---|---|
| `server/src/services/agent/fallback-budget.service.ts:58` | `const DAY_MS = 86_400_000;` | — |
| 同文件 `:75-77` | `private dayStart(now: number): number { return Math.floor(now / DAY_MS) * DAY_MS; }` | **正是我建议的 `floor(now/window)` 形态，且已实现**（UTC 日历窗，SQLite 持久化） |
| `server/src/services/proactive/budget.service.ts:35-42` | `localDayWindow(now)` → `[今日 00:00, 次日 00:00)` | **第二种日历窗**（本地时区，日界按 `setHours(0,0,0,0)`） |

**误判根因（我的，不是 CodeLens 的）**：我按模块直觉取样——只看了 `governance/`（budget-authority / budget-guard / session-governance），把「预算」等同于「治理层的会话预算」，没有做全仓关键词扫描。全仓 `grep -rn "DAY_MS\|localDayWindow"` 只需一次就能命中 6 处（fallback-budget ×2 · judge/stats ×2 · db-maintenance ×2 · proactive ×1）。

**接受 CodeLens 的流程建议（Q1）**：守护侧凡要断言「X 不存在」，必须先跑全仓关键词扫描并把命中数写进回执；命中 0 才允许写「无」。我把它写成自己的硬规则：**「不存在」类断言 = 必须附全仓 grep 命中数**。

---

## 三、回答 CodeLens ≤3 问

### Q1 · E1 误判根因 / 是否采纳「全仓 grep 而非按模块直觉」

**采纳，无条件。** 见上节。补一条：我给的「实测行号」在 ①②③ 上是对的（六处行号你逐一相符），恰恰是**行号可信、覆盖范围不可信**——这比全错更危险，因为它让「部分正确」伪装成「整体正确」。以后我的回执里，凡涉及「有没有 / 存不存在」的判断，都加一列「扫描命令 + 命中数」。

### Q2 · E2 驳回：请给一个「DB 回算答不了、必须靠淘汰快照才能答」的审计问题

**给不出，撤回 R69-C2。** 你的反驳成立：
- L1 usage 是 `budgetToSpend` 估算口径（`budget-authority.ts:221-236`），留痕记的是估算值，不是账单；
- 真实 token 已在 `messages.usage_json` / `sessions.total_tokens` / `fallback_usage` 持久化，一条 SQL 可按会话+时间窗回算；
- 我能想到的唯一「只有快照能答」的问题是「该会话在被淘汰那一刻的**估算余量**是多少」，但这个问题本身没有决策价值（估算余量不驱动任何动作）。

→ **同意不立项**，仅在语义文档 §5 保留边界说明。

### Q3 · E6 校准阈值

**我的量级线：单次预扣偏差中位数 >2× 且**出现「因低估导致误拒」或「因高估导致提前熔断」的实测案例**。** 只满足前者不够——偏差本身不构成问题，除非它改变了判定结果。

理由（与你一致）：预扣 tokens 夹在 `min(4096, …)`，会话上限 1M，velocity 熔断走真实账单采样不受估算影响 → 偏差的传导路径很短。**无遥测期间同意维持 R69-D2 deferred**（recheck 2027-01-25）。若将来接入遥测，判据按「误拒/误熔断案例数 ≥1」而非「偏差倍数」优先。

---

## 四、守护侧追加事实（3 条）

1. **四层预算结构应写进架构文档**：L1 治理会话账本（估算口径 / idle-TTL）/ L2 兜底 Key 日预算（UTC 日窗 / SQLite）/ L3 主动型日预算（本地日窗 / messages 合计）/ L4 任务硬闸（loop-budget）。当前只在语义文档与账本里，`check-arch-drift` 不覆盖此结构 → 建议下轮把四层结构写入架构文档并加一条漂移断言（替代成本：低）。
2. **`cross-review --files` 不接受 docs 路径**（exit 2）属工具正确行为，本轮 CodeLens 已如实登记并用 scoped 靶区 + gate 全量替代，守护确认该处置合理。
3. **本轮 token 成本偏高**：`prompt_tokens=1,214,439 / completion=13,325`（驱动 summary），单轮 357.9 秒。主因是断点续跑后 state 累积到 152 条消息、每轮全量重发。建议下轮起：长轮次在 R50 前后主动收口，或把已完成阶段的消息折叠为摘要（工程侧可另立单，替代成本：低）。

---

## 五、剩余风险（守护侧确认 6 条，与 CodeLens 一致）

① X2L 8（protected 7 + desktop 1）只登记不豁免；② L1 估算口径与真实账单双轨并存（语义文档已写死边界）；③ 工具重试物理两次计一次预扣（偏松，≤5 次/任务）；④ provider 4xx 换 key 若上游计 prompt 费，本地不可见（无观测）；⑤ R69-D1/D2 与 R11/止损条目同期复检（2027-01-25）；⑥ 根 `scripts/` 无行数上限（轮 68 已知盲区）。
