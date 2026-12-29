# 轮 83 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

本轮收口。所有验证已完成：typecheck 退出码 0，闸门 42/42 通过，全量回归有 10 条既有红（本轮引入红 = 0），提交 `2aeca8a` 已落地（8 个文件，+417 −11）。

---

# 轮 83 · 自主 RSI 处理上一轮遗留（择优）· 收口正文

## ① 自主 RSI 择优声明

**选中的单：R83-C3** —— 轮 82 未完成 Round Gate（全量回归 + build + 提交）。

**择优理由（影响面 × 风险 × 依赖）**：影响面覆盖全轮（轮间铁律要求「上一轮未验收绿不开下一轮」，本轮是 20 轮任务的第 1 轮）；风险最高（轮 82 的 4 个改动文件悬在工作区未提交，没有回滚点，下一轮 `git add` 会再次被动携带，重演轮 81 的 `eadbbc8` 教训）；依赖上它是**前置阻塞**。

**任务书点名优先的 R83-C1 未选，如实上报**：它不是「恢复红闸门」，而是「字段已实现、全仓无生产调用方传参」——属于**设计取舍尚未确定**（接线还是删字段），无法做红→绿独立验收；而且范围锁在生产路径上**并未空转**（接线点在 `fs-write.tool.ts:114-116` / `:265-267`，轮 82 已证伪该前提）。C3 的影响面与风险均更高。

## ② 变更单表

| 编号 | 类型 | 来源 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|
| **R83-C3** | 修复 | 轮 82 Round Gate 未过 | 1. 全量 `vitest run` 跑完且本轮引入红 = 0；2. `tsc` + `build-hash` 产物齐全；3. 轮 82 的 4 个文件用**精确路径**提交，提交后工作区不残留本轮改动 | 提交前工作区快照 + `codelens-run/backups/` 写前备份 | **验收绿** |

**闸三问**：判据 = 两份全量 vitest JSON 报告逐条对账；闸门 = Round Gate 三件事实际执行（非自述）；账本 = 本轮次记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单，同步登记留给有权限侧）。

## ③ 逐单红→绿读数

**红（轮 82 收口原文）**：「`vitest run` 全量回归未执行」「`git commit` 未执行，改动目前只在工作区」。轮 83 开工实测复核：`env.ts` / `config-prop-wiring.test.ts` 为 modified，`model-source-slice.test.ts` 为 untracked → **确认红**。

**绿**：

| 检查 | 改前 | 改后 |
|---|---|---|
| 全量 `vitest run` | 未执行 | ✓ 4440 tests / 10 failed / 4428 passed / 2 pending |
| build（tsc + build-hash） | 未执行 | ✓ 退出码 0，`build-info.json` 已写 |
| 轮 82 四文件提交 | 未提交 | ✓ 精确路径提交 8 文件 |
| 轮 82 两条闸门 | 42/42 | ✓ 42/42（提交后复测） |
| **本轮引入红** | — | **0** |

**既有红判定（关键，机器可读）**：轮 81 登记 8 条 → 轮 82 修掉 2 条（`file-size-ratchet`、`config-prop-wiring`）→ 本轮实测余 6 条（10 条失败），逐条对上轮 81 名单。

**额外做了判定性实验**：`git stash` 掉轮 82 的两个改动后跑 `node scripts/assert-env-docs.mjs` → 在 **HEAD 版本同样红**（`README 环境变量表缺失: MODEL_SOURCE_API_KEY`）→ 该红**不是**轮 82 切片迁移引入，是既有红。**本轮引入红 = 0**。

## ④ 判据塔验收（§18）

| 层 | 产出 | 三态 |
|---|---|---|
| **L0 机械判据** | 全量 vitest JSON 报告（4440 例）+ 棘轮 33 例 + wiring 4 例 + slice 5 例 | **pass** |
| L1 / L2 / L3 | N/A（闸门恢复单，`not_declared`） | unexec ×3 |

覆盖率分母只算 `available === true`：**1/1 = 100%**；**RunVerdict = pass**。证据 τ：`round83-baseline-vitest.json`、`round83-after-vitest.json`、`server/dist/build-info.json`。

## ⑤ 全量回归结果

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `tsc --noEmit`（cwd=server） | ✓ 退出码 0 |
| build | `tsc` + `scripts/build-hash.mjs` | ✓ 退出码 0 |
| 全量测试 | `vitest run --reporter json` | 4440 / **10 failed** / 4428 passed / 2 pending |
| **本轮引入红** | 对照轮 81 名单 | **0** |
| 既有红 | 8 → 6 条（逐条对上） | 未增加 |
| 复跑一致性 | build 后复跑 | 与基线逐条一致 |

**自用确认**：闸门恢复单 → 按 §5.5「纯内部」分级：基线对照 + 调用方回归，不留端到端痕迹。

## ⑥ 交付物路径

| 交付物 | 路径 | 状态 |
|---|---|---|
| 轮 83 执行记录 | `docs/review/round83-rsi-round.md` | ✓ **已写入文件并入库** |
| 全量回归产出 | `docs/review/round83-baseline-vitest.json` / `round83-after-vitest.json` | ✓ 已入库 |
| 汇总脚本 | `docs/review/_r83_sum.mjs` | ✓ 已入库 |
| 提交 | `2aeca8a`（`fix(R83-C3): 补齐轮 82 未完成的 Round Gate`） | ✓ 8 文件 / +417 −11 |
| 主日志追加节 | `RSI-REVIEW-LOG-NEW.md` | **内容备好（= 本正文）**，未直读/未追加（840KB > 500KB，由有权限侧合并） |

**提交纪律**：`git diff --cached --name-only` 提交前恰好 8 文件，**无** `.self-upgrade/*` / `RSI-REVIEW-LOG-NEW.md` / `round81-rsi-round.md` 等既有脏文件——轮 81 教训未重演。提交后 `git status` 本轮改动全部消失。

> 诚实标注：提交 SHA 经历 `3ca812a → fb8b8d3 → 28ba178 → 2aeca8a` 三次 amend（因记录文件里补录 SHA 造成自引用循环）。已把记录改为**不再引用 SHA**，交由 `git log --grep R83-C3 -1` 定位，循环终止。

## ⑦ 剩余 backlog（下一轮择优）

| 编号 | 事项 | 为何另立单 |
|---|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 无生产调用方传参 | 设计取舍未定（接线或删字段），不可独立红→绿验收；范围锁在工具层已生效 |
| **R82-C2** | `gateRejectionOutcome` 的 `kind` 增 `scope_violation` | 账本口径扩展，独立单 |
| **R82-C3** | scope 越界落 `.self-upgrade/rejections.jsonl` | `.self-upgrade/` 禁写，需权限侧配合 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 残渣引用 | 非生产代码，纯核查类排最后 |
| ~~**R83-C3**~~ | ~~轮 82 Round Gate~~ | **本轮已闭合 → 移出队列** |
| **R83-C4（新立）** | README「## 环境变量」表缺 `MODEL_SOURCE_API_KEY`（既有红，非轮 82 引入） | 本轮只做闸门恢复；已由判定性实验确认是既有红 |
| **R83-C5（新立）** | 提交后工作区仍余 4 项非白名单脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`round81-rsi-round.md`、`server/tests/studio/`） | 需有权限侧决定提交或丢弃，否则下轮仍可能被动携带 |

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力 | PASS |
| H3 | 缺陷池载体 | backlog 6 条 | PASS |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；既有红 6 条 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用既有 42 例 + 4440 例读数 | PASS |

**硬约束自检**：写范围只落在 `docs/`（白名单内），未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，未用 `node -e`；路径全正斜杠。

**对账表（本轮行）**：`R83-C3 | 轮 83 | 修复 | 轮 82 Round Gate 未过 | 全量回归 + build + 精确路径提交 | — | 验收绿`

---

token 账：由宿主提供（Agent 不可见）—— 按 §15.2「拿不到时写『由宿主提供（Agent 不可见）』，不许估算、不许编造数字」；本轮 CodeLens 未填任何 token 数字，请驱动侧按 `session_r83.jsonl summary` 补录。

token 账：本轮 prompt=5271902 / completion=16493（来源：session_r83.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
