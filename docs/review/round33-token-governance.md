# 轮 33 完整闭环记录 · token + 治理主题：治理层预算面最小可行启用（D-02 预算面）+ 回退计数回落（Q7）（v4 第 13 轮）

> 轮次：33（2026-12-23）· 协议 v4 第 13 轮 · 混合模式（诊断 → 2a 修复 / 增强）· 四拍完整闭环。
> 用户指示：32-36 五轮以 **token、治理** 为主题方向（每期授权自动推进 + 守护记录 + D4 新增判据重锚）。
> 主题落点：**治理层** D-02 预算面（`BudgetAuthority` 仍休眠：`issueBudget`/`reserve`/`probe`/`recordVelocity`/`delegateBudget` 生产 0 调用）→ 最小可行启用（保守开关 + 签发 + 执行后结算）；**token 计量面** Q7（resume 回退 `deleteAfter` 删消息但计数器不回落）→ 回落修复。
> 落盘：`docs/review/round33-token-governance.md`（本文件）、`docs/review/round33-vitest.json`（全量）、`CAPABILITY-LEDGER.md`（轮 33 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 33 节）。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 32 版）✓ ② 基线 typecheck ✓ / 全量 **495 文件 / 3950 用例全绿**（既有红 0）③ 轮次 33（用户点名 token、治理）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**能力账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1164 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R33-C3）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **740 / 现扫 740**，**drift 0 / missing 0 / added 0**（轮 32 added 2 已由 guardian `--apply` 重锚）。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R33-Q1 | 中 | `services/governance/budget-authority.ts` · **D-02 预算面** | `issueBudget` / `reserve` / `probe` / `recordVelocity` / `delegateBudget` **生产 0 调用**（检索只命中定义行）；`gateFor()` 在 4 处调用（`agent-loop:1276` / `approval:348` / `call-resolver:205,231`）恒返回 `undefined` → `applyBudgetGate` 原样透传 → 预算闸默认休眠（轮 32 明示留待后续轮次） | 治理层「预算守卫（A-15）」写了没人用（Dogfooding 空转） | C1：最小可行启用（开关默认保守 + 签发入口 + 执行后结算） |
| R33-Q2 | 中 | `governance/budget-gate.ts` + `agent-loop` / `executor` | 「只 `issueBudget` 不结算」= **假启用**：usage 恒 0 → `preflight` 恒 allow → `applyBudgetGate` 永不拦；`reserve` 无生产调用点 | 启用后看似有闸实则空转（假绿） | C1：执行器 `executeBatch` 每个 outcome 后 `reserve(sessionId, budgetToSpend(name,args))` 真结算（主路径 + resume 路径同一咽喉） |
| R33-Q3 | 中 | `memory/message.repository.ts:211` `deleteAfter` + `agent-loop.service.ts:451`（轮 32 Q7 入册） | resume 回退 `deleteAfter` 删消息（返回删除条数）但**不回落** `sessions.message_count` / `total_tokens` → 计数器只增不减；与 `bumpCounters` 只增口径同族 | token 计量漂移（回退重跑后 `sessions` 统计 > messages 表真实值） | C2：`deleteAfter` 返回 `{ removed, tokens }` + `agent-loop:451` 同款 `bumpCounters(-removed, -tokens)` + `bumpCounters` 负值夹取 |
| R33-Q4 | — | 剩余风险入册项（D-03 adapt-merge 非 .json 红线 / 3 protected 死导出 / 行数棘轮零余量（`agent-loop` 1543 / `executor` 754 / `runtime` 534 / `call-resolver` 450）/ plan 多 done / plan 分支默认关闭 / 人格提示词无运行时注入 / apiConsumers 105·36 近似） | 复核**无新证据**（读数与轮 32 一致） | — | C3 登记维持 |
| R33-Q5 | 信息（复核） | `tokenBudget` 观测新口径（轮 32 Q8） | `meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值；client 0 引用 | 下游按首档对比会误判 | C3 登记维持 |
| R33-Q6 | 信息（复核） | 治理启用语义边界（轮 32 Q11） | `GOVERNANCE_GATE_ENABLED` 默认 false；开启后 `type.check/code.check/test.run/eval.run/agent.verify`（`approvalMode='none'`）会被契约 ask 升 hard | 产品口径 | C3 登记维持 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R33-B1 | `session-governance.ts` | 预算面**无签发入口**：`ensureSessionBudget` 不存在，`GOVERNANCE_BUDGET_ENABLED` 不存在 → 无法按开关装配 | 启用无门 | C1 判据（开关默认 / on-off / 幂等不重置） |
| R33-B2 | `executor.service.ts` | 工具执行后**无结算钩子**（`ExecutorDeps` 无 `budgetAuthority`）→ 是否真消费零判据 | 假启用无法被发现 | C1 判据（执行后 usage 累加 + 预算耗尽后 gateway 真 `BUDGET_DENIED`） |
| R33-B3 | `message.repository.ts` `deleteAfter` + `session.repository.ts` `bumpCounters` | `deleteAfter` 只回条数、不回 token 合计；`bumpCounters` 无负值护栏（可出现负数） | 回退计量永远对不上账 | C2 判据（单测 `{removed,tokens}` + e2e resume 对账 + 夹取） |
| R33-B4 | `agent-loop.service.ts:451` | 回退点与计数器无对账判据（轮 32 只补了正向 4 处） | 计量缺口长期潜伏 | C2 判据（e2e resume 后 `message_count === COUNT(messages)`） |

**咬合闭环**：Q1↔B1/B2、Q2↔B2、Q3↔B3/B4、Q4/Q5/Q6↔巡检与入册。
**闸三问**：R33-C1 判据=`tests/governance-budget-enablement.test.ts`（5 例）；闸门=全量回归 + `check-file-size` + `assert-env-docs`（85=85）+ `config-prop-wiring`；账本=CAPABILITY-LEDGER §1 治理行 + §6 治理预算维护。R33-C2 判据=`tests/token-accounting-rewind.test.ts`（2 例：单测 + e2e）；闸门=全量回归 + `check-file-size`（agent-loop 零净增行）；账本=§6 计数维护（回退亦须回落）。R33-C3 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R33-C1 | 增强（接线 · D-02 预算面） | 空转 Q1/Q2 / 裸奔 B1/B2 | `session-governance.ts`、`run-assembly.ts`、`run-services.ts`、`executor.service.ts`、`config/env.ts`、`README.md` | 预算权威 0 生产调用 → 开关 `GOVERNANCE_BUDGET_ENABLED`（默认空=false）+ `ensureSessionBudget`（幂等：有账本复用不重置）+ `prepareRun` 装配期签发 + `executeBatch` 每个 outcome 后 `reserve` 结算（主路径 + resume 同咽喉） | `tests/governance-budget-enablement.test.ts` 5 例（默认 false / ensureSessionBudget 3 态 + 幂等 / prepareRun on-off / 执行后 usage 累加 / 耗尽后 gateway `BUDGET_DENIED`） | 写前备份 `codelens-run/backups/…` | 待办 |
| R33-C2 | 修复 | 空转 Q3 / 裸奔 B3/B4 | `memory/message.repository.ts`（`deleteAfter`）、`agent-loop.service.ts:451`、`memory/session.repository.ts`（`bumpCounters` 夹取） | 回退删消息不回计数器 → `deleteAfter` 返回 `{removed, tokens}`；回退点同款 `bumpCounters(-removed, -tokens)`；负值夹取 `MAX(0, …)` | `tests/token-accounting-rewind.test.ts` 2 例（单测 `{removed,tokens}` / e2e resume 后 `sessions` 计数器 = messages 真实值） | 写前备份 `codelens-run/backups/…` | 待办 |
| R33-C3 | 复核/登记 | 剩余风险 | — | D-03 / 3 protected 死导出 / 行数棘轮 / plan 多 done / plan 默认关闭 / 人格提示词注入 / apiConsumers / Q5 / Q6 → 维持；D4 740/740 drift 0 无待重锚 | 扫描器 `--selfcheck` 10/10；`reanchor-baseline --check` drift 0 | 不适用 | 已登记 |

> **行为变化声明（R33-C1）**：开关默认 **false** → 不签发预算账本、`gateFor()` 仍 undefined、`applyBudgetGate` 原样透传 → 所有既有行为逐字不变（向后兼容红线）。开启后：会话级默认预算 `DEFAULT_SESSION_BUDGET`（tokens 1,000,000 / costUnits 1,000 / toolCalls 1,000 / wallClockMs 3,600,000，估算口径）在 `prepareRun` 期签发（已有账本复用不重置）；每次工具执行后按 `budgetToSpend`（既有同口径）`reserve` 结算；耗尽/越界后 gateway 返回 `BUDGET_DENIED`。**契约面**沿用轮 32 的 `GOVERNANCE_GATE_ENABLED`（两开关独立）。
> **行为变化声明（R33-C2）**：仅 resume 回退路径（`resumeFromCallId`）触发；`deleteAfter` 返回结构变更（唯一调用方 = `agent-loop:451`，测试无调用方）；`bumpCounters` 仅在「会变负」时与旧实现不同（夹取到 0）。

---

## ③ 执行（逐张单红 → 绿）

### R33-C1 · 治理层预算面最小可行启用（增强/接线 · D-02 预算面）

- **红（判据先行）**：`tests/governance-budget-enablement.test.ts` 首跑 **5 failed**：`config.governanceBudgetEnabled` 为 `undefined`、`ensureSessionBudget is not a function`、`prepareRun` 开开关后 `hasBudget` 仍 false、执行后 `usage.toolCalls` 0≠1、gateway 未拒。既有基线 typecheck exit 0 / 495 文件 3950 用例全绿（既有红 0）。
- **落码**（逐文件）：
  - `server/src/config/env.ts`：schema 加 `GOVERNANCE_BUDGET_ENABLED: z.string().default('')`；`AppConfig` 加 `governanceBudgetEnabled: boolean`；`buildConfig` 加 `parseBool(env.GOVERNANCE_BUDGET_ENABLED)`（463 → 467 行，上限 469）。
  - `README.md`：env 表加 `GOVERNANCE_BUDGET_ENABLED` 行（84 → 85，`assert-env-docs` 85=85）。
  - `server/src/services/governance/session-governance.ts`：`DEFAULT_SESSION_BUDGET`（tokens 1,000,000 / costUnits 1,000 / toolCalls 1,000 / wallClockMs 3,600,000）+ `ensureSessionBudget(authority, sessionId, enabled = config.governanceBudgetEnabled)`——无权威/关 → false；已有账本 → true（**幂等：不重置已用**，否则预算可被无限刷新）；否则 `issueBudget` → true。
  - `server/src/services/agent/run-assembly.ts`：`prepareRun` 增 `ensureSessionBudget(deps.budgetAuthority, p.sessionId)`（与 R32-C1 `ensureSessionGovernance` 并列）；`buildToolExecutor` base 增 `budgetAuthority: deps.budgetAuthority`。
  - `server/src/services/agent/run-services.ts`：`ExecutorBase` Pick 增 `'budgetAuthority'`（`...base` 透传进 `ToolExecutor`）。
  - `server/src/services/tools/executor.service.ts`：`import { budgetToSpend, type BudgetAuthority }`；`ExecutorDeps` 增 `budgetAuthority?: BudgetAuthority`；`executeBatch` 的 outcome 收集循环改为带下标版本，每个有 outcome 的 item 后 `await this.deps.budgetAuthority?.reserve(item.toolCall.session_id, budgetToSpend(item.definition.name, item.args))`——**主路径（`executeBatchGuarded`）与 resume（`reExecuteStep`）同一咽喉**；未注入权威 / 未签发会话 → `reserve` 返回 null（空转跳过，不抛）。行数 **754/754**（裁 3 行尾部空白行 + 2 行新代码，棘轮内）。
  - 中途一次 **tsc 红**：`noUncheckedIndexedAccess` 判 `chunk[i]` 可能 undefined（3 个 TS18048）→ 改 `if (!outcome || !item) continue`（同行）→ **tsc exit 0**。
- **绿**：`tests/governance-budget-enablement.test.ts` **5/5**（默认 false / ensureSessionBudget 三态+幂等 / prepareRun on-off / 执行后 usage 同口径累加 / 耗尽后 gateway `BUDGET_DENIED`）；既有治理判据（governance-contract 16 / revocation 12 / budget 16 / enablement 10）无回归。

### R33-C2 · resume 回退（deleteAfter）计数器回落（修复 · token 计量面）

- **红（判据先行）**：`tests/token-accounting-rewind.test.ts` 首跑 **2 failed**：`deleteAfter` 返回 `number` ≠ `{ removed, tokens }`；e2e resume 后 `sessions.message_count` 7 ≠ 5（`total_tokens` 同理）。
- **落码**（逐文件）：
  - `server/src/services/memory/message.repository.ts`：`deleteAfter` 返回 `{ removed, tokens }`（`removed` = 被删行数；`tokens` = 被删行 `tokens` 合计，非有限值按 0）；无 messageId / 未命中 / tail 空 → `{ removed: 0, tokens: 0 }`；删除事务与顺序不变。
  - `server/src/services/memory/session.repository.ts`：`bumpCounters` SQL 改 `message_count = MAX(0, message_count + ?)` / `total_tokens = MAX(0, total_tokens + ?)`（负增量夹取到 0；正增量语义逐字不变）。
  - `server/src/services/agent/agent-loop.service.ts:451`（同行，**零净增行 1543/1543**）：`const rewound = this.deps.messages.deleteAfter(session.id, target.message_id); this.deps.sessions.bumpCounters(session.id, -rewound.removed, -rewound.tokens);`
- **绿**：`tests/token-accounting-rewind.test.ts` **2/2**（单测 `{removed,tokens}` + 夹取 / e2e resume 对账 `message_count === COUNT(messages)` 且 `total_tokens === SUM(tokens)`）。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/governance-budget-enablement.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-enablement.test.ts` | 钉住预算面启用五件事（默认开关 / ensureSessionBudget 幂等 / prepareRun 接线 / 执行器结算 / 预算闸真拒绝） | 5/5 绿；首跑 5 failed → 绿 |
| `server/tests/token-accounting-rewind.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/token-accounting-rewind.test.ts` | 钉住 `deleteAfter` 返回值契约 + 计数器负值夹取 + resume 回退 e2e 对账 | 2/2 绿；首跑 2 failed → 绿 |
| 既有治理 / 计量判据 | 全量 `vitest run` | 无回归（governance-* / token-* / executor / agent-loop-e2e） | 全绿 |

- 新增判据 2 文件 / +7 用例；全量 **495 文件 3950 用例 → 497 文件 3957 用例**（+2 文件 / +7 用例，failed 0 / pending 0）。
- 辅助脚本（`r33-find` / `r33-lines` / `r33-sizes` / `r33-tail` / `r33-slice` / `r33-patch`）已全部自删；账本改写走「配对 JSON + 唯一命中断言 + 写前备份（`codelens-run/backups/2026-12-23T07-32-41-469Z__CAPABILITY-LEDGER.md.bak`、`…07-33-19-562Z__…bak`）」。

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R33-C1 | 33 | 增强（接线 · D-02 预算面） | 空转 Q1/Q2 · 裸奔 B1/B2 | `GOVERNANCE_BUDGET_ENABLED` + `ensureSessionBudget` + `prepareRun` 接线 + `executeBatch` 结算（`reserve`） | 自用中（验用）：判据 5 例（含 `prepareRun` on-off 与 `runGateway` `BUDGET_DENIED`） | 验收绿（5/5，红 5 → 绿 5） |
| R33-C2 | 33 | 修复 | 空转 Q3 · 裸奔 B3/B4 | `deleteAfter` → `{removed,tokens}`；回退点 `bumpCounters(-removed,-tokens)`；`bumpCounters` 负值夹取 | — | 验收绿（2/2，红 2 → 绿 2） |
| R33-C3 | 33 | 复核/登记 | 剩余风险 | 维持（D-03 / 3 protected 死导出 / 行数棘轮 / plan 多 done / plan 默认关闭 / 人格注入 / apiConsumers / Q5 / Q6）+ D4 added 2 只提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `tsc` + `node ../scripts/build-hash.mjs`（cwd=server，等价 `npm run build --prefix server`） | 0 错；buildHash `unknown-1798010959416`（07:29:19Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round33-vitest.json` | **497 文件 / 1522 suites / 3957 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | **85=85**，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1229/1229 达标 / 0 越线（豁免 91；executor 754/754、agent-loop 1543/1543） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1166; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（11 路径） | **0/11 命中 protected**（baseline 740） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 740 / 现扫 742；drift 0 / missing 0 / added **2** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 33：新增 2 判据纳入 protected（governance-budget-enablement / token-accounting-rewind）"
```

> 前置 `--check`：drift 0 / missing 0 / added 2（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 33：导出 1166（+2：`ensureSessionBudget` / `DEFAULT_SESSION_BUDGET`）→ 死导出 3（全 protected）；全量 497 文件 / 3957 用例。
- §1 治理层行：状态改 **「契约面 + 预算面（执行结算）已启用（默认关）」**（熔断 / 委托面仍休眠）；入口列加 R33-C1 预算启用入口；生产调用点列补 `issueBudget`（经 `ensureSessionBudget`）与 `executeBatch` 的 `reserve` 结算；自用证据补 `tests/governance-budget-enablement.test.ts` 5 例。
- §4 扫描器 / 死导出 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 33。
- §5 新增「轮 33 · 治理预算面最小可行启用 + 回退计数回落（R33-C1..C3）」段；裁决登记 D-02 改「契约面（轮 32）+ 预算面执行结算（轮 33）均已启用（默认关；熔断 / 委托面维持休眠）」；补 `docs/review/round33-token-governance.md` 索引。
- §6 消息计数维护补「回退同样必须回落（R33-C2）」；新增「治理预算启用维护（R33-C1）」。

## 收口总结

轮 33（token + 治理主题）四拍闭环：**D-02 预算面从「维持休眠」推进为「最小可行启用」** —— 新增保守开关 `GOVERNANCE_BUDGET_ENABLED`（默认 false，零行为变化）+ `ensureSessionBudget` 签发入口（幂等不重置）+ `prepareRun` 装配期接线 + `executor.executeBatch` 执行后 `reserve` 结算（主路径与 resume 同一咽喉；未注入/未签发空转跳过）；**token 计量面 Q7 结算** —— `deleteAfter` 改返回 `{ removed, tokens }`、resume 回退点同款 `bumpCounters(-removed, -tokens)`、`bumpCounters` 负值夹取 `MAX(0,…)`。全量 **497 文件 / 3957 用例全绿**（+2 文件 / +7 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 2（只提案）；`check-protected` 0/11；账本已同步。

## 剩余风险（入册）

1. **治理预算面熔断 / 委托仍休眠**：`probe` / `recordVelocity` / `delegateBudget` 生产 0 调用（本轮只启用签发 + 执行结算；熔断样本采集与父子委托待后续轮次）。
2. **预算账本会话淘汰缺失**：`BudgetAuthority.ledgers` 为进程内 Map，会话结束 / 长期不用不清理（无 TTL / LRU）；开关默认关 → 当前零影响；开启后长驻进程需补淘汰（另立单）。
3. **结算在 gate 之后**：`applyBudgetGate` 在 gateway 处 preflight，`reserve` 在执行后结算；并行 chunk（4 并发）下同一 usage 快照可能放行多条后只结算前几条（超发窗口 ≤ 并发批大小）→ 登记知悉（下一轮可评估改为「执行前 reserve」）。
4. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
5. **3 protected 死导出**：维持（不可改）。
6. **行数棘轮零余量**：`agent-loop.service.ts` 1543/1543（本轮零净增）、`executor.service.ts` 754/754（本轮裁空行腾位）、`runtime.ts` 534/534、`call-resolver.ts` 450/450。
7. **plan 多 done 事件 / plan 分支默认关闭**：维持登记。
8. **人格提示词无运行时自动注入**：维持登记。
9. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
10. **Q5 `tokenBudget` 观测新口径**（`meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值）：维持登记。
11. **Q6 治理启用语义边界**：契约开关开启后 `type.check/code.check/test.run/eval.run/agent.verify` 会被契约 ask 升 hard（产品口径）；预算开关开启后会话级默认预算（宽松值）先于任何工具调用生效。
12. **D4 added 2**（本轮新判据）：待 guardian `--apply`（每期授权已覆盖）。
