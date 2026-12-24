# 轮 36 完整收口总结 · token + 治理主题：硬限瘦身计入 tools schema + partialUsage 熔断采样 + 执行抛错退款（v4 第 16 轮 · 32-36 五轮收官）

> 轮次：36（2026-12-23）· 协议 v4 第 16 轮（32-36 token、治理五轮最后一轮）· 混合模式（诊断 → 2a 修复 / 增强）· 四拍完整闭环。
> 用户指示：32-36 五轮以 **token、治理** 为主题方向（每期授权自动推进 + 守护记录 + D4 新增判据重锚）。
> 主题落点：轮 36 在 token 计量面抓到**新假绿**（80% 硬限瘦身把 provider tool schema 从估算里抹掉 → `overBudget` 恒假）、在治理熔断面抓到**新漏采样**（`partialUsage` 分支不进 token-velocity 窗口）、在预扣面抓到**新悬空扣费**（`executeOne` 抛错后预扣无人退回）。
> 落盘：`docs/review/round36-token-governance.md`（本文件）、`docs/review/round36-vitest.json`（全量 507 文件 / 3997 用例）、`CAPABILITY-LEDGER.md`（轮 36 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 36 节）。临时辅助脚本（`_r36_slice` / `_r36_grep` / `_r36_tail`）收口自删；未写 `.self-upgrade/`；`check-protected` **0/7**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 35 版）✓ ② 基线 typecheck exit 0 / 全量 **504 文件 / 3988 用例全绿**（既有红 0）③ 轮次 36（用户点名 token、治理，五轮收官）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1170 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R36-C4 复核）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **749 / 现扫 749**，drift 0 / missing 0 / added 0（轮 35 的 added 4 已由 guardian 重锚）。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R36-Q1 | **高** | `agent/context-manager.service.ts:186` + `agent/token-estimator.ts::applyContextBudget` | 75% 压缩触发与 occupancy 用 `estimateMessagesTokens(messages, tools)`（含 provider tool schema）；但 80% 硬限瘦身调 `applyContextBudget(messages, hardLimit)` **不透传 tools**，且 `applyContextBudget` 内部两次 `estimateMessagesTokens(messages)` 也没有 tools 口子 → 瘦身后 `estimated` 被抹掉 tools（native 每轮数千 token）→ `overBudget`（`estimated > hardLimit`）**恒假**、`occupancy` / `context_notice.estimatedTokensAfter` 偏低 → 超窗请求照常发往上游（400），「硬限中止」形同虚设 | 硬限闸假绿（真超窗不拦） | C1：`applyContextBudget` 增 `options.tools` 并两处透传 + context-manager 调用带 `{ tools }` |
| R36-Q2 | 中 | `agent/agent-loop.service.ts:1158-1161`（`runTurn` catch 的 partial 分支） | `err.partialUsage`（上游已计费后断流/中止：adapter:373 挂载）只累加进 `usage`，**不调** `noteTurnTokens` —— R35-C1 熔断采样只挂在成功返回的 turn 上 → 「连续大用量后断流/中止」的轮次在 token-velocity 窗口里是空白，半途被中止的高消耗 run 永不跳闸 | 熔断盲区（漏采样） | C2：partial 分支同行追加 `noteTurnTokens(session.id, partial.promptTokens + partial.completionTokens)` |
| R36-Q3 | 中 | `tools/executor.service.ts`（`executeBatch` 的 `await this.executeOne(item, signal)`） | R35-C3 只对 `outcome.notExecuted` 退款；`executeOne` 若抛异常（如审批服务内部故障）→ `Promise.all` 整体 reject，`reserveForTool` 已扣的 tokens/toolCalls 没有任何路径退回 → **悬空扣费**（一次没走完的调用白吃会话预算） | 预算假消耗（异常路径） | C3：`.catch(async (err) => { await refundForTool(...); throw err; })`（行为不变：仍 reject） |
| R36-Q4 | — | 剩余风险入册项（`delegateBudget`/`delegateFor`/`attenuateBudget` 休眠 · 熔断即终止 run 未加 · 阈值调用方口径 · D-03 红线 · 3 protected 死导出 · 行数棘轮零余量 · plan 多 done & 默认关闭 · 人格注入 · apiConsumers 近似 · Q5/Q6 口径 · 预扣被拒即停批次） | 复核**无新证据**（读数与轮 35 一致；`delegate*` 仍 0 生产调用经 grep 复核） | — | C4 登记维持 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R36-B1 | `token-estimator.ts::applyContextBudget` / `truncateTextToTokens` / `oldestToolExchange` | 80% 硬限瘦身内核 **0 判据**（全 `server/tests` grep `applyContextBudget` / `overBudget` / `CONTEXT_HARD_LIMIT` / `droppedToolGroups` = **0 命中**）→ Q1 的 tools 被抹掉长期不可见 | 瘦身窄门无人守 | C1 判据（纯口径 3 + 行为 3） |
| R36-B2 | `agent-loop` partial 分支 | 「半途失败的部分用量进熔断窗口」无任何行为判据/静态护栏 | 熔断盲区长期潜伏 | C2 判据（e2e：hang+abort → 窗口 [130,562] → open；+ 静态护栏） |
| R36-B3 | `executor.executeBatch` | 「执行抛错」与「未执行」的退款区分无判据 | 悬空扣费无回归锁 | C3 判据（reject 语义不变 + usage 归零） |

**咬合闭环**：Q1↔B1（tools 抹掉 ↔ 瘦身 0 判据：C1 先钉红 4 failed → 修 → 6/6）；Q2↔B2（partial 不采样 ↔ 无判据：C2 先红 2 → 修 → 2/2）；Q3↔B3（抛错悬空扣费 ↔ 无判据：C3 先红 1（usage 停在 `{tokens:1, toolCalls:1, elapsedMs:500}`）→ 修 → 1/1）；Q4↔账本巡检入册。

**闸三问**：R36-C1 判据=`tests/context-budget-tools.test.ts`（6 例）；闸门=全量回归 + `check-file-size` + `check-protected`；账本=CAPABILITY-LEDGER §1 治理行 / §5 轮 36 段 / §6 token 计量维护。R36-C2 判据=`tests/token-velocity-partial-usage.test.ts`（2 例：e2e + 静态护栏）；闸门=全量回归 + `check-file-size`（agent-loop 零净增行）；账本=§6 熔断采样口径。R36-C3 判据=`tests/governance-budget-throw-refund.test.ts`（1 例）；闸门=全量回归 + `check-file-size`（executor 零净增行）；账本=§6 治理预算维护（退款口径补「抛错也退」）。R36-C4 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R36-C1 | 修复 | 空转 Q1 / 裸奔 B1 | `agent/token-estimator.ts`（`applyContextBudget` options 加 `tools`；两处 `estimateMessagesTokens(messages, options.tools)`）、`agent/context-manager.service.ts:186`（`applyContextBudget(messages, hardLimit, { tools })`） | 硬限瘦身丢 tools → overBudget 恒假 → 计入 tools 后 真判超限；不传 tools 旧口径逐字不变 | `tests/context-budget-tools.test.ts` 6 例（纯口径 3 + buildView 行为 3） | 写前备份 `codelens-run/backups/20261223-175921…`（token-estimator / context-manager） | **验收绿**（红 4 → 绿 6） |
| R36-C2 | 增强 | 空转 Q2 / 裸奔 B2 | `agent/agent-loop.service.ts`（`runTurn` catch 的 `if (partial)` 块，同行追加，行数零净增） | partialUsage 只进 usage 总数不进熔断窗口 → 同行补 `noteTurnTokens` | `tests/token-velocity-partial-usage.test.ts` 2 例（e2e hang+abort → circuitState open；静态护栏） | 写前备份 `…180113…`（agent-loop） | **验收绿**（红 2 → 绿 2） |
| R36-C3 | 增强 | 空转 Q3 / 裸奔 B3 | `tools/executor.service.ts`（`executeBatch` 的 `executeOne` 加 `.catch(async (err) => { await refundForTool(...); throw err; })`，零净增行） | executeOne 抛错 → 预扣悬空 → 退款（仍 reject，错误语义不变） | `tests/governance-budget-throw-refund.test.ts` 1 例 | 写前备份 `…180142…`（executor） | **验收绿**（红 1 → 绿 1） |
| R36-C4 | 复核/登记 | Q4 剩余风险 | — | 复核维持 + D4 added 3 只提案 | `scan-capabilities --selfcheck` 10/10；`reanchor --check` drift 0 / added 3 | 不适用 | 已登记 |

> **行为变化声明（R36-C1）**：`applyContextBudget` 新增可选 `options.tools`（缺省 undefined = 旧口径逐字不变）。`ContextManager.buildView` 的 80% 硬限判定此前漏算 provider tool schema；修复后 `estimatedTokens` / `occupancy` / `overBudget` / `context_notice.estimatedTokensAfter` 与 75% 压缩触发同口径（含 tools）。仅当 tools 撑爆硬限时可观察差异：`overBudget` 由假变真（loop 中止本轮并给 resumeHint，不再把超窗请求发上游）。
> **行为变化声明（R36-C2）**：`runTurn` 的 `err.partialUsage` 现在同时采样进 `BudgetAuthority` token-velocity 窗口（与成功 turn 同口径）。仅当 `GOVERNANCE_BUDGET_ENABLED` 开启且会话已签发账本、且窗口累计至 ≥2 样本过半高消耗时跳闸（同 R35-C1 语义）；开关默认关 / 未签发 = 行为逐字不变。
> **行为变化声明（R36-C3）**：`executeBatch` 中 `executeOne` 抛错时新退款（预扣退回）；错误仍原样抛出（reject 语义不变）。未注入权威 / 未签发 → 不变。

---

## ③ 执行（逐张单红 → 绿）

### R36-C1 · 硬限瘦身计入 tools schema（修复 · 6 例）

- **红证**：先落 `tests/context-budget-tools.test.ts` → 首跑 **4 failed / 2 passed**：
  - 纯口径：`applyContextBudget(..., { tools })` 返回 `estimatedTokens=5` ≠ `estimateMessagesTokens(messages, tools)=1045`；
  - 超大 tools（8000 字符）limit 500：返回 146（应 > 500）；
  - `buildView` + tools 撑爆 80% 硬限：`overBudget=false`（应 true）；
  - 瘦身后 `estimatedTokens=10`（应 > 800）。
  - 2 passed = 「不传 tools 旧口径不变」+「tools 很小不误判」。
- **落码**：
  - `token-estimator.ts`：`applyContextBudget` 的 `options` 增 `tools?: unknown`；两处 `estimateMessagesTokens(messages)` → `estimateMessagesTokens(messages, options.tools)`（含 while 循环内重算）。
  - `context-manager.service.ts:186`：`applyContextBudget(messages, hardLimit, { tools })`（+注释）。
- **绿**：`tests/context-budget-tools.test.ts` **6/6**（中途一次修测试自身——`keepTail=8` 下 12 条消息找不到可丢弃的 tool 往返组，改 6 组后 `droppedToolGroups > 0` 成立）。

### R36-C2 · partialUsage 采样进熔断窗口（增强 · 2 例）

- **红证**：先落 `tests/token-velocity-partial-usage.test.ts` → **2 failed**：
  - e2e：预算 1000（高线 100）+ 预置 1 个高消耗样本 130（closed）→ FakeLlm `{hang:true}`（usage 555/7 后 stall）→ `delta` 时属主令牌 `POST /agent/abort` → `done.finishReason='aborted'` → `circuitState` 仍 **'closed'**（应 'open'）；
  - 静态护栏：`runTurn` 的 partial 分支未含 `noteTurnTokens(session.id, partial.promptTokens + partial.completionTokens)`。
  - 首跑曾 403（abort 需 `X-Device-Token`，X2 属主校验）→ 改直连 fetch 带令牌后得到预期红。
- **落码**：`agent-loop.service.ts` 的 `if (partial) {` 块内：`usage.completionTokens += partial.completionTokens; this.deps.budgetAuthority?.noteTurnTokens(session.id, partial.promptTokens + partial.completionTokens);`（同行追加，**行数零净增**，agent-loop 1543/1543）。
- **绿**：**2/2**（窗口 [130, 562] → 2/2 → open）。

### R36-C3 · executeOne 抛错退款（增强 · 1 例）

- **红证**：先落 `tests/governance-budget-throw-refund.test.ts` → **1 failed**：`hasSessionGrant` 抛 `boom-approval` → `executeBatch` 已 reject，但 `usageOf` 停在 `{tokens:1, costUnits:0, toolCalls:1, elapsedMs:500}`（悬空扣费）。
- **落码**：`executor.service.ts` `executeBatch`：
  `const outcome = await this.executeOne(item, signal).catch(async (err) => { await this.deps.budgetAuthority?.refundForTool(item.toolCall.session_id, item.definition.name, item.args); throw err; });`（**行数零净增**，executor 753/754）。
- **绿**：**1/1**（reject 语义不变 + `usageOf` 归零）。

### R36-C4 · 复核 / 登记

- `scan-capabilities --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1170 → 死导出 **3** 全 protected）；
- `check-protected` 7 路径 **0/7**；`reanchor --check`：基线 749 / 现扫 752，**drift 0 / missing 0 / added 3**（= 本轮 3 份新判据，只提案）；
- `delegateBudget` / `delegateFor` / `attenuateBudget` 经 grep 复核仍**生产 0 调用**（休眠维持，需子代理/委托链产品入口，另立单）。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/context-budget-tools.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/context-budget-tools.test.ts` | 硬限瘦身计入 tools schema（纯口径 + buildView 行为） | 6/6 绿（红证 4 failed） |
| `server/tests/token-velocity-partial-usage.test.ts` | 同上（替换文件名） | partialUsage 采样进熔断窗口（e2e hang+abort + 静态护栏） | 2/2 绿（红证 2 failed） |
| `server/tests/governance-budget-throw-refund.test.ts` | 同上 | executeOne 抛错 → 预扣退回 | 1/1 绿（红证 1 failed） |
| 既有 token / 治理判据（token-estimator / context-manager / governance-budget-* / agent-loop-e2e 等） | 全量 `vitest run` | 无回归 | 全绿 |

- 新增判据 3 文件 / **+9 用例**；全量 **504 文件 3988 用例 → 507 文件 3997 用例**（failed 0 / pending 0）。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R36-C1 | 36 | 修复 | 空转 Q1 · 裸奔 B1 | `applyContextBudget` 增 `options.tools` + 两处透传 + context-manager `{ tools }` | 自用中（验用）：判据 6 例 | 验收绿（红 4 → 绿 6） |
| R36-C2 | 36 | 增强 | 空转 Q2 · 裸奔 B2 | `runTurn` partial 分支同行 `noteTurnTokens` 采样 | 自用中（验用）：判据 2 例（e2e + 静态护栏） | 验收绿（红 2 → 绿 2） |
| R36-C3 | 36 | 增强 | 空转 Q3 · 裸奔 B3 | `executeBatch` `executeOne` `.catch` 退款后 rethrow | 自用中（验用）：判据 1 例 | 验收绿（红 1 → 绿 1） |
| R36-C4 | 36 | 复核/登记 | Q4 剩余风险 | 维持 + D4 added 3 只提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1798020532241`（10:08:52Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round36-vitest.json` | **507 文件 / 1548 suites / 3997 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | **85=85**，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | **1239/1239 达标 / 0 越线**（豁免 91；agent-loop 零净增、executor 零净增） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1170; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（7 路径） | **0/7 命中 protected**（baseline 749） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 749 / 现扫 752；drift 0 / missing 0 / **added 3** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 36：新增 3 判据纳入 protected（context-budget-tools / token-velocity-partial-usage / governance-budget-throw-refund）"
```

> 前置 `--check`：drift 0 / missing 0 / added 3（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 36（导出 1170 → 死导出 3 全 protected；全量 507 文件 / 3997 用例）。
- §1 治理层行：生产调用点补「R36-C2 partialUsage 采样（`runTurn` catch 同行 `noteTurnTokens`）+ R36-C3 抛错退款（`executeBatch` `.catch` → `refundForTool` + rethrow）」；判据清单补 3 文件 / +9 例（共 22 例治理预算判据）。
- §4 扫描器 / 死导出 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 36（check-protected 0/7；reanchor 749/752 added 3；1239/1239；1170 导出）。
- §5 新增「轮 36 · token + 治理：硬限瘦身计入 tools + partialUsage 熔断采样 + 抛错退款（R36-C1..C4）」段。
- §6 token 计量维护：80% 硬限瘦身必须透传 `tools`（`applyContextBudget(messages, hardLimit, { tools })`）；熔断采样含 `partialUsage`；预扣退款含「executeOne 抛错」。

---

## 收口总结

轮 36（token + 治理主题 · **32-36 五轮收官**）四拍闭环：**硬限瘦身计入 tools schema**（`applyContextBudget` 增 `options.tools` + `buildView` 透传 → `overBudget` 不再恒假 / occupancy 不再低估；R36-C1，红 4 → 绿 6）；**partialUsage 熔断采样**（`runTurn` catch 的 partial 分支同行 `noteTurnTokens`，agent-loop 零净增行；R36-C2，红 2 → 绿 2）；**executeOne 抛错退款**（`executeBatch` `.catch` → `refundForTool` + rethrow，executor 零净增行；R36-C3，红 1 → 绿 1）；剩余风险复核登记（R36-C4）。全量 **507 文件 / 3997 用例全绿**（+3 文件 / +9 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 3（只提案）；`check-protected` 0/7；账本已同步。

**主题回顾（轮 32-36 token + 治理 五轮）**：R32 契约面启用（GOVERNANCE_GATE_ENABLED）→ R33 预算面启用（GOVERNANCE_BUDGET_ENABLED + 预扣）→ R34 账本空闲淘汰 + 原子预扣 → R35 熔断接线 + 装配漏传修复 + 未执行退款 + 压缩摘要计数 → **R36 硬限 tools 计量 + partialUsage 采样 + 抛错退款**。治理「契约 / 预算（签发・预扣・熔断・退款）」四面已从「写了没人用」收敛为「默认关开关 + 22 例判据 + 全链路接线」。

## 剩余风险（入册）

1. **委托预算仍休眠**：`delegateBudget` / `delegateFor` / `attenuateBudget` 生产 0 调用（父子委托属产品级功能，无子代理/委托链入口，另立单）。
2. **熔断即终止 run 未加**：熔断后同 run 工具全拒但模型仍可继续出文本（R35 遗留；若要改会动 R35 protected 判据 e2e 断言「stop 收尾」→ 登记不动）。
3. **熔断阈值是调用方口径**：`noteTurnTokens` 高消耗线 = 会话预算 10% / 窗口 4 / 样本 <2 不判（常量导出可判据化）。
4. **预扣被拒即停批次**：`budgetDeniedOutcome` 为 failed → `executeBatch` 失败即停（沿用登记）。
5. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
6. **3 protected 死导出**：维持（不可改）。
7. **行数棘轮**：`agent-loop.service.ts` 1543/1543（本轮同行改动零净增）、`runtime.ts` 534/534 零余量；`executor.service.ts` 753/754；`context-manager.service.ts` 293/300。
8. **plan 多 done / plan 分支默认关闭**：维持登记。
9. **人格提示词无运行时自动注入**：维持登记。
10. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
11. **Q5 `tokenBudget` 观测新口径**（`meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值）：维持登记。
12. **Q6 治理启用语义边界**：维持登记。
13. **D4 added 3**（本轮 3 份新判据）：待 guardian `--apply`（每期授权已覆盖）。
14. **本轮改动未改 protected**：4 个 src + 3 个新 tests，`check-protected` 0/7；`reanchor --check` drift 0 / missing 0。