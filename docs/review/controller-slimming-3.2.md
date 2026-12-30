# 批次 3.2「controller 减脂」交付说明（F-17 · M2 异结构进化团队）

> 交付时点：2026-12-30（批次 2.7 工程提交 `47b7a86` + 基线重锚 `7e48dfd` 之后）。
> 开工 HEAD = `7e48dfd`；本文所有读数均为最终合并树实测。
> 执行模式：M2 异结构进化团队——两名互斥文件所有权的实施代理并行 → resume 原代理交叉只读互审 → 修复轮 → lead 独立端到端复核、全量测试对账、账本同步与精准基线重锚。全程未放宽 D4 判据，未修改任何既有受保护测试。

## 1. F-17 三块减脂对照

| 报告项 | 落地内容 | 关键文件 | 验证判据 |
|---|---|---|---|
| ① checkpoint 闸门重复手写 | 双重闸门（能力开关 + 回滚确认头）收敛为 `middlewares/checkpoint-gates.ts` 单一来源：`ROLLBACK_CONFIRM_HEADER`/`ROLLBACK_CONFIRM_VALUE` 常量、`checkpointGatesBlocked()` 判定、`requireConfirmHeader()` / `requireCheckpointGates(isEnabled, { confirm })` 中间件；路由挂载与 controller 直调共用同一判定，409/400 响应体逐字节同 HEAD | `server/src/middlewares/checkpoint-gates.ts`、`server/src/routes/checkpoints.routes.ts`、`server/src/controllers/checkpoints.controller.ts` | `server/tests/checkpoint-gates.test.ts`（13 例） |
| ② `PlanController` 未入 runtime 装配 | `runtime.ts` 新增 `planController = createPlanController(db)` 并作为返回字段；`app.ts` 改用 `runtime.planController` 并删 `createPlanController` import；`plan-wiring.ts` 导出兼容 | `server/src/runtime.ts`（493→498 行 ≤534，形态 `{4,46,1}` 不变）、`server/src/app.ts`（274→273 行）、`server/src/plan-wiring.ts` | `checkpoint-gates.test.ts` 装配断言 + `code-shape` / `file-size` 棘轮 |
| ③ sessions 控制器过厚 | DTO mapper 与创建/详情编排下沉：`services/session/session.mapper.ts`（`publicSession` / `safeParseSummary` / `safeParseJson` / `toMessageView` / `toToolCallView` / `toApprovalView`）、`services/session/session.service.ts`（`createSessionForDevice` CSPRNG `dt_`+24hex 复用与签发、`buildSessionDetail` 4 参编排）；`sessions.controller.ts` **336→221 行**（ceiling 350），形态 `(0,2,1)→(0,0,0)`，5 参构造签名与全部 HTTP 响应逐字段不变 | `server/src/services/session/*`、`server/src/controllers/sessions.controller.ts` | `server/tests/session-controller-slim.test.ts`（8 例） |

## 2. 闸门顺序与等价性边界

- **顺序固定「先能力、后确认」**：能力未开启时先返回 409 `CAPABILITY_DISABLED`（`{ enabled:false, error:{ code, message, hint } }`），即使请求带了确认头也一样——能力都没开时，用户填什么都没意义。两条 rollback POST 的挂载顺序由判据用 `indexOf` 位置锁钉住（能力闸门索引 < 确认头索引），防止「能力未开被误报 400」。
- **路由挂载与 controller 直调等价**：`CheckpointsController.rollback` / `rollbackRun` / `getRun` 仍各自调用 `checkpointGatesBlocked()`；受保护测试 `checkpoint.service.test.ts`、`data-plane-access.test.ts` 直调 `new CheckpointsController(...)` 的路径零变化（drift = 0）。
- **`requireCheckpointEnabled` 不保留**：首轮为实现「独立能力闸门中间件」而导出，最终只有 `requireCheckpointGates(isEnabled)` 一种形态被路由使用；该导出若保留即为未用导出，会破坏 `deadExports` 精确 3 项的钉死读数。故删除，测试只保留 `requireConfirmHeader` 的独立中间件断言。
- **`scripts/file-size-baseline.json` 移除 `sessions.controller.ts` 豁免条目**：控制器缩到 221 行后，`file-size-ratchet.test.ts`（受保护）的「清单里不得混进已达标文件」会红。R95-C1 `file-size-ratchet-exempt-shrink-legal.test.ts` 明确把「文件已缩到 ≤ limit」列为**有据删条**合法形态；按 `docs/review/line-ratchet-split-plan.md` 第 307 行同款时序，清单随工程提交入库后 `HEAD:scripts/file-size-baseline.json` 锚点即含新清单，`exempt-shrink.test.ts` 的三条单向断言（提交前本地红）在提交后自动转绿。**未走 `--tighten`**：该出口会把 29 条 ceiling 一并下调（含并发流文件），超出本批范围，已回滚改用精准单条移除。

## 3. M2 过程与交叉互审闭环

- 实施分工：Agent A 独占 checkpoint 闸门中间件 + PlanController 装配（7 文件）；Agent B 独占 sessions mapper/service 下沉（4 文件）；全程禁止 git 写操作、禁止触碰并发 41 个在途文件。
- 交叉只读互审：**P0 = 0**；**P1 = 0**；**P2 = 3**（B→A：`requireCheckpointEnabled` 仅测试引用成为未用导出；闸门顺序缺位置断言；A→B：`buildSessionDetail` 首参 `sessions` 未使用）。
- 修复轮：P2 全部闭环（A 侧由 lead 接管收敛，因 A 代理长时间未交付：删未用导出 + 加 `indexOf` 顺序锁；B 侧删首参并补 `expect(buildSessionDetail.length).toBe(4)` 回归锁）。
- 定向复跑：4 文件 57 例全过（`checkpoint-gates` 13 + `session-controller-slim` 8 + `checkpoint.service` 32 + `data-plane-access` 4）。

## 4. lead 集成验证读数

- 双端 `tsc --noEmit`：server 0 / client 0。
- 静态闸：`check:code-shape` 685 文件违规 0；`check:file-size` 1788 文件 / 0 越线（豁免 94 件，已移除 `sessions.controller.ts`）；`check:version-ssot` 6/6 PASS；`check:arch-drift` PASS；`check:api-contract` 4/4（PASS 3 / WARN 1）；`check:error-codes` 3/3；`check:service-writes` 5/5；`check:doc-figures` 3/3；`check:ledger` 8/8；`check:doc-refs` 9/9；`check:value` 6/6。
- 能力扫描（`scan-capabilities --json` 与开工快照对比）：`apiConsumers` 94 端点 / 75 有消费者 / 19 无消费者（不变）；路由 24/24（不变）；`deadExports` 精确 3 项（不变）；`classMethodWiring` 52 文件 / 18 类 / 129 方法 / zeroRef=[]（不变）。
- 受保护基线：`reanchor-baseline.mjs --check` → 基线 1117 条 / 现扫 1124 条，**drift 0 / missing 0 / added 7**（5 条并发流未跟踪测试 + 本批 2 个新判据）；重锚后 1119 条。
- 全量单测：server 537 文件 / 3823 例（3803 passed + 2 skipped + 18 failed）；client 84 文件 / 488 例（487 passed + 1 failed）。

### 4.1 全量测试失败逐条归因（18 条）

| 类别 | 条数 | 判据 |
|---|---|---|
| 沙箱 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（count 50/57 ≥ 阈值 50，测试自清理被拦） | 6 | `fs-list-recursive-depth`(2)、`fs-read-keyword`(3)、`baseline-audit`(2) |
| CRLF `REFUSE_ROUNDTRIP`（生成物 CRLF 导致 JSON 往返不一致） | 3 | `version-ssot-check`(3) |
| CRLF 哈希（raw 字节 vs LF 归一） | 1 | `playbook-injection`（`1453dbb16606` vs 期望 `2a43750aecb2`） |
| 日期敏感（`≤30 天 40 条` vs 实测 44 条） | 1 | `check-defects` |
| 浅克隆缺 `v2.78.1^` 父提交 | 3 | `check-review-independence`(2) + `-crlf`(1) |
| 测试残留连锁（前次 `rmSync` 被守卫拦 → 探针文件残留；清理后转绿 23/23） | 1 | `rsi-iteration-gate` |
| **本批（提交后时序窗口自动关闭）** | 1 | `file-size-ratchet`「清单里不得混进已达标文件」 |
| 客户端并发流（HEAD 版本对照同样失败） | 1 | `layout-states.test.ts`（`AuditView` 新增 `AuditExportButton` 后 fetch 2 次） |

## 5. 受保护基线与提交

- 重锚：`reanchor-32-selective.mjs` 仅纳入本批 2 个新判据（`tests/checkpoint-gates.test.ts`、`tests/session-controller-slim.test.ts`），并发流 5 个未跟踪测试不纳入；`protectedDelta=2` / `hashDelta=2` / `anomaly=false`；`reanchor-baseline.mjs --check` 重锚后 drift 0 / missing 0 / added 5。
- 提交：**工程 commit**（15 文件：账本 + 新文档 + 12 源码/判据 + `scripts/file-size-baseline.json`）与**基线重锚 commit**（`.self-upgrade/baseline.json` + `baseline-audit.jsonl`）分开；精确 `git add` 白名单，未触碰并发流 41 个在途文件。
