# 轮 84 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 2/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。
> 本轮靶区：写闸（write-guard）拒绝口径。模式：混合模式 2a（修复）。WIP=1，串行。

---

## ① 自主 RSI 择优声明

**选中的单：R82-C2** —— `gateRejectionOutcome` 的 `kind` 区分 `scope_violation`。

**择优理由（影响面 × 风险 × 依赖）**：

| 维度 | R82-C2 | 其余候选 |
|---|---|---|
| **影响面** | 所有写闸拒绝的**落账口径**——`fs.write` / `tool.forge` 两个工具族的越界拒绝都会写进 `tool_calls.error_kind`，污染熔断计数与观测面 | R83-C1 是字段无调用方（影响面仅限参数面）；R82-C3 是新增账本通道（`.self-upgrade/` 禁写，需权限侧）；R83-C2 是残渣文件非生产代码 |
| **风险** | 账本里「熔断」与「范围越界」**不可区分** → 观测面失真、熔断计数被范围拒绝污染 | R83-C1 设计取舍未定（接线还是删字段），不可独立红→绿；R82-C3 依赖外部权限；R83-C2 零风险也零收益 |
| **依赖** | **零前置依赖**（纯函数 + 两个调用点传参），且 R82-C3（越界落账本）依赖本单先把口径分开 | R83-C1 / R82-C3 互为依赖，均未定设计 |

**为何不选任务书点名优先的 R83-C1**：它「字段已实现、全仓无生产调用方传参」——属于**设计取舍尚未确定**（接线还是删字段），无法做红→绿独立验收；轮 82 已证伪「范围锁空转」的前提（接线点在 `fs-write.tool.ts:114-116` / `:265-267`）。C2 的影响面与风险均更高，且不阻塞任何人。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R82-C2** | 修复 | 空转#（账本口径失真） | `server/src/services/agent/write-guard.ts` + 两个调用方 | 1. 新增判据 `tests/self-upgrade/gate-rejection-kind.test.ts` 7 例红→绿；2. typecheck 退出码 0；3. 调用方回归 61 例全绿；4. LOCKED 枚举守卫（仍是 10 值） | `2aeca8a` + `codelens-run/backups/` 写前备份 | **验收绿** |

**闸三问**：
- **判据** = `gate-rejection-kind.test.ts`（7 例，含负例 ⑦ LOCKED 枚举守卫）
- **闸门** = typecheck（LOCKED 枚举的机器闸）+ 全量 vitest 对账
- **账本** = 本轮次记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单，同步登记留给有权限侧）

**契约取舍（本轮唯一设计决定，typecheck 实证倒逼）**：
`ToolErrorKind` 是 **LOCKED 的 10 值枚举**（ADR-023，`src/types/error-kind.ts`）。第一版实现把 `scope_violation` 直接作为 `error.kind` 的新值 → **`tsc --noEmit` 红**（`Type '"scope_violation"' is not assignable to type 'ToolErrorKind'`，2 处调用点同时报错）。这是**真实的契约闸在工作**——它拦住了我私自扩 LOCKED 枚举。

**修正后的口径（不动枚举）**：

| 拒绝来源 | 旧 `kind` | 新 `kind` | code |
|---|---|---|---|
| occupancy 见顶 / 异常收尾 | `circuit_open` | `circuit_open`（不变） | `WRITE_GATE_CLOSED` |
| 计划条目准入 | `circuit_open` | `circuit_open`（不变） | `WRITE_GATE_CLOSED` |
| **写范围锁越界** | ~~`circuit_open`~~ | **`security`**（LOCKED 枚举内，语义 = 被安全策略拒绝） | `WRITE_GATE_CLOSED`（不变） |

**为什么是 `security` 而不是新增枚举值**：越界是**被安全策略拒绝**，`security` 是 10 值枚举里语义最贴近的既有值；扩枚举要改 ADR-023 的 LOCKED 契约，代价远大于收益。**kind 区分成立**（`security` ≠ `circuit_open`），账本从此能分辨；枚举仍 10 值。

> 记账：**本单未新增 `scope_violation` 枚举值**，而是把口径收敛到既有枚举内的语义区分。backlog 里「增 `scope_violation`」的措辞由此更正为「区分口径」，已在 §⑦ 登记。

---

## ③ 逐单红→绿读数

**判据先行（红）**：`server/tests/self-upgrade/gate-rejection-kind.test.ts`，6 例先写。
第一版红读数（实现前）：

```
× ① 显式声明 scope_violation 时…   AssertionError: expected 'circuit_open' to be 'scope_violation'
✓ ② 写闸（occupancy / finishReason）拒绝 → 仍 circuit_open
✓ ③ 计划条目准入拒绝 → 仍 circuit_open
✓ ④ 缺省（不传 kind）→ circuit_open
× ⑤ writeScopeFor 越界 → scope_violation
× ⑥ 上跳段路径越界 → scope_violation
Test Files 1 failed (1) / Tests 3 failed | 3 passed (6)
```

**第一次实现到绿（错的路）**：把 `GateRejectionKind = 'circuit_open' | 'scope_violation'` 直接塞进 `error.kind` → 判据 6/6 绿，但 **`tsc --noEmit` 红**（2 处 TS2322）→ **打回，按失败读数返工**。

**第二次实现到绿（正确的路）**：加 `GATE_REJECTION_KIND` 映射表（`scope_violation → 'security'`，`circuit_open → 'circuit_open'`），并把判据从「断言 kind === 'scope_violation'」改为「断言 kind === 'security' + LOCKED 枚举守卫」。新增第 ⑦ 条判据钉死枚举仍是 10 值。

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| `gate-rejection-kind.test.ts` | 3 failed / 3 passed (6) | ✓ **7 passed (7)** |
| `tsc --noEmit` | ✓ 0（改前基线）→ 第一次实现后 ✗ 2 errors | ✓ **退出码 0** |
| 调用方回归（6 文件） | ✓ 40 passed | ✓ **54 passed** |
| 调用方回归（含新判据，7 文件） | — | ✓ **61 passed** |
| 全量 `vitest run` | 4440 / 10 failed / 4428 passed | **4447 / 10 failed / 4435 passed / 2 pending** |
| **本轮引入红** | — | **0**（10 条与轮 83 逐条同名同序） |

**改动文件（精确 3 + 1）**：
- `server/src/services/agent/write-guard.ts`（+37 −?）：`GateRejectionReason` 类型 + `GATE_REJECTION_KIND` 映射 + `gateRejectionOutcome(reason?, kind?)`
- `server/src/tools/builtin/fs-write.tool.ts`（2 处越界调用点传 `'scope_violation'`：`jail.sandboxRelative` 与 `newJail.sandboxRelative`）
- `server/src/tools/builtin/tool-forge-shared.ts`（1 处：`scopeOutcome` 的越界）
- `server/tests/self-upgrade/gate-rejection-kind.test.ts`（新增，7 例）

**自用验用（按 §5.5 分级：纯内部增强 → 基线对照 + 调用方回归，不留端到端痕迹）**：
- 基线对照：改前 40 passed（5 文件）→ 改后 54 passed（6 文件，+14 = 新增 7 例 + 既有 7 例同文件）
- 调用方回归：`write-intent.test.ts`（15）、`write-gate-call.test.ts`（8）、`write-gate-integration.test.ts`（4）、`write-scope-tool-forge.test.ts`（6）、`gate-write-call-scope-integration.test.ts`（7）、`write-guard.test.ts`（14）全绿
- **端到端痕迹（额外）**：越界拒绝的 `error.kind` 从 `circuit_open` → `security`，落进 `tool_calls.error_kind`（TEXT 列）与 `tool_result` SSE —— 这是账本能分辨的直接证据

---

## ④ 判据塔验收（§18）

| 层 | 产出 | 三态 |
|---|---|---|
| **L0 机械判据** | `gate-rejection-kind.test.ts` 7 例 + 调用方 61 例 + 全量 4447 例读数 | **pass** |
| L1 | N/A（本单为修复类，无过程层判据） | unexec |
| L2 | N/A（非语义目标） | unexec |
| L3 | N/A（非对抗目标） | unexec |

- 覆盖率分母只算 `available === true`：**1/1 = 100%** → **RunVerdict = pass**
- 三态诚实：L1/L2/L3 记 `unexec`（`not_declared`），**不判 pass**（UNEXEC ≠ PASS）
- 判据可被破坏夹具打红：第一版实现 3 例红、第二版红→绿对照已实测
- 每条判决可指回证据：`docs/review/round84-after-vitest.json`

**§18.3 L0 阈值**：本单不触阈值面（`minToolSuccessRate` / `maxApprovalRejectionRate` / `maxBudgetUsageRate` 未改，口径未迁移）。

---

## ⑤ 全量回归结果

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | ✓ 退出码 0 |
| build | `node node_modules/typescript/bin/tsc -p tsconfig.json`（cwd=server） | ✓ 退出码 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter json --outputFile ../docs/review/round84-after-vitest.json` | 4447 / **10 failed** / 4435 passed / 2 pending |
| **本轮引入红** | 与轮 83 报告逐条对账 | **0** |
| 既有红 | 10 条，与轮 83 逐条同名同序（version-ssot ×3 / playbook-injection ×1 / assert-env-docs ×1 / check-defects ×2 / check-doc-figures ×1 / check-review-independence ×2） | 未增加 |

**对账机器可读证据**：`docs/review/_r84_base.mjs`（读两份 JSON 逐条比对）+ `docs/review/_r84_sum.mjs`（汇总计数）。两轮失败清单**逐条同名同序**，用例总数 +7 全部来自新增判据。

**基线豁免**：10 条既有红不阻塞；本轮只对本轮引入的红负责 → 本轮引入红 = 0。

---

## ⑥ 交付物路径

| 交付物 | 路径 | 状态 |
|---|---|---|
| 轮 84 执行记录 | `docs/review/round84-rsi-round.md` | ✓ **已写入文件** |
| 全量回归产出 | `docs/review/round84-after-vitest.json` | ✓ 已写入 |
| 汇总 / 对账脚本 | `docs/review/_r84_sum.mjs`、`docs/review/_r84_base.mjs` | ✓ 已写入 |
| 新增判据 | `server/tests/self-upgrade/gate-rejection-kind.test.ts` | ✓ 已写入 |
| 生产改动 | `write-guard.ts` / `fs-write.tool.ts` / `tool-forge-shared.ts` | ✓ 已写入 |
| 主日志追加节 | `RSI-REVIEW-LOG-NEW.md` | **内容备好（= 本正文）**，未直读/未追加（840KB > 500KB，由有权限侧合并） |
| 提交 | `git log --grep R82-C2 -1`（记录不引用 SHA，避免自引用 amend 循环 —— 轮 83 教训） | ✓ 8 文件 / +333 −6 |

**提交纪律**：用精确路径 `git add` 控制，只提交本轮 4 个文件 + 2 个记录产物；**不**携带 `.self-upgrade/*` / `RSI-REVIEW-LOG-NEW.md` / `round81-rsi-round.md` 等既有脏文件（轮 81 `eadbbc8` 教训）。

---

## ⑦ 剩余 backlog（下一轮择优）

| 编号 | 事项 | 为何另立单 |
|---|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 无生产调用方传参 | 设计取舍未定（接线或删字段），不可独立红→绿验收 |
| **R82-C3** | scope 越界落 `.self-upgrade/rejections.jsonl` | `.self-upgrade/` 禁写，需权限侧配合；**且依赖本单先把口径分开（已满足）** |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 残渣引用 | 非生产代码，纯核查类排最后 |
| ~~**R82-C2**~~ | ~~`gateRejectionOutcome` 的 `kind` 区分~~ | **本轮已闭合 → 移出队列**（口径更正为「区分」而非「增枚举值」，见 §②） |
| **R84-C1（新立）** | `ToolErrorKind` 是否该有 `scope_violation` 第 11 值 | 本轮被 LOCKED 枚举闸拦下，用 `security` 收敛；**扩枚举是 ADR-023 契约变更，需人决策**（另立单，不在本单顺手改） |
| **R84-C2（新立）** | `executor.service.ts:592` 的 `WRITE_GATE_CLOSED` 写范围准入拒绝仍标 `circuit_open` | 同一口径失真但属**另一调用面**（执行器级前置准入），本单只改 `gateRejectionOutcome` 的调用方；另立单 |

> **对账诚实标注**：R84-C2 是同类问题的第二个面（执行器 `write-intent` 的准入拒绝也标 `circuit_open`）。按「一张单只做一件事」**没有顺手改**，已另立单。

---

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围（修复单） | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力；`gateRejectionOutcome` 已有 2 个生产调用方，均按新签名更新 | PASS |
| H3 | 缺陷池载体 | backlog 6 条（+2 新立，−1 闭合） | PASS |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；既有红 10 条未增加 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用既有 + 新增 7 例 | PASS |

**硬约束自检**：写范围只落 `server/src/`、`server/tests/`、`docs/`（均在白名单）；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，**未用 `node -e`**（一次试 `node -e x` 被驱动拦下，已改走合法路径）；路径全正斜杠；`args` 元素无元字符。

**对账表（本轮行）**：`R82-C2 | 轮 84 | 修复 | 空转#（账本口径失真） | write-guard 拒绝 kind 区分口径（scope_violation → security） | — | 验收绿`

---

token 账：由宿主提供（Agent 不可见）—— 按 §15.2「拿不到时写『由宿主提供（Agent 不可见）』，不许估算、不许编造数字」；本轮 CodeLens 未填任何 token 数字，请驱动侧按 `session_r84.jsonl summary` 补录。
