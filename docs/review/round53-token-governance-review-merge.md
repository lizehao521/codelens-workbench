# 轮 53 · token 治理 + 治理：评审合并层（judge）与预算记录数值口径（互审诊断 → 2a 增强·新功能）

> 主题方向：**tooken / 治理（+ 对标产品对照学习）**。轮次：**53**。模式：**互审诊断 → 2a（增强 / 新功能）**。
> 开工基线（实跑）：typecheck 0 / build 0 / 全量 **539 文件·1620 suites·4147 用例全绿**（round52-vitest.json）/ 行数棘轮 1273/1273 / selfcheck 12/12 / env 86=86 / arch PASS（2.78.0）/ D4 784=784（drift 0 / added 0）。
> 写范围：`server/src`、`server/tests`、根 `scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、`RSI-REVIEW-LOG-NEW.md`；**未写** `.self-upgrade/` / `.env*` / `codelens-run/`（仅写前备份）/ `server/candidates` / `client`。
> 仓库无 .git（`git status` exit 128），回滚以 `codelens-run/backups/` 写前时间戳 `.bak` 为准。
> 落盘：`docs/review/round53-token-governance-review-merge.md`（本文）+ `RSI-REVIEW-LOG-NEW.md` 轮 53 段 + `CAPABILITY-LEDGER.md` + `docs/review/round53-vitest.json`。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标产品差距 1-4 纳入）

### 0. 对标差距 → CodeLens 存量核查（开工三查）

| 差距（对标） | CodeLens 存量 | 三查结论 | 本轮处置 |
|---|---|---|---|
| **差距 1** 缺「评审合并/去重/滤低置信」层（Qodo judge agent） | `scripts/review/cross-review.mjs`（CI `ci.yml:78-87` + nightly 全量；`--gate` 与 `scripts/review/review-baseline.json` 比）—— 两方向各自产 findings，**0 合并**：全量扫描 **1509 条**、**156 处同行多规则**（例：`native-channel.ts:34` 同时命中 X2L-cross-hotspot / Q2L-high-cyclomatic / L2Q-async-without-await / Q2L-deep-nesting / Q2L-long-function = 5 条复读）、**224 条复读** | 前两查：有（引擎在）+ 有（CI 真调用）；第三查：使用痕迹在（CI + nightly 报告）；**缺「合流过滤」这一层** → **可立项** | **R53-C1**（新功能 · 治理） |
| **差距 2** 缺 Learnings 跨轮偏好记忆（CodeRabbit） | `policy.lessons` + `lesson-budget.ts`（pass-rate 排序 / 注入预算 `POLICY_INJECT_MAX_LESSONS`）+ `agent-lesson-deposit.ts` = **agent 经验**注入（有接线）；**评审偏好**只在 `CAPABILITY-LEDGER.md` §6（只读文本，无机器回放）；`grep -i learnings server/src` = **0** | 「已有且能用」的是经验不是偏好；评审偏好回放 = 无存储 / 无读点 / 无判据 → 需单独立需求卡（新存储 + 回放点 + 口径） | **登记需求池**（不立项 · 本轮不一次性照搬） |
| **差距 3** 缺多仓库/跨服务上下文引擎（Qodo Context Engine） | 单仓产品：`context-manager.service.ts` 会话上下文；无多仓依赖图 / 跨服务索引 | 架构前提不同（CodeLens 单仓本地工作台），非缺实现 | **登记**（不立项 · 前提不成立） |
| **差距 4** 缺「评审发现问题 → 生成捕获测试」反馈环（Qodo） | `server/candidates/*.candidate.ts` + `*.spec.json`（status：candidate/rejected/done）+ 转正落 `server/tests/`（实施路径：red → green）——**已有候选池与红→绿流程**，本轮两张单的判据即此流程产物；**「从 finding 自动生成候选骨架」** 无 | 部分匹配 → 扩它（propose-gaps / author-task 的下游），不是重造 | **登记**（不立项 · 下一轮候选） |

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `scripts/review/cross-review.mjs`（report / 控制台 / md 三个输出面） | **评审 findings 0 合并层**（对标差距 1）：两个方向按「规则」各产 findings，同一 `file:line` 的多条规则命中是 N 条并列条目（全量 1509 条 / 156 处同行多规则 / 224 条复读）→ 读报告的人要自己对行号才看出「其实是同一个函数」；`report.summary` 只有 `total / bySeverity / byDirection / byRule`，无「簇」维度 | 治理噪声：同一缺陷被数成 3-5 条 → 排序与计数都被复读放大（「命中排行」把 `Q2L-non-null-assertion` 推成榜首有一半是同一函数的重复） | **新功能单（治理）**：`scripts/review/lib/merge-findings.mjs::mergeFindings(findings)` 按 `(file,line)` 聚簇（severity=最高级 / rules 去重 / count），report 增 `summary.clusters / mergedDuplicates / multiRuleClusters` + `clusters[]` + md 段 + 控制台一行；**不改 gate 口径**（gate 仍按 rule+file 比基线） |
| **A2** | `scripts/review/cross-review.mjs::runGate` + `scripts/review/review-baseline.json` | **`--gate` 基线已脱节**：实跑 `--gate` → exit 1，**91 项回归 / 16 项阻断**（全为既有：`path-jail.ts` / `mcp-capabilities.ts` / `executor.service.ts` 等），且基线只到旧提交 → CI 的阻断闸长期是红的（红到没人看 = 闸门空转） | 闸门「红着红着就习惯了」→ 真回归也会被埋在 91 条里 | **登记**（刷新基线 = 把现状债务一次性合法化，属决策；须单独立「基线重锚辩论单」，不在本轮擅自 `--update-baseline`） |
| **A3** | `server/src/services/agent/run-state-report.ts`（`resolveOutcome` / `budgetReason` / `report.budget`） | **`state.budget` 数值口径未收口**：R50-C1/C2 + R52-C3 已把成本账 13 个字段收口为 `sanitizeCost`（写侧三入口 + 投影侧同源），但**预算记录**（`limit` / `used` / `atStep` / `triggeredAt`）仍直读：legacy / 篡改 `state_json` 的 `used: null`（旧版把 NaN 落 JSON → null）→ `budgetReason` 打出「**null/40000 token**」；负值 / ±Infinity 不拦；**未知 `kind`** → `BUDGET_LABEL[kind]` / `BUDGET_STATUS_CODE[kind]` undefined → 「undefined在第 null 步触发」且 `statusCode` 缺字 | 与 R50-C1 同病同构（脏数字进汇报卡 / JSON 变 null / 终态码缺字） | **增强**：新增 `run-budget-caliber.ts::sanitizeBudgetRecord`（有限非负 + kind 白名单；未知 kind → null 不冒充预算触顶）；`buildRunReport` 用它一处生成 `budget` 供 outcome / reason / report 三处共用 |
| **A4** | token 治理面（R45-R52 已收口） | 复核扫描：`wiring.zeroRef = 0`、`wiring.testOnly = 5`（同轮 52）、`deadExports = 3`（全在 protected 文件）→ **无新空转**；预算扩展 / 硬闸 / 成本账 / 槽位账的口径链无新缺口 | — | **本轮不再改已收口组件**（除 A3 这一处新问题） |
| **A5** | `scripts/review/cross-review.mjs`（CI 阻断闸本体） | **0 条常驻判据**：`server/tests/scripts/` 下 9 个判据文件，无一个碰 `cross-review.mjs`（`findstr cross-review server/tests` = 0 命中）—— CI 的 P0/P1 阻断闸、SARIF 输出、基线门禁全无回归网（假绿高危区：规则/门禁改坏了没人知道） | 闸门不可验证 = 默认可疑 | 与 C1 同单：新判据钉合并层 + 接线 + e2e 读数自洽 |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `scripts/review/lib/merge-findings.mjs`（新） | 新模块 0 判据（合并语义 / 严重级优先 / 统计自洽 / 脏输入） | 空转不可验证 | 与 C1 同单：unit（3 例）+ 静态接线（1 例）+ e2e（1 例） |
| **B2** | `run-budget-caliber.ts::sanitizeBudgetRecord` + `buildRunReport` 的 `budget` 投影 | 新函数 + 投影口径 0 判据 | 裸奔 | 与 C2 同单：5 例（legacy null / 负值与 ±Infinity / 未知 kind / 正常值零漂移 / 直测） |
| **B3** | `run-state-report.ts` 的 `budgetReason`（`${budget.used}/${budget.limit}` / `第 ${budget.atStep} 步`） | 直读未兜底（与 A3 同因）：`null` / `-5` / `Infinity` 会原样进字符串 | 同上 | 与 C2 同单 |

### 闸三问

- **A1 / A5 / B1** → 判据=新 `server/tests/scripts/cross-review-merge.test.ts`（5 例：unit 3 + 接线 1 + e2e 1）；闸门=`mergeFindings`（`cross-review.mjs` 唯一调用点）+ 静态接线断言（`mergeFindings(findings)` / `clusters: merged.clusters` / `byRuleFile` 仍在）；账本=`report.summary.clusters / mergedDuplicates / multiRuleClusters` + `report.clusters[]`（JSON）+ md「合并簇」段。
- **A3 / B2 / B3** → 判据=新 `server/tests/run-report-budget-finite.test.ts`（5 例）；闸门=`sanitizeBudgetRecord`（`buildRunReport` 唯一预算入口，`resolveOutcome` / `budgetReason` / `report.budget` 三处同源）；账本=`report_json.budget` + `report.reason` + `report.statusCode`。
- **A2** → 登记 · 闸三问不适用（本轮不动基线；闸门存在但红着 → 需单独立辩论单）。

### 假设（按最小可行解释开工）

- **H1**：合并簇只进展示面（report JSON / md / 控制台），**不进 gate** —— gate 的 `byRuleFile` 比较口径逐字不动（拿簇比基线 = 把同规则多行折叠 = 放宽闸门）。
- **H2**：簇 `severity` = 簇内最高级（P0 < P1 < P2 < P3）；`rules` 去重保序；`count` = 该位置 finding 条数；排序 = 严重级 → count ↓ → file → line。
- **H3**：不实现「滤低置信」——规则是确定性 AST 判定无置信度参数；CodeLens 的低置信对应物 = 严重级分层（`--fail-on P0,P1` 默认只阻断 P0/P1）。丢 findings = 静默洗绿，不做。
- **H4**：`sanitizeBudgetRecord` 未知 kind → `null`（不冒充「预算触顶」终态，回落 finishReason）；数值脏 → 0（与 `finiteTokenCount` 同源）；有限值逐字不变。

### 登记（不立项）

- **A2** `cross-review --gate` 基线脱节（91 回归 / 16 阻断 · 既有红）：需「基线重锚辩论单」（刷新 = 合法化存量债务，属决策）。
- **差距 2** Learnings 跨轮偏好记忆 → 需求池（缺存储 + 读回放点 + 判据）。
- **差距 3** 多仓库上下文引擎 → 不立项（单仓架构前提）。
- **差距 4** 评审 finding → 自动生成候选测试骨架 → 登记（已有候选池 + 红→绿，只缺自动骨架）。
- 沿用：`budgetAdjustment.atStep`（iteration+1）与 `BudgetHit.atStep` 两派口径（轮 52 剩余风险 3）；`budgetUnfinished` switch 对未知 kind 返回 undefined（本轮 `sanitizeBudgetRecord` 把未知 kind 的 report 侧归 null，finish 侧 `cutoff.unfinished` 仍可能丢字段——登记，不动 `run-state.service.ts` 354/357 余 3 行）。
- `client` 无改动（`visibleTriggers` 词表沿用轮 51/52 登记）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R53-C1** | 新功能（治理 · 评审合并层 / judge） | 需求（对标差距 1）+ 空转 A1 / 裸奔 A5·B1 | `scripts/review/lib/merge-findings.mjs`（新）+ `scripts/review/cross-review.mjs`（report / md / 控制台） | 环节=CI `ci.yml`（PR `--changed --gate` / main 全量 `--gate`）+ nightly 全量 → 触发=每次 PR / nightly 跑 `cross-review.mjs` → 调用链=`main()` → `mergeFindings(findings)` → `report.summary.clusters` / `report.clusters` / md「合并簇」段 → 产出=1509 条 → **1285 簇**（同行多规则 **156** 簇 / 合并掉 **224** 条复读）→ 自用痕迹=e2e 判据真跑本仓的 `--json` 读数（5.7s）+ 控制台「合并层：…」行 | 判据=`tests/scripts/cross-review-merge.test.ts`；闸门=`mergeFindings` + 静态接线；账本=`report.summary.clusters / mergedDuplicates / multiRuleClusters` + `report.clusters` | 新判据红→绿 + gate 口径零漂移（`byRuleFile` 仍在）+ 全量绿 | `codelens-run/backups/` 写前 `.bak`（`20261224-095406-…__scripts_review_cross-review.mjs.bak`） | **验收绿** |
| **R53-C2** | 增强（token 治理 · 预算记录数值口径） | 空转 A3 / 裸奔 B2·B3 | `server/src/services/agent/run-budget-caliber.ts`（新 33 行）+ `run-state-report.ts`（`resolveOutcome` / `buildRunReport` / `report.budget`） | N/A（非新功能） | 判据=新 `tests/run-report-budget-finite.test.ts`（5 例）；闸门=`sanitizeBudgetRecord`（投影唯一入口）；账本=`report_json.budget` / `reason` / `statusCode` | 新判据红→绿 + 既有 run-state / run-report 5 判据文件零回归 + 正常值逐字零漂移 | 同（`…__server_src_services_agent_run-state-report.ts.bak`） | **验收绿** |
| **R53-D1** | 增强（文档面） | 交付定义 | 本执行文档 / 主日志轮 53 段 / CAPABILITY-LEDGER | — | — | 账本与实证一致（全部数字实跑） | 同 | **验收绿** |

---

## ③ 执行（逐张红→绿）

### 红基线（判据先行 · 还原写前 `.bak` 后的首跑）

命令：`cd server && node node_modules/vitest/vitest.mjs run tests/run-report-budget-finite.test.ts tests/scripts/cross-review-merge.test.ts` → **exit 1：2 文件 · 5 failed / 5 passed（10）**

| 文件 | 首跑 | 失败点（红） |
|---|---|---|
| `tests/run-report-budget-finite.test.ts` | 3 failed / 2 passed | legacy null → `report.budget.used = null`（非 0）、原因含 null；负值 / ±Infinity 原样进 report（limit Infinity / used -5 / atStep NaN）；未知 kind → 不是 null（`undefined在第 null 步`） |
| `tests/scripts/cross-review-merge.test.ts` | 2 failed / 3 passed | 静态接线（`import { mergeFindings }` 不在 `cross-review.mjs`）；e2e（report 无 `summary.clusters` / `clusters`） |

（纯函数 3 例首跑即绿 —— 新模块已落盘；红点集中在「接线 / 投影口径」两侧。）

### R53-C1（新功能 · 治理 · 评审合并层）

新增 `scripts/review/lib/merge-findings.mjs`（72 行）：

```js
export function mergeFindings(findings) {
  const map = new Map();
  for (const f of list) {
    const key = `${f.file}:${f.line}`;
    let c = map.get(key) ?? { file, line, severity: f.severity, rules: [], count: 0, symbols: [], direction };
    c.count += 1;
    if (!c.rules.includes(f.rule)) c.rules.push(f.rule);
    if (f.symbol && !c.symbols.includes(f.symbol)) c.symbols.push(f.symbol);
    if (SEV_RANK[f.severity] < SEV_RANK[c.severity]) c.severity = f.severity;
  }
  // 排序：严重级 → count ↓ → file → line
  return { clusters, stats: { findings, clusters, merged: findings - clusters, multi } };
}
```

`scripts/review/cross-review.mjs`（539 → **562 行**，+23）：

- `import { mergeFindings } from './lib/merge-findings.mjs';`
- `const merged = mergeFindings(findings);` → `summary: { …, clusters: merged.stats.clusters, mergedDuplicates: merged.stats.merged, multiRuleClusters: merged.stats.multi }, clusters: merged.clusters`（report JSON）
- 控制台：`合并层：1509 条 finding → 1285 簇（同行多规则 156 簇；合并掉 224 条复读）`
- md：新增 `## 合并簇（同一位置多规则 → 一簇）Top 20` 段（位置 / 严重级 / 条数 / 规则 / 符号）
- **gate 口径不动**：`runGate` 仍按 `byRuleFile`（rule+file）与基线比较（静态断言钉住 `byRuleFile` 仍在）

行为边界：纯展示面新增（新功能）；同一批 findings 的另一种读法，不删 findings、不改 severity、不改 gate。为什么不做「滤低置信」：H3。

### R53-C2（增强 · token 治理 · 预算记录数值口径）

新增 `server/src/services/agent/run-budget-caliber.ts`（33 行）：`sanitizeBudgetRecord(record)` —— `kind` 白名单（`iterations | tool_calls | tokens | wall_clock`，未知 → `null`）+ 四数值字段走 `finiteTokenCount(v, 0)`（与 `finiteTokenCount` 同源：有限非负，脏数字 → 0）。

`run-state-report.ts`（174 → **178 行**，+4）：

- `import { sanitizeBudgetRecord } from './run-budget-caliber.js';`
- `resolveOutcome(state, budget)` 改吃**已净化**的 budget（`BUDGET_STATUS_CODE[budget.kind]` 不再可能 undefined）
- `buildRunReport`：`const budget = sanitizeBudgetRecord(state.budget);` → `resolveOutcome(state, budget)` / `budgetReason(state, budget)` / `report.budget = budget` 三处同源

行为边界：正常记录逐字不变（`{iterations,12,12,12}` → 同 reason / 同 statusCode / 同对象）；legacy null → 0（「0/40000」）；负 / ±Infinity → 0；未知 kind → `report.budget = null`（回落 finishReason 判定，`outcome=completed`）。

### 绿验证

- 定向（2 新文件）：**2 passed / 10 passed**（exit 0；e2e 5.7s）。
- 回归（12 文件 93 例）：`run-state` 12、`run-report-cost-finite` 7、`run-state-cost-intake-finite` 6、`run-state-finish-duration-finite` 4、`run-report-cost-threshold-env` 6、`run-terminal-state` 2、`budget-ceiling-attribution` 17、`dispatch-budget-attribution` 17、`hard-gate-nonfinite-fail-closed` 6、`hard-token-budget-fail-closed` 6、`token-budget-adjustment-wiring` 4、`convergence-digest-json-equivalence` 6 → **93 passed**（exit 0）。
- typecheck：0 错（exit 0）。

---

## ③.5 测试备注

- **新文件 1** `server/tests/scripts/cross-review-merge.test.ts`（5 例 · 124 行）：目的 = 钉死合并层（① 同位置两规则 → 1 簇 / severity 取最高 / rules 去重；② 不同行不合并 + P0 优先 + 排序；③ 统计自洽 sum(count)=findings + 空数组/脏输入；④ 静态接线 `mergeFindings(findings)` / `clusters: merged.clusters` / `byRuleFile` 仍在；⑤ e2e 真跑本仓 → `--json` 报告 clusters 与 summary 对账一致，`timeout 120s`、实测 5.7s、产物写 `os.tmpdir()` 用后即删）。运行 `cd server && node node_modules/vitest/vitest.mjs run tests/scripts/cross-review-merge.test.ts`。预期 5 passed。
- **新文件 2** `server/tests/run-report-budget-finite.test.ts`（5 例 · 90 行）：目的 = 钉死 `report.budget` 数值口径（legacy null → 0 不打 null；负 / ±Infinity → 0；未知 kind → null 回落 finishReason；正常值逐字零漂移；`sanitizeBudgetRecord` 直测）。运行 `… run tests/run-report-budget-finite.test.ts`。预期 5 passed。
- **protected 定向零回归**：本轮 0 改动 protected 文件（`tests/` 内新建 2 个 → D4 `added 2` 提案）；4 个新判据 / 既有 R52 判据全部实跑绿。
- **自用验用（R53-C1 内置 e2e）**：`node scripts/review/cross-review.mjs --quiet --json <tmp>` 真跑本仓 → `summary: { total: 1509, clusters: 1285, mergedDuplicates: 224, multiRuleClusters: 156 }`，簇数 / 合并数 / 多规则簇数与 findings 逐项对账一致；控制台行「合并层：1509 条 finding → 1285 簇（同行多规则 156 簇；合并掉 224 条复读）」——即 CodeLens 自己在自己的 CI 审查管线上跑出来的读数（非构造夹具）。

---

## ④ 验收（对账表 + 守护门禁表）

### 对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R53-C1 | 53 | 新功能（治理 · 评审合并层） | 需求（对标差距 1）/ 空转 A1 · 裸奔 A5·B1 | `mergeFindings` 按 (file,line) 聚簇（severity 最高 / rules 去重 / count）；report + md + 控制台三面接；gate 口径不动 | 自用中（验用：e2e 真跑本仓 1509→1285 簇 / 224 复读 / 156 多规则簇） | **验收绿** |
| R53-C2 | 53 | 增强（token 治理 · 预算记录数值口径） | 空转 A3 / 裸奔 B2·B3 | `sanitizeBudgetRecord`（有限非负 + kind 白名单）+ `buildRunReport` 三处同源；未知 kind 不冒充预算触顶 | — | **验收绿** |
| R53-D1 | 53 | 增强（文档面） | 交付定义 | 本文 / 主日志轮 53 段 / CAPABILITY-LEDGER（头部 + §5 + §6） | — | **验收绿** |

### 守护门禁表（实跑命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round53-vitest.json`（cwd=server） | **541 文件 / 1626 suites / 4157 用例全绿**（fail 0；基线 539·1620·4147 → +2 文件 / +6 suites / +10 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | **86=86**（本轮 0 env 改动） | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1276/1276 达标 / 0 越线**（+3 新文件：run-budget-caliber 33 / run-report-budget-finite.test 90 / cross-review-merge.test 124，均 ≤300；`run-state-report.ts` 178 ≤300；存量豁免 91 件） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets **467** / endpoints 105·36 / exports **1173**·dead 3 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 784 / 现扫 **786**；drift 0 / missing 0 / **added 2**（`tests/run-report-budget-finite.test.ts`、`tests/scripts/cross-review-merge.test.ts`，提案待 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 9 路径>` | **0/9 命中**（baseline 784） | **0** |
| 双向审查合并层 | `node scripts/review/cross-review.mjs --quiet --gate` | exit 1（**既有红**：基线脱节 91 回归 / 16 阻断，与轮前一致；**本轮引入 0**：新文件 0 命中、`run-state-report.ts` 唯一变化为既有 `costThresholdHit` 行的 P3 boolean-chain） | **1（既有红）** |

本轮改动文件全集（10 路径）：

- 改：`scripts/review/cross-review.mjs`、`server/src/services/agent/run-state-report.ts`、`CAPABILITY-LEDGER.md`、`RSI-REVIEW-LOG-NEW.md`
- 新：`scripts/review/lib/merge-findings.mjs`、`server/src/services/agent/run-budget-caliber.ts`、`server/tests/scripts/cross-review-merge.test.ts`、`server/tests/run-report-budget-finite.test.ts`、`docs/review/round53-token-governance-review-merge.md`、`docs/review/round53-vitest.json`

### 账本更新（CAPABILITY-LEDGER.md）

- 头部「最近扫描」→ 轮 53（评审合并层 + 预算记录数值口径；轮 52 已收口 token 治理接线 / 硬闸口径）；+1 行口径块（R53-C2 预算记录数值口径）。
- 全量测试读数 539/1620/4147 → **541 / 1626 / 4157**（轮 53 新增 2 判据文件 / 10 例）。
- §5 顶部新增「轮 53 段」（R53-C1 / R53-C2 / 登记）。
- §6 新增两条常设护栏：评审合并层维护（R53-C1）/ 预算记录数值口径维护（R53-C2）。

### 剩余风险

1. **D4 待重锚**：added 2 → 784→786，待 guardian `--apply`（本轮不自行 apply）。
2. **`cross-review --gate` 既有红**（A2 登记）：基线脱节 91 回归 / 16 阻断 —— 需「基线重锚辩论单」（刷新基线 = 合法化存量债务，须辩论，不在本轮擅动）。
3. **合并层不进 gate**（设计边界）：gate 仍按 rule+file 计数；簇只做展示/归类。若后续想让 gate 用簇，必须先改基线口径（禁止顺手）。
4. **`budgetUnfinished` 未知 kind → undefined**（登记）：`run-state.service.ts::finish` 的 `cutoff.unfinished` 对未知 kind 会丢字段（report 侧 `notDone` 有 `?? []` 兜底）；`run-state.service.ts` 354/357 余 3 行，本轮不动。
5. **`report.budget` 未知 kind → null**：legacy 未知 kind 的预算记录不再触发 `budget_exhausted` 终态（回落 finishReason）——这是「不把读不动的记录当闸门证据」的 fail-closed 方向；若历史数据真有未知 kind，需人工看。
6. 差距 2/3/4 登记（Learnings 偏好记忆 / 多仓上下文 / finding→候选测试骨架）—— 下一轮候选。
7. 沿用：`budgetAdjustment.atStep` 两派口径；client `visibleTriggers` 词表；`stableStringify` 环状入参；`sys-exec.test.ts` 进程树杀 flaky。
