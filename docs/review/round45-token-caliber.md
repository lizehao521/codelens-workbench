# 轮 45 · token 口径统一 + 常设护栏（v4 第 25 轮 · 10 轮推进第 3 轮 · 用户已授权）

> 轮次：45（2026-12-24）· 主题方向 **tooken / 治理 / 功能** · 模式：互审诊断 + 执行（逐张红→绿）。
> 落盘：本文件、`docs/review/round45-vitest.json`（收口全量 522 文件 / 4055 用例）、`CAPABILITY-LEDGER.md`（文首 + §1 + §4 + §5 轮 45 段 + §6 一条）、`RSI-REVIEW-LOG-NEW.md`（轮 45 节）。临时探针 5 文件（`codelens-evolution-workbench/_r45_probe*.mjs`）收口自删；未写 `.self-upgrade/`；未改 client；`check-protected` **0/3**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 44 版）✓ ② 基线 typecheck exit 0；开工巡检 `scan-capabilities.mjs --selfcheck` **12/12**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3；classMethodWiring 18/12/77→0；clientDeadExports 140/320→25）；`reanchor-baseline.mjs --check` **765 / 765**（drift 0 / missing 0 / added 0，轮 44 的 added 4 已由 guardian 重锚）；全量基线读数沿用轮 44 收口 **520 文件 / 1574 suites / 4049 用例全绿**（`round44-vitest.json`；既有红 0）③ 轮次 45 ④ 模式：互审诊断 → 执行 ⑤ C1 → C2 → C3 ⑥ 收尾。

---

## ① 诊断（双循环互审 · 主题方向 tooken / 治理 / 功能）

### 方向一（以代码逻辑审代码质量 · 抓质量空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/governance/budget-authority.ts:223` | `budgetToSpend` 的 token 维用 `Math.min(4096, Math.ceil(payload.length / 4))` 粗估（ASCII 口径），与全库 CJK 口径 `estimateTextTokens`（CJK 1 token/字）不一致 —— 实测 100 汉字内容：旧口径 **29** vs 真口径 **104**（3.6×） | 治理预算的 token 维对**中文**工具调用几乎失效（1M 默认预算下预扣扣不动）；熔断样本（`noteTurnTokens` 走真 token）与预算账本（走 len/4）两套口径，账实不符 | 改 `Math.min(4096, Math.max(1, estimateTextTokens(payload)))`（上限保留） |
| **A2** | 全 `server/src` | 「token 粗估不得再用 len/4」**无任何常设判据** —— DEBATE-C5（轮 44）修完 `skillResourceDescriptors`、本轮再修 `budgetToSpend`，同因缺口已犯两次；下次新增估算点仍可回潮 | 口径漂移复发（假绿：护栏不挂位） | 缺闸即补闸：静态护栏判据 `token-caliber-guard.test.ts`（`server/src` 非测试源码命中 `x.length / 4` 即红） |

### 方向二（以代码质量审代码逻辑 · 抓逻辑裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `budget-authority.ts::budgetToSpend` | 同一函数的 `tokens` 同时被三处消费（`gateFor` 的 request / `reserveForTool` 预扣 / `refundForTool` 退款），口径一错三处全错 —— 逻辑本身可验证性薄（无任何判据钉住「中文下界」与「ASCII 不漂移」） | 口径错时无红灯 | 新判据 `budget-to-spend-cjk.test.ts` 3 例（中文下界 / ASCII 零漂移 + protected 锚点 `{}`=1 / 4096 上限） |
| **B2** | `server/src/services/governance/resource-memory.ts:122` | `retrieveWithBudget` 用 `mem.length`（字符数）对 `budget.maxTokens`（token 预算）比较 | 口径不同源 | **维持登记**：protected `governance-orchestration.test.ts:155` 钉死 char-boundary 语义（改则红）且该面**仅库内**（0 生产调用，轮 43 B4 已入册）→ 不改，写进 §6 口径 |

### 闸三问（逐张前置）

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| **R45-C1** 预算预扣 token 口径 CJK（修复 · 计量口径） | `server/tests/budget-to-spend-cjk.test.ts` 3 例（中文下界 / ASCII 零漂移 / 4096 上限） | 全量回归（变红停轮 + 回滚）+ 15 个治理 protected 文件零回归 + check-file-size + check-protected | §1 治理层行 + §4 + §6 一条 |
| **R45-C2** token 粗估口径常设护栏（增强 · 静态护栏） | `server/tests/token-caliber-guard.test.ts` 3 例（`server/src` 0 命中 / budgetToSpend 走 estimateTextTokens / 合成夹具自证防假绿） | 全量回归 + check-file-size + check-protected | §4 + §6 一条 |
| **R45-C3** 账本 / 文档登记（增强 · 文档面 · 零 src） | 账本读回（§5 轮 45 段 + §6 一条 + 文首实跑读数）· **0 src 改动** | check-protected + 账本自洽 | 本文件 + `RSI-REVIEW-LOG-NEW.md` 轮 45 节 |

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R45-C1** | 修复 | 空转 A1 / 裸奔 B1 | `server/src/services/governance/budget-authority.ts`（+1 import / tokens 行 / JSDoc） | 新判据 3 例红→绿；15 治理 protected 文件 118 例零回归；全量 4055 例绿 | 写前 `.bak`（`codelens-run/backups/20261224-032002…` / `-032004…` / `-032006…`） | 验收绿 |
| **R45-C2** | 增强 | 空转 A2 | `server/tests/token-caliber-guard.test.ts`（新文件） | 3 例：改前 2 failed（命中 `budget-authority.ts:223`）→ 改后 3 passed | 新文件，删即可 | 验收绿 |
| **R45-C3** | 增强 | 账本完整性 | `CAPABILITY-LEDGER.md` + `docs/review/round45-token-caliber.md` + `RSI-REVIEW-LOG-NEW.md` | 账本 0 src 改动；check-protected 0 命中 | 写前 `.bak` | 验收绿 |

---

## ③ 执行（逐张红→绿）

### R45-C2 判据先行（静态护栏，先红）

新判据 `server/tests/token-caliber-guard.test.ts`（3 例）：
1. `server/src` 非测试源码不得再出现 `x.length / 4` 式 token 粗估（允许清单为空；注释行 / 行尾注释不算违规）；
2. `budgetToSpend` 走全库 CJK 口径（`budget-authority.ts` 必须 import `../agent/token-estimator.js` 且出现 `estimateTextTokens(payload)`，且无 len/4 命中）；
3. 合成夹具自证：`Math.min(4096, Math.ceil(payload.length / 4))` 必被抓住（防假绿）。

**首跑红**（exit 1）：`2 failed / 1 passed` —— 精确命中 `services\governance\budget-authority.ts:223 → const tokens = Math.min(4096, Math.ceil(payload.length / 4));`；且 `budget-authority.ts` 未引 `token-estimator`。

### R45-C1 判据先行（预算口径，红）

新判据 `server/tests/budget-to-spend-cjk.test.ts`（3 例）：
1. 中文 100 字：`tokens ≥ 100` 且 `=== estimateTextTokens(payload)` 且 `> ceil(len/4) × 2`；
2. ASCII（`sys.exec {command:'git status'}`）保持 `ceil(len/4)`；protected 锚点 `budgetToSpend('fs.read', {}).tokens === 1`；类别维 `web.search → costUnits 1 / elapsedMs 2000` 不变；
3. 超大中文（5000 字）触顶 **4096**（上限保留，普通类别 costUnits 0 / elapsedMs 500）。

**首跑红**（exit 1）：`2 failed / 1 passed` —— `expected 29 to be greater than or equal to 100`（旧口径）；`expected 1254 to be 4096`（上限未触顶）。

### R45-C1 修复（`budget-authority.ts`）

```ts
import type { BudgetGateContext } from './budget-gate.js';
import { estimateTextTokens } from '../agent/token-estimator.js';   // R45-C1

/** 工具名/参数 → 四维消耗估算（保守默认：1 次调用 + token 走 CJK 口径 estimateTextTokens，上限 4096）。 */
export function budgetToSpend(toolName: string, args: Record<string, unknown>): SpendRequest {
  const n = String(toolName || '');
  const payload = JSON.stringify(args ?? {});
  // R45-C1：token 口径统一走全库 CJK 口径 estimateTextTokens（CJK 1 token/字；ASCII ≈ len/4 不变）。
  // 旧口径 Math.ceil(payload.length / 4) 把中文参数低估 ~4×（与 DEBATE-C5 同因）→ 预算 token 维对中文几乎失效。
  // 上限 4096 保留：单次调用不得一口吃光预算（先夹上限再取整，与旧序一致）。
  const tokens = Math.min(4096, Math.max(1, estimateTextTokens(payload)));
  …
```

行数：232 → **236**（上限 300，余 64）。ASCII 结果与旧口径**逐字等价**（`estimateTextTokens` 对纯 ASCII = `ceil(len/4)`）→ 既有断言零漂移。

### 绿（两张同跑）

`vitest run tests/budget-to-spend-cjk.test.ts tests/token-caliber-guard.test.ts` → **2 files / 6 tests passed**（exit 0）。

### protected 零回归（15 文件 / 118 例）

`governance-budget`(16) / `governance-budget-enablement`(5) / `governance-budget-prereserve`(4) / `governance-budget-prereserve-refund`(4) / `governance-budget-throw-refund`(1) / `governance-budget-batch-failfast`(3) / `governance-budget-ledger-eviction`(5) / `governance-budget-velocity-breaker`(9) / `governance-enablement`(10) / `governance-authority-passthrough`(2) / `governance-orchestration`(12) / `governance-contract`(16) / `governance-revocation`(12) / `token-estimator`(13) / `context-budget-tools`(6) → **15 files / 118 tests passed**（exit 0）。

### R45-C3 文档 / 账本

- `CAPABILITY-LEDGER.md`：文首「最近扫描」改轮 45 + token 口径读数；§1 治理层行补 R45-C1 口径；§4 protected 核对器 / vitest 汇总 / 基线重锚 / 行数棘轮四行补轮 45 读数；§5 新增「轮 45 段」；§6 新增「token 预算换算维护（R45-C1 / R45-C2）」一条（含 `retrieveWithBudget` 不改的理由）。
- 本文件 + `RSI-REVIEW-LOG-NEW.md` 轮 45 节。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R45-C1 | 45 | 修复 | 空转 A1 / 裸奔 B1 | `budgetToSpend` tokens → `Math.min(4096, Math.max(1, estimateTextTokens(payload)))`；新判据 `budget-to-spend-cjk.test.ts` 3 例（2 failed → 3 passed） | —（非新功能） | 验收绿 |
| R45-C2 | 45 | 增强 | 空转 A2 | 新判据 `token-caliber-guard.test.ts` 3 例（2 failed → 3 passed）：`server/src` `length / 4` 粗估常设禁令 + budgetToSpend 口径钉死 + 合成夹具自证 | —（非新功能） | 验收绿 |
| R45-C3 | 45 | 增强 | 账本完整性（v4 §8） | 账本 §1/§4/§5/§6 + 本文件 + 主日志轮 45 节（0 src 改动） | —（非新功能） | 验收绿 |

---

## ⑤ 守护门禁表（本轮改文件：1 src + 2 新判据 + 账本 + 文档）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | 0 |
| 全量测试 | `vitest run --reporter=json --outputFile=../docs/review/round45-vitest.json` | **522 文件 / 1578 suites / 4055 用例全绿**（failed 0 / pending 0；开工基线 520 / 4049 → +2 判据文件 / +6 例） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1254/1254 达标 / 0 越线**（豁免 91；含新增 2 判据文件） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3；classMethodWiring 18/12/77→0；clientDeadExports 140/320→25） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **765 / 现扫 767**；drift 0 / missing 0 / added **2**（`tests/budget-to-spend-cjk.test.ts` / `tests/token-caliber-guard.test.ts`，提案待 guardian） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <3 路径>` | **0/3 命中 protected**（baseline 765） | 0 |

> 未写 `.self-upgrade/`（重锚提案交 guardian，不自行 `--apply`）。

---

## ⑥ 收口总结

轮 45（**token 口径统一 + 常设护栏** · v4 第 25 轮 · 10 轮推进第 3 轮 · 主题 tooken / 治理）三张单闭环：

- **R45-C1（修复 · 计量口径）**：`budgetToSpend` 的 token 维从 `Math.ceil(payload.length / 4)` 改走全库 CJK 口径 `estimateTextTokens(payload)`（上限 4096 保留）→ 中文工具调用不再被低估 ~4×（100 字：29 → 104）；ASCII 结果逐字不变（protected 断言 `{}`=1 兼容）；15 个治理 protected 文件 118 例零回归。
- **R45-C2（增强 · 静态护栏）**：新判据 `token-caliber-guard.test.ts` —— `server/src` 非测试源码不得再出现 `x.length / 4` 式 token 粗估（允许清单为空），并钉死 `budgetToSpend` 必须走 `estimateTextTokens`；合成夹具自证防假绿（注释里的旧口径不算违规）。先红（命中 `budget-authority.ts:223`）→ 后绿。
- **R45-C3（增强 · 账本 / 文档 · 0 src）**：`CAPABILITY-LEDGER.md` 文首 + §1 治理层行 + §4 四行 + §5 轮 45 段 + §6 一条；本文件 + 主日志轮 45 节。

**数据**：typecheck 0 / build 0 / 全量 **522 文件 / 1578 suites / 4055 用例全绿**（failed 0 / pending 0）；棘轮 **1254/1254** / 0 越线；`--selfcheck` **12/12**；`reanchor --check` 765 → 767（drift 0 / missing 0 / added **2**，提案待 guardian）；`check-protected` **0/3**；env 文档闸 85=85；arch 漂移 PASS；临时探针 5 文件自删；未写 `.self-upgrade/`；0 client 改动。

**剩余风险**：① `retrieveWithBudget`（`resource-memory.ts:122`）的 `mem.length` 口径未改 —— protected `governance-orchestration.test.ts:155` 钉死 char-boundary 语义且该面仅库内（轮 43 B4 入册），登记维持；② `budgetToSpend` 的 4096 上限意味着单次超大中文参数仍被封顶（设计如此：单次调用不得一口吃光预算，靠 `toolCalls` / `elapsedMs` 维兜底）；③ 预算面整体仍默认关（`GOVERNANCE_BUDGET_ENABLED` 默认 `''`），口径修复只在开关打开时生效（默认关 = 逐字不变，向后兼容红线）。

**轮 45 完成。**
