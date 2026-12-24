# 轮 41 完整收口总结 · 剩余风险辩论（v4 第 21 轮 · 辩论轮）

> 轮次：41（2026-12-23）· 协议 v4 第 21 轮 · **辩论轮**（v4 双循环互审延伸）· 用户已授权：**自动推进 + 完整守护记录 + 每期授权**。
> 用户指示：**本轮 = 剩余风险辩论** —— 对轮 40 收口入册 + 承接轮 37/38 长期入册的 **15 项剩余风险**，按《剩余风险辩论规则》（guardian 起草）逐条与质量面对辩，达成结论（关闭 / 立单 / 维持 / 澄清关闭），产出《辩论结论对账表》+《辩论产出变更单》。**不新增功能、不重构**（辩论只定结论，执行留给下一轮）；仅当辩论结论为「立单」时草拟变更单（不执行）。
> 主题落点：**15 项逐条辩论 → 立单 3 项（DEBATE-C1..C3，下轮执行）/ 维持入册 9 项 / 澄清关闭 3 项**；本轮不改 src / tests，只落辩论记录 + 账本 + 主日志。
> 落盘：`docs/review/round41-remaining-risk-debate.md`（本文件）、`docs/review/round41-baseline-vitest.json`（开工基线 514 文件 / 4031 用例）、`docs/review/round41-vitest.json`（收口全量）、`CAPABILITY-LEDGER.md`（轮 41 段）、`RSI-REVIEW-LOG-NEW.md`（轮 41 节）；临时辅助脚本（`codelens-evolution-workbench/_r41-*.mjs`）收口自删；未写 `.self-upgrade/`；`check-protected` **0/5**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 40 版 + 轮 40 段）✓ ② 基线 typecheck exit 0 / 全量 **514 文件 / 1562 suites / 4031 用例全绿**（`docs/review/round41-baseline-vitest.json`，既有红 0）③ 轮次 41（用户点名剩余风险辩论）④ 模式 辩论（v4 双循环互审延伸；无 2a/2b/2c 执行）⑤ 逐条辩论 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3）→ 与轮 40 一致，无新「已写未接线 / 零引用」；本轮另复跑「repositories 类方法级零引用」一次性扫描：**18 文件 / 12 类 / 81 方法 → 零引用 0**（轮 40 修复保持）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **759 / 现扫 759**，drift 0 / missing 0 / added 0（轮 40 的 added 2 已由 guardian 重锚 757→759 ✓ 收敛）。
**行数棘轮（开工）**：`check-file-size.mjs` → **1246/1246 达标 / 0 越线**（豁免 91 件）。

---

## ① 规则商榷结果（CodeLens 表态）

**表态：同意 + 4 处具体修改（已并入本轮规则，不再另起一轮）。**

| # | 修改点 | 理由 |
|---|---|---|
| 1 | 「立单」型变更单**必须带 v4 的『闸三问』一行**（判据 / 闸门 / 账本） | v4 硬约束「闸三问不空着」；留给下轮补填 = 把闸的思考推迟到执行期，容易漏 |
| 2 | 「维持」项统一登记在账本 **§5 轮 41 段**（复核实测读数 + 理由），**§6 只增 1 条「剩余风险辩论维护」汇总口径**（不逐条新增） | §6 已有 40+ 条维护口径；维持项不是可执行口径，逐条进 §6 会膨胀 |
| 3 | 「关闭 / 澄清关闭」的证据必须带**可复跑读数**（命令或 grep 命中数），不得只引前轮文档文字 | 引文字 = 二手证据；辩论的意义是当场复测 |
| 4 | **本轮边界：不改 src / tests**（辩论轮）；立单只提案，执行留下轮；「关闭」项只登记不改代码 | 辩论轮主题是「定结论」，与「不新增功能、不重构」的指示一致 |

**采纳后的辩论结构**（沿用规则原文）：主张（逻辑面）→ 反证 / 消解（质量面）→ 结论（四选一）→ 处置 → 证据。**无「未决」。**

---

## ② 逐条辩论记录（15 项：主张 / 反证 / 结论 / 处置 / 证据）

### A 节 · 轮 40 新入册（3 项）

---

#### R41-A1 · 写范围锁「词法 vs 物理」差异

- **主张**：`writeScopeFor` 是**纯词法**闸 —— `normalizeRelPath` = `path.posix.normalize` + 去尾斜杠，无 IO、不解析符号链接；**物理边界**由 `path-jail` 的 `resolveInSandboxAsync` 负责（`path-jail.ts:165` `await fs.realpath(resolved)` → 悬空软链 / 符号链接逃逸在 realpath 步失败）。两闸各管一段：`fs-write.tool.ts` 的实际顺序（本轮实测）是 `gateWriteCall` → `resolveInSandboxAsync` → `writeScopeFor(jail.sandboxRelative, ctx.writeScope.allow)`（`resolveInSandboxAsync` 调用 index 5365 < `writeScopeFor(` index 5948）。**缺口在「顺序契约没有判据」**：全 `server/tests` 里同时出现 `resolveInSandboxAsync` + `writeScopeFor` 的文件 = **0**（实测）→ 若未来重构把 scope 检查提到 jail 之前、或把入参从 `jail.sandboxRelative` 改成 `String(args.path)`，**不会红**，词法锁对符号链接即失效。
- **反证 / 消解**：今天**不可利用** —— 唯一调用方 `fs-write.tool.ts` 经 path-jail（realpath 逃逸死在 path-jail 步），`writeScopeFor` 的实参是 `jail.sandboxRelative`（已解析结果，不是用户原串）；`writeScopeFor` 只被 2 个 src 文件引用（`write-guard.ts` 定义 x1 + `fs-write.tool.ts` x3）。「词法锁不解析符号链接」本身**不是缺陷**（纯函数可单测、无 IO，是有意设计）—— 是**顺序契约**的护栏缺口。→ 不能判「误报」，也不能判「已消解」（轮 40 只修了词法自归一，没修顺序护栏）。
- **结论**：**立单** → **DEBATE-C1**。
- **处置**：新增**静态护栏判据**（不改源码）：新文件 `server/tests/write-scope-order-guard.test.ts`（不碰 protected 的两个 write-scope 测试，它们是 protected 不可改）；3 例：
  1. `fs-write.tool.ts` 中 `resolveInSandboxAsync` 的首次调用位置 **<** `writeScopeFor(` 的首次调用位置（indexOf 比较）；
  2. `writeScopeFor(` 的实参是 `jail.sandboxRelative`（不得是 `String(args.path` 原串）；
  3. rename 分支同型：`newJail` 已在 `writeScopeFor(newJail.sandboxRelative` 之前（jail → scope 顺序不破）。
- **证据**：`fs-write.tool.ts` indexOf jail=5365 / scope=5948（jail 在前 ✓）；tests 同时含两符号 = **0**；`writeScopeFor` src 命中：`write-guard.ts` ×1、`fs-write.tool.ts` ×3；tests 命中：`write-scope.test.ts` ×15、`write-scope-lexical.test.ts` ×14（两者皆 protected）。

---

#### R41-A2 · 类方法级零引用不在 `scan-capabilities` 常设口径

- **主张**：`scan-capabilities.mjs::scanDeadExports` 的 `exportRe = /export\s+(?:async\s+)?(?:function|const|let|class)\s+/` 是**导出级**口径 —— `class` 只数类声明本身，**类方法（`class X { foo() {} }`）不在扫描面**。轮 40 用一次性脚本（`deadmethods.mjs`，已自删）才补出 4 个零引用仓储方法（`checkpoint.listOldRuns/listPruned` + `plan.getActiveBySession/setRunId`）→ 「死方法堆积」没有可复跑的常设闸。
- **反证 / 消解**：本轮复跑同口径：`server/src/repositories` **18 文件 / 12 类 / 81 方法 → 零引用 0**（轮 40 修复保持）→ 现状**没有待处理对象**，不算「现在就有债」。但「口径缺口」不是误报：R40 一次就扫出 4 个。可行性核对：全 `server/src` 有 **467 文件 / 128 类 / 675 方法**，**452 个方法名、79 个名字跨 >1 文件出现**（`list` 31 文件）→ 全量方法级扫描同名误判风险高；**口径应限定为 `repositories`**（与轮 40 一次性口径一致，81 方法）。`scan-capabilities.test.ts` 是 **protected**（不可改）→ 立单方向必须是「`.mjs` 加新字段（不改 `deadExports.dead` 的 exact 3 protected 断言）+ 新建独立判据文件」，不得改 protected 判据。
- **结论**：**立单** → **DEBATE-C2**。
- **处置**：把「repositories 类方法级零引用」纳入 `scan-capabilities.mjs` 常设读数：
  - `--json` 新增字段（建议 `classMethodWiring: { scope: 'server/src/repositories', scannedFiles, scannedMethods, zeroRef: string[] }`；**不改**既有字段语义与 `deadExports.dead`）；
  - `--selfcheck` 增 1 项自证（类方法扫描非空 / 口径自证）；
  - 新建 `server/tests/scripts/scan-capabilities-class-methods.test.ts`（不碰 protected 的 `scan-capabilities.test.ts`）：读数非空 / `zeroRef=[]` / 合成夹具自证（注释自指不算引用）。
- **证据**：`--selfcheck` 10/10（exports=1170 · dead=3）；repositories 类方法 81 → 零引用 **0**；全量 675 方法 / 79 同名跨文件；`scan-capabilities.test.ts` 在 D4 protected 清单（`protected` 759 条之一）；其对 `deadExports.dead` 的断言是 exact 3 protected（第 163 行附近）→ 新字段不破坏它。

---

#### R41-A3 · `setRunId` 删除后 `agent_plans.run_id` 只能靠 insert 写

- **主张**：R40-C5 删了 `plan.repository.setRunId`（全仓 0 引用）。此后 `agent_plans.run_id` 的写入面只有 `INSERT`（`plan.repository.ts:43` `INSERT INTO agent_plans (id, session_id, run_id, …)` / `:48` `input.runId ?? null`）→ 「执行开始绑定 run」的能力描述上是「缺位」。
- **反证 / 消解**：**不是缺位**。`plan.service.ts:110` `create(sessionId: string, input: CreatePlanInput, runId?: string | null)` → `:115` `runId: runId ?? null` —— **创建时有 runId 入参**，`run_id` 可在 create 时定绑定（`PlanView.runId` 亦有字段，`plan.service.ts:30/86`）。没有「想写而写不了」的路径；「只能靠 insert 写」= 现状本来就是「创建时定绑定」的语义。全仓 grep `setRunId` = 0（已删无残留），无调用方依赖。
- **结论**：**澄清关闭**（陈述性条目，非风险）。
- **处置**：登记澄清 —— `plan.service.create(sessionId, input, runId?)` 已覆盖「创建时绑定 run」；**不立单、不复活 `setRunId`**；若未来要「执行开始再绑定 run」，按新需求单处理（同 `updateStatus` 同款补方法 + 判据）。
- **证据**：`plan.repository.ts:18/29/43/48`（run_id 列 + INSERT + `input.runId ?? null`）；`plan.service.ts:30/86/110/115`（PlanView.runId / create 的 `runId?` 入参）；grep `setRunId` 0。

---

### B 节 · 承接轮 37/38 长期入册（12 项）

---

#### R41-B1 · 行数零余量（4 文件）

- **主张**：4 个文件顶格：`executor.service.ts` **753/754**（余 1）、`run-state.service.ts` **356/357**（余 1）、`sessions.controller.ts` **350/350**（余 0）、`model-sync.service.ts` **673/673**（余 0）。棘轮 1246/1246 达标 / 0 越线。任何在这 4 个文件加行的轮次都会撞棘轮。
- **反证 / 消解**：R37-C3 已给两个最顶格的腾了量（`agent-loop.service.ts` 1507/1543 余 36、`runtime.ts` 495/534 余 39）→ **零余量已缓解但未清零**。4 文件**有可压空间**（本轮实测空白行 22/32/18/55、import 行 15/4/12/7；`sessions.controller.ts` 已有合并 import 行）→ 「等价压缩腾余量」是低成本（零行为变化；R37-C3 先例：import 并一行）。其对应判据（`executor.service.test.ts` / `model-sync.service.test.ts` 等）是 protected → 只要行为不变（全量绿）即过。**不是误报**（0/1 余量是事实）→ 可低成本处理。
- **结论**：**立单** → **DEBATE-C3**。
- **处置**：4 文件等价压缩腾余量 ≥3 行/文件（零行为变化）：删连续空行 / import 并一行 / 尾注空白；**不动逻辑**。目标读数：executor ≤750、run-state ≤353、sessions.controller ≤347、model-sync ≤670（每个余 ≥3）。验收：typecheck 0 + 全量 514/4031 全绿 + 棘轮 1246/1246（上限表不动；是否需要 `--tighten` 由执行轮定，默认不 tighten）。
- **证据**：`file-size-baseline.json` ceilings：executor 754 / run-state 357 / sessions.controller 350 / model-sync 673 / agent-loop 1543 / runtime 534；实测 753 / 356 / 350 / 673 / 1507 / 495；棘轮 1246/1246；空白行 22/32/18/55。

---

#### R41-B2 · 委托预算休眠（`delegateBudget` / `delegateFor` / `attenuateBudget` 0 生产调用）

- **主张**：三符号在 `server/src` 各只有 1 处命中 = **定义行**：`budget-authority.ts:190` `delegateBudget(sessionId, childCap)`、`contract-authority.ts:160` `delegateFor(sessionId, spec)`、`budget-guard.ts:166` `attenuateBudget(parent, parentUsage, childRequest)` → 0 生产调用，预算委托面仍休眠。
- **反证 / 消解**：委托属「父子代理链」产品入口；仓库无子代理 / 委托链调用方 → **无自用回路**不立项（v4 §7 开工三查）；轮 35/37 已复核维持，本轮无新证据。
- **结论**：**维持入册**（③ 无自用回路 · 产品裁决）。
- **处置**：维持登记（与轮 37 一致）；未来若有子代理产品入口 → 开新单（不复活旧路径）。
- **证据**：`server/src` grep 三符号各 1 命中（全为定义行，行号如上）。

---

#### R41-B3 · 熔断即终止 run（熔断后模型仍可出文本）

- **主张**：熔断只拒工具调用（`BUDGET_DENIED(reason=circuit_open)`），**不终止 run** —— 模型仍可继续出文本；按严格意义这是「熔断不熔断 run」。
- **反证 / 消解**：R35 protected 判据钉死了现状：`governance-budget-velocity-breaker.test.ts:205` `expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop')`（e2e：熔断后 run 以 `stop` 正常收尾，第 18 行注释同述）→ 改「熔断即终止 run」会动 protected 判据（D4 红线）→ **不可改**。
- **结论**：**维持入册**（③ protected 契约红线）。
- **处置**：维持（登记不动）。若未来要做 → 先走「契约变更单」（改 protected 判据需用户裁决）。
- **证据**：`governance-budget-velocity-breaker.test.ts:18 / 178 / 205`。

---

#### R41-B4 · D-03 红线（adapt-merge 非 .json 契约）

- **主张**：D-03 = `adapt-merge.service.ts` 把 `description` 当内容写 `filePath`（非 .json 目标）—— 历史裁决「契约红线」。
- **反证 / 消解**：protected `merge-atomicity`（tsx：'original'→'适配变更内容'）与 e2e（adapt(client) → merge 成功，含新建 `client/package.json`）钉死；无替代内容源 → 彻底修需 `AdaptChange.content` **契约变更单**。
- **结论**：**维持入册**（③ 契约红线）。
- **处置**：维持（已入册；轮 21 起无变化）。
- **证据**：`docs/review/round21-dogfooding-ledger.md:23 / 119 / 166`（D-03 裁决与理由）。

---

#### R41-B5 · 3 protected 死导出

- **主张**：`--json` 死导出 3 个：`baseline-audit.ts :: writeAuditLog`、`cross-generation-adversarial.ts :: RISK_LEVEL_JUSTIFICATION`、`generation-diff.build.ts :: SHELL_WRITE_COMMANDS`（scan exports=1170 · dead=3）。
- **反证 / 消解**：3 个都在 protected 文件里（不可改）→ 不能删；`scan-capabilities.test.ts:163` 附近 「清理后死导出只剩 protected 3 项（非 protected 死导出 = 0）」的 exact 断言把它钉死（防回潮，也说明非 protected 面是 0）。
- **结论**：**维持入册**（③ protected 不可改）。
- **处置**：维持登记（非 protected 死导出维持 0）。
- **证据**：`--selfcheck`（exports=1170 · dead=3）；`scan-capabilities.test.ts` protectedOnly 三名单。

---

#### R41-B6 · plan 多 done / 默认关闭

- **主张**：plan 分支多 done 事件 + `PLAN_DAG_ENABLED` 默认关闭（缺省关）。
- **反证 / 消解**：`env.ts:123` `PLAN_DAG_ENABLED: z.string().default('')` → 空串 → 默认 false（保守开关）；「多 done」属 SSE 契约语义（改需另立契约单）。轮 37 复核无新证据。
- **结论**：**维持入册**（③ 产品裁决 · 默认关）。
- **处置**：维持登记。
- **证据**：`env.ts:123` 默认 `''`；`env.ts:435` `planDagEnabled: parseBool(env.PLAN_DAG_ENABLED)`。

---

#### R41-B7 · 人格注入（server/src grep PERSONA=0）

- **主张**：人格提示词 v1 无运行时自动注入 —— 只作 system prompt / 角色设定（operator 用法）。
- **反证 / 消解**：本轮实测 `server/src` grep **`PERSONA` = 0 文件**（无注入代码）；注入会改每次 LLM 调用的 system prompt 与 token 计费 → 属产品裁决（轮 30 已登记「人格=魂 / v4=手册，互不替代」）。
- **结论**：**维持入册**（③ 产品裁决）。
- **处置**：维持登记（不注入；用法不变）。
- **证据**：`server/src` 全量 ts grep `PERSONA` = 0；账本 §0 人格表（`PERSONA-CODELENS-V1.md`）。

---

#### R41-B8 · apiConsumers 105·36 近似

- **主张**：HTTP 端点消费方巡检读数 = **105 端点 / 69 有 client 引用 / 36 未引用**（静态字面量近似）。
- **反证 / 消解**：`--selfcheck` 读数与轮 37/40 一致（endpoints=105; unreferenced=36）；静态字面量匹配（`pathPattern` + `${BASE}` 后缀）天然有近似误差；轮 37 抽样核对（plan 5 端点 / checkpoints 3 端点 / skills DELETE 等）client 真 0 引用 → 误差属可接受范围（真未引用为主，不洗绿）。
- **结论**：**维持入册**（③ 可接受近似 · 已抽样核对）。
- **处置**：维持登记。
- **证据**：`--selfcheck` 输出 `endpoints=105; unreferenced=36`；`scan-capabilities.test.ts` 对 artifacts 2 端点 / plugins 5 端点的未引用断言（不洗绿）。

---

#### R41-B9 · Q5 `tokenBudget` 口径

- **主张**：`meta.tokenBudget` = 首档 / `done.tokenBudget` = 自适应终值 —— 两个出口同名字段不同值（观测新口径）。
- **反证 / 消解**：判据已钉两值：`token-budget-adaptive.test.ts:163` `expect(meta.data.tokenBudget).toBe(1280)`（首档 128000×0.01）、`:166` `expect(done.data.tokenBudget).toBe(2560)`（上调终值 128000×0.02）；下游消费方按 done 终值取预算 → 无意改口径（轮 31 起）。
- **结论**：**维持入册**（③ 口径裁决 · 已判据钉住）。
- **处置**：维持登记。
- **证据**：`token-budget-adaptive.test.ts:146 / 163 / 166`。

---

#### R41-B10 · Q6 治理启用语义边界

- **主张**：`GOVERNANCE_GATE_ENABLED` 开启后，`approvalMode='none'` 的工具（type.check / code.check / test.run / eval.run / agent.verify）也会被契约 `ask` 升 hard —— 语义边界。
- **反证 / 消解**：`env.ts:125` `GOVERNANCE_GATE_ENABLED: z.string().default('')` → 默认 false（保守开关隔离；默认行为逐字不变）；开启后的语义是产品口径（轮 32/37 已登记）。
- **结论**：**维持入册**（③ 产品裁决 · 默认关）。
- **处置**：维持登记。
- **证据**：`env.ts:125/436`；`server/src` 命中 2 文件（env.ts ×2 + session-governance.ts ×1）；R32 判据 `governance-enablement.test.ts` 10 例。

---

#### R41-B11 · `rsi.iterations` limit 未截断（观察）

- **主张**：`rsi.controller.ts:98` `const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50) || 50));` —— **没有 `Math.trunc`** → 小数 `limit=2.5` 会被带进 `listIterations(2.5)`。
- **反证 / 消解**：**下游是 JS 数组 `slice`，不是 SQLite `LIMIT`**：`iteration-store.ts` 的 `listIterations(limit = 50)` → `readLedger()…reverse().slice(0, limit)` —— `Array.prototype.slice` 按 `ToIntegerOrInfinity` 截断（2.5 → 2），**不抛 `datatype mismatch`**（与 R38-C1/C2 的 SQLite LIMIT 风险不同类）。边界：`-5` → `Math.max(1,-5)=1`；`0` / `NaN` → `|| 50` → 50；`Infinity` → `Math.min(200,∞)=200`；`abc` → 50。→ **本轮误报**（观察级无缺陷）。
- **结论**：**澄清关闭**。
- **处置**：澄清（无缺陷：slice 语义截断，无 500 / 无 NaN 穿透）；若某天要把这条改成与 runs / judge 完全同口径（`Math.trunc` + 非正回落）→ 可顺手做，但**不立单**（无收益）。
- **证据**：`rsi.controller.ts:98`；`iteration-store.ts` `listIterations` → `.slice(0, limit)`；`rsi.routes.ts:22`（GET /rsi/iterations）。

---

#### R41-B12 · sessions 检索 `limit` 负值语义

- **主张**：`sessions.controller.ts:118-119`：`Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(20, Math.max(1, Math.trunc(rawLimit))) : 10` → **负值回落默认 10**（不是夹到 1）—— 旧语义是「-3 夹到 1」。
- **反证 / 消解**：这是 **R38-C2 有意统一的口径**并由判据钉死：`sessions-search-limit-boundary.test.ts:106` 用例名「limit=-3 → 非正值回落默认 10（与 runs / judge 同口径，不把负数带进 SQL）」；文件头 `:9-10` 明写「非正 / 非有限 / 非数字回落默认 10（…旧实现 -3 夹到 1，属无判据依赖的边缘输入，本轮统一）」。→ 非缺陷（口径已定义）。
- **结论**：**澄清关闭**。
- **处置**：澄清（口径已由 R38-C2 判据钉死；不改）。
- **证据**：`sessions.controller.ts:118-119`；`sessions-search-limit-boundary.test.ts:9-10 / 106`（4 例含 limit=2.5 / 1.9 / abc·Infinity·0 / -3）。

---

## ③ 辩论结论对账表（15 项 · 无未决）

| 编号 | 议题 | 主张（逻辑面摘要） | 反证（质量面摘要） | 结论 | 处置 | 证据（本轮实测） |
|---|---|---|---|---|---|---|
| R41-A1 | 写范围锁词法 vs 物理 | 词法锁不自解析软链；顺序契约无判据 | 今天不可利用（jail 先）；但顺序回退不红 → 非误报 | **立单** DEBATE-C1 | 新增静态护栏判据（1 新测试文件） | 全 tests 同时含 `resolveInSandboxAsync`+`writeScopeFor` = 0；index 5365 < 5948 |
| R41-A2 | 类方法级零引用不在常设口径 | deadExports 是导出级；类方法扫不到 | 轮 41 复跑零引用 0（无现存债）；但低成本可补 | **立单** DEBATE-C2 | repositories 类方法纳入 `scan-capabilities` + 新判据 | 81 方法 → 零引用 0；全量 675 方法 / 79 同名 → 限 repositories |
| R41-A3 | setRunId 删后 run_id 只能 insert 写 | run_id 写入面看起来只有 INSERT | `plan.service.create(…, runId?)` 已带 runId 入参 → 非缺位 | **澄清关闭** | 登记澄清；不复活 setRunId | `plan.service.ts:110/115`；`plan.repository.ts:43/48`；grep setRunId 0 |
| R41-B1 | 行数零余量（4 文件） | executor 753/754、run-state 356/357、sessions.controller 350/350、model-sync 673/673 | R37 已给 agent-loop/runtime 腾量；4 文件有可压空间（空白 22/32/18/55） | **立单** DEBATE-C3 | 等价压缩 ≥3 行/文件（零行为变化） | 棘轮 1246/1246；ceiling 表读数如上 |
| R41-B2 | 委托预算休眠 | 三符号 0 生产调用 | 无子代理/委托链产品入口 → 无自用回路不立项 | **维持入册** | 维持（同上轮） | 三符号各 1 命中=定义行（:190/:160/:166） |
| R41-B3 | 熔断即终止 run | 熔断只拒工具不终止 run | protected e2e 钉死 `finishReason='stop'` → 不可改 | **维持入册** | 维持（契约红线） | `governance-budget-velocity-breaker.test.ts:205` |
| R41-B4 | D-03 红线 | adapt-merge 非 .json 契约红线 | protected 钉死 + 无替代内容源 | **维持入册** | 维持（契约红线） | `round21-dogfooding-ledger.md:23/119` |
| R41-B5 | 3 protected 死导出 | 导出 1170 · dead 3 | 全 protected 不可改；exact 断言钉死 | **维持入册** | 维持登记 | `--selfcheck` exports=1170 dead=3；`scan-capabilities.test.ts` exact 3 |
| R41-B6 | plan 多 done / 默认关 | 多 done 事件 + 默认关闭 | `PLAN_DAG_ENABLED` 默认 `''` → false | **维持入册** | 维持登记 | `env.ts:123` |
| R41-B7 | 人格注入 | 无运行时注入 | `server/src` grep PERSONA=0；注入=产品裁决 | **维持入册** | 维持登记 | 命中 0 文件 |
| R41-B8 | apiConsumers 105·36 | 静态近似读数 | 105/36 一致；抽样真 0 引用 | **维持入册** | 维持登记 | `--selfcheck` endpoints=105 · 36 |
| R41-B9 | Q5 tokenBudget 口径 | meta=首档 / done=终值 | 判据钉两值 | **维持入册** | 维持登记 | `token-budget-adaptive.test.ts:163/166`（1280 / 2560） |
| R41-B10 | Q6 治理启用语义边界 | none 工具被升 hard | 默认 `''` → false（隔离） | **维持入册** | 维持登记 | `env.ts:125` |
| R41-B11 | rsi.iterations limit 未截断 | controller 无 `Math.trunc` | 下游 `Array.slice` 天然截断（非 SQLite LIMIT）→ 误报 | **澄清关闭** | 澄清（无缺陷） | `rsi.controller.ts:98`；`iteration-store.ts` `.slice(0, limit)` |
| R41-B12 | sessions 检索 limit 负值 | 负值回落 10 非夹 1 | R38-C2 有意统一 + 判据钉死 | **澄清关闭** | 澄清（口径已定） | `sessions.controller.ts:118-119`；`sessions-search-limit-boundary.test.ts:106` |

**统计**：立单 **3**（A1 / A2 / B1）· 维持入册 **9**（B2–B10）· 澄清关闭 **3**（A3 / B11 / B12）· 已消解（直接关闭）**0** · 未决 **0**。

---

## ④ 辩论产出变更单（DEBATE-C1..C3 · 仅立单项 · 待下一轮执行）

```
变更单 DEBATE-C1（轮 41 辩论产出 · 待下轮执行）
- 类型：增强（判据 · 静态护栏）
- 来源：剩余风险辩论 R41-A1（写范围锁「词法 vs 物理」差异）
- 位置：server/tests/write-scope-order-guard.test.ts（新文件）
- 现状 → 目标：fs-write.tool.ts 的「path-jail（realpath）先于 writeScopeFor」顺序契约 0 判据
  → 新增静态护栏判据 3 例：
    1) fs-write.tool.ts 中 resolveInSandboxAsync 首次调用位置 < writeScopeFor( 首次位置；
    2) writeScopeFor( 的实参是 jail.sandboxRelative（不得是 String(args.path 原串）；
    3) rename 分支 newJail → writeScopeFor(newJail.sandboxRelative（jail 先于 scope）。
- 自用回路：N/A（增强判据，非新功能）
- 验收判据：新判据文件 3/3 绿；未改 protected（check-protected 0 命中）；全量回归绿
- 闸三问：判据=上述 3 例（indexOf 顺序 + 实参名）；闸门=全量回归 + check-file-size + check-protected；
  账本=§6 一条「写范围锁调用顺序」维护口径
- 基线（改动前）：514 文件 / 4031 用例全绿（round41-baseline-vitest.json）；棘轮 1246/1246
- 预计改动文件：1 新测试文件（~40–50 行），0 src 改动
- 回滚点：删新文件即还原
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C2（轮 41 辩论产出 · 待下轮执行）
- 类型：增强（判据 · 常设口径）
- 来源：剩余风险辩论 R41-A2（类方法级零引用不在 scan-capabilities 常设口径）
- 位置：scripts/review/scan-capabilities.mjs + server/tests/scripts/scan-capabilities-class-methods.test.ts（新文件）
- 现状 → 目标：deadExports 是导出级（类方法扫不到；轮 40 用一次性脚本补出 4 个）
  → --json 新增 classMethodWiring { scope: 'server/src/repositories', scannedFiles, scannedMethods, zeroRef }
  （不改 deadExports.dead 的 exact 3 protected 断言）；--selfcheck 增 1 项类方法自证；
  新判据 3 例（读数非空 / zeroRef=[] / 合成夹具自证：注释自指不算引用）。
- 自用回路：N/A（增强判据，非新功能）
- 验收判据：--selfcheck 11/11（或既有 10 + 新 1）；新判据 3/3 绿；protected scan-capabilities.test.ts 不改不红；全量回归绿
- 闸三问：判据=scan-capabilities-class-methods.test.ts；闸门=全量回归 + --selfcheck + check-file-size + check-protected；
  账本=§4 扫描器行（读数）+ §6 一条维护口径
- 基线（改动前）：--selfcheck 10/10（exports=1170 · dead=3）；repositories 类方法 81 → 零引用 0
- 预计改动文件：1 脚本（scan-capabilities.mjs）+ 1 新判据文件，0 src 改动
- 回滚点：删新字段 + 新文件即还原
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C3（轮 41 辩论产出 · 待下轮执行）
- 类型：精炼（零行为变化）
- 来源：剩余风险辩论 R41-B1（行数零余量 4 文件）
- 位置：server/src/services/tools/executor.service.ts（753/754）·
  server/src/services/agent/run-state.service.ts（356/357）·
  server/src/controllers/sessions.controller.ts（350/350）·
  server/src/services/model-sync/model-sync.service.ts（673/673）
- 现状 → 目标：4 文件余 0/1 行 → 等价压缩腾余量 ≥3 行/文件
  （删连续空行 / import 并一行 / 尾空行；不动逻辑）：
  执行目标 executor ≤750 · run-state ≤353 · sessions.controller ≤347 · model-sync ≤670
- 自用回路：N/A（精炼）
- 验收判据：typecheck 0；全量 514 文件 / 4031 用例全绿（逐用例一致 = 零行为变化）；
  check-file-size 1246/1246 达标 / 0 越线；上限表不动（默认不 --tighten）
- 闸三问：判据=全量 514/4031 全绿 + 行数读数（改前/改后）；
  闸门=check-file-size + check-protected；
  账本=§4 棘轮读数（余量数字）
- 基线（改动前）：棘轮 1246/1246；4 文件读数 753/356/350/673（ceiling 754/357/350/673）
- 预计改动文件：4 src（纯格式压缩；对应判据是 protected，行为不变即绿）
- 回滚点：写前备份 .bak（codelens-run/backups/）
- 状态：待办（下轮执行）
```

**行为变化声明**：三张单均为「待办」—— **本轮未执行**（辩论轮边界）。下一轮执行时按各自验收判据红→绿推进。

---

## ⑤ 本轮落盘与账本更新

- 新文档：`docs/review/round41-remaining-risk-debate.md`（本文件）。
- 基线 / 收口读数：`docs/review/round41-baseline-vitest.json`（514 文件 / 1562 suites / 4031 用例，开工）、`docs/review/round41-vitest.json`（收口）。
- `CAPABILITY-LEDGER.md`：
  - 文首「最近扫描」补轮 41 注记（读数同轮 40：514/4031；exports=1170 · dead=3；105·36）。
  - §4 读数行补轮 41（check-protected 0/5；reanchor 759/759 drift 0 / added 0；棘轮 1246/1246）。
  - §5 新增「轮 41 · 剩余风险辩论」段（15 项结论：立单 3 / 维持 9 / 澄清关闭 3 + 关键读数）。
  - §6 新增 1 条「剩余风险辩论维护（轮 41）」汇总口径（按规则商榷 #2：维持项统一进 §5；§6 只增 1 条）。
- `RSI-REVIEW-LOG-NEW.md`：追加轮 41 节（规则商榷 + 逐条辩论 + 对账表 + 变更单 + 门禁表）。
- 临时辅助脚本 14 个（`codelens-evolution-workbench/_r41_*.mjs` ×13 + `_r41_log_segment.md`）收口自删。
- 未写 `.self-upgrade/`（D4 已收敛 759；本轮无新增判据文件，无需重锚提案）。

---

## ⑥ 守护门禁表（本轮改文件：3 文档面 + 2 报告）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| 全量测试（开工基线） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round41-baseline-vitest.json`（cwd=server） | **514 文件 / 1562 suites / 4031 用例全绿**（failed 0 / pending 0） | 0 |
| 全量测试（收口） | 同上 → `round41-vitest.json` | **514 / 1562 / 4031 全绿**（failed 0 / pending 0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | **1246/1246 达标 / 0 越线**（豁免 91） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **759 / 现扫 759**；drift 0 / missing 0 / added 0 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动 5 路径>` | **0/5 命中 protected**（baseline 759） | 0 |

> 本轮只改文档面（docs + 账本 + 主日志 + 报告），未改 src / tests → typecheck 与行为面零影响；`build` 产物无新代码。D4 基线保持 759（无新增判据 → 无 added，无需 guardian 重锚）。

---

## ⑦ 收口总结

轮 41（**剩余风险辩论** · v4 第 21 轮）四拍闭环：**规则商榷** —— CodeLens 表态同意 + 4 处修改（立单必带闸三问 / 维持统一入 §5+§6 一条汇总 / 关闭项证据须可复跑 / 辩论轮不改 src·tests），已并入本轮规则；**逐条辩论 15 项**（无未决）→ **立单 3 项**（DEBATE-C1 写范围锁「jail 先于 scope」静态护栏判据；DEBATE-C2 repositories 类方法级零引用纳入 `scan-capabilities` 常设口径；DEBATE-C3 4 个零余量文件等价压缩腾余量）、**维持入册 9 项**（委托预算休眠 / 熔断即终止 run / D-03 红线 / 3 protected 死导出 / plan 多 done·默认关 / 人格注入 / apiConsumers 105·36 / Q5 口径 / Q6 边界）、**澄清关闭 3 项**（A3 setRunId → `plan.service.create(…, runId?)` 已覆盖；B11 rsi.iterations 下游是数组 slice 非 SQLite LIMIT → 误报；B12 sessions 检索负值回落 10 已由 R38-C2 判据钉死）。

**数据**：开工基线 514 文件 / 1562 suites / 4031 用例全绿；收口全量同读数；棘轮 1246/1246 达标 / 0 越线；`--selfcheck` 10/10；D4 759/759（drift 0 / missing 0 / added 0）；`check-protected` **0/5**（本轮改动 5 路径全非 protected）；未写 `.self-upgrade/`；临时脚本 7 个收口自删。

**剩余风险辩论完成**（15/15 有结论 · 无未决 · 立单 3 张待下轮执行）。
