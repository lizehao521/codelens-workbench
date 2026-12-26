# 轮 58 · tooken 治理 + 治理：gate 债务历史快照 + 覆盖度上限口径（差距 4 续）+ 任务单闭环元数据（差距 9 续）+ 改动文件范围过滤（差距 15）+ 「重锚 vs 清债」辩论文档（差距 5 续 优先）

> 主题方向：**tooken / 治理**（+ 对标产品对照学习：DeepSource 增量分析 / baseline=技术债 / 5 维报告卡 / 按类别质量闸 / 纵向趋势 · 2026-12 检索素材）。
> 轮次：**58**。模式：**互审诊断 → 2a 增强（R58-C3 · C4）→ 2a 修复（R58-C6）→ 2c 新功能（R58-C2 · C5）→ 2a 文档（R58-C1）→ 增强回填（R58-C7）**。
> 本轮口径（用户点名）：差距 4 续 + 差距 5 续（**优先**）+ 差距 9 续 + 差距 15-19 新（DeepSource 素材）纳入诊断 → 判定可立项的补强项 → 一张单只做一件事。
> 写范围：`server/tests`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、根 `package.json`（**未写** `server/src` / `.self-upgrade/` / `.env*` / `codelens-run/`（仅备份）/ `server/candidates` / `client`）。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标差距 4-19 三查）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| 全量测试 | **550 文件 / 1657 suites / 4223 用例全绿** | `docs/review/round58-baseline-vitest.json` |
| D4 尺子 | 基线 **795** / 现扫 795（drift 0 / missing 0 / added 0） | `node scripts/reanchor-baseline.mjs --check` |
| 行数棘轮 | 1285 / 1285 达标 / 0 越线（豁免 91 件） | `node scripts/check-file-size.mjs` |
| 扫描器自证 | 12/12 PASS（CLI 76） | `node scripts/review/scan-capabilities.mjs --selfcheck` |
| env 文档闸 | schema 86 = README 86 | `node scripts/assert-env-docs.mjs` |
| 架构漂移 | PASS（2.78.0） | `node scripts/check-arch-drift.mjs` |
| 偏好注册表 | **20 条 / 4 主题** | `node scripts/governance/replay-preferences.mjs --check` |
| cross-review `--gate`（本轮 probe） | **FAIL exit 1**：**91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55；664 文件 / 1509 finding） | `docs/review/round58-gate-probe.json` |
| 债务对账（R56 台账 vs 本轮 probe） | **0/0/0/0**（无漂移） | `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round58-gate-probe.json` |
| 复现 manifest（R55 产物） | 12 条 / 12 keys → 7 键（`L2Q-empty-catch` 7 文件） | `docs/review/repro/manifest.json` |
| `--changed` 实跑探针（差距 15 证据） | **口径错配**：report.mode=**full**（664 文件 / 1509 finding）但 gate.mode=**changed**、regressions=**194**（全 P0/P1 被当「新增」；真 gate 是 91/16） | 本轮实跑探针（临时 JSON 已清理，读数记本表；R58-C6 修后 exit 2） |

### 1. 对标差距 4-19 → 开工三查（查存量 / 查接线 / 查使用）

| 差距（对标） | 存量（自己有没有） | 接线（自己能不能用） | 使用（自己用没用） | 本轮处置 |
|---|---|---|---|---|
| **差距 5 续（优先）** · 「重锚 vs 清债」辩论（R56/R57 剩余风险 ⑤ · preference `review-gate-baseline-debate` 要求单独立辩论单） | `docs/review/gate-debt.json`（91/16）· `--reconcile`（0/0/0/0）· `--coverage`（2/14） | 无辩论文档：`--gate` exit 1 已持续 4 轮（R55-58 读数逐条一致） | 台账/对账/覆盖度只记录不修复 | **立项 R58-C1（文档）**：立 `docs/review/round58-gate-baseline-debate.md`（清债收益/成本 vs 重锚理由 + 立场：不重锚 / 不豁免 / 清债另立单） |
| **差距 4 续** · 覆盖度卡 11/16 上限（R57 剩余风险 ②） | `--coverage`（blocking 16 → covered 2 / uncovered 14） | `X2L-cross-hotspot` 5 条 = 项目级综合规则 → protected 判据钉死 `unsupported-rule`（`repro-test.test.ts` 96/195 行）→ **不能**改成有判据 | 读数看不出「哪些本来就盖不了」：ratio 被上限拖低却无口径 | **立项 R58-C3（增强）**：`buildDebtCoverage` 增 `unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` + uncovered 项 `unsupportedRule` 标记；CLI 明示「可盖上限」；**立场**：项目级综合规则不生成复现判据 = 刻意设计（防假候选；复合规则 = 组件规则的派生） |
| **差距 9 续** · agent 任务单不含执行保证（R57 剩余风险 ⑥） | `--verify --prompt`（still-red 条目 + rule.fix + 复检命令） | 有「复检命令」但无**闭环元数据**：消费方 / 关闭条件 / 销账路径 | 本轮实跑 `--verify --prompt`（12 条） | **立项 R58-C4（增强）**：prompt 增「闭环（复检元数据）」段（消费方 / 关闭条件 / 当前读数）；`--verify` JSON 增 `closure` 字段（`verifyCommand` / `consumer` / `closeWhen` / `open` / `drifted` / `readyToClose`） |
| **差距 15（新）** · DeepSource 增量分析（只分析 diff 改动行） | `cross-review.mjs --changed --base`（依赖 git diff）；**仓库无 .git** → `changedLinesFromGit()` 返回 null | **无可用增量入口**（无 git 时 `--changed` 静默退全量 + gate 仍走 changed 口径 = 口径错配，探针实跑 194 vs 91/16） | 0（从未被用起来） | **立项 R58-C5（新功能）**：`cross-review.mjs --files <a,b,...>` 显式改动文件范围过滤（scoped 模式，只读；未知路径 exit 2；`--gate` / `--update-baseline` + `--files` → exit 2 拒绝 = 防静默洗绿；项目级规则跳过并标 `projectLevel:false`）+ **R58-C6（修复）**：`--changed` 无 diff → fail-closed exit 2 |
| **差距 16（新）** · DeepSource baseline=技术债（存量当 baseline，只 flag 新增） | `--gate` 与 `review-baseline.json` 比（棘轮）；**不豁免既有债** | — | — | **立场（不变）**：不把既有 gate 红当 baseline 豁免（`review-no-silent-green` + 五道硬闸）；DeepSource baseline 模式会「已红基线不再每轮 flag」→ 不照抄 |
| **差距 17（新）** · DeepSource 5 维报告卡（Security/Reliability/Complexity/Hygiene/Coverage 评分快照） | 五道硬闸 + 双清单 + 对账表（多维度验收） | 无评分卡 | — | **立场（不变）**：pass/fail 硬闸不是评分卡（评分卡会把 fail-closed 弱化成「分数还行」）；登记 |
| **差距 18（新）** · DeepSource 按 issue 类别质量闸 + coverage 阈值门禁 | `--fail-on P0,P1`（严重级分层）+ 行数棘轮 + 覆盖率地板 + env 文档闸 | 已按严重级 / 覆盖率门禁 | 每轮门禁表实跑 | **对照说明（无差距）**：方向一致（CodeLens 以严重级分层替代「按类别」；类别信息在 `byRule` / `rule.direction`） |
| **差距 19（新）** · DeepSource 代码健康仪表盘（纵向趋势；R57 剩余风险 ①） | `docs/review/gate-debt.json` **单份覆盖**（每次 `--report --out` 覆写，无历史多轮快照） | `--reconcile` 只能对「当前台账 vs 本轮」；**无纵向序列** | 多轮读数只活在轮次 doc 的文本里（R55-58 全靠手抄） | **立项 R58-C2（新功能）**：`gate-debt.mjs --snapshot`（append-only 历史快照目录 `docs/review/gate-debt-history/`；同 snapshotAt 已存在 → exit 2 拒绝覆写）+ `--history`（只读纵向趋势：逐快照差 + 首末趋势）；历史回填 R56/R57 台账快照 |

### 2. 双清单

#### 方向一：以代码逻辑审代码质量（外循环 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `scripts/review/gate-debt.mjs`（R56-C2/R57-C1） | 台账**单份覆盖**：`--report --out` 每次覆写 `docs/review/gate-debt.json`；`--reconcile` 只能比「当前台账 vs 本轮」 | 差距 19 / R57 剩余风险 ①：无纵向历史（DeepSource 仪表盘是参照）→ 多轮趋势靠轮次 doc 手抄 | R58-C2：`--snapshot`（append-only）+ `--history`（只读趋势） |
| **A2** | `scripts/review/lib/gate-debt.mjs::buildDebtCoverage`（R57-C3） | 覆盖度读数 **16 → covered 2 / uncovered 14（ratio 0.125）** 无「上限」口径：5 条 `X2L-cross-hotspot`（项目级综合规则）本来就不可能有复现判据 | 差距 4 续 / R57 剩余风险 ②：读 ratio 会误判「几乎全裸奔」；「实际可盖 11 条里盖了 2 条（18.2%）」看不见 | R58-C3：`unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` + `unsupportedRule` 标记 + CLI 明示上限 |
| **A3** | `scripts/review/lib/repro-spec.mjs::renderAgentPrompt`（R57-C4） | 任务单有「复检命令」但**无闭环元数据**（消费方 / 关闭条件 / 销账路径） | 差距 9 续：交接件不完整——消费方要自己推「改完怎么算完」 | R58-C4：闭环段 + `--verify` JSON `closure` 字段 |
| **A4** | `scripts/review/cross-review.mjs`（`--changed` · 差距 15） | 仓库无 `.git` → `changedLinesFromGit()` 返回 null → **scan 退全量（mode=full）但 gate 仍走 changed 口径**（探针：regressions **194** vs 真 gate 91/16） | 口径错配 + 无增量入口：`--changed` 既不可用又会给出错读数 | R58-C5（`--files` 显式范围过滤）+ R58-C6（`--changed` 无 diff → fail-closed exit 2） |
| **A5** | 「重锚 vs 清债」无文档（差距 5 续） | `--gate` exit 1 持续 4 轮（91 回归 / 16 阻断），R56/R57/R58 对账全 0/0/0/0 —— 债务稳定但无处置立场 | preference `review-gate-baseline-debate` 要求「必须单独立辩论单」一直空着 | R58-C1：辩论文档（只读分析 + 立场） |
| **A6** | 差距 16（DeepSource baseline 豁免） | —— | 照抄 = 静默洗绿 | **立场（不变）**：不豁免既有债 |
| **A7** | 差距 17（5 维评分卡） | —— | 照抄 = 弱化 fail-closed | **立场（不变）**：pass/fail 硬闸 |
| **A8** | 差距 18（按类别门禁） | 方向一致 | —— | **对照说明** |

#### 方向二：以代码质量审代码逻辑（内循环 · 抓裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `--snapshot` / `--history`（无实现） | 历史快照若「自动覆写 / 自动清理」= 把趋势洗掉；无判据钉死 append-only | 趋势读数不可验证 | R58-C2 判据：append-only（同 snapshotAt 二跑 exit 2）+ `--history` 只读（逐字节不变 / 不新增文件）+ 护栏（`--history-dir` 指 `scripts/review` → exit 2） |
| **B2** | 覆盖度上限口径（无实现） | `unsupportedBlocking` 判定源若抄一份 `UNSUPPORTED_RULES` = 双事实源漂移 | 上限口径漂移 | R58-C3：从 `repro-spec.mjs::UNSUPPORTED_RULES` 单一事实源导入；判据钉死 |
| **B3** | 任务单闭环元数据（无实现） | `closure` 若写成「已修好」= 越权断言 | 假闭环 | R58-C4 判据：`readyToClose` 只答「无 still-red / error」；fixed/drifted 仍须人工确认（不自动销账口径不变） |
| **B4** | `--files`（无实现） | scoped 模式若允许 `--gate` = 部分范围冒充全量门禁（静默洗绿） | 门禁假绿 | R58-C5 判据：`--gate`/`--update-baseline` + `--files` → exit 2 拒绝；未知路径 exit 2；`--files` + `--changed` 互斥 exit 2 |
| **B5** | `--changed` 无 git 静默退全量 | 行为无判据（0 测试） | 回归无人守 | R58-C6 判据：无 diff → exit 2 + 不写报告文件 |
| **B6** | 偏好注册表 20 条 | 本轮 5 条新口径（历史快照 / 覆盖度上限 / 闭环元数据 / `--files` 范围 / 不重锚立场）没进注册表 | 口径只活在 doc | R58-C7：20 → 25 条 |

### 3. 闸三问

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| A1 / B1（→ R58-C2） | 新 `server/tests/scripts/gate-debt-history.test.ts`（7 例：纯函数 fileName / history 排序差 / 坏输入 / CLI append-only / --history 只读 / 护栏 / 接线 + 真历史） | `--snapshot`：同 snapshotAt 已存在 → exit 2（append-only）；`--history` 只读；`--history-dir` 指 `scripts/review` → exit 2 | 本 doc §② + `docs/review/gate-debt-history/` + ledger §4/§6 |
| A2 / B2（→ R58-C3） | 新 `server/tests/scripts/debt-coverage-cap.test.ts`（6 例：纯函数上限口径 / 全项目级 / 零 blocking / CLI json+文本 / 只读 / 真数据自洽） | `--coverage` 输出 `unsupportedBlocking` / `coverable` / `coverableRatio` + 文本「可盖上限」 | 本 doc §② + ledger §4 |
| A3 / B3（→ R58-C4） | 新 `server/tests/scripts/repro-prompt-closure.test.ts`（6 例：prompt 闭环段 / drifted 不销账 / CLI json closure / exit 同 --verify / 只读 / 接线） | `--verify` JSON `closure`（`readyToClose` 只在 stillRed=0 且 error=0 为真） | 本 doc §② + ledger §4 |
| A4 / B4（→ R58-C5） | 新 `server/tests/scripts/cross-review-files-scope.test.ts`（6 例：scoped 模式 / 多文件 / 未知路径 exit 2 / --gate 拒绝 exit 2 / --changed 互斥 exit 2 / 静态接线） | `--files` + `--gate` → exit 2（门禁只认全量口径） | 本 doc §② + ledger §4 |
| A4 / B5（→ R58-C6） | 新 `server/tests/scripts/cross-review-changed-guard.test.ts`（3 例：无 git → exit 2 / 不写报告 / 静态口径） | `--changed` 无 diff → exit 2（不再静默退全量） | 本 doc §② + ledger §4 |
| A5（→ R58-C1） | 不适用 · 文档（无代码判据） | 不适用 · 只读分析 | `docs/review/round58-gate-baseline-debate.md` |
| B6（→ R58-C7） | 既有 protected `preference-replay.test.ts`（不改） | `preferences:check`（25 条 / 4 主题 / source 全存在） | `review-preferences.json` + 本 doc |
| A6 / A7 / A8（差距 16/17/18） | 不适用 · 立场 / 对照说明（无代码变更） | 不适用 | 本 doc 登记 |

### 4. 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路（新功能必填） | 闸三问 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|---|
| **R58-C1** | 文档（立场 · 差距 5 续 优先） | 需求（差距 5 续）/ 空转 A5 | 新 `docs/review/round58-gate-baseline-debate.md` | —（文档） | 不适用 · 只读分析 | 辩论结论 = 不重锚 / 不豁免 / 清债另立单（4 条立场 + 数字） | 新文件可删 |
| **R58-C2** | 新功能（差距 19 · 纵向历史） | 需求（差距 19）/ 空转 A1 / 裸奔 B1 | `scripts/review/lib/gate-debt.mjs`（+`HISTORY_SCHEMA` / `snapshotFileName` / `buildDebtHistory`）· `scripts/review/gate-debt.mjs`（+`--snapshot` / `--history` / `--history-dir`）· 根 `package.json`（`review:debt:snapshot` / `review:debt:history`）· 新判据 `gate-debt-history.test.ts` · 历史目录 `docs/review/gate-debt-history/` | 环节=**评审收口 / 轮间对账** → 触发=每轮收口 `--snapshot` 落一份（append-only）→ 调用链 `gate-debt.mjs --snapshot --report <probe>` / `--history` → 产出=历史目录 + 纵向趋势（series / delta / trend）→ 痕迹=本 doc §②（2 份快照 · trend 0/0） | 判据=gate-debt-history.test.ts；闸门=`--snapshot` 同 snapshotAt exit 2 + `--history` 只读；账本=本 doc + ledger §4/§6 | 7 例；真历史：R56 台账回填 + R58 快照 → `--history` count 2 / trend 0/0 | 新函数可删（lib 增量）；`codelens-run/backups/…gate-debt.mjs.bak` ×2 / `…package.json.bak` |
| **R58-C3** | 增强（差距 4 续 · 覆盖度上限口径） | 需求（差距 4 续）/ 空转 A2 / 裸奔 B2 | `scripts/review/lib/gate-debt.mjs`（`buildDebtCoverage` +`unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` / `unsupportedRule`）· `scripts/review/gate-debt.mjs`（文本「可盖上限」）· 新判据 `debt-coverage-cap.test.ts` | —（增强；自用验用：`--coverage` → 可盖上限 11/16（2/11 = 0.1818），5 条项目级） | 判据=debt-coverage-cap.test.ts；闸门=`--coverage` 只读 + `--json` 新字段；账本=本 doc + ledger §4 | 6 例；真数据：blocking 16 → unsupportedBlocking 5 / coverable 11 / coverableCovered 2 / coverableRatio 0.1818（`ratio` 0.125 不变） | `codelens-run/backups/…lib__gate-debt.mjs.bak` |
| **R58-C4** | 增强（差距 9 续 · 任务单闭环元数据） | 空转 A3 / 裸奔 B3 | `scripts/review/lib/repro-spec.mjs`（`renderAgentPrompt` +闭环段）· `scripts/review/repro-test.mjs`（`--verify` JSON +`closure`）· 新判据 `repro-prompt-closure.test.ts` | —（增强；自用验用：`--verify --prompt` 含闭环段 → 12 条 still-red） | 判据=repro-prompt-closure.test.ts；闸门=只读生成（不写盘）+ `readyToClose` 口径；账本=本 doc + ledger §4 | 6 例；真 manifest `--verify --json` → closure.readyToClose=true（stillRed 12 / error 0 → 待修，非关闭） | `codelens-run/backups/…repro-spec.mjs.bak` / `…repro-test.mjs.bak` |
| **R58-C5** | 新功能（差距 15 · 改动文件范围过滤） | 需求（差距 15）/ 空转 A4 / 裸奔 B4 | `scripts/review/cross-review.mjs`（+`--files` / `scope` / `mode='scoped'` / `projectLevel`）· 根 `package.json`（`review:scoped`）· 新判据 `cross-review-files-scope.test.ts` | 环节=**评审 / 复现判据范围** → 触发=本轮只审本轮改动文件 → 调用链 `cross-review.mjs --files <本轮改动文件>` → 产出=scoped 报告（mode='scoped' / scope / projectLevel=false）→ 痕迹=本 doc §②（本轮真跑） | 判据=cross-review-files-scope.test.ts；闸门=未知路径 exit 2 + `--gate`/`--update-baseline` 拒绝 exit 2 + `--changed` 互斥 exit 2；账本=本 doc + ledger §4 | 6 例；真跑本轮改动文件：filesScanned = N / mode scoped | `codelens-run/backups/…cross-review.mjs.bak` / `…package.json.bak` |
| **R58-C6** | 修复（差距 15 同源 · `--changed` 静默退全量） | 空转 A4 / 裸奔 B5 | `scripts/review/cross-review.mjs`（`--changed` 无 diff → exit 2）· 新判据 `cross-review-changed-guard.test.ts` | —（修复；探针证据：改前 mode full + gate changed = 194 条，临时 JSON 已清理） | 判据=changed-guard.test.ts；闸门=exit 2（fail-closed，不写报告）；账本=本 doc + ledger §4 | 3 例；实跑 `--changed` → exit 2（此前 exit 1 + 194 假 regressions） | `codelens-run/backups/…cross-review.mjs.bak` |
| **R58-C7** | 增强（治理口径回填） | 差距 8 回看 + 口径沉淀（B6） | `scripts/governance/review-preferences.json` 20 → 25 条 | —（治理账本） | 判据=既有 protected `preference-replay.test.ts`（不改）；闸门=`preferences:check`；账本=注册表 + 本 doc | `--check` → `[OK] 25 条 / 4 主题 / source 全部存在` | `codelens-run/backups/…review-preferences.json.bak` |

---

## ② 执行（逐张单红 → 绿）

### R58-C2（新功能 · gate 债务历史快照 `--snapshot` / `--history` · 差距 19）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/gate-debt-history.test.ts`（7 例）→ 临时还原改动前 lib / CLI 跑 | **6 failed / 1 passed**（`snapshotFileName is not a function` / 未知参数 `--snapshot`）= 红 |
| ② 实现 lib | `scripts/review/lib/gate-debt.mjs` 增 `HISTORY_SCHEMA` + `snapshotFileName(debt)`（snapshotAt → 文件名，冒号/点换 `-`）+ `buildDebtHistory(snapshots)`（按 snapshotAt 排序 → series + 逐快照差 + 首末 trend；1 份 → trend null；坏输入 ok=false） | — |
| ③ 实现 CLI | `scripts/review/gate-debt.mjs` 增 `--snapshot` / `--history` / `--history-dir`：`--snapshot` **append-only**（snapshotAt 取 `report.generatedAt`，写 `<history-dir>/<ts>.json`；同 snapshotAt 已存在 → **exit 2 拒绝覆写**；不改台账 / 不改基线）；`--history` **只读**趋势（`--json` 同口径）；`--history-dir` 指 `scripts/review` → exit 2 | — |
| ④ 接线 | 根 `package.json` 增 `review:debt:snapshot` / `review:debt:history` | — |
| ⑤ 复跑 | 同判据文件 | **7 passed** = 绿 |

**自用验用（差距 19 历史落地 + 回填）**

```
# 历史回填：R56/R57 台账（docs/review/gate-debt.json）快照落第 1 份
$ node docs/review/_r58_seed_history.mjs
seeded docs\review\gate-debt-history\2026-12-24T10-20-51-797Z.json snapshotAt 2026-12-24T10:20:51.797Z

# 本轮快照（append-only）
$ node scripts/review/gate-debt.mjs --snapshot --report docs/review/round58-gate-probe.json
gate 债务历史快照（append-only）：91 回归 / 16 阻断 → docs/review/gate-debt-history/2026-12-24T13-04-25-456Z.json

# 纵向趋势（只读）
$ node scripts/review/gate-debt.mjs --history
gate 债务历史（只读 · docs/review/gate-debt-history）：2 份快照
  2026-12-24T10:20:51.797Z  91 回归 / 16 阻断
  2026-12-24T13:04:25.456Z  91 回归 / 16 阻断  (Δ 回归 +0 / Δ 阻断 +0)
首末趋势：Δ 回归 +0 / Δ 阻断 +0
（只读：不改台账 / 不改基线；新快照走 --snapshot（append-only））
```

→ **R55-58 四轮读数一致（91/16）第一次有了机器可查的纵向序列**（DeepSource 仪表盘对照：CodeLens 版 = append-only 快照目录 + 只读趋势）。

### R58-C3（增强 · 覆盖度可盖上限口径 · 差距 4 续）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/debt-coverage-cap.test.ts`（6 例）→ 还原改动前 lib / CLI 跑 | **6 failed**（`unsupportedBlocking` undefined / 文本无「可盖上限」）= 红 |
| ② 实现 lib | `buildDebtCoverage` 增 `totals.unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` + covered/uncovered 项 `unsupportedRule`；`UNSUPPORTED_RULES` **从 `repro-spec.mjs` 导入**（单一事实源，不抄一份）；`ratio` 语义不变（covered/blocking） | — |
| ③ 实现 CLI | `--coverage` 文本增「可盖上限」行 + 未覆盖项 `（项目级·按设计不生成）` 标记 | — |
| ④ 复跑 | 同判据文件 | **6 passed** = 绿 |

**自用验用（真数据）**

```
$ node scripts/review/gate-debt.mjs --coverage
gate 债务 ↔ 复现判据覆盖度（只读）：blocking 16 → covered 2 / uncovered 14（ratio 0.125）；manifest 12 条 / 7 键 / stale 5
可盖上限（R58-C3 · 差距 4 续）：coverable 11/16（其中 5 条是项目级综合规则 —— 按设计不生成复现判据，防假候选）；可盖覆盖 2/11 = 0.1818
  [未覆盖]（项目级·按设计不生成） P1 X2L-cross-hotspot server/src/providers/openai-compatible.adapter.ts（now 4）
  [未覆盖] P1 L2Q-empty-catch server/src/services/mcp/mcp-capabilities.ts（now 3）
  …（共 14 条）
```

→ **上限口径取代「ratio 0.125 = 几乎全裸奔」的误读**：可盖 11 条里盖了 2 条（0.1818）；5 条 `X2L-cross-hotspot` 是项目级综合规则（`buildReproSpec` 如实 `unsupported-rule`，protected `repro-test.test.ts` 钉死）→ **立场**：不生成复现判据 = 刻意设计（防假候选；复合规则是组件规则的派生）。

### R58-C4（增强 · 任务单闭环元数据 · 差距 9 续）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/repro-prompt-closure.test.ts`（6 例）→ 还原改动前 lib / CLI 跑 | **6 failed**（无「闭环（复检元数据）」段 / `closure` undefined）= 红 |
| ② 实现 lib | `renderAgentPrompt`：头部 +2 行（消费方 / 关闭条件）+ 末段「## 闭环（复检元数据）」（复检命令 / 消费方 / 关闭条件 / 当前读数 / readyToClose） | — |
| ③ 实现 CLI | `repro-test.mjs` `--verify` 结果 JSON 增 `closure`（verifyCommand / consumer / closeWhen / open / fixed / drifted / error / readyToClose）；`readyToClose = stillRed===0 && error===0`（fixed / drifted 仍须人工确认，不自动销账不变） | — |
| ④ 复跑 | 新 6 例 + protected `repro-verify`(8) + `repro-agent-prompt`(6) + `repro-drift`(7) + `repro-test`(10) | **37 passed** = 绿（protected 零改动仍绿） |

**自用验用（真 manifest · 摘要）**

```
$ node scripts/review/repro-test.mjs --verify --prompt
…
- 消费方：执行 agent（修复方）｜复检方：CodeLens `repro-test.mjs --verify`
- 关闭条件：复检该条目为 `fixed`（且非 `drifted`）→ 人工确认后才销账；`still-red` = 未修好；`drifted` = 行号漂移（不销账）
…
## 闭环（复检元数据）
- 复检命令：`node scripts/review/repro-test.mjs --verify`（全仍红 exit 0 · 有变化 exit 1 · 错 exit 2）
- 消费方：execution-agent（本任务单只读生成；修复由消费方执行）
- 关闭条件：stillRed == 0 且 error == 0，且 fixed 条目经人工确认销账（drifted 不销账）
- 当前读数：stillRed 12 / fixed 0（其中 drifted 0）/ error 0
- 可关闭（readyToClose）：否（仍有 still-red 或 error 待处理）
（prompt 73 行 · exit 0）
```

### R58-C5（新功能 · 改动文件范围过滤 `--files` · 差距 15）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/cross-review-files-scope.test.ts`（6 例）→ 还原改动前 cross-review.mjs 跑 | **5 failed / 1 passed**（`--files` 未知参数 / 无 scoped 模式）= 红 |
| ② 实现 | `cross-review.mjs`：`--files a,b`（csv，去 `./`、`\` → `/`）→ `mode='scoped'` / `scope{requested,matched,files}` / `projectLevel=false`（项目级 import-cycle 跳过）；未知路径 → exit 2；`--gate` / `--update-baseline` + `--files` → **exit 2 拒绝**（门禁只认全量口径 = 防静默洗绿）；`--files` + `--changed` 互斥 → exit 2；md 报告增「范围过滤」行 | — |
| ③ 接线 | 根 `package.json` 增 `review:scoped` | — |
| ④ 复跑 | 同判据文件 | **6 passed** = 绿 |

**自用验用（本轮探针 · 2 个源文件）**

```
$ node scripts/review/cross-review.mjs --quiet --json docs/review/_r58_scoped_probe.json \
    --files server/src/services/mcp/mcp-capabilities.ts,client/src/lib/device-store.ts
→ exit 0；report.mode=scoped / filesScanned 2 / scope{requested:2, matched:2} / projectLevel=false / findings 8（全 L2Q-empty-catch，只在这 2 个文件）
$ node scripts/review/cross-review.mjs --quiet --files <同上> --gate
→ exit 2（[拒绝] --gate / --update-baseline 需要全量口径）
```

### R58-C6（修复 · `--changed` 无 git diff → fail-closed · 差距 15 同源）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/cross-review-changed-guard.test.ts`（3 例）→ 还原改动前 cross-review.mjs 跑 | **3 failed**（旧：`--changed` 无 git → 走全量扫 + 写报告）= 红 |
| ② 探针证据 | 改前实跑 `--changed --gate --json` → report.mode=**full**（664 文件 / 1509 finding）但 gate.mode=**changed**、regressions=**194**（全 P0/P1 当「新增」；真 gate 91/16）→ 口径错配（探针 JSON 已清理，读数记本表） | — |
| ③ 实现 | `main()` 起始：`if (ARGS.changed && !changedMap) { console.error('[ERR] --changed 需要 git diff … 拒绝静默退全量；请用 --files <a,b,...>'); process.exit(2); }` | — |
| ④ 复跑 | 同判据文件 + 既有 `cross-review-merge` e2e（10 例，真跑全量 cross-review） | **3 passed** + 10 passed = 绿 |

### R58-C1（文档 · 「重锚 vs 清债」辩论文档 · 差距 5 续 优先）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 立文档 | 新 `docs/review/round58-gate-baseline-debate.md`：事实（91 回归 / 16 阻断 / P1 16 · L2Q-empty-catch 11 + X2L-cross-hotspot 5 / 对账 0/0/0/0 ×2 / 历史 trend 0/0 / 可盖上限 11/16）+ 三选项（A 重锚 / B 豁免 / C 清债）收益成本 + 立场 + 唯一合法重锚触发 + DeepSource 对照 | 只读分析（不写 review-baseline.json / 不改 gate 口径） |
| 结论 | **不重锚**（棘轮只许下降；重锚 = 把 91 条回归合法化）· **不豁免**（不照抄 DeepSource baseline 模式）· **清债另立单**（blocking 优先：L2Q-empty-catch 11 → X2L-cross-hotspot 5；修完 `--gate` 复读 + `--reconcile` 确认下降）· 工具边界：台账 / 对账 / 覆盖度 / 历史只记录不修复 | 已落盘（写入偏好 `review-gate-debt-not-reanchored`） |

### R58-C7（增强 · 偏好注册表 20 → 25）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 改注册表 | `scripts/governance/review-preferences.json` +5 条：`review-gate-debt-history-readonly` / `review-debt-coverage-cap-unsupported` / `review-agent-prompt-closure-meta` / `review-review-files-scope` / `review-gate-debt-not-reanchored` | — |
| ② 自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 评审偏好注册表：25 条 / 主题 review, token, criteria, scope / source 全部存在`（exit 0） |
| ③ 回放 | `--files=<本轮 14 个改动文件> --json` | **命中 20/25 条**（含 5 条新口径：历史 / 覆盖度上限 / 闭环元数据 / 范围过滤 / 不重锚） |
| ④ 既有 protected 判据 | `vitest run tests/scripts/preference-replay.test.ts`（文件未改） | 8 passed 仍绿（随全量） |

---

## ③ 测试备注

- **新判据文件 1**：`server/tests/scripts/gate-debt-history.test.ts`（7 例 / 197 行 ≤300 棘轮）。
  - 目的：钉死历史快照口径 —— `snapshotFileName`（Windows 安全文件名）/ `buildDebtHistory`（排序 / 逐快照差 / 首末趋势 / 坏输入 ok=false）；CLI `--snapshot` **append-only**（同 snapshotAt 二跑 → exit 2 不覆写；换 report → 第 2 份）；`--history` **只读**（逐字节不变 / 不新增文件）；护栏（`--history-dir` 指 `scripts/review` → exit 2 / 目录缺失 → exit 2 / 坏 JSON → exit 2）；接线 `review:debt:snapshot` / `review:debt:history` + 真历史目录可读。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/gate-debt-history.test.ts`。
  - 预期：7 passed；红 → 绿对照已实测（实现前 6 failed / 1 passed）。
- **新判据文件 2**：`server/tests/scripts/debt-coverage-cap.test.ts`（6 例 / 190 行）。
  - 目的：钉死「可盖上限」口径 —— 项目级综合规则单列 `unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio`；`ratio` 语义不变；uncovered 项 `unsupportedRule` 标记；全项目级 / 零 blocking 边界；单一事实源（gate-debt lib 从 `repro-spec.mjs` 导入 `UNSUPPORTED_RULES`）；CLI `--json` 新字段 + 文本「可盖上限 / 按设计不生成 / 项目级综合规则」；只读幂等；真数据自洽（blocking = coverable + unsupportedBlocking）。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/debt-coverage-cap.test.ts`。
  - 预期：6 passed；红 → 绿对照已实测（实现前 6 failed）。
- **新判据文件 3**：`server/tests/scripts/repro-prompt-closure.test.ts`（6 例 / 168 行）。
  - 目的：钉死闭环元数据 —— prompt 闭环段（复检命令 / 消费方 / 关闭条件 / 当前读数 / readyToClose）+ 头部「消费方 / 关闭条件」两行；`readyToClose` 只在 stillRed==0 && error==0 为真（全仍红 否 / 全不再红 是 / error 未清 否）；CLI `--verify --json` 带 `closure`；退出码同 `--verify`；只读（manifest 逐字节不变 / 不新增文件）；真 manifest `--verify --json` closure 与 counts 自洽。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/repro-prompt-closure.test.ts`。
  - 预期：6 passed；红 → 绿对照已实测（实现前 6 failed）。
- **新判据文件 4**：`server/tests/scripts/cross-review-files-scope.test.ts`（6 例 / 115 行）。
  - 目的：钉死 `--files` 范围过滤 —— scoped 模式（mode / filesScanned / scope 三字段 / projectLevel=false / findings 只在范围 / 跳过 import-cycle）；单文件；未知路径 / 目录 → exit 2；`--gate` / `--update-baseline` + `--files` → exit 2（基线逐字节不变）；`--changed` 互斥 → exit 2；接线 `review:scoped` + 源码静态口径。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/cross-review-files-scope.test.ts`。
  - 预期：6 passed；红 → 绿对照已实测（实现前 5 failed / 1 passed）。
- **新判据文件 5**：`server/tests/scripts/cross-review-changed-guard.test.ts`（3 例 / 53 行）。
  - 目的：钉死 `--changed` fail-closed —— 无 `.git` 时 `--changed` → exit 2（stderr 含 `--changed` / `--files`）、不写报告；`--changed --gate` → exit 2（不产出 194 假 regressions）；静态口径（`if (ARGS.changed && !changedMap)` + 拒绝静默退全量）。`it.skipIf(hasGit)`：有 `.git` 环境自动跳过（本仓无 `.git` 实跑）。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/cross-review-changed-guard.test.ts`。
  - 预期：3 passed；红 → 绿对照已实测（实现前 3 failed）。
- **红 → 绿实测方式说明**：本轮用 `docs/review/_r58_redgreen.mjs` 做「临时还原改动前文件（写前备份）→ 跑判据（红）→ 恢复实现 → 再跑（绿）」——红 / 绿两次都真实 spawn vitest（读数见各单 ①/⑤）。
- **protected 判据零改动复核**：`repro-verify.test.ts`（8）· `repro-agent-prompt.test.ts`（6）· `repro-drift.test.ts`（7）· `repro-test.test.ts`（10）· `debt-repro-coverage.test.ts`（8）· `gate-debt.test.ts`（7）· `gate-debt-reconcile.test.ts`（7）· `cross-review-merge.test.ts`（10，含全量 cross-review e2e）· `preference-replay.test.ts`（8）——文件全部未改，全绿（53 例子集 + 全量 4251）。
- **真实数据探针（差距 15 证据）**：`--changed --gate`（改前）→ mode=full / gate.mode=changed / regressions 194（vs 真 gate 91/16）→ R58-C6 修后 exit 2。
- **全量回归**：见 §④ 门禁表（本轮新红 0）。

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R58-C1 | 58 | 文档（立场 · 差距 5 续 优先） | 需求（差距 5 续）/ 空转 A5 | 新 `docs/review/round58-gate-baseline-debate.md`：91/16 事实 + 三选项（重锚 / 豁免 / 清债）+ 立场（不重锚 / 不豁免 / 清债另立单）+ 唯一合法重锚触发 + DeepSource 对照 | —（只读分析，无代码） | **已落盘**（写入偏好 `review-gate-debt-not-reanchored`） |
| R58-C2 | 58 | 新功能（差距 19 · 纵向历史） | 需求（差距 19）/ 空转 A1 / 裸奔 B1 | `lib/gate-debt.mjs` +`HISTORY_SCHEMA`/`snapshotFileName`/`buildDebtHistory`；`gate-debt.mjs` +`--snapshot`/`--history`/`--history-dir`；`package.json` `review:debt:snapshot` / `review:debt:history`；新判据 `gate-debt-history.test.ts`；历史目录回填 + 本轮快照 | **自用中（验用）**：`--snapshot --report round58-gate-probe.json` → `2026-12-24T13-04-25-456Z.json`（91/16）；`--history` → 2 份快照 · trend Δ 0/0 | **验收绿**（7 例：临时还原 6 failed / 1 passed → 绿 7） |
| R58-C3 | 58 | 增强（差距 4 续 · 可盖上限口径） | 需求（差距 4 续）/ 空转 A2 / 裸奔 B2 | `lib/gate-debt.mjs` `buildDebtCoverage` +`unsupportedBlocking`/`coverable`/`coverableCovered`/`coverableRatio`/`unsupportedRule`；`UNSUPPORTED_RULES` 单一事实源导入；`gate-debt.mjs` 文本「可盖上限」；新判据 `debt-coverage-cap.test.ts` | **自用中（验用）**：`--coverage` → coverable 11/16 · unsupportedBlocking 5 · coverableCovered 2 · coverableRatio 0.1818（ratio 0.125 不变） | **验收绿**（6 例：红 6 → 绿 6） |
| R58-C4 | 58 | 增强（差距 9 续 · 闭环元数据） | 空转 A3 / 裸奔 B3 | `repro-spec.mjs` `renderAgentPrompt` +闭环段 / 头部 2 行；`repro-test.mjs` `--verify` JSON +`closure`；新判据 `repro-prompt-closure.test.ts` | **自用中（验用）**：`--verify --prompt`（73 行）闭环段 · 当前读数 stillRed 12 / fixed 0（drifted 0）/ error 0 · readyToClose 否 | **验收绿**（6 例：红 6 → 绿 6；protected 4 文件 31 例仍绿） |
| R58-C5 | 58 | 新功能（差距 15 · 改动文件范围过滤） | 需求（差距 15）/ 空转 A4 / 裸奔 B4 | `cross-review.mjs` +`--files` / `scope` / `mode='scoped'` / `projectLevel`；`package.json` `review:scoped`；新判据 `cross-review-files-scope.test.ts` | **自用中（验用）**：`--files` 2 文件 → scoped / filesScanned 2 / findings 8（全 L2Q-empty-catch）/ projectLevel=false；`--files --gate` → exit 2 | **验收绿**（6 例：红 5/1 → 绿 6） |
| R58-C6 | 58 | 修复（差距 15 同源 · `--changed` 静默退全量） | 空转 A4 / 裸奔 B5 | `cross-review.mjs` `--changed` 无 diff → exit 2（fail-closed）；新判据 `cross-review-changed-guard.test.ts` | **自用中（验用）**：实跑 `--changed` → exit 2（改前：mode=full + gate changed = 194 假 regressions） | **验收绿**（3 例：红 3 → 绿 3） |
| R58-C7 | 58 | 增强（治理口径回填） | 差距 8 回看 + 口径沉淀（B6） | `review-preferences.json` +5 条 → 25 条 | —（治理账本） | **验收绿**（`--check` 25 条 OK；回放 20/25 命中；protected 8 例仍绿） |
| 立场 | 58 | — | 差距 16（DeepSource baseline=技术债） | 不豁免既有 gate 红（`review-no-silent-green` + 五道硬闸）→ 不照抄 | — | 已记录 |
| 立场 | 58 | — | 差距 17（DeepSource 5 维报告卡） | pass/fail 硬闸不是评分卡（评分卡会弱化 fail-closed） | — | 已记录 |
| 对照 | 58 | — | 差距 18（DeepSource 按类别质量闸） | 方向一致（`--fail-on P0,P1` + 行数棘轮 + 覆盖率地板）· 无差距 | — | 已登记 |

## 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错误 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错误 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round58-vitest.json`（cwd=server） | **555 文件 / 1671 suites / 4251 用例全绿**（新红 0；基线 550·1657·4223，+5 文件 / +28 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1290 / 1290 达标 / 0 越线**（新判据 197 / 190 / 168 / 115 / 53 行 ≤300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（CLI 76） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **795** / 现扫 **800**；drift 0 / missing 0 / **added 5**（5 个新判据文件，**只提案**交 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 20 个改动文件>` | **0/20 命中 protected**（baseline 795） | **0** |
| 偏好注册表自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 25 条 / 4 主题 / source 全部存在` | **0** |
| 偏好回放（回看） | `node scripts/governance/replay-preferences.mjs --files=<本轮 14 文件> --json` | **命中 20/25 条**（含 5 条新口径） | **0** |
| gate 债务只读对账（自用） | `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round58-gate-probe.json` | **0/0/0/0（无漂移）** | **0** |
| 历史快照（自用） | `node scripts/review/gate-debt.mjs --snapshot --report docs/review/round58-gate-probe.json` | 91 回归 / 16 阻断 → `gate-debt-history/2026-12-24T13-04-25-456Z.json`（append-only） | **0** |
| 历史趋势（自用） | `node scripts/review/gate-debt.mjs --history` | **2 份快照** · trend Δ 回归 0 / Δ 阻断 0 | **0** |
| 覆盖度可盖上限（自用） | `node scripts/review/gate-debt.mjs --coverage` | blocking 16 → covered 2 / uncovered 14；**coverable 11/16 · unsupportedBlocking 5 · coverableRatio 0.1818** | **0** |
| 复现判据复检（自用） | `node scripts/review/repro-test.mjs --verify` | **12 entries / 12 still-red / 0 fixed（0 drifted）/ 0 error** | **0** |
| 执行 agent 任务单（自用） | `node scripts/review/repro-test.mjs --verify --prompt` | 12 条 still-red（73 行）· 闭环段 · readyToClose 否 | **0** |
| 范围过滤探针（自用） | `node scripts/review/cross-review.mjs --quiet --json docs/review/_r58_scoped_probe.json --files <2 文件>` | mode=scoped / 2 文件 / 8 finding / projectLevel=false | **0** |
| cross-review `--gate`（读数） | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round58-gate-probe.json` | **FAIL**：91 回归 / 16 阻断（P1 16 / P2 20 / P3 55；664 文件 / 1509 finding） | **1**（gate 既有红，未变） |

## 能力账本更新（`CAPABILITY-LEDGER.md`）

- 文首「最近扫描」→ **轮 58**（gate 债务历史快照 + 覆盖度可盖上限 + 任务单闭环元数据 + 改动文件范围过滤 + 「重锚 vs 清债」辩论文档 + 偏好注册表 25 条）；全量读数 550/1657/4223 → **555/1671/4251**。
- §4 既有行更新：复现判据生成器行补 `closure`（R58-C4）；gate 债务台账行补 `--snapshot` / `--history`（2 份 · Δ 0/0）与 `--coverage` 可盖上限（11/16 · 0.1818）；偏好回放行 20 → **25 条** + 轮 58 回放 **20/25 条命中**。
- §4 新增行：**双向审查范围过滤（R58-C5 / C6 · 差距 15）**（`--files` scoped 探针 · `--gate` 拒绝 · `--changed` fail-closed）。
- §6 新增 6 条维护口径（历史快照 / 可盖上限 / 闭环元数据 / 范围过滤 / 基线立场 / 注册表 25 条）。
- 写盘方式：`docs/review/_r58_apply_ledger.mjs`（**8 处 patch，每处锚点唯一命中**；写前备份 `codelens-run/backups/…CAPABILITY-LEDGER.md.bak`）。

## 收口总结

1. **差距 5 续（优先）有文档**：立 `round58-gate-baseline-debate.md` —— 91 回归 / 16 阻断的「重锚 vs 清债」三选项收益成本 + 立场（**不重锚 / 不豁免 / 清债另立单**）+ 唯一合法重锚触发，落偏好 `review-gate-debt-not-reanchored`。
2. **差距 19 落地（纵向历史）**：`--snapshot`（append-only，同 snapshotAt exit 2 拒绝覆写）+ `--history`（只读 trend）→ 回填 R56/R57 台账 + 本轮快照 = **2 份快照 · trend Δ 0/0**；R55-58 四轮读数一致第一次可机查。
3. **差距 4 续落地（可盖上限）**：`--coverage` 增 `unsupportedBlocking` / `coverable` / `coverableCovered` / `coverableRatio` → `coverable 11/16 · 可盖覆盖 2/11 = 0.1818`；5 条项目级综合规则按设计不生成复现判据（单一事实源导入 `UNSUPPORTED_RULES`；protected 判据零改动）。
4. **差距 9 续落地（闭环元数据）**：任务单增「闭环（复检元数据）」段（消费方 / 关闭条件 / 当前读数 / readyToClose）+ `--verify` JSON `closure`；`readyToClose` 只在 stillRed==0 && error==0（不自动销账口径不变）。
5. **差距 15 落地（增量范围）**：`--files` scoped 模式（只读；未知路径 exit 2；`--gate` / `--update-baseline` 拒绝 exit 2；与 `--changed` 互斥）+ `--changed` 无 diff → **fail-closed exit 2**（修掉「静默退全量 + gate changed 口径 = 194 假 regressions」的口径错配）。
6. **差距 16 / 17 立场 + 差距 18 对照**：不豁免既有债 / 不照抄评分卡 / 按类别门禁方向一致（deep 对照见辩论文档 §5）。
7. **判据先行**：5 个新判据文件（7 + 6 + 6 + 6 + 3 = 28 例）先红（6/6/6/5/3 failed）→ 实现 → 绿；protected 判据零改动仍绿；全量回归 4251 例新红 0（+5 文件 / +28 例）。
8. **尺子只提案**：D4 `--check` 报 added 5（5 个新判据文件）→ 只提案交 guardian `--apply`；本轮 20 个改动文件 0 命中 protected。

## 剩余风险

1. **历史快照依赖 `report.generatedAt`**：`--snapshot` 的 snapshotAt 取 `cross-review` 报告的 `generatedAt` —— 同一报告二跑必然同名（append-only 拒绝 = 预期）；但若报告无 `generatedAt` 则退 `new Date()`（每次不同名）。历史目录需人工维护（无自动清理 / 无保留期）。
2. **`--history` 不校验 schema**：只认「有 items 数组 + totals」；混入别的 JSON 会被 `bad-snapshot` 拦（exit 2），但字段缺省按 0 处理（不做深校验）。
3. **覆盖度上限只认 `UNSUPPORTED_RULES`**：若以后新增项目级规则未进 `repro-spec.mjs::UNSUPPORTED_RULES`（或反之），上限口径会漂 —— 单一事实源 + `repro-test.test.ts`（protected）钉了「unsupported = 2」；新规则需同步。
4. **`--files` 仅覆盖 `SCAN_SCOPES`（server/src · client/src · desktop）**：root `scripts/` / `server/tests` 不在 cross-review 扫描面 —— 本轮的 `scripts/review/*` 改动不能用 `--files` 审（review 面本就如此）；「本轮改动文件」若跨出扫描面 → 报「不在扫描范围」exit 2。
5. **`--changed` 只在无 `.git` 时被本仓实跑验证**：有 git 的环境下走 `git diff --unified=0` 原路径（本轮未改）；`cross-review-changed-guard.test.ts` 用 `skipIf(hasGit)`。
6. **gate 债务仍红**：91 回归 / 16 阻断未清（`--gate` 仍 exit 1）；本轮只立辩论立场（不重锚 / 不豁免 / 清债另立单）—— **清债仍未立执行单**（L2Q-empty-catch 11 → X2L-cross-hotspot 5）。
7. **闭环元数据不含执行保证**：`closure` 只答「复检口径上是否可关闭」；谁消费、修没修好仍由 `--verify` 复检回答（诊断/修复分离不变）；`--prompt` 仍不带 diff 上下文。
8. **`--files` scoped 模式跳过项目级规则**（import-cycle）→ scoped 报告不是「全量结论」；`--gate` 已拒绝（fail-closed），但人读 scoped 报告时仍须记住 `projectLevel=false`。

