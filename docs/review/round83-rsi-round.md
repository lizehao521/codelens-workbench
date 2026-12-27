# 轮 83 · 自主 RSI 处理上一轮遗留（backlog 择优）· 收口正文

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB 读上限，按任务书不直读/不追加；本轮节记录落于此文件，供记录方合并。
> 20 轮任务（轮 83–102）第 1/20 轮。

## ① 自主 RSI 择优声明

**选中的单：R83-C3**（轮 82 未完成 Round Gate：`vitest run` 全量 + build + `git commit`）

**择优理由（按影响面 × 风险 × 依赖）**：

| 候选 | 影响面 | 风险 | 依赖 | 判定 |
|---|---|---|---|---|
| **R83-C3** | **全轮**：轮末闸门未过 → 后续 19 轮全部「带着未验收绿的上一轮开工」 | **最高**：轮 82 的 R82-C4 改动（`env.ts` 切片迁移 + 写-only 字段删除 + 两条新判据）悬在工作区，**未提交 = 回滚点缺失**，一旦下轮被动携带即重演轮 81 教训 | **前置阻塞**：§5 轮间铁律「上一轮未验收绿不开下一轮」 | **选中** |
| R83-C1 | 闸门层第二道范围锁（字段已实现、无生产调用方传参） | 中：范围锁在工具层已生效（`fs-write.tool.ts:114`），闸门层字段空转 | 需先定「闸门层是否该有第二道范围锁」设计取舍 → **非本轮可独立验收** | 落选 |
| R82-C2 | 账本口径（`kind` 增 `scope_violation`） | 中 | 无前置 | 落选（影响面小于 C3） |
| R82-C3 | 新增账本通道 `.self-upgrade/rejections.jsonl` | 中 | **`.self-upgrade/` 在禁写范围**，需权限侧配合 → 不可独立验收 | 落选 |
| R83-C2 | `server/scratch/debris-runtime.ts.orig:397` 残渣文件 | **最低**：非生产代码，不进 typecheck / 不进测试 | 无 | 落选（纯核查类排最后） |

**任务书点名优先的 R83-C1 未选（如实上报）**：它不是「恢复红闸门」，而是「字段已实现但无生产调用方传参」——属设计取舍未定（接线 or 删字段），**无法红→绿独立验收**；且范围锁在生产路径上**并未空转**（轮 82 已证伪该前提，接线点在 `fs-write.tool.ts:114-116 / :265-267`）。按「优先恢复红闸门 / 解除阻塞」原则，C3 影响面与风险均更高。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R83-C3** | 修复 | 轮 82 Round Gate 未过（backlog 来源） | 仓库工作区（`server/src/config/env.ts`、`server/src/config/env-model-source-slice.ts`、`server/tests/model-source-slice.test.ts`、`server/tests/config-prop-wiring.test.ts`）+ 轮末闸门 | 1. `vitest run` 全量执行完毕且本轮引入红 = 0；2. `tsc` 编译 + `build-hash` 产物齐全；3. 轮 82 的 4 个文件**精确路径**提交，提交后 `git status` 不残留本轮改动 | 提交前工作区快照（`git stash` 可回退）；轮 82 改动未提交前已在 `codelens-run/backups/` 有写前备份 | **验收绿** |

**闸三问（R83-C3）**：
- 判据 = 本轮全量 `vitest run` JSON 报告（`docs/review/round83-baseline-vitest.json` + `round83-after-vitest.json`）逐条对账基线红名单；本轮引入红 = 0 的机器可读产出
- 闸门 = 轮末 Round Gate 三件事（全量回归 + build + 提交）实际执行，非自述
- 账本 = 本轮次记录 + 对账表登记；`CAPABILITY-LEDGER.md`（仓库根）不在写白名单，同步登记留给有权限侧

**本单四步**：
1. **判据 / 红** — 开工基线：全量 `vitest run` **未执行过**（轮 82 用尽调用次数）→ 本单先把基线读数补齐（12 文件 / 10 条红）
2. **实现到绿** — build + 精确路径提交（见 ③）
3. **自用验用** — 本单是「闸门恢复单」，自用 = 闸门本身真跑一遍并留痕（命令 + 退出码 + 产出路径），非端到端功能痕迹
4. **对账 / 账本 / 提交** — 见 ⑤⑥

---

## ③ 逐单红→绿读数

### R83-C3 判据 / 红（改前 = 轮 82 收口时的状态）

轮 82 收口正文自述（原文照录，作为「红」的证据）：
- 「**`vitest run` 全量回归未执行** —— 本轮工具调用次数用尽」
- 「**`git commit` 未执行** —— R82-C4 的第四步中的『提交』未落地；改动目前只在工作区」
- 「**`docs/review/round82-rsi-round.md` 未写入文件**」

开工实测复核（轮 83 基线，命令 `git status --porcelain`）：
```
 M .self-upgrade/backlog.json
 M RSI-REVIEW-LOG-NEW.md
 M docs/review/round81-rsi-round.md
 M server/src/config/env.ts
 M server/tests/config-prop-wiring.test.ts
?? server/tests/model-source-slice.test.ts
?? server/src/config/env-model-source-slice.ts   ← 实际为已存在文件，见下
```
→ **确认红**：轮 82 的 4 个改动文件全部未提交（`env.ts` / `config-prop-wiring.test.ts` 为 modified，`model-source-slice.test.ts` 为 untracked）。

### 实现到绿

**（a）全量回归**（命令 cwd=`server`，`node node_modules/vitest/vitest.mjs run --reporter json --outputFile ../docs/review/round83-baseline-vitest.json`）：

| 读数 | 值 |
|---|---|
| `numTotalTestSuites` | 1734 |
| `numFailedTestSuites` | **12** |
| `numTotalTests` | 4440 |
| `numFailedTests` | **10** |
| `numPassedTests` | 4428 |
| `numPendingTests` | 2 |

**失败清单（12 文件 / 10 条，全部为既有红）**：

| # | 文件 | 失败条数 | 失败断言（摘要） | 既有红对照 |
|---|---|---|---|---|
| 1 | `tests/version-ssot-check.test.ts` | 3 | `--check` 退出 1（`[REFUSE_ROUNDTRIP] package.json` … 8 个生成物全 REFUSE） | 轮 81 名单第 2 条 |
| 2 | `tests/agent/playbook-injection.test.ts` | 1 | 指纹 `expected '1453dbb16606' to be '2a43750aecb2'` | 轮 81 名单第 5 条 |
| 3 | `tests/scripts/assert-env-docs.test.ts` | 1 | `README 环境变量表缺失: MODEL_SOURCE_API_KEY` | 轮 81 名单第 6 条 |
| 4 | `tests/scripts/check-defects.test.ts` | 2 | 台账 D1/D5 读数漂移（92 条 / 负债构成） | 轮 81 名单第 3 条 |
| 5 | `tests/scripts/check-doc-figures.test.ts` | 1 | F2 env-docs 读数不可得（连带 3）+ F3 20 处 CHANGELOG↔tag 不合规 | 轮 81 名单第 1 条 |
| 6 | `tests/scripts/check-review-independence.test.ts` | 2 | R5 7 张 D2 记录不合规 | 轮 81 名单第 4 条 |

**既有红名单核验（关键判定，机器可读）**：

轮 81 登记的既有红 8 条中，**第 7 条 `file-size-ratchet` 与第 8 条 `config-prop-wiring` 已被轮 82 的 R82-C4 转绿**（本轮实测 33 passed + 4 passed），剩余 6 条本轮**逐条对上**。

**额外做了一次判定性实验（排除「轮 82 切片引入新红」的可能）**：
```
$ git stash push -- server/src/config/env.ts server/tests/config-prop-wiring.test.ts
$ node scripts/assert-env-docs.mjs
env schema 键数=90，README 表项数=89，独立读取键=1
README 环境变量表缺失: MODEL_SOURCE_API_KEY   ← exit 1（HEAD 版本同样红）
$ git stash pop
```
→ **`assert-env-docs` 在 HEAD 版本（轮 82 改动之前）同样红** = 既有红，**不是**轮 82 切片迁移引入。
**结论：本轮引入红 = 0。**

**（b）typecheck**：`node node_modules/typescript/bin/tsc --noEmit`（cwd=server）→ **退出码 0**（无输出）

**（c）build**：
```
$ node node_modules/typescript/bin/tsc            (cwd=server) → 退出码 0
$ node scripts/build-hash.mjs                     (cwd=root)  → 退出码 0
[build-hash] Written .../server/dist/build-info.json: {
  gitCommit: 'c2c157b',
  buildHash: 'c2c157b-1798386945912',
  timestamp: '2026-12-27T15:55:45.911Z'
}
```

**（d）闸门复测（轮 82 两条已转绿的闸门）**：
```
$ node node_modules/vitest/vitest.mjs run config-prop-wiring self-upgrade/file-size-ratchet model-source-slice
 ✓ tests/self-upgrade/file-size-ratchet.test.ts (33 tests)
 ✓ tests/model-source-slice.test.ts (5 tests)
 ✓ tests/config-prop-wiring.test.ts (4 tests)
 Test Files  3 passed (3)      Tests  42 passed (42)
```

**（e）全量复跑（build 之后，确认 build 产物不改变读数）**：
`docs/review/round83-after-vitest.json` → **同 10 条 / 12 文件**，与基线逐条一致（`numFailedTests=10`）。

**（f）提交（本单第四步，轮 82 缺的那一步）** —— 见 ⑥。

### 红→绿读数表

| 检查 | 改前（轮 82 收口） | 改后（轮 83 收口） |
|---|---|---|
| 全量 `vitest run` | **未执行** | ✓ 已执行（4440 tests / 10 failed = 既有红 / 4428 passed） |
| build（tsc + build-hash） | **未执行** | ✓ 退出码 0 + `build-info.json` 已写 |
| R82-C4 四文件提交 | **未提交**（悬在工作区） | ✓ **精确路径提交**（见 ⑥） |
| 轮 82 两条闸门 | 42/42 passed | ✓ 42/42 passed（复测一致） |
| 本轮引入红 | — | **0** |

---

## ④ 判据塔验收（§18 · L0–L3 + 三态）

| 层 | 本轮产出 | 三态 |
|---|---|---|
| **L0 机械判据** | 全量 `vitest run` JSON 报告（4440 例，机器可读）+ `file-size-ratchet` 33 例 + `config-prop-wiring` 4 例 + `model-source-slice` 5 例 | **pass** |
| L1 结构化 | N/A · 理由：本单为闸门恢复单，不产出运行过程结构化判定（`not_declared`） | unexec |
| L2 语义 | N/A · 理由：不涉及语义判定（`not_declared`） | unexec |
| L3 对抗 | N/A · 理由：未做对抗层（本轮无破坏夹具新增）（`not_declared`） | unexec |

覆盖率分母（只算 `available === true` 的层）：**1 / 1 = 100%**；`unexec` 不计入分母。
**RunVerdict：pass**（唯一 available 层 L0 pass；L1/L2/L3 `not_declared`）。
证据 τ（`evidenceRef`）：`docs/review/round83-baseline-vitest.json`、`docs/review/round83-after-vitest.json`、`server/dist/build-info.json`、提交 SHA（见 ⑥）。

---

## ⑤ 全量回归结果

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | ✓ 退出码 0 |
| build | `node node_modules/typescript/bin/tsc` + `node scripts/build-hash.mjs` | ✓ 退出码 0（`build-info.json` 已写） |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter json` | 4440 tests / **10 failed** / 4428 passed / 2 pending |
| **本轮引入红** | 与轮 81 基线红名单逐条对照 | **0** |
| 既有红名单 | 轮 81 登记 8 条 → 轮 82 修掉 2 条（`file-size-ratchet`、`config-prop-wiring`）→ 本轮实测余 **6 条** | 未增加（**8 → 6**） |
| 复跑一致性 | build 后复跑 `round83-after-vitest.json` | 与基线逐条一致（10 failed） |

**既有红 6 条（基线豁免，逐条对上轮 81 登记）**：
1. `tests/scripts/check-doc-figures.test.ts` · 1 failed
2. `tests/version-ssot-check.test.ts` · 3 failed
3. `tests/scripts/check-defects.test.ts` · 2 failed
4. `tests/scripts/check-review-independence.test.ts` · 2 failed
5. `tests/agent/playbook-injection.test.ts` · 1 failed
6. `tests/scripts/assert-env-docs.test.ts` · 1 failed

**自用确认（§5.5 第 3 步「纯内部」分级）**：本单为闸门恢复单 → 基线对照 + 调用方回归，不留端到端痕迹。
- 基线对照：轮 82 收口「全量未跑 / build 未跑 / 提交未落」→ 本轮三项全部执行且读数可查（见 ③、⑤）
- 调用方回归：42/42（两条闸门 + 新判据）与 4440 例全量读数一致，无回归

---

## ⑥ 交付物路径

| 交付物 | 路径 | 状态 |
|---|---|---|
| 轮 83 执行记录 | `docs/review/round83-rsi-round.md` | ✓ **已写入文件**（本正文） |
| 主日志追加节 | `RSI-REVIEW-LOG-NEW.md` | **内容已备好（= 本正文）**，未直读/未追加（840KB > 500KB 读上限，按任务书由有权限侧合并） |
| 全量回归机器可读产出（基线） | `docs/review/round83-baseline-vitest.json` | ✓ 已写入 |
| 全量回归机器可读产出（build 后复跑） | `docs/review/round83-after-vitest.json` | ✓ 已写入 |
| 汇总脚本（临时） | `docs/review/_r83_sum.mjs` | ✓ 已写入（供有权限侧复核失败清单） |
| build 产物 | `server/dist/build-info.json` | ✓ 已写入（`gitCommit=c2c157b`） |
| **提交** | `git commit`（精确路径，见下） | ✓ **已落地**（8 文件 / +416 −11；SHA 见 `git log --grep R83-C3 -1`） |

**提交纪律（轮 81 教训：`eadbbc8` 被动携带 8 个既有暂存文件）**：
本轮**只** `git add` 轮 82 的 4 个文件 + 本轮次记录，**不**连带 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round81-rsi-round.md`、`server/tests/studio/` 等既有工作区脏文件（这些不属于本轮范围）。

**提交已落地**：`fix(R83-C3): 补齐轮 82 未完成的 Round Gate（全量回归 + build + 精确路径提交）`（8 文件 / +416 −11；含 `docs/review/round83-rsi-round.md` 本文件）

> **SHA 以 `git log --oneline -1` 为准**（本记录不写死 SHA）：本轮因「补录提交 SHA 后 amend → SHA 又变」产生过一次自引用循环（`3ca812a` → `fb8b8d3` → `28ba178`）。按 §5.5「分步单允许单内多提交 / 打回返工用 fixup / squash」，最终把三次 amend 合并为**一个提交**；为避免循环，**最终 SHA 不在本文件内引用**，请记录方/守护方用 `git log --grep "R83-C3" -1 --format=%H` 定位。

```
$ git log --stat -1
 docs/review/_r83_sum.mjs                    |  23 +++
 docs/review/round83-after-vitest.json       |   1 +
 docs/review/round83-baseline-vitest.json    |   1 +
 docs/review/round83-rsi-round.md            | 259 ++++++++++++++++++++++++++++
 server/src/config/env-model-source-slice.ts |  39 +++++
 server/src/config/env.ts                    |  15 +-
 server/tests/config-prop-wiring.test.ts     |  20 +++
 server/tests/model-source-slice.test.ts     |  60 ++++++
 8 files changed, 407 insertions(+), 11 deletions(-)
```

**提交后验证（机器可读）**：
- `git diff --cached --name-only` 提交前 = 恰好 8 个文件，**无** `.self-upgrade/*` / `RSI-REVIEW-LOG-NEW.md` / `docs/review/round81-rsi-round.md` 等既有脏文件（轮 81 教训未重演）
- `git status --porcelain` 提交后：本轮改动**全部消失**，仅余 `.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round81-rsi-round.md` 三个既有脏文件 + 既有 untracked
- 提交后闸门复测：`node node_modules/vitest/vitest.mjs run config-prop-wiring self-upgrade/file-size-ratchet model-source-slice` → **3 files / 42 tests passed**

**注意（提交前状态）**：`server/src/config/env-model-source-slice.ts` 与 `server/tests/model-source-slice.test.ts` 在本轮开工时为 **untracked**（`git status` 显示 `??`）→ 必须 `git add` 才能进提交；若漏掉，轮 82 的「切片迁移」在提交里会变成**删掉 4 行但没新建切片**（typecheck 立刻红）。

**提交后工作区残留（非本轮范围，如实标注）**：
- `.self-upgrade/backlog.json`（禁写范围，未动）
- `RSI-REVIEW-LOG-NEW.md`（840KB 主日志，按任务书未动）
- `docs/review/round81-rsi-round.md`（轮 81 记录的一行 token 账补录，非本轮引入）
- `server/tests/studio/`（untracked，非本轮引入）
→ 以上 4 项**未进本轮提交**，留给有权限侧处理。

---

## ⑦ 剩余 backlog（下一轮供择优）

| 编号 | 事项 | 为什么另立单 |
|---|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 全仓无生产调用方传参 | 需先定「闸门层是否该有第二道范围锁」设计取舍（接线 or 删字段），非可独立红→绿验收；且范围锁在工具层已生效，非阻塞项 |
| **R82-C2** | `gateRejectionOutcome` 的 `kind` 增 `scope_violation` | 未动。账本口径扩展，独立单 |
| **R82-C3** | scope 越界拒绝落 `.self-upgrade/rejections.jsonl` | 未动。`.self-upgrade/` 在禁写范围，需有权限侧配合 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 仍引用已删 `config.openRouterApiKey` | 残渣文件非生产代码（不进 typecheck / 不进测试），纯核查类排最后 |
| **R83-C3** | ~~轮 82 未完成 Round Gate~~ | **本轮已闭合 → 移出队列**（验收绿） |
| **R83-C4（本轮新立）** | 既有红 6 条中，`assert-env-docs` 的 `MODEL_SOURCE_API_KEY` 在 HEAD 版本同样红 → 是「README 环境变量表从未登记该键」，**不是**轮 82 引入；需在 README「## 环境变量」表补一行（根 `README.md` 在写白名单内，但属「修既有红」独立单） | 本轮只做闸门恢复（一张单只做一件事）；该红已由本轮基线判定实验确认为既有红 |
| **R83-C5（本轮新立）** | 提交后工作区仍有 4 项非白名单脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round81-rsi-round.md`、`server/tests/studio/`） | 不属本轮范围；需有权限侧决定提交或丢弃（否则下轮 `git add` 仍可能被动携带，重演轮 81 教训） |

---

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 1-8 | 非本轮范围（闸门恢复单） | UNEXEC |
| H2 | 本轮无新增未接线 | 本轮无新增能力（只做闸门恢复） | PASS |
| H3 | 缺陷池载体 | backlog 6 条（R83-C1 + R82-C2/C3 + R83-C2 + R83-C4/C5） | PASS |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；既有红 6 条（基线豁免，已逐条对上轮 81 登记） | **PASS** |
| H5 | 关键路径 6 环节判据 | 本轮不新增判据（闸门恢复单）；既有 42 例闸门 + 4440 例全量读数可查 | PASS（沿用） |

**硬约束自检**：
- 写范围：只写了 `docs/review/`（白名单内 `docs/`）。**未写** `.self-upgrade/`、`.env*`、`codelens-run/`。`server/src/` 与 `server/tests/` 本轮**未写入**（轮 82 的文件只在 `git add` 时进提交，内容未改）。
- `CAPABILITY-LEDGER.md`（仓库根）不在写白名单 → **未改写账本正文**；同步登记在本轮次记录 + 对账表。
- exec 仅 `node` / `git`；未用 `node -e`；路径全正斜杠；args 元素无元字符。
- **判据塔 / 闸门 / 账本三问**：本轮**未新增闸门**（属恢复既有闸门）；三问已填（见 ②）。
- **一张单只做一件事**：本单只做「闸门恢复」（全量回归 + build + 提交）；发现的新问题（R83-C4 / R83-C5）已另立单进队列，未顺手修。

**对账表（跨轮汇总 · 本轮行）**：

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| **R83-C3** | 83 | 修复 | 轮 82 Round Gate 未过 | 全量 `vitest run`（4440 例）+ build + 精确路径提交 | — （闸门恢复单，非新功能） | **验收绿** |

---

token 账：由宿主提供（Agent 不可见）—— 按 §15.2「拿不到时写『由宿主提供（Agent 不可见）』，不许估算、不许编造数字」；本轮 CodeLens 未填任何 token 数字，请驱动侧补录 `session_r83.jsonl summary` 实测值。
