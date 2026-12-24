# 轮 54 · token 治理 + 治理：评审偏好回放（差距 2 落地）+ cutoff.unfinished 口径 + 差距 1 回看

> 主题方向：**tooken / 治理（+ 对标产品对照学习）**。轮次：**54**。模式：**互审诊断 → 2a（修复 / 增强 / 新功能）**。
> 开工基线（实跑）：typecheck 0 / build 0 / 全量 **541 文件·1626 suites·4157 用例全绿**（`docs/review/round54-baseline-vitest.json`）/ 行数棘轮 1276/1276 / selfcheck 12/12 / env 86=86 / arch PASS（2.78.0）/ D4 786=786（drift 0 / missing 0 / added 0）。
> 写范围：`server/src`、`server/tests`、`server/scripts`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、根 `package.json`；**未写** `.self-upgrade/` / `.env*` / `codelens-run/`（仅写前备份）/ `server/candidates` / `client`。仓库无 .git（`git status` exit 128），回滚以 `codelens-run/backups/` 写前 `.bak` 为准。
> 落盘：`docs/review/round54-token-governance-preferences-replay.md`（本文）+ `docs/review/round54-vitest.json` + `CAPABILITY-LEDGER.md`。`RSI-REVIEW-LOG-NEW.md` 不在本轮写范围（沿用轮 53 剩余风险 6：轮 54 段以本文为载体）。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标差距 1 回看 + 差距 2-4 三查）

### 0. 对标差距 1 回看（R53-C1 评审合并层落地效果 · 四项实证）

| 回看点 | 实证（本轮实跑 / 读码） | 结论 |
|---|---|---|
| 真接线（不是只落模块） | `scripts/review/cross-review.mjs` 顶部 `import { mergeFindings } from './lib/merge-findings.mjs'`；`const merged = mergeFindings(findings)`；report `summary.clusters / mergedDuplicates / multiRuleClusters` + `clusters: merged.clusters`；md「合并簇（同一位置多规则 → 一簇）Top 20」段；控制台「合并层：…」行；CI `.github/workflows/ci.yml` static 作业 PR（`--changed --gate`）与 main（全量 `--gate`）都跑 `cross-review.mjs`；nightly `deep-review` 全量同款 | **真接线** ✓ |
| 真读数（自用痕迹） | 本轮真跑本仓：`total=1509 → clusters=1285`（`mergedDuplicates=224` / `multiRuleClusters=156`；`findings.length=1509`、`clusters.length=1285`、`Σcount=1509` 自洽）；Top 多规则簇 `server/src/services/agent/native-channel.ts:34` count=5（X2L-cross-hotspot + Q2L-high-cyclomatic + L2Q-async-without-await + Q2L-deep-nesting + Q2L-long-function）；复读最多簇 `server/src/tools/builtin/text-diff.tool.ts:37` count=7（Q2L-non-null-assertion 同行 7 连） | **读数真实** ✓ |
| gate 未放宽 | `runGate()` 仍按 `byRuleFile`（rule+file）与 `review-baseline.json` 比较（本轮未改该函数）；`clusters` 只进展示面，不参与任何阻断计算；判据 `server/tests/scripts/cross-review-merge.test.ts` 静态断言 `byRuleFile` 仍在 | **口径未动** ✓ |
| 判据在跑 | `server/tests/scripts/cross-review-merge.test.ts`（5 例）本轮回归实跑 5 passed（e2e 真跑 5.7s） | **常驻判据** ✓ |

结论：差距 1 已真实落地（模块 + 接线 + 展三面 + 判据 + 实跑痕迹），**无新问题 → 本轮不改**（已收口组件不动）。

### 1. 对标差距 2-4 → 存量核查（开工三查）

| 差距（对标） | CodeLens 存量 | 三查结论 | 本轮处置 |
|---|---|---|---|
| **差距 2** Learnings 跨轮偏好记忆（CodeRabbit Knowledge Base） | `policy.lessons` + `lesson-budget.ts`（通过率排序 / 注入预算 8 条·480 字符）+ `agent-lesson-deposit.ts` = **agent 行为经验**（judge 验证，有接线）；评审口径只在 `CAPABILITY-LEDGER.md §6` 与 `docs/review/round*.md`（纯文本）；全仓 `server/src` + `scripts` + `server/scripts` grep `preference` = **0**；无「按改动文件回放评审口径」的入口 / 读点 / 判据 | 有经验记忆（非偏好）；偏好回放 = 无存储 / 无读点 / 无判据 → **可立项** | **R54-C1**（新功能 · 治理 · 评审偏好回放） |
| **差距 3** 多仓库/跨服务上下文引擎（Qodo Context Engine） | 单仓：`server/src/services/agent/context-manager.service.ts`（会话上下文）+ 单仓 `SCAN_SCOPES`；无多仓依赖图 / 跨服务索引 / 多仓痕迹 | 架构前提不同（CodeLens 单仓本地工作台），非缺实现 → **不立项** | **登记** |
| **差距 4** 评审 finding → 生成捕获测试（Qodo test generation） | `server/candidates/*.spec.json` **34 份**（candidate 28 / rejected 2 / adopted 3 / undefined 1）+ `*.candidate.ts`；`scripts/lib/candidate-stats.mjs` + `scripts/rsi-tick.mjs`（候选统计）+ `server/scripts/propose-gaps.ts` / `author-task.ts` / `auto-adopt.ts`（红→绿转正到 `server/tests/`）——候选池与流程都在；**「cross-review finding → 捕获测试骨架」无**；`grep cross-review` 在 server/src + scripts + server/scripts = 仅 `cross-review.mjs`（无下游消费者） | 部分匹配；但捕获断言的语义（如 L2Q-empty-catch 的具体函数语义）必须人/模型给，纯自动骨架只产出 TODO 占位 → 无断言骨架 = 噪声且会污染候选计数（rsi-tick 待采纳候选）→ **本轮不立项** | **登记**（下一轮候选 · 需先定「断言来源」口径） |

### 2. 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | 差距 1 回看（见 §0） | 合并层 false green 风险复核：读数自洽、gate 口径未动、判据在跑 | — | **已验 · 不改** |
| **A2** | `server/src/services/agent/run-budget-copy.ts::budgetUnfinished` + `run-state.service.ts::finish`（`state.cutoff.unfinished`） | **R53 剩余风险 4 落地复核**：R53-C2 只收口报告侧（`sanitizeBudgetRecord`）；`finish()` 仍拿**未净化**的 `state.budget` 调 `budgetUnfinished` —— switch 无 default：legacy / 篡改 state_json 的未知 kind → 返回 `undefined` → `JSON.stringify` 把 `cutoff.unfinished` **整字段丢掉** | 与 R50/R53 同病（脏数字 / 脏枚举进汇报链）；「预算触顶」终态的未完成项缺失，报告读出来像没触发过 | **增强**：`budgetUnfinished` 加 `default: return []`；`finish()` 走 `sanitizeBudgetRecord`（与报告侧同源） |
| **A3** | 差距 2 存量（评审口径散落文本） | 已收口口径（gate 口径 / 数值口径 / 判据纪律 / 写范围）只活在账本 §6 与 `docs/review/round*.md`；每轮诊断要重读大段文本 | 口径知识不可机读回放 → 易被遗忘 / 重复踩（R50→R53 同病反复即证） | **新功能**：R54-C1 评审偏好回放（注册表 + CLI + 判据） |
| **A4** | `server/src/services/agent/run-state-report.ts::budgetReason` / `buildRunReport`（`notDone`） | `state.cutoff?.unfinished.length ? … .join('、')` 与 `state.cutoff?.unfinished ?? []` **直读**：legacy / 篡改 state_json 的非数组（字符串 / null / 数字）→ `.join is not a function` TypeError → `buildRunReport` 抛错 → **finish 收尾失败**（本轮红验证实：`TypeError: state.cutoff.unfinished.join is not a function`） | 一张坏 state_json 能把整个 run 的收尾打崩 | 与 A2 同单（cutoff.unfinished 口径 = 字符串数组；非数组 → []；非字符串项丢弃） |
| **A5** | `cross-review --gate` 基线脱节（R53 登记 A2） | 本轮未改 gate 口径 → 维持 R53 读数（91 回归 / 16 阻断，全既有） | 同 R53 | **维持登记**（须「基线重锚辩论单」，不在本轮擅动） |
| **A6** | token 治理已收口面（R45-R53） | 复核：`--selfcheck` 12/12；`deadExports` 3（全 protected）；`wiring.zeroRef=0`；成本账 / 预算记录 / 硬闸口径链未见新缺口（除 A2/A4） | — | **不再改已收口组件** |

### 3. 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `budgetUnfinished`（default 缺失）/ `finish()` 的 cutoff 赋值 / `budgetReason` 的 `.length`·`.join` | 三处对脏 state_json 输入 **0 判据**（本轮红：4/5 例红，含真实 TypeError） | 裸奔不可验证 | 与 C2 同单：新 `server/tests/run-cutoff-unfinished-caliber.test.ts`（5 例） |
| **B2** | `scripts/governance/replay-preferences.mjs`（新）+ `review-preferences.json`（新） | 新模块 0 判据（glob 语义 / 回放 / 注册表自检 / CLI） | 空转不可验证 | 与 C1 同单：新 `server/tests/scripts/preference-replay.test.ts`（8 例：unit 3 + 自检 2 + CLI e2e 2 + 接线 1） |
| **B3** | `globToRegExp` 语义 | `*` 若跨 `/` 会误命中深层文件；`.` 若未转义会把 `a.b.ts` 当通配 | 回放结果失真（误报偏好） | 与 C1 同单：glob 语义判据（`**` 跨目录 / `*` 本段 / `.` 字面量） |

### 4. 闸三问

- **A2 / A4 / B1（R54-C2）** → 判据=新 `server/tests/run-cutoff-unfinished-caliber.test.ts`（5 例）；闸门=`budgetUnfinished` default [] + `finish()` 走 `sanitizeBudgetRecord` + `cutoffUnfinished()` normalizer（`buildRunReport` 唯一投影入口）；账本=`state.cutoff.unfinished`（落 state_json） + `report.notDone` + `report.reason`。
- **A3 / B2 / B3（R54-C1）** → 判据=新 `server/tests/scripts/preference-replay.test.ts`（8 例）；闸门=`replay-preferences.mjs --check`（id 唯一 / topic 合法 / scope 非空 / source 存在）+ 回放命中；账本=`scripts/governance/review-preferences.json`（12 条 / 4 主题）+ 本轮自用回放输出 + `CAPABILITY-LEDGER.md` §4/§5/§6。
- **A1** → 不适用（回看项，无改动）。
- **A5 / 差距 3 / 差距 4** → 登记项不适用（不动实现；差距 4 需先定「断言来源」口径）。

### 5. 假设（按最小可行解释开工）

- **H1**：偏好回放只做**提示**，不进 gate / 不改 findings / 不是豁免清单（与 R53-C1「合并簇不进 gate」同边界）。
- **H2**：注册表 `scope` = 仓库相对 glob（`**` 跨目录、`*` 本段、`?` 单字符、其余字面量）；回放按注册表顺序、按 id 去重、每条带 `hits`（可追溯）。
- **H3**：`cutoff.unfinished` 口径 = 字符串数组；非数组 → []；非字符串项丢弃；正常数组逐字不变（零漂移）。
- **H4**：`finish()` 里 `state.budget` 走 `sanitizeBudgetRecord` 并回写（写侧同口径：未知 kind → null，不把不可归因记录留成预算证据）；正常预算记录数值逐字不变。

### 6. 登记（不立项）

- 差距 3 多仓上下文（单仓前提）｜ 差距 4 finding→捕获测试骨架（需「断言来源」口径，下一轮候选）｜ A5 `cross-review --gate` 基线脱节（基线重锚辩论单）｜ 沿用轮 52/53 登记：`budgetAdjustment.atStep` 两派口径、`client` `visibleTriggers` 词表、`stableStringify` 环状入参、`sys-exec.test.ts` 进程树杀 flaky、`RSI-REVIEW-LOG-NEW.md` 不在写范围（轮 54 段以本文承载）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R54-C1** | 新功能（治理 · 评审偏好回放 · 对标差距 2） | 需求（差距 2）+ 空转 A3 / 裸奔 B2·B3 | 新 `scripts/governance/review-preferences.json`（12 条 / 4 主题）+ 新 `scripts/governance/replay-preferences.mjs` + 根 `package.json`（`preferences:replay` / `preferences:check` 入口） | 环节=每轮诊断（开工三查）→ 触发=知道本轮改动文件集 → 调用链=`npm run preferences:replay -- --files <改动>` → `replayPreferences()` → 产出=适用偏好清单 → 痕迹=本文「自用验用」段（`回放：7/12 条偏好命中`，命令 + 输出） | 判据=新 `tests/scripts/preference-replay.test.ts`（8 例）；闸门=`--check` 注册表自检 + 回放命中；账本=注册表 JSON + 本文回放输出 + `CAPABILITY-LEDGER.md` §4/§5/§6 | 判据先红（8 failed）→ 绿（8 passed）；`--check` exit 0；e2e 真跑本仓命中 token / review 口径 | 写前 `.bak`（`package.json`）+ 新文件可删 | **验收绿** |
| **R54-C2** | 增强（token 治理 · cutoff.unfinished 口径） | 空转 A2·A4 / 裸奔 B1（+ R53 剩余风险 4） | `server/src/services/agent/run-budget-copy.ts`（+default）+ `run-state.service.ts`（finish 走 `sanitizeBudgetRecord` + 回写）+ `run-state-report.ts`（`cutoffUnfinished()` normalizer / `budgetReason(…, notDone)` / `notDone` 同源） | N/A（非新功能） | 判据=新 `tests/run-cutoff-unfinished-caliber.test.ts`（5 例）；闸门=`budgetUnfinished` default + `finish` 净化 + normalizer；账本=`state.cutoff.unfinished` + `report.notDone` | 判据先红（4 failed / 1 passed）→ 绿（5 passed）；15 文件 85 例定向回归零回归；正常路径零漂移 | 写前 `.bak`（3 个 src 文件） | **验收绿** |
| **R54-D1** | 增强（文档面） | 交付定义 | 本文 + `CAPABILITY-LEDGER.md`（文首 / §4 / §5 轮 54 段 / §6 两条） | — | — | 账本与实证一致（数字全部实跑） | 写前 `.bak` | **验收绿** |

---

## ③ 执行（逐张红→绿）

### 红基线（判据先行 · 实现前首跑）

命令：`cd server && node node_modules/vitest/vitest.mjs run tests/run-cutoff-unfinished-caliber.test.ts tests/scripts/preference-replay.test.ts` → **exit 1：2 文件 · 12 failed / 1 passed（13）**

| 文件 | 首跑 | 失败点（红） |
|---|---|---|
| `tests/run-cutoff-unfinished-caliber.test.ts` | 4 failed / 1 passed | ① `budgetUnfinished(unknown kind)` 实得 `undefined`（期望 `[]`）；② `finish()` 后 `cutoff.unfinished` 实得 `undefined`（丢字段）；③ `buildRunReport` 真抛 `TypeError: state.cutoff.unfinished.join is not a function`；④ 脏数组 `['保留项',7,null,{x:1}]` 原样进 `notDone`（未过滤）。「正常路径零漂移」首跑即绿（零改动路径） |
| `tests/scripts/preference-replay.test.ts` | 8 failed | 模块未落盘 → `Cannot find module …/scripts/governance/replay-preferences.mjs`（注册表亦不存在） |

### R54-C1（新功能 · 治理 · 评审偏好回放）

**新增 `scripts/governance/review-preferences.json`**（12 条偏好 / 4 主题：review 3、token 5、criteria 2、scope 2）：每条 `{ id, topic, scope[], preference, source, since? }`；`source` 指向真实文档（round50/51/52/53 与 `scripts/file-size-baseline.json`）。

**新增 `scripts/governance/replay-preferences.mjs`**（纯函数 + CLI）：

- `globToRegExp(glob)`：`**` → `.*`（跨目录）、`*` → `[^/]*`（本段）、`?` → `[^/]`、其余按字面量转义（`.` 不当通配）；`normalizePath` 归一 `./` 与反斜杠。
- `replayPreferences(register, files, { topic })` → `{ files, total, matched[] }`（按注册表顺序、按 id 去重、每条带 `hits` 命中的输入文件 → 回放可追溯）。
- `validateRegister(register, { root })`：id kebab-case 且唯一 / topic ∈ 4 主题 / scope 非空字符串数组 / preference ≥10 字 / source 存在 → `{ ok, problems, topics }`。
- CLI：`--files=a,b` / `--topic=` / `--json` / `--check` / `--list` / `--help`；退出码 0 / 1（check 不合格）/ 2（用法）。

**根 `package.json`** 增两条入口：`preferences:replay` / `preferences:check`（写前备份 `codelens-run/backups/20261224-104737-791003__package.json.bak`）。

行为边界：**只做提示**，不进 gate、不删 findings（H1）。

### R54-C2（增强 · token 治理 · cutoff.unfinished 口径）

- `run-budget-copy.ts::budgetUnfinished`：加 `default: return []`（未知 kind 不再 undefined；注释写明 R54-C2 口径）。
- `run-state.service.ts::finish`：`const budget = sanitizeBudgetRecord(state.budget); state.budget = budget;`（与报告侧同源；未知 kind → null 回落 finishReason；`cutoff.unfinished` 由 `budgetUnfinished(budget)` 恒为数组）；import 以同行并入（行数 354 → **356**，上限 357 余 1）。
- `run-state-report.ts`：新增 `cutoffUnfinished(state)`（非数组 → []；非字符串项过滤）；`budgetReason(state, budget, notDone)` 用同一 `notDone`；`buildRunReport` 里 `const notDone = cutoffUnfinished(state)` 提前、`budgetReason(state, budget, notDone)` 同源（行数 178 → **183**）。

行为边界：正常预算记录逐字不变（`run-state.test.ts` 预算触顶断言零漂移）；脏 state_json 不炸、不丢字段。

### 绿验证

- 定向（2 新文件）：**2 passed / 13 passed**（5 + 8；exit 0）。
- 定向回归（15 文件 85 例）：`run-state` 12、`run-report-budget-finite` 5、`run-terminal-state` 2、`run-report-cost-finite` 7、`run-state-cost-intake-finite` 6、`run-state-finish-duration-finite` 4、`token-budget-adjustment-wiring` 4、`hard-gate-nonfinite-fail-closed` 6、`hard-token-budget-fail-closed` 6、`run-report-cost-threshold-env` 6、`budget-downgrade` 8、`budget-to-spend-cjk` 3、`fallback-budget` 9、`fallback-budget.endpoint` 2、`scripts/cross-review-merge` 5 → **85 passed**（exit 0）。
- typecheck：0 错（exit 0）。

### 自用验用（R54-C1 · 真跑本仓）

命令 1：`node scripts/governance/replay-preferences.mjs --check` → `[OK] 评审偏好注册表：12 条 / 主题 review, token, criteria, scope / source 全部存在`（exit 0）。

命令 2：`node scripts/governance/replay-preferences.mjs --files=server/src/services/agent/run-budget-copy.ts,server/src/services/agent/run-state.service.ts,server/src/services/agent/run-state-report.ts,server/tests/run-cutoff-unfinished-caliber.test.ts,server/tests/scripts/preference-replay.test.ts,scripts/governance/replay-preferences.mjs,package.json`
→ `回放：7/12 条偏好命中（文件 7 个）`：`token-finite-nonnegative` / `token-budget-record-whitelist` / `token-cost-record-sanitize`（命中 3 个 run-* 源文件）＋ `criteria-red-before-green` / `criteria-d4-proposal-only`（命中 2 个新判据）＋ `scope-line-ratchet` / `scope-write-waterline`（命中改动面）——**即本轮要改的文件被已收口口径回放命中**（自用痕迹 = 本段命令与输出）。

---

## ③.5 测试备注

- **新文件 1** `server/tests/scripts/preference-replay.test.ts`（8 例 · ~170 行）：目的 = 钉死偏好回放（① glob 语义 `**`/`*`/`.`；② 回放命中 / hits 可追溯 / 去重 / 无命中 → []；③ topic 过滤；④ 实仓注册表合格：4 主题齐 / id 唯一 / source 存在；⑤ 坏条目必须红 ≥4 problem；⑥ CLI `--check` exit 0 + `[OK]`；⑦ CLI `--files=… --json` 真跑本仓命中 `token-budget-record-whitelist` 与 `review-merge-layer-display-only`；⑧ 根 `package.json` 接线 `preferences:replay` / `preferences:check`）。运行 `cd server && node node_modules/vitest/vitest.mjs run tests/scripts/preference-replay.test.ts`。预期 8 passed（实测 0.7s）。
- **新文件 2** `server/tests/run-cutoff-unfinished-caliber.test.ts`（5 例 · ~120 行）：目的 = 钉死 `cutoff.unfinished` 口径（① `budgetUnfinished` 未知 kind → []；② `finish()` legacy 未知 kind → `cutoff.unfinished` 数组、state_json 不丢字段、`report.budget=null`、`outcome=completed`；③ `buildRunReport` 非数组脏值不炸 + 兜底「后续步骤未执行」；④ 正常数组零漂移；⑤ 脏数组过滤非字符串项）。运行 `cd server && node node_modules/vitest/vitest.mjs run tests/run-cutoff-unfinished-caliber.test.ts`。预期 5 passed（实测 34ms）。
- **protected 定向零回归**：本轮 0 改动 protected 文件（`check-protected` 0/8）；新建 2 判据 → D4 `added 2` 提案。
- **全量**：`543 文件 / 1632 suites / 4170 用例全绿`（基线 541/1626/4157 → +2 文件 / +6 suites / +13 例，0 失败）。

---

## ④ 验收（对账表 + 守护门禁表）

### 对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R54-C1 | 54 | 新功能（治理 · 评审偏好回放） | 需求（对标差距 2）/ 空转 A3 · 裸奔 B2·B3 | 注册表 12 条 + `replay-preferences.mjs`（glob / 回放 / 校验 / CLI）+ 根 `package.json` 两入口；只提示不进 gate | 自用中（验用：`--check` 12 条 OK；对 7 个改动文件回放 `7/12` 命中） | **验收绿** |
| R54-C2 | 54 | 增强（token 治理 · cutoff.unfinished 口径） | 空转 A2·A4 / 裸奔 B1 | `budgetUnfinished` default [] + `finish` 走 `sanitizeBudgetRecord`（回写）+ `cutoffUnfinished()` normalizer 三处同源 | — | **验收绿** |
| R54-D1 | 54 | 增强（文档面） | 交付定义 | 本文 + `CAPABILITY-LEDGER.md`（文首 / §4 / §5 / §6） | — | **验收绿** |

### 守护门禁表（命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round54-vitest.json`（cwd=server） | **543 文件 / 1632 suites / 4170 用例全绿**（fail 0；基线 541·1626·4157 → +2 / +6 / +13） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | **86=86**（本轮 0 env 改动） | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1278/1278 达标 / 0 越线**（+2 新判据文件；run-state.service 356/357、run-state-report 183/300；存量豁免 91 件未动） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 467 / endpoints 105·36 / exports 1173·dead 3 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 786 / 现扫 **788**；drift 0 / missing 0 / **added 2**（`tests/run-cutoff-unfinished-caliber.test.ts`、`tests/scripts/preference-replay.test.ts`，提案待 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动>` | **0/11 命中**（baseline 786） | **0** |
| 偏好自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 12 条 / 4 主题 / source 全部存在` | **0** |
| 双向审查（回看用） | `node scripts/review/cross-review.mjs --quiet --json <tmp>` | 1509 → 1285 簇（mergedDuplicates 224 / multiRuleClusters 156）读出自洽；与 R53 一致（本轮未改交叉审查管线） | **0** |

本轮改动文件全集（11 路径）：

- 改：`package.json`、`server/src/services/agent/run-budget-copy.ts`、`server/src/services/agent/run-state.service.ts`、`server/src/services/agent/run-state-report.ts`、`CAPABILITY-LEDGER.md`
- 新：`scripts/governance/review-preferences.json`、`scripts/governance/replay-preferences.mjs`、`server/tests/run-cutoff-unfinished-caliber.test.ts`、`server/tests/scripts/preference-replay.test.ts`、`docs/review/round54-token-governance-preferences-replay.md`、`docs/review/round54-vitest.json`

### 账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 54（评审偏好回放 + cutoff.unfinished 口径 + 差距 1 回看）；全量读数 541/1626/4157 → **543/1632/4170**。
- §4 新增行：评审偏好回放 CLI（`scripts/governance/replay-preferences.mjs`，`npm run preferences:replay` / `preferences:check`）+ 行数棘轮 / check-protected / 基线重锚三行追加轮 54 实测。
- §5 顶部新增「轮 54 段」（R54-C1 / R54-C2 / 登记）。
- §6 新增两条常设护栏：评审偏好回放维护（R54-C1）/ cutoff.unfinished 口径维护（R54-C2）。

### 收口总结

- 差距 1 回看 = 已真实落地（接线 / 实跑 / gate 未放宽 / 判据在跑，四项实证）。
- 差距 2 = **本轮落地**：真实评审口径 12 条进机器可读注册表；回放 CLI 按改动文件命中（自用 7/12）；`--check` 自证；只提示不进 gate。
- 差距 3 = 前提不成立，维持登记；差距 4 = 登记（缺「断言来源」口径，下一轮候选）。
- 同轮收割 R53 剩余风险 4（`budgetUnfinished` 未知 kind）+ 新发现 `cutoff.unfinished` 脏结构炸收尾（真实 TypeError）→ 一处口径三处同源。
- 全量 543/1632/4170 全绿；棘轮 1278/1278；selfcheck 12/12；D4 786→788（added 2 提案，未自行 apply）；protected 0 命中。

### 剩余风险

1. **D4 待重锚**：added 2 → 786→788，待 guardian 执行 `--apply`（本轮不自行 apply）。
2. **差距 4 尚未立项**：finding→捕获测试骨架的「断言来源」口径未定（纯骨架 = TODO 占位噪声，且会污染 `rsi-tick` 候选计数）。
3. **偏好注册表是人工维护的**：新增口径要靠每轮收尾补录（无自动抽取）；漏录 = 回放不到（不误导，只是少提示）。改注册表 = 改尺子吗？不是门禁，但 `--check` 只有存在性校验（id/topic/scope/source），**不校验 preference 文本与代码事实一致**（留人工复核）。
4. **沿用**：`cross-review --gate` 基线脱节（91 回归 / 16 阻断，需基线重锚辩论单）；`budgetAdjustment.atStep` 两派口径；`client` `visibleTriggers` 词表；`stableStringify` 环状入参；`sys-exec.test.ts` 进程树杀 flaky；`RSI-REVIEW-LOG-NEW.md` 不在写范围。
5. **`state.budget` 回写**：`finish()` 现在会把 `state.budget` 归一化写回 state_json（未知 kind → null、脏数字 → 0）；正常的预算记录逐字不变，但历史脏行在收尾时会被改写（预期语义，登记备查）。
