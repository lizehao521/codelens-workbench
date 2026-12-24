# 轮 35 完整闭环记录 · token + 治理主题：熔断接线 + 装配漏传修复 + 预扣退款 + 压缩摘要计数（v4 第 15 轮）

> 轮次：35（2026-12-23）· 协议 v4 第 15 轮 · 混合模式（诊断 → 2a 修复 / 精炼 / 增强）· 四拍完整闭环。
> 用户指示：32-36 五轮以 **token、治理** 为主题方向（每期授权自动推进 + 守护记录 + D4 新增判据重锚）。
> 主题落点：轮 34 剩余风险 #1（熔断 / 委托仍休眠）与 #2（预扣后无退款）→ 本轮结算；另抓诊断新发现：**agent-loop → prepareRun 装配漏传 contractAuthority / budgetAuthority / sessions（治理开关开了也假启用）** + **压缩摘要漏记 sessions 计数**。
> 落盘：`docs/review/round35-token-governance.md`（本文件）、`docs/review/round35-vitest.json`（全量）、`CAPABILITY-LEDGER.md`（轮 35 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 35 节）。临时辅助脚本（`_r35_grep` / `_r35_slice` / `_r35_clean` / `_r35_heads`）已全部自删；未写 `.self-upgrade/`；`check-protected` **0/11**。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 34 版）✓ ② 基线 typecheck exit 0 / 全量 **500 文件 / 3969 用例全绿**（既有红 0）③ 轮次 35（用户点名 token、治理）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1167 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R35-C5）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **745 / 现扫 745**，drift 0 / missing 0 / added 0（轮 34 的 added 3 已由 guardian 重锚）。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R35-Q1 | 中 | `governance/budget-authority.ts` + `session-governance.ts`（轮 34 剩余风险 #1） | `recordVelocity` / `probe` 生产 **0 调用**（仅定义行命中）；`gateFor().circuit` 恒 `'closed'` → `applyBudgetGate` 的 `ctx.circuit === 'open'` 分支永不触达 | 熔断层写了没人用（D-02 预算面只启用签发 + 预扣） | C1：`noteTurnTokens` 逐轮采样 + 窗口过半跳闸 + `probe` 生产调用点（冷却闭合） |
| R35-Q2 | **高** | `agent-loop.service.ts:408-414`（`prepareRun` 实参） | deps 字面量**漏传** `contractAuthority` / `budgetAuthority` / `sessions`（`runtime.ts:354` 已注入 `AgentLoopDeps`，line 209 已声明）→ `prepareRun` 内 `ensureSessionGovernance(undefined)` / `ensureSessionBudget(undefined)` 恒 false、`executor` / `call-resolver` 的 `gateFor` 恒 undefined → **`GOVERNANCE_GATE_ENABLED` / `GOVERNANCE_BUDGET_ENABLED` 开了也假启用**；R32/R33 判据直调 `prepareRun`（自己传入权威）绕过了真实调用点 | 治理启用生产断路（假绿） | C2：实参补传三字段（同行，保 1543 行）+ 行为 e2e + 静态护栏 |
| R35-Q3 | 中 | `tools/executor.service.ts`（轮 34 剩余风险 #2） | R34-C2 执行前预扣是保守扣费：审批拒绝 / 过期 / 中止 / 改参未过审 / 继任行缺失都扣了 tokens/toolCalls/costUnits/elapsedMs（**没跑的调用吃预算**） | 预算假消耗（被拒绝的调用吃掉 toolCalls / tokens 额度） | C3：`refund` + `refundForTool`；`ExecutionOutcome.notExecuted` → `executeBatch` 退回 |
| R35-Q4 | 中 | `agent/context-manager.service.ts:280` + `run-services.ts` / `run-assembly.ts` | 压缩成功 `messages.insertAt` 摘要行（`is_summary=1`）**不调** `sessions.bumpCounters` → `sessions.message_count` / `total_tokens` 少记 1 条 / 摘要 token 估值（R32-C2 / R33-C2 同族漏网）；影响 `sessions.controller.messageCount` 与 `maybeUpdateSummary` 水位 | token 计量漂移 | C4：`CompactionDeps.bumpCounters` + `buildContextManager` 透传 + `run-assembly` 接 `deps.sessions` |
| R35-Q5 | — | 剩余风险入册项（`delegateBudget` 休眠 · D-03 红线 · 3 protected 死导出 · 行数棘轮零余量 · plan 多 done & 默认关闭 · 人格注入 · apiConsumers 近似 · Q5 口径 · Q6 边界 · 预扣被拒即停批次） | 复核**无新证据**（读数与轮 34 一致） | — | C5 登记维持 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R35-B1 | `budget-authority.ts` | 无 `noteTurnTokens`：窗口 / 阈值 / 样本下限口径**零判据** | 熔断接线无回归保护 | C1 判据（窗口滑动 / strict > / 样本 <2 不判 / probe 冷却闭合 / e2e） |
| R35-B2 | `agent-loop → prepareRun` | 装配漏传**没有任何行为判据**（仅直调 `prepareRun` 的单测，假绿） | 开关启用再断无法发现 | C2 判据（开关开 e2e → hasContract / hasBudget / usage.toolCalls=1；关 → 全 false）+ 静态护栏 |
| R35-B3 | `executor.executeBatch` | 「未执行」与「已执行但失败」结局无退款区分判据 | 退款口径错 / 回退 | C3 判据（reject / expired / revise_failed 退；失败不退；成功计 1；预算拒绝不重复扣） |
| R35-B4 | `context-manager.compact` | 摘要落盘与 sessions 计数器无对账判据 | 计量缺口长期潜伏 | C4 判据（bumpCounters(1, tokens) 同口径 / 保真失败不调 / 透传 / 静态护栏） |

**咬合闭环**：Q1↔B1、Q2↔B2、Q3↔B3、Q4↔B4、Q5↔巡检入册。
**闸三问**：R35-C1 判据=`tests/governance-budget-velocity-breaker.test.ts`（9 例）；闸门=全量回归 + `check-file-size`（agent-loop 1543/1543）+ `check-protected`；账本=CAPABILITY-LEDGER §1 治理行 + §5 轮 35 段 + §6 治理预算维护。R35-C2 判据=`tests/governance-authority-passthrough.test.ts`（2 例）；闸门=全量回归 + `check-file-size`；账本=§5 轮 35 段 + §6 治理预算维护（装配）。R35-C3 判据=`tests/governance-budget-prereserve-refund.test.ts`（4 例）；闸门=全量回归 + `check-file-size`（executor 753/754）；账本=§6 治理预算维护（退款口径）。R35-C4 判据=`tests/token-accounting-compaction-summary.test.ts`（4 例）；闸门=全量回归 + `check-file-size`（context-manager 293/300）；账本=§6 消息计数维护（压缩摘要）。R35-C5 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R35-C1 | 增强（接线） | 空转 Q1 / 裸奔 B1 | `governance/budget-authority.ts`、`governance/session-governance.ts`、`agent/agent-loop.service.ts`（同行采样） | `recordVelocity` / `probe` 生产 0 调用 → `noteTurnTokens(sessionId, tokens)`（窗口 4 / 高消耗线 = 预算 10%（≥1）/ 样本 <2 不判；`recordVelocity` 加可选 `{threshold, highVelocity}` 缺省 0.5/100 不变）+ `ensureSessionBudget` 熔断 open 时 `probe`（生产调用点）+ agent-loop 每轮 usage 后采样 | `tests/governance-budget-velocity-breaker.test.ts` 9 例（纯口径 6 + probe/ensureSessionBudget 2 + e2e 1） | 写前备份 `codelens-run/backups/20261223-171705…` 起（budget-authority / session-governance / agent-loop） | 验收绿 |
| R35-C2 | 修复 | 空转 Q2 / 裸奔 B2 | `agent/agent-loop.service.ts`（`prepareRun` 实参一行） | 装配 deps 漏传 `contractAuthority` / `budgetAuthority` / `sessions` → 补传（同一行，1543/1543 零净增行）→ 治理开关生产真生效 | `tests/governance-authority-passthrough.test.ts` 2 例（e2e 开关开/关 + 静态护栏） | 写前备份（agent-loop `…171908…` / `…171931…`） | 验收绿 |
| R35-C3 | 增强 | 空转 Q3 / 裸奔 B3 | `governance/budget-authority.ts`（`refund` / `refundForTool`）、`tools/executor.service.ts`（`notExecuted` + refund 调用） | 预扣后未真正执行也扣费 → `ExecutionOutcome.notExecuted`（reject/expired/aborted/revise_failed/successor-missing）+ `executeBatch` 退款（串行入队、夹取到 0、非法 fail-closed）；真执行失败不退 | `tests/governance-budget-prereserve-refund.test.ts` 4 例 | 同上（executor `…173741…` / `…171959…`） | 验收绿 |
| R35-C4 | 修复 | 空转 Q4 / 裸奔 B4 | `agent/context-manager.service.ts`、`agent/run-services.ts`、`agent/run-assembly.ts` | 压缩摘要 insertAt 不记计数器 → `CompactionDeps.bumpCounters?` + `buildContextManager` 透传 + `run-assembly` 接 `deps.sessions.bumpCounters(p.sessionId, …)`（`AssembleDeps` 加 `'sessions'`）；context-manager 300→293 行（块紧凑） | `tests/token-accounting-compaction-summary.test.ts` 4 例 | 同上（context-manager `…171759…` / run-services / run-assembly） | 验收绿 |
| R35-C5 | 复核/登记 | Q5 剩余风险 | — | 复核维持 + D4 added 4 只提案 | 扫描器 `--selfcheck` 10/10；`reanchor --check` drift 0 / added 4 | 不适用 | 已登记 |

> **行为变化声明（R35-C1）**：仅在 `GOVERNANCE_BUDGET_ENABLED` 开启且会话已签发预算账本时生效；「连续两轮（窗口 4 内过半）单轮 token ≥ 会话预算 10%」→ 熔断 open → 同 run 后续工具调用被 gateway 拒（`BUDGET_DENIED` / `reason=circuit_open` → R34-C3 归类 `security` + `TOOL_BUDGET_DENIED`）；下一次 run 装配期 `probe`（冷却 1000ms 过）闭合清窗。开关默认关 / 未签发 → 行为逐字不变。`recordVelocity` 缺省口径（0.5/100）不变。
> **行为变化声明（R35-C2）**：仅当相应开关开启（默认 false）时才有可观察差异——修复前开关开了也签发不了（假启用）；修复后按 R32-C1 / R33-C1 既定语义签发。默认关 = 行为逐字不变。
> **行为变化声明（R35-C3）**：开关开启且有账本时，未真正执行的调用（审批拒绝 / 过期 / 中止 / 改参未过审 / 继任缺失）不再消耗预扣（退回）；已执行（无论成败）仍计费；未注入权威 / 未签发 → 不变。
> **行为变化声明（R35-C4）**：仅压缩成功路径多一次 `sessions.bumpCounters(1, summaryTokens)`（与写入的 `messages.tokens` 同口径）；缺省不注入 `bumpCounters`（旧调用方）行为不变。

---

## ③ 执行（逐张单红 → 绿）

**红证（判据先行）**：临时撤下 5 处接线（`noteTurnTokens` 调用 / `ensureSessionBudget` probe / `prepareRun` 三字段 / `executeBatch` refund / `context-manager` bumpCounters）→ 4 个判据文件跑出 **8 failed / 11 passed**（velocity e2e + probe、passthrough 2 例、refund 2 例、compaction 2 例）→ 恢复接线 → **19/19 绿**。

### R35-C1 · token-velocity 熔断接线（增强）

- **落码**：
  - `budget-authority.ts`：新增 `TOKEN_VELOCITY_WINDOW=4` / `TOKEN_VELOCITY_HIGH_RATIO=0.1` / `TOKEN_VELOCITY_MIN_SAMPLES=2`；`recordVelocity(sessionId, samples, opts?: {threshold?, highVelocity?})`（缺省 0.5 / 100 保持既有判据）；`noteTurnTokens(sessionId, tokens)`（未签发忽略；窗口追加后切片保留最近 4；样本 <2 只存不判；高消耗线 `Math.max(1, Math.ceil(budget.tokens * 0.1))` → `recordVelocity`）。
  - `session-governance.ts`：`ensureSessionBudget` 已持有账本且 `circuitState(sessionId) === 'open'` 时 `void budgetAuthority.probe(sessionId)`（装配期半开试探；冷却 1000ms 内 probe 返回 false 保持 open）。
  - `agent-loop.service.ts`：line 1181 同行追加 `this.deps.budgetAuthority?.noteTurnTokens(session.id, turn.usage.promptTokens + turn.usage.completionTokens)`（每轮 usage 累计后；1543/1543 行）。
- **绿**：`governance-budget-velocity-breaker.test.ts` **9/9**（含 e2e：开 `GOVERNANCE_BUDGET_ENABLED` + 预置 1000 token 账本，FakeLlm 两轮 130 token/轮 → 第二轮 `fs_read` 被 gateway 拒 `TOOL_BUDGET_DENIED`（summary 含「熔断」），run 以 `stop` 正常收尾）。

### R35-C2 · 装配漏传修复（修复）

- **落码**：`agent-loop.service.ts:413` 一行补 `sessions: this.deps.sessions, contractAuthority: this.deps.contractAuthority, budgetAuthority: this.deps.budgetAuthority`（与 `review,` 同行；曾短暂 1544 行越线 → 合并两行恢复 1543/1543）。
- **绿**：`governance-authority-passthrough.test.ts` **2/2**（e2e：开关开 → 真实 run 后 `contractAuthority.hasContract(sessionId)=true` / `budgetAuthority.hasBudget(sessionId)=true` / `usageOf.toolCalls=1`；开关关 → 均 false；静态护栏：`prepareRun` 实参含三字段）。

### R35-C3 · 未执行预扣退款（增强）

- **落码**：
  - `budget-authority.ts`：import 加 `isValidRequest`；`refund(sessionId, req)`（同链 `enqueue` 串行、非法请求 fail-closed 返回 null、各维 `Math.max(0, …)` 夹取）；`refundForTool(sessionId, toolName, args)`（无账本 → false 不建账本）。
  - `executor.service.ts`：`ExecutionOutcome.notExecuted?: true`；`rejectOutcome` / `revise_failed` 返回 / successor-missing 返回三处标 `notExecuted: true`；`executeBatch` 在 `executeOne` 后 `if (outcome?.notExecuted) await …refundForTool(...)`（executor 753/754 行）。
- **绿**：`governance-budget-prereserve-refund.test.ts` **4/4**（reject → usage 归零；expired/skipped + revise_failed → 退；真执行失败不退；成功计 1；预算拒绝不重复扣）。

### R35-C4 · 压缩摘要计入 sessions 计数（修复）

- **落码**：`context-manager.service.ts`：`CompactionDeps` 加 `bumpCounters?`；compaction 成功处 `const summaryTokens = estimateTextTokens(summary);` + `insertAt({…tokens: summaryTokens}, boundarySeq)` + `this.deps.bumpCounters?.(1, summaryTokens)`（块紧凑成 1 行；300→293 行）；`run-services.ts` `buildContextManager` 入参加/透传 `bumpCounters`；`run-assembly.ts` `AssembleDeps` 加 `'sessions'` + `buildContextManager({… bumpCounters: (n,t) => deps.sessions.bumpCounters(p.sessionId, n, t) })`。
- **绿**：`token-accounting-compaction-summary.test.ts` **4/4**（bumpCounters(1, tokens) 同口径；保真失败不调 / 缺省不抛；buildContextManager 透传；静态护栏）。

### R35-C5 · 复核 / 登记

- `scan-capabilities --selfcheck` **10/10**（exports **1170**（轮 35 +3：`TOKEN_VELOCITY_WINDOW` / `TOKEN_VELOCITY_HIGH_RATIO` / `TOKEN_VELOCITY_MIN_SAMPLES`）/ dead **3** 全 protected；CLI 73；targets 464）；`reanchor --check` 基线 745 / 现扫 749，drift 0 / missing 0 / **added 4**（只提案）；`check-protected` 11 路径 **0/11**。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/governance-budget-velocity-breaker.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-velocity-breaker.test.ts` | 熔断接线：窗口 / 阈值 / 样本下限 / probe 冷却闭合 / ensureSessionBudget 生产调用点 / e2e 熔断拒绝 | 9/9 绿（红证 2 failed） |
| `server/tests/governance-authority-passthrough.test.ts` | 同上（替换文件名） | 装配漏传修复：开关开/关 e2e + 静态护栏 | 2/2 绿（红证 2 failed） |
| `server/tests/governance-budget-prereserve-refund.test.ts` | 同上 | 预扣退款：未执行退 / 已执行不退 / 夹取 / fail-closed | 4/4 绿（红证 2 failed） |
| `server/tests/token-accounting-compaction-summary.test.ts` | 同上 | 压缩摘要计数：bumpCounters 同口径 / 透传 / 静态护栏 | 4/4 绿（红证 2 failed） |
| 既有治理 / 计量判据（含 protected 的 governance-budget-enablement / ledger-eviction / prereserve / denial-mapping / token-accounting-*） | 全量 `vitest run` | 无回归 | 全绿 |

- 新增判据 4 文件 / +19 用例；全量 **500 文件 3969 用例 → 504 文件 3988 用例**（failed 0 / pending 0）。
- 临时辅助脚本（`_r35_grep` / `_r35_slice` / `_r35_clean` / `_r35_heads`）已全部自删；写前备份在 `codelens-run/backups/`。

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R35-C1 | 35 | 增强（接线） | 空转 Q1 · 裸奔 B1 | `noteTurnTokens` + `recordVelocity` opts + `ensureSessionBudget` probe + agent-loop 同行采样 | 自用中（验用）：判据 9 例（含 e2e） | 验收绿（红 2 → 绿 9） |
| R35-C2 | 35 | 修复 | 空转 Q2 · 裸奔 B2 | `prepareRun` 实参补传 `sessions` / `contractAuthority` / `budgetAuthority`（同行） | 自用中（验用）：判据 2 例（e2e 开关开/关） | 验收绿（红 2 → 绿 2） |
| R35-C3 | 35 | 增强 | 空转 Q3 · 裸奔 B3 | `refund` / `refundForTool` + `notExecuted` + `executeBatch` 退回 | 自用中（验用）：判据 4 例 | 验收绿（红 2 → 绿 4） |
| R35-C4 | 35 | 修复 | 空转 Q4 · 裸奔 B4 | `CompactionDeps.bumpCounters` + `buildContextManager` 透传 + `run-assembly` 接线 | 自用中（验用）：判据 4 例 | 验收绿（红 2 → 绿 4） |
| R35-C5 | 35 | 复核/登记 | Q5 剩余风险 | 维持 + D4 added 4 只提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc` + `node scripts/build-hash.mjs`（cwd=server → 根） | 0 错；buildHash `unknown-1798018293513`（09:31:33.512Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round35-vitest.json` | **504 文件 / 1541 suites / 3988 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | **85=85**，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1236/1236 达标 / 0 越线（豁免 91；agent-loop 1543/1543、executor 753/754、context-manager 293/300） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1170; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（11 路径） | **0/11 命中 protected**（baseline 745） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 745 / 现扫 749；drift 0 / missing 0 / added **4** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 35：新增 4 判据纳入 protected（governance-budget-velocity-breaker / governance-authority-passthrough / governance-budget-prereserve-refund / token-accounting-compaction-summary）"
```

> 前置 `--check`：drift 0 / missing 0 / added 4（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 35：导出 **1170**（+3：`TOKEN_VELOCITY_WINDOW` / `TOKEN_VELOCITY_HIGH_RATIO` / `TOKEN_VELOCITY_MIN_SAMPLES`）→ 死导出 3（全 protected）；全量 504 文件 / 3988 用例。
- §1 治理层行：生产调用点补「`noteTurnTokens` 每轮采样（R35-C1）+ `ensureSessionBudget` 熔断 open 时 `probe`（生产调用点）+ `executeBatch` 未执行 `refundForTool`（R35-C3）+ prepareRun 装配补传权威（R35-C2）」；状态改「契约面 + 预算面（预扣 + 熔断 + 退款）已启用（默认关）；委托面仍休眠」。
- §4 扫描器 / 死导出 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 35（check-protected 0/11；reanchor 745/749 added 4；1236/1236；1170 导出）。
- §5 新增「轮 35 · token + 治理：熔断接线 + 装配漏传修复 + 预扣退款 + 压缩摘要计数（R35-C1..C5）」段；裁决登记改「轮 22-35 复核 → 维持」并补 `docs/review/round35-token-governance.md` 索引。
- §6 治理预算启用维护行改写：`noteTurnTokens` 采样口径（窗口 4 / 10% / 样本下限 2）、`probe` 生产调用点、未执行必须 `refundForTool`、`prepareRun` 实参必须传三字段；消息计数维护补「压缩摘要 insertAt 同款 bumpCounters（R35-C4）」。

## 收口总结

轮 35（token + 治理主题）四拍闭环：**token-velocity 熔断接线**（`noteTurnTokens` 窗口采样 + 高消耗线 = 预算 10% + 样本 <2 不判 + `ensureSessionBudget` 生产 probe 闭合 + 每轮采样同行零净增行，R35-C1）；**装配漏传修复**（`prepareRun` 实参补传 `sessions` / `contractAuthority` / `budgetAuthority`——此前治理开关开了也假启用，R35-C2）；**未执行预扣退款**（`refund` / `refundForTool` + `notExecuted`，R35-C3）；**压缩摘要计入 sessions 计数**（`CompactionDeps.bumpCounters` + 透传 + 接线，R35-C4）；剩余风险复核登记（R35-C5）。全量 **504 文件 / 3988 用例全绿**（+4 文件 / +19 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 4（只提案）；`check-protected` 0/11；账本已同步。

## 剩余风险（入册）

1. **委托预算仍休眠**：`delegateBudget` / `delegateFor` / `attenuateBudget` 生产 0 调用（父子委托预算属产品级功能，需设计委托链入口，另立单）。
2. **熔断阈值是调用方口径**：`noteTurnTokens` 高消耗线 = 会话预算 10% / 窗口 4 / 样本 <2 不判（常量导出可判据化；如产品需按模型/场景调整，另立单）。
3. **熔断后同 run 工具全拒但模型仍可继续出文本**：`gateway` 拒所有工具调用（`TOOL_BUDGET_DENIED`），run 以 `stop` 收尾；「熔断即终止 run」语义未加（另立单）。
4. **预扣被拒即停批次**（沿用 R34 登记）：`budgetDeniedOutcome` 为 failed → `executeBatch` 失败即停；登记知悉。
5. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
6. **3 protected 死导出**：维持（不可改）。
7. **行数棘轮**：`agent-loop.service.ts` 1543/1543（零余量，本轮两处改动均同行完成）、`runtime.ts` 534/534 仍零余量；executor 753/754；context-manager 293/300。
8. **plan 多 done 事件 / plan 分支默认关闭**：维持登记。
9. **人格提示词无运行时自动注入**：维持登记。
10. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
11. **Q5 `tokenBudget` 观测新口径**（`meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值）：维持登记。
12. **Q6 治理启用语义边界**：维持登记。
13. **D4 added 4**（本轮新判据）：待 guardian `--apply`（每期授权已覆盖）。
