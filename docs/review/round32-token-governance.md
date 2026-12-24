# 轮 32 完整闭环记录 · token + 治理主题：治理层最小可行启用（D-02）+ 计量补漏（v4 第 12 轮）

> 轮次：32（2026-12-23）· 协议 v4 第 12 轮 · 混合模式（诊断 → 2a 修复 / 增强）· 四拍完整闭环。
> 用户指示：32-36 五轮以 **token、治理** 为主题方向（每期授权自动推进 + 守护记录 + D4 新增判据重锚协议）。
> 主题落点：**治理层** D-02 `gateFor()` 默认休眠 → 契约 / 签发入口 / 治理默认值与门禁语义；**token** 计量面（continuation / resume 消息计数）。
> 落盘：`docs/review/round32-token-governance.md`（本文件）、`docs/review/round32-vitest.json`（全量 495 文件 / 3950 用例）、`CAPABILITY-LEDGER.md`（轮 32 更新）。
> 临时辅助（检索脚本 `server/scripts/r32-find.mjs`）已自删；未写 `.self-upgrade/`；`check-protected` **0/12**。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 31 版）✓ ② 基线 typecheck ✓ / 全量 **493 文件 / 3938 用例全绿**（既有红 0）③ 轮次 32（用户点名 token、治理）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**能力账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 463；端点 105/未引用 36；导出 1163 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R32-C3）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **738** / 现扫 738，**drift 0 / missing 0 / added 0**（guardian 已把轮 31 的 3 个新判据重锚入 protected）。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R32-Q1 | 中 | `services/governance/*` · **D-02** | `issueRoot` / `issueBudget` / `delegateFor` / `delegateBudget` **无生产调用点**（检索只命中定义行）；`gateFor()` 在 `agent-loop:1276` / `approval.service:348` / `call-resolver:204-205,230-231` 有生产调用，但未签契约恒返回 `undefined` → 契约闸默认休眠（轮 21 起「维持」登记） | 治理层写了没人用（Dogfooding 空转）；32-36 主题要求结算 | C1：最小可行启用（开关默认保守 + 签发入口） |
| R32-Q2 | 中 | `governance/contract-authority.ts` `BUILTIN_CAPABILITY` | **30 个内置工具只有 14 个映射**，其余 **16 个 → `'other'`** → `decide()` 白名单外 → `UNKNOWN_CAPABILITY` fail-closed（`baseline.drift_check/audit_log`、`calc.evaluate`、`code.annotate/merge/review`、`eval.propose`、`fullstack.adapt`、`json.format`、`merge.adapt`、`page.design`、`post.sync.verify`、`text.diff`、`time.now`、`tool.forge`、`uuid.generate`） | 一旦签发契约 → 一半工具直接全拒（**启用 blocker**） | C1：补全 30 工具能力分类 + 新增 `compute` 能力 |
| R32-Q3 | 中 | `governance/contract-gate.ts` ask 分支 | `decide()` 对 `shell.exec` / `agent.spawn` / `fs.write` 含 `delete` 段返回 `ask`；`applyContractGate` 把 `ask` **一律 → deny**。与既有审批语义冲突（`approvalMode hard/two_step` 才前置审批；`soft` 可逆默认放行）；且 `type.check/code.check/test.run/eval.run/agent.verify` 的 `approvalMode='none'` | 启用后 shell.exec 等**走不到现有审批流**直接拒绝；「ask 与 approvalMode 语义对齐」是轮 21 登记的启用前置条件 | C1：ask 对齐（hard/two_step 透传；none/soft 升 hard；无 verdict 保持 deny） |
| R32-Q4 | 中 | `contract-authority.ts` `issueRoot`（`expiresAt = now + 24h`）+ `gateFor` | 契约 24h 过期后 `gateFor` 仍返回 ctx → `isActive()` false → **整会话所有工具 deny('inactive')**；无续签入口；撤销后同 id 重签会被撤销登记簿 fail-closed 拒（不能复活，但也无「显式不复活」语义出口） | 长驻进程启用治理 → 24h 后全体会话失效 | C1：`ensureRoot(sessionId)`（复用 / 过期重签 / 撤销返回 null） |
| R32-Q5 | 中 | `agent/output-continuation.ts`（persistContinuation 2 条 insert）+ `agent-loop.service.ts:1313`（reExecuteStep 工具消息）/ `:1330`（insertResumeToolFailure） | 这 4 处 `messages.insert` **漏 `sessions.bumpCounters`**（主入口 458→464、tool 1003→1010、assistant 1078→1089、agent-tool-round 37→51 均有）→ `sessions.message_count` / `total_tokens` **少记**（实测：length 截断续写一 run 后 `message_count=2` 而 messages 真实 4 行）；轮 31 R31-C2（plan 分支）同源 | token 计量面撒谎（会话统计 / 摘要水位失真） | C2：补同款 `bumpCounters`（agent-loop 零净增行） |
| R32-Q6 | — | 剩余风险入册项（D-03 adapt-merge 非 .json 红线 / 3 protected 死导出 / 行数棘轮零余量 / plan 多 done / plan 默认关闭 / 人格提示词无运行时注入 / apiConsumers 105·36 近似） | 复核**无新证据**（读数与轮 31 一致） | — | C3 登记维持 |
| R32-Q7 | 低（新发现，另立单） | `message.repository.ts:211` `deleteAfter` + `agent-loop.service.ts:451`（resume 回退） | resume 回退 `deleteAfter` 删消息但**不回落** `sessions.message_count/total_tokens` → 计数器只增不减（回退重跑后重复计数） | 计量漂移（与本轮 Q5 同族） | 不在 C2 顺手改（一张单只做一件事）→ 入剩余风险 |
| R32-Q8 | 信息（复核） | `tokenBudget` 观测新口径（轮 31 遗留） | `meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值（可大于首档）；全仓消费方 = judge `budget.efficiency` 分母、`judge.evidence`、`replay` 快照、`run-state`；**client 0 引用** | 下游按首档对比会误判「超支」 | C3 登记（`token-budget-adaptive` 已钉住两值） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R32-B1 | `contract-authority.ts` | 无 `ensureRoot` / 无签发入口 → 续签 / 撤销不复活语义**零判据** | 启用后 24h 失效无人拦 | C1 判据 |
| R32-B2 | `contract-gate.ts` | ask 分支只有「无 verdict base → deny」一条用例，**hard/two_step 对齐与 none/soft 升级零判据** | 对齐改错 = 静默放行或全拒 | C1 判据（4 形态） |
| R32-B3 | `contract-authority.ts` | 30 工具能力映射覆盖率**零判据**（旧判据只有 5 个样点 + `unknown.tool → other`） | 新增工具漏映射 → 启用即 UNKNOWN_CAPABILITY | C1 判据（遍历 `BUILTIN_TOOLS`） |
| R32-B4 | `agent/run-assembly.ts`（`prepareRun`） | 治理启用接线点**零判据** | 接线假活无法发现 | C1 判据（开关 on/off → `hasContract`） |
| R32-B5 | `output-continuation.ts` / resume 两处 | continuation / resume 消息计数**零对账判据** | 计量缺口长期潜伏 | C2 判据（单测 + e2e 对账） |
| R32-B6 | `decision-audit.ts:181` | `decide` 能力白名单**硬编码复制** `KNOWN_CAPABILITIES` | 加能力易漏一处 | C1 改为引用单一事实源（同单必要耦合） |

**咬合闭环**：Q1↔B1/B4、Q2↔B3、Q3↔B2、Q4↔B1/B6、Q5↔B5、Q6↔巡检、Q7/Q8↔入册。
**闸三问**：R32-C1 判据=`tests/governance-enablement.test.ts`（10 例）；闸门=全量回归 + `check-file-size` + `assert-env-docs`（84=84）+ `config-prop-wiring`；账本=CAPABILITY-LEDGER §1 治理行 + §6 治理启用维护。R32-C2 判据=`tests/token-accounting-continuation.test.ts`（2 例）；闸门=全量回归 + `check-file-size`（agent-loop 1543/1543 零净增）；账本=§6 计数维护口径扩写。R32-C3 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R32-C1 | 增强（接线 · D-02） | 空转 Q1-Q4 / 裸奔 B1-B4·B6 | `permission-contract.ts`、`decision-audit.ts`、`contract-authority.ts`、`contract-gate.ts`、`session-governance.ts`（新）、`run-assembly.ts`、`config/env.ts`、`README.md` | 治理层默认休眠 → 最小可行启用：`GOVERNANCE_GATE_ENABLED`（默认空=false）+ `ensureRoot` 签发/续签 + 30 工具能力分类（新增 `compute`）+ ask 对齐 approvalMode + `prepareRun` 装配期签发 | `tests/governance-enablement.test.ts` 10 例（30 工具映射 / compute 决策 / ensureRoot 3 态 / ask 4 形态 / 开关默认 / ensureSessionGovernance / prepareRun on-off） | `codelens-run/backups/20261223-143344…` 起 8 份 | 验收绿 |
| R32-C2 | 修复 | 空转 Q5 / 裸奔 B5 | `output-continuation.ts` + `agent-loop.service.ts`（1188 同行传参；1313/1330 同行 bump） | continuation 2 条 + resume 2 处漏 `bumpCounters` → 补齐（续写 user 消息补 `tokens` 估算） | `tests/token-accounting-continuation.test.ts` 2 例（单测 bump ×2 + e2e sessions=messages 对账） | `…143438…output-continuation.ts.bak` / `…143445…agent-loop.service.ts.bak` | 验收绿 |
| R32-C3 | 复核/登记 | 剩余风险 | — | D-03 / 3 protected 死导出 / 行数棘轮 / plan 多 done / plan 默认关闭 / 人格提示词注入 / apiConsumers → 维持；新增 Q7 / Q8 入册；D4 added 2 只提案 | 扫描器 `--selfcheck` 10/10；`reanchor-baseline --check` drift 0 | 不适用 | 已登记 |

> **行为变化声明（R32-C1）**：开关默认 **false** → 不签发契约、`gateFor()` 仍 undefined、所有既有行为逐字不变（向后兼容红线）。开启后：根契约 = 全 `KNOWN_CAPABILITIES`（含新 `compute`）+ 全约束 `**`；`compute` 工具不查资源约束；契约 `ask` 不再一律拒（none/soft → verdict 升 hard 交现有审批流，hard/two_step 透传）；契约 24h 过期自动续签、已撤销不复活。**预算面（`BudgetAuthority`）本轮不启用**（`reserve/probe/recordVelocity` 生产 0 调用 → 签发账本仍是空转，留待后续轮次单独一张单）。

---

## ③ 执行（逐张单红 → 绿）

- **R32-C1**：判据先写 → 首跑**红**（`Cannot find module '../src/services/governance/session-governance.js'`）。落码：`permission-contract.ts` `Capability` / `KNOWN_CAPABILITIES` 加 `'compute'`；`decision-audit.ts` 白名单改引 `KNOWN_CAPABILITIES`（单一事实源）+ `compute` 授予即 allow（`reason: 'compute-no-resource'`，跳路径/主机/命令约束）；`contract-authority.ts` `BUILTIN_CAPABILITY` 补 16 项（7→fs.read / 4→fs.write / 5→compute）+ `ensureRoot`（复用 / 过期重签 / 撤销 → null）；`contract-gate.ts` `GateBase` 增可选 `verdict` + ask 对齐 4 形态；新建 `session-governance.ts`（`ensureSessionGovernance`，默认读 `config.governanceGateEnabled`）+ `run-assembly.ts` 一行接线；`env.ts` 新增 `GOVERNANCE_GATE_ENABLED`（schema + AppConfig + buildConfig）+ `README.md` 表格行 → **10/10 绿**；既有治理判据 6 文件 **77/77 绿**。
- **R32-C2**：判据先写 → 首跑**红**（单测 `bumps []` ≠ `[[1,6],[1,62]]`；e2e `message_count 2` ≠ 4）。落码：`output-continuation.ts` 增可选 `bumpCounters` + `assistantTokens` / `promptTokens` 估算（user 续写消息补 `tokens`），两次 insert 后各 bump；`agent-loop.service.ts:1188` 同行加 `bumpCounters: (n, t) => this.deps.sessions.bumpCounters(session.id, n, t)`；`:1313` / `:1330` 改 `const m = insert(...)` 并同行 `bumpCounters(target.session_id, 1, m.tokens)`（**零净增行：1543/1543**）→ **2/2 绿**。
- 新增判据 2 文件 / +12 用例；全量 493/3938 → **495/3950**（+2 文件 / +12 用例）。

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R32-C1 | 32 | 增强（接线 · D-02） | 空转 Q1-Q4 / 裸奔 B1-B4·B6 | `GOVERNANCE_GATE_ENABLED` + `ensureRoot` + 30 工具映射 + ask 对齐 + `prepareRun` 接线 | 自用中（验用）：`prepareRun` 开关 on/off 判据（`governance-enablement.test.ts`） | 验收绿（10/10，红：缺模块 → 绿） |
| R32-C2 | 32 | 修复 | 空转 Q5 / 裸奔 B5 | continuation + resume 4 处 `bumpCounters`（+ 续写 user 消息 tokens） | — | 验收绿（2/2，红 2≠4 → 绿） |
| R32-C3 | 32 | 复核/登记 | 剩余风险 | 维持 + Q7/Q8 入册 + D4 added 2 提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `tsc` + `node ../scripts/build-hash.mjs`（cwd=server） | 0 错；buildHash `unknown-1798008080946`（06:41:20Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round32-vitest.json` | **495 文件 / 1515 suites / 3950 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | **84=84**，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1227/1227 达标 / 0 越线（豁免 91；agent-loop 1543/1543 零净增） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1164; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（12 路径） | **0/12 命中 protected**（baseline 738） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 738 / 现扫 740；drift 0 / missing 0 / added **2** | 0 |

### D4 重锚提案（模型只提案；guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 32：新增 2 判据纳入 protected（governance-enablement / token-accounting-continuation）"
```

> 前置 `--check`：drift 0 / missing 0 / added 2（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 32：导出 1164 → 死导出 3（全 protected）；接线巡检 464；全量 495 文件 / 3950 用例。
- §1 治理层行：**自用中（验用）**（契约面启用：`GOVERNANCE_GATE_ENABLED` → `ensureSessionGovernance` → `ContractAuthority.ensureRoot`）；预算面仍「已写未接线（休眠）」。
- §4 扫描器 / 死导出读数更新（1164 → 3）。
- §5 新增「轮 32 · 治理最小可行启用 + 计量补漏（R32-C1..C3）」段。
- §6 新增「治理启用维护」口径 + 计数维护扩写（所有 `messages.insert` 必须同款 `bumpCounters`）。

## 收口总结

轮 32（token + 治理主题）四拍闭环：**D-02 从「维持休眠」推进为「最小可行启用」** —— 新增保守开关 `GOVERNANCE_GATE_ENABLED`（默认 false，零行为变化）+ `ensureRoot` 签发/续签入口 + 30 内置工具能力分类补全（新增 `compute` 给纯计算工具，`decide` 白名单改引单一事实源）+ 契约 `ask` 与既有 `approvalMode` 对齐（hard/two_step 透传、none/soft 升 hard、无 verdict 保持 deny）+ `prepareRun` 装配期接线；并把 continuation / resume 4 处漏记的 `sessions.bumpCounters` 补齐（token 计量面，续写 user 消息补 tokens 估算）。全量 **495 文件 / 3950 用例全绿**（+2 文件 / +12 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 2（只提案）；`check-protected` 0/12；账本已同步。

## 剩余风险（入册）

1. **治理层预算面仍休眠**（`BudgetAuthority` 的 `reserve/probe/recordVelocity` 生产 0 调用；本轮只启用契约面）→ 留待后续轮次。
2. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
3. **3 protected 死导出**：维持（不可改）。
4. **行数棘轮零余量**：`agent-loop.service.ts` 1543/1543（本轮零净增）、`runtime.ts` 534/534、`call-resolver.ts` 450/450。
5. **plan 多 done 事件 / plan 分支默认关闭**：维持登记。
6. **人格提示词无运行时自动注入**：维持登记。
7. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
8. **【新】Q7 `deleteAfter` 回退不回落 sessions 计数器**：resume 回退后 `message_count` / `total_tokens` 只增不减 → 另立单。
9. **【新】Q8 `tokenBudget` 观测新口径**：`meta.tokenBudget`=首档、`done.tokenBudget`=自适应终值；judge `budget.efficiency` 分母取终值；client 0 消费方 → 登记知悉。
10. **D4 added 2**（本轮新判据）：待 guardian `--apply`。
11. **治理启用的语义边界（知悉）**：开启后 `type.check` / `code.check` / `test.run` / `eval.run` / `agent.verify`（能力 shell.exec / agent.spawn 但 `approvalMode='none'`）会被契约 ask 升级为 hard（需人工审批）——这是契约语义（高危能力需审批）的必然结果，属产品可裁决口径。
