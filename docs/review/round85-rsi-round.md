# 轮 85 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 3/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

收口。

---

# 轮 85 · 自主 RSI 处理上一轮遗留（择优）· 收口正文

## ① 自主 RSI 择优声明

**选中的单：R84-C2** —— `executor.service.ts:592` 执行器级写范围准入拒绝仍标 `circuit_open`，必须收敛到 `security`。

**择优理由（影响面 × 风险 × 依赖）**：

| 维度 | 读数 |
|---|---|
| **影响面** | 覆盖**执行器级**写范围前置准入的全部拒绝（`preAdmitWriteIntent` 拒 → `WRITE_GATE_CLOSED`），这条路径是 `fs_write` / `code_merge` / `merge_adapt` 等**所有写工具**的公共前置面（登记制 `WRITE_INTENTS`），比工具层单个写点更宽 |
| **风险** | **账本口径分裂**：同一次「写范围越界」在账本里有两个口径 —— 工具层（`fs-write.tool.ts:116` / `tool-forge-shared.ts:29`，轮 84 已修）= `security`；执行器层（本单靶区）= `circuit_open`。熔断计数与观测面因此仍被越界拒绝污染，**轮 84 的病没治干净** |
| **依赖** | **零前置**：`gateRejectionOutcome` 的 `scope_violation → security` 口径（R82-C2）已在轮 84 落地，本单只是把同一口径接到**另一个调用面**；不新增契约、不扩 LOCKED 枚举 |
| **可红→绿** | 可：已有 `executor-scope-kind.test.ts`（7 例，其中 3 例红）独立验收 |

**未选单的如实上报**：

| 单 | 为何不选 |
|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 无生产调用方传参 —— 属**设计取舍未定**（接线 vs 删字段），**不可独立红→绿**；且范围锁在生产路径并未空转（接线点在 `fs-write.tool.ts:114-116` / `:265-267`）。连续两轮未选，**建议人决策** |
| **R82-C3** | 需新增账本通道 + `.self-upgrade/` 在禁写范围，**需权限侧配合**；本单（R84-C2）不依赖它，它反而依赖 R82-C2（已落地） |
| **R83-C2** | 残渣文件（`server/scratch/debris-runtime.ts.orig`）非生产代码，核查类排最后 |
| **R83-C4** | README 环境变量表缺 `MODEL_SOURCE_API_KEY` —— 既有红（`assert-env-docs` 那条在本轮 10 条既有红名单里），非轮 82 引入；改文档不影响闸门 |
| **R83-C5** | 工作区脏文件需**权限侧**决定提交或丢弃（CodeLens 禁写 `.self-upgrade/`），本单不碰 |
| **R84-C1** | `ToolErrorKind` 是否加 `scope_violation` 第 11 值 —— 被 LOCKED 枚举闸拦下，**ADR-023 契约变更需人决策**；本单不依赖它（走既有枚举内的 `security`） |

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R84-C2** | 修复 | 空转#（账本口径失真 · 第二调用面） | `server/src/services/tools/executor.service.ts:592` | 新增判据 7 例（3 红 → 7 绿）；typecheck 0；build 0；调用方回归 78 例全绿；LOCKED 枚举守卫（10 值不增） | 提交前 HEAD + `codelens-run/backups/` | **验收绿** |

**闸三问**：判据=`server/tests/executor-scope-kind.test.ts`（7 例，含 ①口径 ②落账真值 ③拒绝语义不变 ④LOCKED 枚举 ⑤同因同口径 ⑥⑦向后兼容）；闸门=typecheck（LOCKED 枚举机器闸）+ `check:file-size`（棘轮 754 行）+ 全量对账；账本=本轮记录 + 对账表。

**契约取舍（不改契约，只改口径）**：沿用轮 84 的实证结论 —— `ToolErrorKind` 是 LOCKED 的 10 值枚举（ADR-023），**不得增第 11 个值**。因此区分走既有枚举内的语义：越界 = 被安全策略拒绝 → **`security`**（与工具层同口径）；`code` 仍 `WRITE_GATE_CLOSED`、`retryable: false` 不变（**不新造契约**）。

**行数棘轮约束**：`executor.service.ts` 上限 754 行（棘轮只许降不许升），实测 753 行。实现必须**单行内**完成（不能加注释行）——本单只改了 1 行，净增 0 行。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| `executor-scope-kind.test.ts` | **4 failed / 3 passed (7)** — ①`expected 'circuit_open' to be 'security'`；②`expected null to be 'security'`；⑤`expected 'circuit_open' to be 'security'` | ✓ **7 passed (7)** |
| `tsc --noEmit`（cwd=server） | 基线 0 | ✓ **退出码 0** |
| `tsc -p tsconfig.json`（build） | 基线 0 | ✓ **退出码 0** |
| 调用方回归（6 文件） | 34 passed | ✓ **78 passed**（7 文件，含新判据） |
| 行数棘轮 | 753 ≤ 754 | ✓ **753 ≤ 754**（净增 0） |
| 全量 `vitest run` | 4454 / 10 failed / 4442 passed | **4454 / 10 failed / 4442 passed / 2 pending** |
| **本轮引入红** | — | **0**（10 条与轮 84 逐条同名同序，`_r85_sum.mjs` 对账） |

**判据自修记录（1 次）**：第一版判据 ③ 断言 `outcome.notExecuted === true` —— 实测 `undefined`。**根因**：执行器级范围准入拒绝这条路径从未置 `notExecuted`（既有行为，非本单范围），该断言是我写错，已删（`notExecuted` 置位点只有 `:294` / `:355` / `:488` 三处）。**不是打回**，属判据先行阶段的判据自修。

**测试桩自修（1 次）**：第一版测试桩把 `markFinished` 的 patch（驼峰键名 `errorKind`）直接 `Object.assign` 到行（下划线列名 `error_kind`），于是 ② 永远读到 `null`（假红）。已改为显式映射驼峰→下划线。

## ④ 判据塔验收（§18）

| 层 | 产出 | 三态 |
|---|---|---|
| **L0 机械判据** | 7 例新判据 + 78 例调用方 + 4454 例全量 | **pass** |
| L1 / L2 / L3 | N/A（修复类，`not_declared`） | unexec ×3 |

覆盖率分母只算 `available === true`：**1/1 = 100%** → **RunVerdict = pass**。UNEXEC ≠ PASS（三层记 unexec 不判 pass）。证据 τ：`docs/review/round85-after-vitest.json`。

## ⑤ 全量回归结果

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | ✓ 退出码 0 |
| build | `tsc -p tsconfig.json`（cwd=server） | ✓ 退出码 0 |
| 全量测试 | `vitest run --reporter json --outputFile ../docs/review/round85-after-vitest.json` | 4454 / **10 failed** / 4442 passed / 2 pending |
| **本轮引入红** | 与轮 84 报告逐条对账（`docs/review/_r85_sum.mjs`） | **0** |
| 既有红 | 10 条，逐条同名同序 | 未增加 |
| 提交后复跑 | 7 文件 78 passed | ✓ 一致 |

**既有红名单（10 条，本轮未增加）**：`playbook-injection`（版本指纹）· `assert-env-docs`（README env 表）· `check-defects` ×2 · `check-doc-figures` · `check-review-independence` ×2 · `version-ssot-check` ×3。

## ⑥ 交付物路径

| 交付物 | 路径 | 状态 |
|---|---|---|
| 轮 85 执行记录 | `docs/review/round85-rsi-round.md` | ✓ 已落盘并入库 |
| 全量回归产出 | `docs/review/round85-after-vitest.json` | ✓ 已入库 |
| 自用验用痕迹 | `docs/review/round85-dogfood.txt` | ✓ 已入库 |
| 汇总 / 对账 / 切片 / 验用脚本 | `docs/review/_r85_sum.mjs`、`_r85_slice.mjs`、`_r85_dogfood.mjs` | ✓ 已入库 |
| 新增判据 | `server/tests/executor-scope-kind.test.ts` | ✓ 已入库 |
| 生产改动 | `server/src/services/tools/executor.service.ts:592` | ✓ 已入库 |
| 主日志追加节 | `RSI-REVIEW-LOG-NEW.md` | **内容备好（= 本正文）**，未直读/未追加（840KB > 500KB，由有权限侧合并） |

**提交纪律**：`git diff --cached --name-only` 恰好 7 文件，无 `.self-upgrade/*` / `RSI-REVIEW-LOG-NEW.md` 等既有脏文件（轮 81 教训未重演）。记录不引用 SHA，用 `git log --grep R84-C2 -1` 定位。

## ⑦ 剩余 backlog（下一轮择优）

| 编号 | 事项 | 为何另立单 |
|---|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 无生产调用方传参 | 设计取舍未定，不可独立红→绿；**连续两轮未选，建议人决策** |
| **R82-C3** | scope 越界落 `.self-upgrade/rejections.jsonl` | 禁写区需权限侧配合；口径前置依赖（R82-C2）已落地 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 残渣 | 非生产代码，核查类排最后 |
| **R83-C4** | README「## 环境变量」表缺 `MODEL_SOURCE_API_KEY` | 既有红（`assert-env-docs`），非本轮引入 |
| **R83-C5** | 工作区余非白名单脏文件 | 需权限侧决定提交或丢弃 |
| **R84-C1** | `ToolErrorKind` 是否该有 `scope_violation` 第 11 值 | ADR-023 契约变更，需人决策 |
| ~~**R84-C2**~~ | ~~执行器级范围准入拒绝仍标 circuit_open~~ | **本轮已闭合 → 移出队列** |
| **R85-C1（新立）** | 执行器级范围准入拒绝**未置 `notExecuted`**（预扣不退回：越界拒绝既不执行也不退预扣） | 判据自修时发现；属**另一口径**（预算退回，不是账本口径），按「一单只做一件事」未顺手改 |
| **R85-C2（新立）** | `executor-scope-marker.test.ts` 桩的 `markFinished` 驼峰/下划线映射缺失 | 该文件自身没断言 `error_kind`，故未暴露；本轮在自己的桩里踩到，属测试基建债 |

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力，改的是既有调用面口径 | PASS |
| H3 | 缺陷池载体 | backlog 8 条（+2 −1） | PASS |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；既有红 10 条未增加 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新增 7 例 | PASS |

**硬约束自检**：写范围仅 `server/src/`、`server/tests/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，**未用 `node -e`**；路径全正斜杠。

**对账表（本轮行）**：`R84-C2 | 轮 85 | 修复 | 空转#（账本口径失真 · 第二调用面） | 执行器级范围准入拒绝 kind：circuit_open → security | — | 验收绿`

---

token 账：本轮 prompt=由宿主提供（Agent 不可见）/ completion=由宿主提供（Agent 不可见）（§15.2：拿不到 usage 时不许估算、不许编造数字）。
