# 轮 30 · 人格提示词 v1 落盘 + plan 子系统判据 / trace 修复 · 混合模式（诊断 → 2a 修复 / 增强 / 新功能）

> 轮次：30（2026-12-23）· 协议：v4 第 10 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 29 版）② 基线：typecheck ✓ / build ✓ / 全量 **486 文件 / 3900 用例全绿**（既有红 0）③ 轮次 / 靶区（自主确定）：**用户点名「人格提示词给 codelens 更新一下」+ 尚未被轮 1-29 深度处理的 plan 子系统（纯逻辑 / HTTP 控制器 / 端到端）** ④ 模式：混合（诊断 → 2a 修复 / 精炼 / 增强 / 新功能）⑤ 四拍 ⑥ 收尾
> 落盘：`docs/review/round30-persona-plan.md`、`docs/review/round30-vitest.json`、`PERSONA-CODELENS-V1.md`（仓库根，新）、`CAPABILITY-LEDGER.md`（仓库根，轮 30 更新）；未写 `.self-upgrade/`；临时探针 `docs/review/.round30-*` 全部自删；未触碰 protected 文件（check-protected 0/7）。
> 结论先行：**人格提示词 v1 落盘 + 账本登记 + 判据（R30-C1）**；**plan 纯逻辑判据 13 例（R30-C2）**；**plan 分支 trace 误标 error → 修 + 端到端判据 2 例（R30-C3）**；**PlanController HTTP 5 端点判据 7 例（R30-C4）**；D-02/D-03/D-04/D-05 复核维持（R30-C5）。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问）

> 靶面 = 用户点名的人格提示词更新（`docs/review/persona-codelens-v1.md`，6,024 字节，sha256=d86c479d…）+ 从未被轮 1-29 深度处理的 `services/plan/*` 与 `controllers/plan.controller.ts` + v4 能力账本巡检。
> 选靶依据：轮 29 已收口 D-01 + 会话导出 / artifacts 列表 / checkpoints 控制器；本轮不重复触碰；`plan` 子系统在 server/tests 0 命中（`plan-mode` / `plan-branch` / `plan-runner` / `plan-splitter` / `PlanController` / `/plans` 路径全部 0），且轮 1-29 的任何 review 文档都未处理过它。
> 能力账本巡检（`node scripts/review/scan-capabilities.mjs --json`，2026-12-23）：工具 30 / 未注册 0；路由 27/27 已挂载；调度器 8；CLI 73；接线巡检 463 目标 → **仅库内 5（全 fixtures / protected 测试辅助）、零引用 0**；`deadExports` 1162 导出 → **3 个 0 引用（全在 protected 文件）**；`apiConsumers` 105 端点 / 36 未引用（静态近似，与轮 29 同）→ 无新「已写未接线 / 零引用」可立接线单；巡检结论并入 R30-C5。
> 人格提示词原件校验（node crypto）：`bytes 6024 sha256 d86c479d4685868af8542af60b83a70326156343b82e35d3c2b633e2bb439220`（与用户给的 sha256 前缀一致）。

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R30-Q1 | 中 | `services/plan/{plan-mode,plan-branch,plan-runner,plan-splitter}.ts` + `controllers/plan.controller.ts` + `routes/plan.routes.ts` | plan 子系统在 `server/tests` **0 命中**（basename 比对：四个逻辑文件 / PlanController / `/plans` 全 0；`server/tests` 只有 plan.service 的服务层判据）；轮 1-29 review 文档从未处理 | plan 模式（`executionMode='plan'` + `PLAN_DAG_ENABLED`）整条拆分 / 执行 / 接管链路与 5 个 HTTP 端点（归属 / 校验 / 409 映射）没有任何回归网 → 改坏了不会红 | C2：补纯逻辑判据；C4：补 PlanController HTTP 判据 |
| R30-Q2 | 中 | `services/agent/agent-loop.service.ts:493` | `if (await runPlanBranch(loopP, host)) return;` —— 早返回分支**跳过** `traceStatus = runStatus.value`；traceStatus 悲观初值 `'error'`。探针实跑（FakeLlm + observabilityEnabled）：2 条交付物都 `done(stop)`、2 个 done 事件，但 `agent_traces.status = 'error'`（span_count=6） | 可观测面撒谎：成功的 plan run 被记成 error trace（回放 / 统计 / 审计误判） | C3：早返回前同步 `traceStatus = runStatus.value`；补端到端判据 |
| R30-Q3 | 中（用户点名） | 仓库根（缺 `PERSONA-CODELENS-V1.md`）+ `CAPABILITY-LEDGER.md` | 用户提供《CodeLens 演化智能体 · 人格提示词 v1》（原件 `docs/review/persona-codelens-v1.md`，6,024 字节）要求「给 codelens 更新一下」：尚未落到使用位置、账本未登记、无一致闸 | 「魂」只在 docs/review 里，不是 CodeLens 的使用面；改坏了会静默漂移 | C1：落盘 + 账本登记 + 判据 |
| R30-Q4 | 信息 | D-02..D-05 / 能力账本巡检 | 复核：D-02 治理层默认休眠 / D-03 adapt-merge 契约红线 / D-04 账本已在 / D-05 巡检无新项（与轮 29 同读数） | — | C5：维持登记 |
| R30-Q5 | 低 | `agent-loop.service.ts` 1543/1543、`runtime.ts` 534/534、`mcp-manager.service.ts` 357/358 | 行数棘轮零余量（E-15 未结项） | 任何新增行都会撞棘轮 | 登记（本轮未触碰；C3 改动在原行内完成，行数不变） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓不可验证 / 裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R30-B1 | 中 | `services/plan/{plan-splitter,plan-runner,plan-mode,plan-branch}.ts` | 4 个关键逻辑（交付物拆分 / 短路执行器 / 模式入口 / 分支接管）**不可验证**：无任何判据能证明「多行拆 unit / 失败短路 / 单行不接管 / 逐 unit 插消息」正确 | 逻辑裸奔：`as unknown as TaskUnit`、`units.length <= 1 ? [] : units` 这类边界改动无人守 | C2：`tests/plan-mode.test.ts` 13 例 |
| R30-B2 | 中 | `controllers/plan.controller.ts`（130 行）+ `routes/plan.routes.ts` | 5 端点无判据：归属 fail-closed（`assertSessionOwned`）、参数校验（uuid / limit 1..100）、非法流转 409 `PLAN_INVALID_TRANSITION` 从未被断言 | HTTP 面裸奔；同族 artifacts / checkpoints 都有 HTTP 判据，plan 独缺 | C4：`tests/plan-controller-http.test.ts` 7 例 |
| R30-B3 | 中 | `agent-loop.service.ts` plan 分支（`runPlanBranch` 接线） | plan 模式端到端 **0 判据**：没有任何用例跑过 `executionMode='plan' + PLAN_DAG_ENABLED=true` → R30-Q2 的 trace 假值得以潜伏（无闸） | 整条模式只靠「理论上能跑」 | C3：`tests/plan-mode-e2e.test.ts` 2 例（FakeLlm + observability） |
| R30-B4 | 低 | `PERSONA-CODELENS-V1.md` | 人格提示词落盘后无一致闸：与用户原件（sha256 钉死）一旦漂移无人发现；账本登记是否在也无断言 | 文档漂移 | C1：`tests/persona-codelens.test.ts` 3 例 |

### 咬合闭环（双清单互喂）

- **Q1 ↔ B1 / B2**：0 判据（空转）↔ 关键逻辑裸奔 → 补 `tests/plan-mode.test.ts`（13 例）+ `tests/plan-controller-http.test.ts`（7 例）。
- **Q2 ↔ B3**：trace 假值（空转：可观测面读数与事实不符）↔ 无端到端判据（裸奔）→ 修 `agent-loop.service.ts:493` + `tests/plan-mode-e2e.test.ts`（2 例，**首跑 1 failed → 绿**）。
- **Q3 ↔ B4**：人格提示词未落盘（空转）↔ 无一致闸（裸奔）→ 落盘 + 账本登记 + `tests/persona-codelens.test.ts`（3 例，**首跑 2 failed → 绿**）。
- **Q4 ↔ 巡检**：无新证据 → 维持登记（C5）。

### 闸三问（每条空转 / 裸奔项必答）

| 编号 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R30-C1 | `server/tests/persona-codelens.test.ts` 3 例（sha256 / 字节一致 / 账本登记） | 全量测试（vitest） | `CAPABILITY-LEDGER.md` §0 登记 + §5 轮 30 行 |
| R30-C2 | `server/tests/plan-mode.test.ts` 13 例 | 全量测试（vitest） | `CAPABILITY-LEDGER.md` §5 轮 30 行 |
| R30-C3 | `server/tests/plan-mode-e2e.test.ts` 2 例（含 trace status=ok 红→绿） | 全量测试（vitest） | `CAPABILITY-LEDGER.md` §5 + §6「plan 模式维护」 |
| R30-C4 | `server/tests/plan-controller-http.test.ts` 7 例 | 全量测试（vitest） | `CAPABILITY-LEDGER.md` §5 轮 30 行 |
| R30-C5 | 不适用 · 复核登记项（无新代码） | 扫描器 `--selfcheck` 10/10 | `CAPABILITY-LEDGER.md` §5 维持记录 |

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 自用回路（新功能必填） | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R30-C1 | 新功能 | 需求#（用户点名 · 人格提示词更新）+ 裸奔 R30-B4 | 仓库根 `PERSONA-CODELENS-V1.md`（新）+ `CAPABILITY-LEDGER.md` | 人格提示词 v1 只在 docs/review → 落到 CodeLens 使用位置（仓库根，逐字节一致）+ 账本登记（版本 v1 / 上游 v4 / 用途 system prompt / sha256） | 环节=CodeLens 自身 system prompt / 角色设定（v4 开工 6 步第 1 步读账本 → §0 人格卡）→ 触发=每轮开工 / 收口 → 调用链=`PERSONA-CODELENS-V1.md` → 账本 §0 → 本轮正文（人格自检 5 问）→ 产出=落盘文件 + 账本登记 → 痕迹=sha256 校验读数 + `tests/persona-codelens.test.ts` | `tests/persona-codelens.test.ts` 3 例绿（首跑 2 failed） | 写前备份 `codelens-run/backups/2026-12-23T03-54-42-968Z__CAPABILITY-LEDGER.md.bak`；新文件删掉即回滚 | **验收绿** |
| R30-C2 | 增强 | 空转 R30-Q1 / 裸奔 R30-B1 | `services/plan/*`（判据 only，不改源码） | plan 纯逻辑 0 判据 → 13 例判据锁住 splitDeliverables / runPlan / runPlanMode / runPlanBranch | — | `tests/plan-mode.test.ts` 13/13 绿 | 新测试文件删除即回滚 | **验收绿** |
| R30-C3 | 修复 | 空转 R30-Q2 / 裸奔 R30-B3 | `server/src/services/agent/agent-loop.service.ts:493` | plan 分支早返回未同步 traceStatus → 成功的 plan run trace 误标 `error`；改为早返回前 `traceStatus = runStatus.value`（同一行内，行数不变 1543/1543） | — | `tests/plan-mode-e2e.test.ts` 2 例绿（首跑 1 failed：trace `error` ≠ `ok`） | 备份 `codelens-run/backups/20261223-115309-900215__server_src_services_agent_agent-loop.service.ts.bak`（改回 1 行） | **验收绿** |
| R30-C4 | 增强 | 空转 R30-Q1 / 裸奔 R30-B2 | `controllers/plan.controller.ts`（判据 only，不改源码） | PlanController 5 端点 0 判据 → 7 例判据（201/200/404/400/409/403 fail-closed） | — | `tests/plan-controller-http.test.ts` 7/7 绿 | 新测试文件删除即回滚 | **验收绿** |
| R30-C5 | 复核/登记 | D-02..D-05 + 能力账本巡检 | — | D-02/D-03/D-04/D-05 复核无新证据 → 维持；巡检无新接线单 | — | 扫描器 `--selfcheck` 10/10；账本 §5 更新 | — | **已登记** |

---

## ③ 执行（逐张单红 → 绿）

### R30-C1（新功能 · 人格提示词 v1 落盘）

- **落盘**：`node -e "fs.copyFileSync('docs/review/persona-codelens-v1.md','PERSONA-CODELENS-V1.md')"` → 输出 `copied bytes 6024 sha256 d86c479d4685868af8542af60b83a70326156343b82e35d3c2b633e2bb439220`（与用户原件逐字节一致，sha256 相同）。
- **账本登记**（`CAPABILITY-LEDGER.md`，写前备份 `codelens-run/backups/2026-12-23T03-54-42-968Z__CAPABILITY-LEDGER.md.bak`）：
  - 新增 **§0「人格提示词（魂 · 与 v4 手册配套）」**：能力=人格提示词 v1（「双刀」CodeLens 代码演化智能体）；版本=v1（2026-12-23）；上游=上游 v4（《CodeLens 代码演化提示词 v4（Agent 执行版）》，手册；本文件是「魂」，配套使用、不替代 v4）；用途=system prompt / 角色设定；路径=`PERSONA-CODELENS-V1.md`（仓库根；原件 `docs/review/persona-codelens-v1.md`）；校验=sha256 `d86c479d…`（6,024 字节）；判据=`server/tests/persona-codelens.test.ts`；状态=自用中（验用）。
  - **替换关系**：仓库此前**无旧版人格提示词**（全仓检索 `人格` / `persona` 只有产品文档与本客户端原件）→ 本次为首次落盘（v1）；v4 流程协议不受影响（人格只提供「魂」，不新增/覆盖任何流程规则）。
  - 文首读数更新（轮 30）；§5 新增轮 30 行；§6 新增「人格提示词维护」+「plan 模式维护」两条。
- **判据**：`server/tests/persona-codelens.test.ts`（3 例：① 仓库根文件存在且 sha256 / 逐字节等于原件；② 内容含「魂 / 手册」分工与 v1 → v4 上游声明；③ 账本登记路径 / 版本 v1 / 上游 v4 / system prompt / sha256）。
- **红 → 绿**：首跑 **2 failed / 1 passed**（① 断言写错：文件里是「**版本**：v1」不是英文 `version`；② 账本尚未登记 `PERSONA-CODELENS-V1.md`）→ 修断言 + 补账本登记 → **3/3 绿**。

### R30-C2（增强 · plan 纯逻辑判据）

- **新增** `server/tests/plan-mode.test.ts`（13 例）：
  - `splitDeliverables`（4 例）：多行 → `unit-0/1/2` 且前缀剥离；`- * (1) 1、` 前缀同口径；单行 → `[]`（不接管）；标点/空白行与 <2 字符行跳过、凑不够 2 个 unit 仍 `[]`。
  - `runPlan`（3 例）：顺序执行 + `onUnit` 状态序列；首败短路（后续 `skipped` 且不再调 `runUnit`）；`runUnit` 抛异常折算 failed 不冒泡 + summary 截断 300。
  - `runPlanMode`（3 例）：`plan:unit` 阶段 `unit-0:running → done → unit-1:running → done` 顺序；单行 `units=0` 不调 runUnit 不发阶段；第二条失败 → `ok=false`、`units=3`（含 skipped 槽位）。
  - `runPlanBranch`（3 例）：拆分成功 → 接管 true、逐 unit 插 user 消息并复用主循环（`req.message` / `userMsg.id` 传参正确）；首条失败（`status.value='error'`）→ 第二条不再执行、仍返回 true；单行 → false、不插消息不跑循环。
- **红 → 绿**：补判据类，首跑即 **13/13 绿**（锁既有行为，不改源码）。

### R30-C3（修复 · plan 分支 trace 误标 error）

- **诊断实测（探针，已删）**：`executionMode='plan'` + `config.planDagEnabled=true` + `createRuntime({ observabilityEnabled: true })`，2 行交付物、FakeLlm 两步文本答：
  - `DONE_COUNT 2 ["stop","stop"]`、`GEN_REQS 2`、messages=`[原消息, 单元1, 助手, 单元2, 助手]`（plan 模式确实跑通）；
  - `TRACES [{"status":"error","span_count":6}]` —— **成功 run 的 trace 是 error**。
- **根因**：`agent-loop.service.ts:493` `if (await runPlanBranch(loopP, host)) return;` 早返回，跳过第 495 行 `traceStatus = runStatus.value;`；`traceStatus` 悲观初值 `'error'`（第 394 行），随后 `finally → finalizeRun → trace.endTrace(traceId, traceStatus)`（第 789 行）写入 error。
- **修复**（同一行内，行数不变）：
  ```ts
  if (await runPlanBranch(loopP, host)) { traceStatus = runStatus.value; return; }
  ```
- **判据**：`server/tests/plan-mode-e2e.test.ts`（2 例）：
  1. 2 条交付物：2 次上游生成；`plan:unit` detail 序列 `unit-0:running / unit-0:done / unit-1:running / unit-1:done`；user 消息=`[原消息,'调研模块','编写测试']`；**`agent_traces.status === 'ok'`**（修复前为 `error`）。
  2. 单行消息不触发 plan 分支：1 次上游、1 个 done、无 `plan:unit`、trace `ok`。
- **红 → 绿**：修复前首跑 **1 failed / 1 passed**（用例 1 断言 `expected 'error' to be 'ok'`）→ 应用修复 → **2/2 绿**。

### R30-C4（增强 · PlanController HTTP 5 端点判据）

- **新增** `server/tests/plan-controller-http.test.ts`（7 例，controller 级 mock req/res + 内存 DB）：
  1. `POST /sessions/:sessionId/plans` → 201 draft，`GET /plans/:planId` 回读一致（title / steps / sessionId）；
  2. `GET /sessions/:sessionId/plans` → 本会话全量 + `?limit=2` 生效；
  3. `GET /plans/:planId`：未知 uuid → 404 `PLAN_NOT_FOUND`；非法 uuid → 400 `VALIDATION_ERROR`；
  4. `PUT /plans/:planId` → 整体替换 title/steps（状态仍 draft）；空 steps → 400；
  5. `PATCH /plans/:planId/status`：draft→approved 200；再次 approved → 409 `PLAN_INVALID_TRANSITION`；非法取值 400；未知 id 404；
  6. 归属 fail-closed：无令牌 / 他人令牌 → 403 `SESSION_ACCESS_DENIED`（list / detail / replace / status 全族）；
  7. list 参数校验：`limit=abc/0/101` → 400；非 uuid sessionId → 400。
- **红 → 绿**：补判据类，首跑即 **7/7 绿**（不改源码）。

### R30-C5（复核 / 登记）

- D-02 治理层默认休眠：无新证据（`gateFor()` 无签发入口）→ 维持。
- D-03 adapt-merge 非 .json 契约红线：protected 用例钉住，无替代内容源 → 维持。
- D-04 能力账本：已存在并更新（本轮 §0 新增）。
- D-05 Dogfooding 巡检：工具 30 / 路由 27/27 / 调度器 8 / CLI 73 / 接线 463 → 仅库内 5、零引用 0；死导出 1162→3（protected）；apiConsumers 105/36 未引用 → 无新单。
- E-15 行数棘轮零余量仍登记（`agent-loop.service.ts` 1543/1543 本轮未增行；`runtime.ts` 534/534；`mcp-manager.service.ts` 357/358）。

---

## ④ 测试备注

| 判据文件 | 目的 | 运行方式 | 预期（首跑 → 终态） |
|---|---|---|---|
| `server/tests/persona-codelens.test.ts` | 人格提示词 v1 落盘 + 账本登记一致闸 | `cd server && node node_modules/vitest/vitest.mjs run tests/persona-codelens.test.ts` | 2 failed → **3/3 绿** |
| `server/tests/plan-mode.test.ts` | plan 拆分 / 执行器 / 模式入口 / 分支接管纯逻辑 | `… run tests/plan-mode.test.ts` | **13/13 绿** |
| `server/tests/plan-mode-e2e.test.ts` | plan 模式端到端 + trace 真值（红→绿） | `… run tests/plan-mode-e2e.test.ts` | 1 failed → **2/2 绿** |
| `server/tests/plan-controller-http.test.ts` | PlanController 5 端点（归属/校验/409） | `… run tests/plan-controller-http.test.ts` | **7/7 绿** |
| 全量 | 回归 | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round30-vitest.json` | **490 文件 / 3925 用例全绿** |

- 新增判据文件 4 个（+25 用例）；基线 486/3900 → 490/3925。
- `plan-mode-e2e.test.ts` 通过 `config.planDagEnabled = true`（try/finally 恢复）开启分支；每用例独立 runtime（`observabilityEnabled: true`）+ FakeLlm，单测 ~0.3–0.7s。
- 本轮无新增/修改 protected 文件（check-protected 0/7）。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源（空转·裸奔·未接线·结构债·需求） | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R30-C1 | 30 | 新功能 | 需求#（用户点名 · 人格提示词 v1）+ 裸奔 R30-B4 | `PERSONA-CODELENS-V1.md`（仓库根，sha256 与原件一致）+ 账本 §0 登记 + 3 例判据 | 自用中（验用）：账本 §0 + 本轮收口正文按人格自检 5 问 | **验收绿** |
| R30-C2 | 30 | 增强 | 空转 R30-Q1 / 裸奔 R30-B1 | plan 纯逻辑判据 `tests/plan-mode.test.ts` 13 例 | — | **验收绿** |
| R30-C3 | 30 | 修复 | 空转 R30-Q2 / 裸奔 R30-B3 | `agent-loop.service.ts:493` 早返回同步 `traceStatus`；`tests/plan-mode-e2e.test.ts` 2 例（red→green） | — | **验收绿** |
| R30-C4 | 30 | 增强 | 空转 R30-Q1 / 裸奔 R30-B2 | `tests/plan-controller-http.test.ts` 7 例（5 端点 + 归属 fail-closed） | — | **验收绿** |
| R30-C5 | 30 | 复核/登记 | D-02..D-05 + 能力账本巡检 | D-02/D-03/D-04/D-05 维持；巡检无新接线单；E-15 登记 | — | **已登记** |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（server）+ `node ../scripts/build-hash.mjs`（server cwd… 根脚本） | tsc 0 错；buildHash `unknown-1797998126202`（03:55:26Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round30-vitest.json`（cwd=server） | **490 文件 / 3925 用例全绿**（失败 0 / skipped 0 / success=true；基线 486/3900 → +4 文件 / +25 用例） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 1221/1221 达标 / 0 越线（豁免 91） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（endpoints=105; unreferenced=36; exports=1162; dead=3; timers=8; cli=73; targets=463） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（7 路径） | **0/7 命中 protected**（727 baseline） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check` | baseline 727 / 现扫 735；**drift 0** / missing 0 / **added 8**（轮 29 ×4 + 轮 30 ×4） | 0 |

### 能力账本更新（`CAPABILITY-LEDGER.md`，本轮已落盘）

- 新增 **§0 人格提示词（魂 · 与 v4 手册配套）**：版本 v1 / 上游 v4 / 用途 system prompt / 路径 / sha256 / 判据 / 状态自用中（验用）+ 替换关系说明（此前无旧版）。
- 文首读数：轮 30 扫描（2026-12-23）——工具 30 / 29 `.tool.ts`（未注册 0）；路由 27/27；调度器 8；CLI 73；接线巡检 463（仅库内 5、零引用 0）；apiConsumers 105 → 未引用 36；死导出 1162 → 3（全 protected）；全量 **490 文件 / 3925 用例**。
- §5 新增「人格提示词 v1 落盘 + plan 模式判据 / trace 修复（轮 30 · R30-C1..C5）」段。
- §6 新增「人格提示词维护」「plan 模式维护」两条。

### 收口结论

轮 30 以 **用户点名的人格提示词 v1 落盘 + 从未被轮 1-29 深度处理的 plan 子系统** 为靶，逐条机器实测后收口：

1. **人格提示词 v1 落盘**（需求单独立单）：`PERSONA-CODELENS-V1.md`（仓库根，6,024 字节，sha256 `d86c479d…` 与用户原件逐字节一致）+ `CAPABILITY-LEDGER.md` §0 登记（版本 v1 / 上游 v4 / 用途 system prompt）+ 3 例判据；**替换关系**：仓库此前无旧版人格提示词，本次首次落盘；人格=魂、v4=手册，配套使用、互不替代。
2. **修掉一个真 trace 假值**：`executionMode='plan'` + `PLAN_DAG_ENABLED=true` 成功跑完（2 unit done(stop)）后 `agent_traces.status` 仍为 `error` —— 早返回分支跳过 `traceStatus = runStatus.value`；修复后 trace=ok，2 例端到端判据（首跑 1 failed → 绿）。
3. **补齐 plan 子系统 0 判据**：纯逻辑 13 例（拆分/执行器/入口/分支）+ PlanController HTTP 5 端点 7 例（归属 fail-closed / 校验 / 409 映射）。
4. **复核维持**：D-02 默认休眠 / D-03 契约红线 / D-04 账本已在 / D-05 巡检无新项；E-15 行数棘轮零余量登记。
5. 全量 **490 文件 / 3925 用例全绿**；9 项门禁全绿 exit 0；D4 drift 0 / added 8（只提案）。

### 剩余风险（入册）

1. **D4 added 8 未入 protected**（轮 29 的 4 + 轮 30 的 4：`persona-codelens` / `plan-mode` / `plan-mode-e2e` / `plan-controller-http` + 上轮 4）→ 只提案，不自动重锚。
2. **D-02 治理层仍默认休眠**（`gateFor()` 无签发入口；产品签发项）→ 维持。
3. **D-03 adapt-merge 非 .json 契约红线**（protected 钉住）→ 维持。
4. **`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only**（E-02，产品裁决）→ 维持。
5. **3 protected 死导出**（不可改）→ 维持。
6. **`server/config/plugins.json` 历史残留**（`server/config/` 写范围外）→ 待 guardian / 用户清理。
7. **行数棘轮零余量**：`agent-loop.service.ts` 1543/1543（本轮同行走查，未增行）、`runtime.ts` 534/534、`mcp-manager.service.ts` 357/358 → 维持登记。
8. **plan 模式一条 run 多个 `done` 事件**：`runPlanBranch` 逐 unit 走主循环，每 unit 各 finish 一次（探针：`DONE_COUNT 2`）；本轮未改语义，登记为观察项（客户端按 SSE 流读取；如需「单一 done」需另立契约单）。
9. **plan 分支默认关闭**（`PLAN_DAG_ENABLED` 缺省 false）→ 维持既有默认；本轮仅补判据与 trace 真值。
10. **apiConsumers 仍为静态近似**（36 未引用；plan 5 端点 / anchors 3 端点等静态未命中）→ 维持。
11. **人格提示词尚无运行时自动注入**（作为 operator / system prompt 的角色设定使用，未接进代码里的 prompt 装配）→ 观察项（若需要自动注入另立单）。

### D4 重锚提案（模型只提案；guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 30：新增 4 判据纳入 protected（persona-codelens / plan-mode / plan-mode-e2e / plan-controller-http）+ 轮 29 遗留 4（session-export-null-tool-calls / artifacts-list-pagination / checkpoints-pin-gate / sessions-device-token-csprng）"
```

> 前置：`--check` 已确认 drift 0 / missing 0；added 8 全为新增判据文件。写前自动备份 + 追加 baseline-audit.jsonl。
