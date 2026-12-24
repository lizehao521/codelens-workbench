# 轮 52 · token 治理接线与硬闸口径（互审诊断 → 2a 修复·增强）

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。轮次：52。模式：互审诊断 → 2a（增强·修复）。
> 开工基线（实跑）：typecheck 0 / build 0 / 全量 **535 文件·1611 suites·4127 用例全绿** / 行数棘轮 1269/1269 / selfcheck 12/12 / env 86=86 / arch PASS（2.78.0）/ D4 780=780（drift 0 / added 0）。
> 写范围：server/src、server/tests、docs、CAPABILITY-LEDGER.md、RSI-REVIEW-LOG-NEW.md（主日志）；**未写** `.self-upgrade/` / `.env*` / `codelens-run/`（仅写前备份）/ `server/candidates` / `client`。
> 仓库无 .git（`git status` exit 128），回滚以 `codelens-run/backups/` 写前时间戳 `.bak` 为准。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/agent/run-state.service.ts:222`（`budgetAdjustment`）+ `server/src/services/agent/agent-loop.service.ts:629`（`extendTokenBudget` 返回值被丢弃） | **自适应预算扩展历史 0 接线**：`RunBudgetAdjustmentRecord` 类型、`state.budgetAdjustments`、`report.budgetAdjustments`（类型注释「A：运行中自适应扩展过的 token 预算」）、写方法 `RunStateService.budgetAdjustment()` 全都存在，但**全仓 `server/src` 去注释扫描 0 个调用方**（`budgetAdjustment(` 命中 = 定义行 1）；`extendTokenBudget(budget, usedNow)` 的布尔返回值在唯一生产调用点（agent-loop 每轮循环头）被直接丢弃 → `state.budgetAdjustments` 永远是 `DEFAULT_STATE` 的 `[]`，报告里那个「自适应扩展历史」永远为空数组 | 已写未接线（空转）：R31 把「软预算扩展」接成了真行为，却漏了「扩展历史」这条唯一的观测账；复盘「这 run 为什么 token 预算变过 / 从多少到多少」在报告里查不到，字段名不副实 | **接线单（增强）**：`extendTokenBudget` 返回 true 时写 `runState.budgetAdjustment(runId, { kind:'tokens', from, to, atStep, at })`（`from`/`to` 取扩展前后 `budget.tokenBudget`；`atStep = budget.iteration + 1` 与同块 `budgetDowngrade` 同口径）；默认 UNLIMITED / step 0 不扩展 → 仍 `[]`（零回归） |
| **A2** | `server/src/services/agent/loop-budget.ts:148-171`（`checkTermination` 迭代硬闸 / 墙钟硬闸） | **另两道硬闸同族 fail-open**：R51-C1 只把 token 硬闸的 `usedTokens` 非有限收口为 fail-closed；同一函数里迭代硬闸判定是 `state.iteration >= maxIterations`、墙钟硬闸是 `elapsed = now - state.startedAt; elapsed >= hardWallClockMs` —— 入参任一侧非有限（NaN / ±Infinity）时比较恒 false → `continue`，启用了硬闸也**静默放行**（与 R51-A2 人工复核认定的「闸门缺参静默放行」同因同构） | 稳健性：闸门配了却因入参不可读而失效；且 NaN 若落到 `BudgetHit.used/atStep` 会被 `JSON.stringify` 写成 null（与 R50-C1 同病） | **增强**：`maxIterations>0` 且 `state.iteration` 非有限 → stop `max_iterations`；`hardWallClockMs>0` 且 `elapsed` 非有限 → stop `budget_exhausted`；`budget.used` 占位 = limit、detail 写明「轮次/时钟不可读」；未启用硬闸（0/缺省）时非有限入参一律 `continue`（不误杀） |
| **A3** | `server/src/services/agent/run-state.service.ts:296-297`（`finish`） | **durationMs 直写绕过 `sanitizeCost`**：R50-C2 立下「`state.cost` 的 13 个数值字段必须经 `sanitizeCost`，不得再有 `state.cost.*` 直写」；`finish` 里先 `state.cost = sanitizeCost({...})`，紧接着 `state.cost.durationMs = endedAt - state.startedAt` 又直写一次（全仓 `state.cost.* =` 仅剩这一处）；legacy/篡改 `state_json` 的 `startedAt` 缺失 → `endedAt - undefined = NaN` → `JSON.stringify` 变 **null** 落 state_json（未来时间 → 负值同样落盘）；`buildRunReport` 再 sanitize 只救报告，救不了 state_json | 违反 R50-C2 已收口口径：脏数字仍进 state_json（`durationMs: null`），读侧 `RunStateData.cost.durationMs` 类型 `number` 却拿到 null | **修复**：把 `durationMs` 并进同一次 `sanitizeCost` 调用（删除直写）；NaN/±Infinity/负值 → 0；报告与 state_json 同源 |
| **A4** | `server/src/services/agent/convergence-detector.ts:69-75`（`stableStringify`） | **参数指纹不按 JSON 语义处理 `undefined`**：`stableStringify` 把值为 `undefined` 的对象属性写成字面量 `"b":undefined`、数组里的 `undefined` 也各写各的 → `digestToolArgs({a:1,b:undefined}) !== digestToolArgs({a:1})`（`RSI-REVIEW-LOG-NEW-AUTO.md` 2026-12-23 自动审查已列，未收口）；与同仓 `utils/digest.ts::canonicalArgsJson`（`JSON.stringify` 天然丢 undefined 值属性 / 数组变 null）**口径不一致** | 等价参数（同一调用的两种书写）被当「有进展」→ 收敛计数反复清零 → 本可收敛的空转 run 只能靠硬闸兜底；A-53「参数指纹只反映真实差异」半条失效 | **修复**：`stableStringify` 按 JSON 语义——对象跳过 `undefined` 值属性、数组 `undefined`/洞 → `null`（`Array.from` 处理洞）；其余（键序、真实取值、null）不变 |
| **A5** | `client/src/lib/run-report-view.ts` + `server/src/services/judge/{insight,stats}.ts` | 沿用 R51 登记：client `visibleTriggers` 词表（client 不在本轮写范围）；protected 两处（D4 保护名单） | 已登记 | **登记**（不立项） |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `run-state.service.ts::budgetAdjustment` + `run-state-report.ts:166` | 写入路径与报告字段 **0 条判据**（`server/tests` 中 `budgetAdjustment` 0 命中；`budgetAdjustments` 仅 2 处夹具空数组）；接线与否没有任何测试抓得到 | 空转不可验证 | 与 C1 同单：新判据（unit 落库 + 静态接线 + e2e 小预算 run 的 `report.budgetAdjustments`） |
| **B2** | `loop-budget.ts::checkTermination`（迭代 / 墙钟两闸） | 非有限入参分支 **0 条判据**：`loop-budget.test.ts` 与 protected `tests/loop-guardrails.test.ts` 只钉有限值（39999/40000、30999/31000、11/12、abort 优先）；`iteration: NaN` / `startedAt: NaN` / `now: NaN` 全无测试 → fail-open 分支无回归网 | 不可验证 = 默认可疑 | 与 C2 同单：新判据（红→绿 + 负例「未启用不误杀」+ 有限值回归） |
| **B3** | `run-state.service.ts:296-297`（finish durationMs） | 直写 **0 条判据**：R50 两个判据文件只钉 `cost()` / `addReviewCost()` / `finish()` 的 token 维，未钉 `durationMs` 与 state_json 一致性；也无「不得再直写」的静态护栏 | 直写回潮不可见 | 与 C3 同单：新判据（legacy 缺 startedAt → state_json 0 非 null；未来时间 → 0；正常值与报告一致；静态断言无 `state.cost.<字段> =`） |
| **B4** | `convergence-detector.ts::digestToolArgs` | **全仓 0 判据**（`server/tests` 对 `digestToolArgs` 0 命中；只在 `server/candidates/a53-*.candidate.ts` 候选文件里，候选池不进全量回归）→ 指纹「等价必须相等」这条 A-53 规则只做了「差异要体现」的候选断言 | 半条裸奔：等价性（JSON 语义）无任何回归网 | 与 C4 同单：新判据（undefined 键 / 嵌套 / 数组 / 键序 / 取值差异 / 端到端 converge） |

### 闸三问

- **A1 / B1** → 判据=新 `server/tests/token-budget-adjustment-wiring.test.ts`；闸门=`extendTokenBudget` 返回值消费点（agent-loop 循环头）+ `RunStateService.budgetAdjustment` 写队列；账本=`state_json.budgetAdjustments` → `report_json.budgetAdjustments`（`run-state-report.ts:166` 投影）。
- **A2 / B2** → 判据=新 `server/tests/hard-gate-nonfinite-fail-closed.test.ts`；闸门=`checkTermination`（loop 唯一轮间闸，`agent-loop.service.ts:630` 唯一生产调用）+ `term.budget`（`RunState.budget`）；账本=`RunState.budget`（`report_json` 的 budgetReason）。
- **A3 / B3** → 判据=新 `server/tests/run-state-finish-duration-finite.test.ts`；闸门=`sanitizeCost`（R50-C2 单一入口）+ 静态护栏（无 `state.cost.<字段> =` 直写）；账本=`state_json.cost.durationMs` + `report.durationMs/summary`。
- **A4 / B4** → 判据=新 `server/tests/convergence-digest-json-equivalence.test.ts`；闸门=`digestToolArgs` → `RunToolRecord.argsDigest` → `buildRoundSignature.resultDigest` → `ConvergenceDetector.record`（收敛判定）；账本=`RunState.tools[].argsDigest`（state_json）。

### 假设（按最小可行解释开工）

- **H1**：`budgetAdjustment` 只在 `extendTokenBudget` 返回 true 时写；默认 UNLIMITED / step 0 不扩展 → `budgetAdjustments` 仍 `[]`（零回归）。
- **H2**：`atStep` 取 `budget.iteration + 1`（同块 `budgetDowngrade` 同口径：即将执行的那一轮）；`from` = 扩展前 `tokenBudget`，`to` = 扩展后。
- **H3**：非有限入参 fail-closed 时 `budget.used` 占位 = `limit`（同 R51-C1），`atStep` 在 `state.iteration` 非有限时取 0（不把 NaN 写进 BudgetHit）；未启用硬闸（0/缺省）不误杀。
- **H4**：`finish` 的 durationMs 并入 `sanitizeCost`：NaN/±Infinity/负值 → 0；legacy 缺 `startedAt` → 0。
- **H5**：`stableStringify` 只改 `undefined` 语义（对象跳过、数组/洞 → null）；null 是真实取值必须保留（`{a:1}` ≠ `{a:1,b:null}`）。

### 登记（不立项）

- **A5** client `visibleTriggers` 词表（R51-A3 沿用；client 不在本轮写范围）；protected `judge/insight.ts` / `judge/stats.ts`（D4 保护名单）；`review.service.ts` usage 未判有限非负（R50-A5 沿用，adapter + 写侧已兜住）。
- `retrieveWithBudget` 仅库内（轮 43 B4 维持）；`delegateBudget` 休眠（轮 43 A1 维持）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R52-C1** | 增强（接线单） | 未接线 A1 / 裸奔 B1 | `server/src/services/agent/agent-loop.service.ts:629`（消费返回值）+ `run-state.service.ts:222`（既有写方法） | 环节=每轮循环头软预算扩展 → 触发=`extendTokenBudget` 返回 true → 调用链=agent-loop → `runState.budgetAdjustment` → `budgetAdjustments` 进 state_json/report_json → 产出=`report.budgetAdjustments` 记录 `{kind,from,to,atStep,at}` → 自用痕迹=探针 e2e（小预算 run：1280→2560）+ 全量回归 | 判据=新 `tests/token-budget-adjustment-wiring.test.ts`；闸门=`extendTokenBudget` 返回值消费点 + write 队列；账本=`state_json/report_json.budgetAdjustments` | 新判据红→绿 + 默认预算零回归 + 全量绿 | `codelens-run/backups/` 写前 `.bak` | **验收绿** |
| **R52-C2** | 增强 | 空转 A2 / 裸奔 B2 | `server/src/services/agent/loop-budget.ts:148-171`（迭代/墙钟硬闸） | N/A（非新功能） | 判据=新 `tests/hard-gate-nonfinite-fail-closed.test.ts`；闸门=`checkTermination`；账本=`term.budget` | 新判据红→绿 + 既有 loop-budget / loop-guardrails 零回归 | 同 | **验收绿** |
| **R52-C3** | 修复 | 空转 A3 / 裸奔 B3 | `server/src/services/agent/run-state.service.ts:296-297`（finish） | N/A（非新功能） | 判据=新 `tests/run-state-finish-duration-finite.test.ts`；闸门=`sanitizeCost`；账本=`state_json.cost` + `report.durationMs` | 新判据红→绿 + R50 两判据零回归 | 同 | **验收绿** |
| **R52-C4** | 修复 | 空转 A4 / 裸奔 B4 | `server/src/services/agent/convergence-detector.ts:69-75`（stableStringify） | N/A（非新功能） | 判据=新 `tests/convergence-digest-json-equivalence.test.ts`；闸门=`digestToolArgs` → 收敛判定；账本=`RunState.tools[].argsDigest` | 新判据红→绿 + 既有 convergence-detector 两判据文件零回归 | 同 | **验收绿** |
| **R52-D1** | 增强（文档面） | 交付定义 | 本执行文档 / 主日志轮 52 段 / CAPABILITY-LEDGER（§4/§5/§6）/ 临时脚本自删 | — | — | 账本与实证一致 | 同 | **验收绿** |

---

## ③ 执行（逐张红→绿）

### 红基线（先写判据，4 个新文件，修复前首跑）

命令：`cd server && node node_modules/vitest/vitest.mjs run tests/convergence-digest-json-equivalence.test.ts tests/hard-gate-nonfinite-fail-closed.test.ts tests/run-state-finish-duration-finite.test.ts tests/token-budget-adjustment-wiring.test.ts` → **exit 1**：**4 文件 · 12 failed / 8 passed（20）**

| 文件 | 首跑 | 失败点（红） |
|---|---|---|
| `tests/convergence-digest-json-equivalence.test.ts` | 4 failed / 2 passed | `{a:1,b:undefined}` 与 `{a:1}` digest 不同（`420b9e40…` ≠ `015abd7f…`）；嵌套 / 数组 / 端到端 streak（converged true 变 false，streak 0） |
| `tests/hard-gate-nonfinite-fail-closed.test.ts` | 3 failed / 3 passed | startedAt 非有限 / now NaN / iteration 非有限 → 均 `continue`（旧实现静默放行） |
| `tests/run-state-finish-duration-finite.test.ts` | 3 failed / 1 passed | legacy 缺 startedAt → `durationMs` 落 null（非 0）；未来 startedAt → 负值；静态断言命中 `state.cost.durationMs =` |
| `tests/token-budget-adjustment-wiring.test.ts` | 2 failed / 2 passed | 静态接线（`if (extendTokenBudget(…))` 不存在）；e2e 小预算 run 的 `budgetAdjustments` 恒 `[]` |

### R52-C1（增强 · 接线单 · `agent-loop.service.ts:629`）

改前：

```ts
const usedNow = usage.promptTokens + usage.completionTokens;
extendTokenBudget(budget, usedNow); // E-02：用量触及软预算且未到软上限 → 按 step 上调一档（仅观测/降档/判据分母）
const term = checkTermination(budget, usedNow);
```

改后：

```ts
const usedNow = usage.promptTokens + usage.completionTokens;
const budgetBefore = budget.tokenBudget;
// R52-C1：软预算扩展生效即记账（旧实现丢弃 extendTokenBudget 返回值、budgetAdjustment 0 调用方 → 报告恒 []）。
if (extendTokenBudget(budget, usedNow)) {
  void this.deps.runState?.budgetAdjustment(runId, { kind: 'tokens', from: budgetBefore, to: budget.tokenBudget, atStep: budget.iteration + 1, at: Date.now() });
}
const term = checkTermination(budget, usedNow);
```

- 行为边界：扩展发生（`extendTokenBudget` true）才写；默认 UNLIMITED / step 0 → 不扩展 → 仍 `[]`；`atStep = budget.iteration + 1`（与同块 `budgetDowngrade` 同口径：即将执行的那一轮）；`from`/`to` 为扩展前后 `tokenBudget`。
- 行数：`agent-loop.service.ts` 1507 → **1511**（上限 1543，余 32）。
- 新判据 `server/tests/token-budget-adjustment-wiring.test.ts`（4 例 · 166 行）：unit 落库 + report 投影形状；静态接线（`if (extendTokenBudget(budget, usedNow))` + `budgetAdjustment(runId,`）；e2e 小预算 run（因子 0.01/0.02 → 1280/2560）→ `report.budgetAdjustments[0] = {kind:'tokens', from:1280, to:2560, atStep:2}` 且 report 与 state 同值；默认预算零回归 `[]`。

### R52-C2（增强 · `loop-budget.ts` 迭代 / 墙钟硬闸非有限 → fail-closed）

改前（`checkTermination`，第 148-171 行）：

```ts
const maxIterations = state.maxIterations;
if (Number.isFinite(maxIterations) && (maxIterations as number) > 0 && state.iteration >= (maxIterations as number)) { … }
const hardWallClockMs = state.hardWallClockMs;
if (Number.isFinite(hardWallClockMs) && (hardWallClockMs as number) > 0) {
  const elapsed = now - state.startedAt;
  if (elapsed >= (hardWallClockMs as number)) { … }
}
```

改后：顶部统一 `const step = Number.isFinite(state.iteration) ? state.iteration : 0;`；两闸拆「启用」+「入参可读」：

```ts
const maxIterations = state.maxIterations;
if (Number.isFinite(maxIterations) && (maxIterations as number) > 0) {
  const iterationLimit = maxIterations as number;
  if (!Number.isFinite(state.iteration)) {
    return { kind: 'stop', finishReason: 'max_iterations',
      detail: `达到绝对迭代硬上限 ${iterationLimit}（轮次不可读，按已耗尽收口）`,
      budget: { kind: 'iterations', limit: iterationLimit, used: iterationLimit, atStep: step } };
  }
  if (state.iteration >= iterationLimit) { …（原语义，atStep: state.iteration） }
}
const hardWallClockMs = state.hardWallClockMs;
if (Number.isFinite(hardWallClockMs) && (hardWallClockMs as number) > 0) {
  const wallClockLimit = hardWallClockMs as number;
  const elapsed = now - state.startedAt;
  if (!Number.isFinite(elapsed)) {
    return { kind: 'stop', finishReason: 'budget_exhausted',
      detail: `达到绝对墙钟硬上限 ${Math.round(wallClockLimit / 1000)}s（时钟不可读，按已耗尽收口）`,
      budget: { kind: 'wall_clock', limit: wallClockLimit, used: wallClockLimit, atStep: step } };
  }
  if (elapsed >= wallClockLimit) { …（原语义，atStep: step） }
}
```

- 另把 token 硬闸两处 `atStep: state.iteration` 统一为 `atStep: step`（`state.iteration` 非有限时不再把 NaN 写进 `BudgetHit`；有限时逐字等价）。
- 行为边界：启用硬闸 + 入参非有限（NaN / ±Infinity）→ stop（`budget.used` 占位 = limit）；**未启用硬闸（0 / 缺省）时非有限入参一律 `continue`**；有限值语义逐字不变（30999 continue / 31000 stop；11 continue / 12 stop；39999/40000 同）。
- 行数：`loop-budget.ts` 204 → **230**（≤300）。
- 新判据 `server/tests/hard-gate-nonfinite-fail-closed.test.ts`（6 例 · 74 行）。

### R52-C3（修复 · `run-state.service.ts` finish 的 durationMs 并入 sanitizeCost）

改前（第 296-297 行）：

```ts
state.cost = sanitizeCost({ ...state.cost, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens }); // R50-C2：终局 usage 同口径
state.cost.durationMs = endedAt - state.startedAt;
```

改后：

```ts
// R50-C2 口径 + R52-C3：durationMs 也并入 sanitizeCost（旧直写把 NaN / 负值落 state_json；legacy 缺 startedAt → 0）。
state.cost = sanitizeCost({ ...state.cost, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens, durationMs: endedAt - state.startedAt });
```

- 行为边界：legacy 缺 `startedAt` → 0（旧：NaN → JSON null）；未来 startedAt → 0（旧：负值）；正常路径不变；`state.cost.* =` 直写全仓归零。
- 行数：`run-state.service.ts` 354 → **354**（上限 357，余 3；两行换两行）。
- 新判据 `server/tests/run-state-finish-duration-finite.test.ts`（4 例 · 76 行）。

### R52-C4（修复 · `convergence-detector.ts` stableStringify 的 JSON 语义）

改前：

```ts
function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
```

改后：

```ts
function stableStringify(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${Array.from(value, (v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort().filter((k) => obj[k] !== undefined);
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}
```

- 行为边界：对象 undefined 值属性不参与；数组 undefined / 稀疏洞 → `null`；`null` 是真实取值仍保留；键序无关、取值敏感不变。
- 行数：`convergence-detector.ts` → **126**（≤300）。
- 新判据 `server/tests/convergence-digest-json-equivalence.test.ts`（6 例 · 61 行）。

### 绿验证（修复后）

- 定向（4 新文件）：**4 passed / 20 passed**（exit 0）。
- 保护面回归（9 文件 74 例）：`token-budget-adaptive` 7、`loop-budget.test.ts` 14、`loop-guardrails` 13、`convergence-detector` 6、`self-upgrade/convergence-blind-to-failure-loops` 9、`run-report-cost-finite` 7、`run-state-cost-intake-finite` 6、`run-report-cost-threshold-env` 6、`hard-token-budget-fail-closed` 6 → **74 passed**（exit 0）。
- typecheck：0 错（exit 0）。

---

## ③.5 测试备注

- **新文件 1** `server/tests/token-budget-adjustment-wiring.test.ts`（4 例）：目的 = 钉死 `budgetAdjustments` 接线（unit 落库 + report 投影 / 静态接线 / e2e 小预算 run 1280→2560 / 默认预算零回归 `[]`）。运行 `cd server && node node_modules/vitest/vitest.mjs run tests/token-budget-adjustment-wiring.test.ts`。预期 4 passed。
- **新文件 2** `server/tests/hard-gate-nonfinite-fail-closed.test.ts`（6 例）：目的 = 钉死迭代 / 墙钟硬闸「入参非有限 → fail-closed」+ 负例「未启用不误杀」+ 有限值回归 + R51 token 口径不回退。运行 `… run tests/hard-gate-nonfinite-fail-closed.test.ts`。预期 6 passed。
- **新文件 3** `server/tests/run-state-finish-duration-finite.test.ts`（4 例）：目的 = 钉死 finish 的 durationMs 有限非负（legacy 缺 startedAt → 0 非 null；未来时间 → 0；正常同源；静态无直写）。运行 `… run tests/run-state-finish-duration-finite.test.ts`。预期 4 passed。
- **新文件 4** `server/tests/convergence-digest-json-equivalence.test.ts`（6 例）：目的 = 钉死 `digestToolArgs` 的 JSON 等价语义（undefined 键 / 嵌套 / 数组与稀疏洞 / 键序 + 取值差异 + null 不抹平 / 极端入参 / 端到端 streak 2 converged）。运行 `… run tests/convergence-digest-json-equivalence.test.ts`。预期 6 passed。
- **protected 定向零回归**（本轮 0 改动 protected 文件；新判据一律新建文件）：`tests/token-budget-adaptive.test.ts` 7、`tests/loop-guardrails.test.ts` 13、`tests/hard-token-budget-fail-closed.test.ts` 6、`tests/run-report-cost-finite.test.ts` 7、`tests/run-state-cost-intake-finite.test.ts` 6、`tests/run-report-cost-threshold-env.test.ts` 6、`tests/convergence-detector.test.ts` 6、`tests/self-upgrade/convergence-blind-to-failure-loops.test.ts` 9、`src/services/agent/loop-budget.test.ts` 14 —— 合计 74 passed。
- **账本联动**：账本 4 处改动后复跑 `tests/persona-codelens.test.ts`（3）与 `tests/scripts/scan-capabilities.test.ts`（17）= 20 passed（防账本改坏既有读数判据）。
- **e2e 自用验用**（`token-budget-adjustment-wiring.test.ts` 内置，跑完即留痕）：`config.agentTokenBudgetFactor=0.01 / MaxFactor=0.02` → 真 HTTP `/api/v1/agent/stream` → `agent_runs.state_json` 的 `budgetAdjustments[0] = {kind:"tokens", from:1280, to:2560, atStep:2}`，`report_json.budgetAdjustments` 与 state 逐字同值（= CodeLens 自己跑出来的扩展历史，非构造夹具）。

---

## ④ 验收（对账表 + 守护门禁表）

### 对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R52-C1 | 52 | 增强（接线单） | 未接线 A1 / 裸奔 B1 | agent-loop 消费 `extendTokenBudget` 返回值 → 写 `runState.budgetAdjustment`（from/to/atStep/at）；默认预算零回归 `[]` | 自用中（验用：e2e 小预算 run 的 `report.budgetAdjustments` 1280→2560） | **验收绿** |
| R52-C2 | 52 | 增强 | 空转 A2 / 裸奔 B2 | `checkTermination` 迭代 / 墙钟硬闸入参非有限 → fail-closed（used 占位 = limit；未启用不误杀；`atStep` 统一 `step`） | — | **验收绿** |
| R52-C3 | 52 | 修复 | 空转 A3 / 裸奔 B3 | `finish` 的 `durationMs` 并入 `sanitizeCost`（删直写；state_json 不再 null/负） | — | **验收绿** |
| R52-C4 | 52 | 修复 | 空转 A4 / 裸奔 B4 | `stableStringify` 按 JSON 语义（对象跳过 undefined 值属性、数组/洞 → null）；`digestToolArgs` 首次有常驻判据 | — | **验收绿** |
| R52-D1 | 52 | 增强（文档面） | 交付定义 | 本执行文档 / 主日志轮 52 段 / CAPABILITY-LEDGER（§4/§5/§6）/ 临时脚本自删 | — | **验收绿** |

### 守护门禁表（实跑命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round52-vitest.json`（cwd=server） | **539 文件 / 1620 suites / 4147 用例全绿**（fail 0；基线 535·1611·4127 → +4 文件 / +20 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | **86=86**（本轮 0 env 改动） | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1273/1273 达标 / 0 越线**（+4 新判据文件；agent-loop 1511/1543 余 32、run-state.service 354/357 余 3、loop-budget 230/300、convergence-detector 126/300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 466 / endpoints 105·36 / exports 1172·dead 3 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 780 / 现扫 **784**；drift 0 / missing 0 / **added 4**（四个新判据文件，提案待 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 13 路径>` | **0/13 命中**（baseline 780） | **0** |

本轮改动文件全集（13 路径）：

- 改：`server/src/services/agent/agent-loop.service.ts`、`server/src/services/agent/loop-budget.ts`、`server/src/services/agent/run-state.service.ts`、`server/src/services/agent/convergence-detector.ts`、`CAPABILITY-LEDGER.md`、`RSI-REVIEW-LOG-NEW.md`
- 新：`server/tests/token-budget-adjustment-wiring.test.ts`、`server/tests/hard-gate-nonfinite-fail-closed.test.ts`、`server/tests/run-state-finish-duration-finite.test.ts`、`server/tests/convergence-digest-json-equivalence.test.ts`、`docs/review/round52-token-wiring-guard-caliber.md`、`docs/review/round52-baseline-vitest.json`、`docs/review/round52-vitest.json`
- 临时脚本（用后自删）：`docs/review/__tmp52-inspect.mjs`、`docs/review/__tmp52-search.mjs`、`docs/review/__tmp52-runstate-methods.mjs`、`docs/review/__tmp52-apply-ledger.mjs`

### 账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 52；全量测试 535/1611/4127 → **539 / 1620 / 4147**（+4 判据文件 / 20 例）。
- 头部口径块 +1 行：预算扩展历史接线 / 硬闸入参口径 / 成本时长口径 / 收敛指纹 JSON 语义（R52-C1..C4）。
- §4 四行：check-protected（轮 52 **0/13** · baseline 780）、vitest 汇总（**539 文件 / 4147 用例**）、基线重锚（轮 52 780→784 added 4 提案）、行数棘轮（**1273/1273**）。
- §5 轮 52 段（R52-C1..C4 全文 + 四张单红→绿 + 收口读数）。
- §6 四条常设护栏：自适应预算扩展历史接线维护 / 硬闸入参可读性维护 / 成本时长口径维护 / 收敛参数指纹维护。

### 剩余风险

1. **D4 待重锚**：added 4 → 780→784，待 guardian `--apply`（本轮不自行 apply）。
2. **A5 沿用登记**：client `visibleTriggers` 词表（`LEGACY_BUDGET_TRIGGERS` 含 `成本超阈值`；client 不在写范围）待 client 轮修复单；protected `judge/insight.ts` / `judge/stats.ts`；`review.service.ts` usage 未判有限非负（R50-A5，adapter + 写侧已兜住）。
3. **`atStep` 语义**：R52-C1 的 `budgetAdjustment.atStep = budget.iteration + 1`（即将执行轮），与 `budgetDowngrade` 同口径、与 `BudgetHit.atStep`（已完成轮数）**不同口径**（既有两派，本轮不擅自统一；若后续要统一须单独立单）。
4. **墙钟负 elapsed（时钟回拨）**：有限负值仍 `continue`（不误杀 NTP 回拨），门岗仍会在时钟追上后生效；不把「回拨」判成「不可读」。
5. **`finish` 余量 3 行**：run-state.service.ts **354/357**（下一次要加代码须先腾行）。
6. **`stableStringify` 不处理环状入参**（deep recursion）；参数来自 JSON.parse，生产不可达（`utils/digest.ts` 已有环状/深度收口；若未来有程序化 args 注入须另立单）。
7. **全量 1 个 flaky 观察**：`tests/sys-exec.test.ts` 进程树杀（环境敏感）本轮未红；guardian 复跑若偶发即为既知 flaky，非本轮回归。
8. 新导出 0 个（exports 1172 / dead 3 不变）；0 client 改动；未写 `.self-upgrade/`。
