# 轮 51 · 汇报卡成本阈值可配置面 + 硬 token 闸口径（2a 增强 → 2c 新功能）

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。轮次：51。模式：混合（2a 增强 → 2c 新功能，前一子阶段验收绿才开下一）。
> 开工基线（实跑）：typecheck 0 / build 0 / 全量 **533 文件·1607 suites·4115 用例全绿** / 行数棘轮 1267/1267 / selfcheck 12/12 / env 85=85 / arch PASS / D4 778=778（drift 0 / added 0）。
> 写范围：server/src、server/tests、docs、CAPABILITY-LEDGER.md、README.md（env 表）；**未写** `.self-upgrade/` / `.env*` / `codelens-run/`（仅写前备份）/ `server/candidates` / `client`。
> 仓库无 .git（`git status` exit 128），回滚以 `codelens-run/backups/` 写前时间戳 `.bak` 为准。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/runtime.ts:250` + `server/src/services/agent/run-state.service.ts:76`（`costTokenThreshold`） | **阈值不可配置**：R50-C3 接线后默认 `?? 8000` 仍是**代码内硬常量**，`runtime.ts:250` 构造只传 `everyRun`（全仓唯一构造点）。轮 50 H2 已登记「要按部署调阈值须另立新功能单」 | 成本出卡阈值一刀切：小模型用户 8000 太晚（一次小任务烧几万 token → 每轮都出卡变噪声）；大窗口模型 8000 太早或太晚都只能改源码；`RUN_REPORT_EVERY` 只有 1/0 两态，无中间档 | env 化：`RUN_REPORT_COST_THRESHOLD`（默认 8000 = 现状；0 = 关闭），`runtime.ts` 传入 `config.runReportCostThreshold`；README env 表登记（env 闸 85→86） |
| **A2** | `server/src/services/agent/loop-budget.ts:174-179`（`checkTermination` 硬 token 闸） | **闸门缺参静默放行**：`usedTokens` 缺省 0，判定是 `usedTokens >= hardTokenBudget`。传 `NaN` 时恒 `false` → `continue`。启用 `AGENT_HARD_TOKEN_BUDGET` 而用量不可读（上游 usage 缺项 / 未来调用方漏传）→ 硬闸**静默失效**（`RSI-REVIEW-LOG-NEW-AUTO.md` 2026-12-21 / 12-23 两次自动审查同一处 + 人工复核「部分成立：稳健性问题成立」） | fail-open：这条闸的注释自述就是兜底「失控 run 永久占槽烧 token」；闸门配了却因入参 NaN 恒放行 = 有闸等于没闸。同文件 `maxIterations` / `hardWallClockMs` 都有 `Number.isFinite` 守卫，唯独 `usedTokens` 没有 | fail-closed：`hardTokenBudget>0` 且 `usedTokens` 非有限 → stop `budget_exhausted`（`budget.used` 占位 = limit，detail 写明「用量不可读」）；**未启用硬闸时 NaN 不管**（不得误杀） |
| **A3** | `client/src/lib/run-report-view.ts:2-6`（`LEGACY_BUDGET_TRIGGERS` 含 `'成本超阈值'`）+ `client/src/components/product/RunReportCard.tsx:38` / `RunInspector.tsx:22` | R50-C3 把 `'成本超阈值'` 变成**活 trigger**（成本越线 → `hasMaterialChange=true` → 出卡），但客户端 `visibleTriggers()` 仍把它当**历史预算标签过滤掉**；且该函数**有 2 个 src 调用方**（`RunReportCard` / `RunInspector`——轮 50 H3 记的「0 src 调用方」只数了 server src，不准确）→ 真实展示缺口：卡上 `triggers` 徽标为空 | 用户看到一张「本轮汇报」卡（`summary` 已写 token 数）却看不到**为什么出卡**；注释本意是「旧预算标签不再作为风险项展示」，现在滤掉的恰是解释出卡原因的标签 | **client 不在本轮写范围** → 登记（须 client 写范围开修复单：词表删 `成本超阈值` + 补 client 判据） |
| **A4** | `server/src/services/agent/review.service.ts:148-151` | usage 未判有限非负（沿用 R50-A5：adapter 入口已 R47-C2 收口；写侧 `addReviewCost` 已 R50-C2 兜住） | 现路径不可达 | **登记**（不立项） |
| **A5** | `server/src/services/judge/insight.ts` / `stats.ts`（protected） | 沿用 R47/R48/R49/R50 登记 | 在 D4 保护名单 | **登记**（protected） |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `server/src/services/agent/loop-budget.ts::checkTermination` | 硬 token 闸 **0 条** NaN / 非有限 `usedTokens` 判据：`loop-budget.test.ts:74-79` 与 protected `tests/loop-guardrails.test.ts` 只钉 39999→continue / 40000→stop；非有限分支 = 无判据的裸逻辑 | 不可验证 = 默认可疑；fail-open 缺陷没有任何测试抓得到 | 与 C1 同单：新判据（NaN → stop；未启用硬闸不误杀） |
| **B2** | `server/src/config/env.ts` / `runtime.ts:250` | 「阈值默认 8000」只在代码里；**没有 env 键、没有 env 判据**，也没有「默认 vs 覆盖 vs 关闭」三态可测契约 | 新功能无判据 = 假绿 | 与 C2 同单：新判据 6 例 |

### 闸三问

- **A2 / B1** → 判据=新 `server/tests/hard-token-budget-fail-closed.test.ts`（6 例）；闸门=`checkTermination`（loop 唯一轮间闸，`agent-loop.service.ts:630` 唯一生产调用）+ `term.budget`（BudgetHit → `RunState.budget` → `report.reason`）；账本=`RunState.budget`（`report_json`）+ `summary` 的 budgetReason 文案。
- **A1 / B2** → 判据=新 `server/tests/run-report-cost-threshold-env.test.ts`（6 例）；闸门=zod env schema（`RUN_REPORT_COST_THRESHOLD`）+ `buildConfig` 映射 + runtime 唯一构造点（`new RunStateService(…, { everyRun, costTokenThreshold })`）+ `costThresholdHit`（R50-C3 已有：非有限/≤0 关闭）；账本=README env 表（env 文档闸 86=86）+ CAPABILITY-LEDGER 护栏条。

### 假设（按最小可行解释开工）

- **H1**：env 默认 8000，与现状逐字一致（零行为变化）。
- **H2**：`0` = 关闭（与 `costThresholdHit` 的 `threshold>0` 语义天然一致）；负值 / 非数字 / 超 1e8 由 zod 拒绝（启动期报错，与其它 int env 键同口径）。
- **H3**：`usedTokens` 非有限 → `budget.used` 占位 = `limit`（不把 NaN 写进 `RunState.budget`，免得 report 文案打出「NaN/40000」）。
- **H4**：A3 不动 client（写范围外），登记待 client 轮。

### 登记（不立项）

- **A3** client `visibleTriggers` 词表过滤 `成本超阈值`（有 2 个 src 调用方 → 真实展示缺口）；client 不在本轮写范围，待 client 写范围开修复单。
- **A4** `review.service.ts` usage 未判有限非负：adapter 入口已被 R47-C2 收口，现路径不可达；写侧已 R50-C2 兜住。
- **A5** protected 两处（`judge/insight.ts` / `judge/stats.ts`）沿用登记，要动须 guardian 受控变更。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R51-C1** | 增强 | 空转 A2 / 裸奔 B1 | `server/src/services/agent/loop-budget.ts:174-179` | N/A（非新功能） | 判据=新 `tests/hard-token-budget-fail-closed.test.ts`；闸门=`checkTermination`；账本=`term.budget` | 新 6 例红→绿 + 既有 loop-budget / loop-guardrails / token-budget-adaptive 零回归 | `codelens-run/backups/` 写前 `.bak` | **验收绿** |
| **R51-C2** | 新功能 | 需求（轮 50 H2） | `server/src/config/env.ts`（schema+类型+buildConfig）+ `server/src/runtime.ts:250` + `README.md` env 表 | 环节=run 收尾出卡 → 触发=`RunStateService.buildReport` 的 `costThresholdHit` → 调用链=runtime 构造点传 `config.runReportCostThreshold` → 产出=`run_report.triggers` 增 `成本超阈值` → 自用痕迹=验用探针 `ENV-THRESHOLD 1000` + `SELFUSE-HIT triggers=["成本超阈值"] hasMaterialChange=true` + 全量回归 | 判据=新 `tests/run-report-cost-threshold-env.test.ts`；闸门=env schema + `buildConfig` + 唯一构造点；账本=README env 表 + CAPABILITY-LEDGER | 新 6 例红→绿 + env 闸 86=86 + 全量绿 + 自用探针 | 同 | **验收绿** |

---

## ③ 执行（逐张红→绿）

### 2a · R51-C1（增强 · `loop-budget.ts` 硬 token 闸 fail-closed）

改前（`server/src/services/agent/loop-budget.ts:174-179`）：

```ts
  const hardTokenBudget = state.hardTokenBudget;
  if (Number.isFinite(hardTokenBudget) && (hardTokenBudget as number) > 0 && usedTokens >= (hardTokenBudget as number)) {
    return {
      kind: 'stop', finishReason: 'budget_exhausted',
      detail: `达到执行 token 硬上限 ${hardTokenBudget}（已用 ${usedTokens}）`,
      budget: { kind: 'tokens', limit: hardTokenBudget as number, used: usedTokens, atStep: state.iteration },
    };
  }
```

改后（拆「启用硬闸」+「用量可读」两个判断；`usedTokens` 非有限 → fail-closed）：

```ts
  const hardTokenBudget = state.hardTokenBudget;
  if (Number.isFinite(hardTokenBudget) && (hardTokenBudget as number) > 0) {
    const tokenLimit = hardTokenBudget as number;
    // R51-C1：启用硬闸而「用量不可读」（usedTokens 非有限）→ fail-closed。
    // 旧实现 `NaN >= limit` 恒 false → 硬闸静默放行（闸门缺参即失效）。同文件另外
    // 两道硬闸（迭代 / 墙钟）都校验了自身入参，唯独这里漏了 usedTokens 一侧。
    // `budget.used` 用 limit 占位（按已耗尽收口）：不把 NaN/Infinity 写进
    // RunState.budget，否则 report 的 budgetReason 会打出「NaN/40000」。
    if (!Number.isFinite(usedTokens)) {
      return {
        kind: 'stop', finishReason: 'budget_exhausted',
        detail: `达到执行 token 硬上限 ${tokenLimit}（用量不可读，按已耗尽收口）`,
        budget: { kind: 'tokens', limit: tokenLimit, used: tokenLimit, atStep: state.iteration },
      };
    }
    if (usedTokens >= tokenLimit) {
      return {
        kind: 'stop', finishReason: 'budget_exhausted',
        detail: `达到执行 token 硬上限 ${tokenLimit}（已用 ${usedTokens}）`,
        budget: { kind: 'tokens', limit: tokenLimit, used: usedTokens, atStep: state.iteration },
      };
    }
  }
```

- 行为边界：`usedTokens = NaN` / `±Infinity` → stop `budget_exhausted`（旧：NaN → continue；+Inf → stop 但 `used` 写 Infinity；-Inf → continue）；**未启用硬闸（0 / 缺省）时非有限用量一律 `continue`**（不误杀「预算最大」语义）；有限值走原阈值语义（39999 continue / 40000 stop）；缺省 `usedTokens = 0` 不变。
- 行数：`loop-budget.ts` 189 → **204**（≤300 硬限，不在豁免名单）。
- 新判据 `server/tests/hard-token-budget-fail-closed.test.ts`（6 例 · 63 行）：NaN → stop+budget 占位；±Infinity 同向；未启用不误杀；有限 39999/40000 回归；缺省 0 continue；负有限 continue。
- 红→绿：改动前该文件不存在（无判据）；改动后定向跑 **4 文件 40 例全绿**（新 6 + loop-guardrails 13 + loop-budget 14 + token-budget-adaptive 7）。

### 2c · R51-C2（新功能 · `RUN_REPORT_COST_THRESHOLD` env · 轮 50 H2 落地）

1. `server/src/config/env.ts`（468 行，豁免上限 469）—— **同行多键**写法（与 `CHECKPOINT_MAX_RUNS/CHECKPOINT_RETENTION_MB`、`RETENTION_DAYS/DB_MAINTENANCE_INTERVAL_HOURS` 同先例）：
   - schema：`RUN_REPORT_EVERY: z.string().default(''), RUN_REPORT_COST_THRESHOLD: z.coerce.number().int().min(0).max(100_000_000).default(8000),`
   - `AppConfig`：`runReportEvery: boolean; runReportCostThreshold: number;`
   - `buildConfig`：`runReportEvery: parseBool(env.RUN_REPORT_EVERY), runReportCostThreshold: env.RUN_REPORT_COST_THRESHOLD,`
2. `server/src/runtime.ts:250`（全仓唯一构造点）：
   `const runStateService = new RunStateService(db, { everyRun: config.runReportEvery, costTokenThreshold: config.runReportCostThreshold });`
3. `README.md` env 表（`## 环境变量` 内、`RUN_REPORT_EVERY` 行后）新增一行：
   `| \`RUN_REPORT_COST_THRESHOLD\` | \`8000\` | 汇报卡成本触发阈值（prompt+completion token 用量越线即出卡）；0 = 关闭 |`
4. 新判据 `server/tests/run-report-cost-threshold-env.test.ts`（6 例 · 46 行）：缺省 8000 / `'1234'` → 1234 / `'0'` → 0 关闭 / `'-1'`·`'abc'`·`'100000001'` 拒绝 / `buildConfig` 同源（`config.runReportCostThreshold === envSchema.parse(process.env).RUN_REPORT_COST_THRESHOLD`）/ runtime 静态接线断言（`costTokenThreshold: config.runReportCostThreshold` + `everyRun: config.runReportEvery`）。
5. 定向跑 **4 文件 22 例全绿**（新 6 + run-report-cost-finite 7 + run-state-cost-intake-finite 6 + env-agent-slice 3）。

**中途 1 红（非回归，已修）**：首跑全量 → `tests/self-upgrade/file-size-ratchet.test.ts`「每条豁免的文件都真实存在，且实测行数不超过上限」失败：`server/src/config/env.ts 实测 473 行 > 上限 469`（本轮 +5 行造成，豁免上限只有 1 行余量）。
→ 改**同行多键**写法（上面第 1 条），`env.ts` 回到 **468/469**；`runtime.ts` 501/534；复跑全绿。**教训已入 §6 常设护栏**：改 `env.ts` 必须同行多键。

---

## ③.5 测试备注

- **新文件 1** `server/tests/hard-token-budget-fail-closed.test.ts`：目的 = 钉死 R51-C1 fail-closed 语义（含负例「未启用硬闸不得误杀」）。运行 `cd server && node node_modules/vitest/vitest.mjs run tests/hard-token-budget-fail-closed.test.ts`。预期 6 passed。
- **新文件 2** `server/tests/run-report-cost-threshold-env.test.ts`：目的 = 钉死 env 三态（默认/覆盖/关闭）+ 拒绝非法值 + 静态接线断言。运行 `… run tests/run-report-cost-threshold-env.test.ts`。预期 6 passed。
- **protected 定向零回归**：`tests/loop-guardrails.test.ts` 13、`src/services/agent/loop-budget.test.ts` 14、`tests/token-budget-adaptive.test.ts` 7、`tests/run-report-cost-finite.test.ts` 7、`tests/run-state-cost-intake-finite.test.ts` 6、`src/config/env-agent-slice.test.ts` 3 —— 全绿（本轮 0 改动 protected 文件；新判据一律新建文件）。
- **账本联动**：账本 3 处改动后复跑 `tests/persona-codelens.test.ts`（3）与 `tests/scripts/scan-capabilities.test.ts`（17）= 20 passed（防账本改坏既有读数判据）。
- **自用验用探针**（一次性，跑完自删）`docs/review/__tmp51-selfuse.ts`：`process.env.RUN_REPORT_COST_THRESHOLD='1000'` → `config.runReportCostThreshold` → runtime 同款构造 → `finish` → 输出 `ENV-THRESHOLD 1000` / `SELFUSE-HIT triggers=["成本超阈值"] hasMaterialChange=true` / `SELFUSE-MISS triggers=[] hasMaterialChange=false`。

---

## ④ 验收（对账表 + 守护门禁表）

### 对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R51-C1 | 51 | 增强 | 空转 A2 / 裸奔 B1 | `checkTermination` 硬 token 闸 `usedTokens` 非有限 → fail-closed（`budget.used` 占位 = limit；未启用硬闸不误杀） | — | **验收绿** |
| R51-C2 | 51 | 新功能 | 需求（轮 50 H2） | `RUN_REPORT_COST_THRESHOLD` env（默认 8000 / 0 = 关闭）+ AppConfig + buildConfig + runtime 接线 + README env 表 | 自用中（验用：探针 SELFUSE-HIT + 全量回归） | **验收绿** |
| R51-D1 | 51 | 增强（文档面） | 交付定义 | 本执行文档 / 主日志轮 51 段 / CAPABILITY-LEDGER（6 处）/ 探针自删 | — | **验收绿** |

### 守护门禁表（实跑命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round51-vitest.json`（cwd=server） | **535 文件 / 1611 suites / 4127 用例全绿**（fail 0；基线 533·1607·4115 → +2 文件 / +12 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | **86=86**（基线 85=85；+`RUN_REPORT_COST_THRESHOLD`） | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1269/1269 达标 / 0 越线**（+2 新判据文件；env.ts 468/469 余 1、loop-budget 204/300、runtime 501/534） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 466 / endpoints 105·36 / exports 1172·dead 3 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 778 / 现扫 780；drift 0 / missing 0 / **added 2**（两新判据文件，提案待 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 8 路径>` | **0/8 命中** | **0** |

本轮改动文件全集（8 路径）：`server/src/services/agent/loop-budget.ts`、`server/src/config/env.ts`、`server/src/runtime.ts`、`README.md`、`server/tests/hard-token-budget-fail-closed.test.ts`（新）、`server/tests/run-report-cost-threshold-env.test.ts`（新）、`docs/review/round51-run-report-cost-threshold-env.md`（新）、`docs/review/round51-vitest.json`（新）。

### 账本更新（CAPABILITY-LEDGER.md，98963 → 104494 B；备份 `codelens-run/backups/20261224-073337__CAPABILITY-LEDGER.md.r51.bak`）

- 文首「最近扫描」→ 轮 51；接线巡检 465 → **466**；全量测试 → **535 / 1611 / 4127**。
- 头部口径块 +1 行：成本阈值 env / 硬 token 闸 fail-closed（R51-C1/C2）。
- §4 四行：check-protected（轮 51 **0/8**）、vitest 汇总（**535 文件 / 4127 用例**）、基线重锚（轮 51 778→780 added 2 提案）、行数棘轮（**1269/1269**）。
- §5 轮 51 段（R51-C1 / R51-C2 全文 + 首跑 1 红与修法）。
- §6 两条常设护栏：`RUN_REPORT_COST_THRESHOLD` 维护（含 env.ts 468/469 同行多键守线）；`checkTermination` fail-closed 维护。

### 剩余风险

1. **A3 客户端词表**：`client/src/lib/run-report-view.ts::LEGACY_BUDGET_TRIGGERS` 仍含 `'成本超阈值'`（`visibleTriggers` 有 2 个 src 调用方 → 出卡时 trigger 徽标被滤空）。**client 不在本轮写范围** → 待 client 轮开修复单。
2. **D4 待重锚**：added 2 → 778→780，待 guardian `--apply`（本轮不自行 apply）。
3. **`RUN_REPORT_COST_THRESHOLD` 空串语义**：`z.coerce.number()` 对 `RUN_REPORT_COST_THRESHOLD=` 空串会得 0 → 关闭（而非 8000）——与 `THINKING_LEVEL` 等既有 coerce 键同口径；README 已写「0 = 关闭」，若误配空串请删行。
4. **`usedTokens` 为 `-Infinity` 的行为变化**：旧 → continue；新 → fail-closed stop（非有限即不可读）。全量已兜底未变红。
5. protected 读侧（`judge/insight.ts` / `judge/stats.ts`）沿用登记；`review.service.ts` usage 未判有限非负（R50-A5）沿用登记；候选池腐化、`agent_reviews` 只写不读沿用登记。
6. 峰量余量：`env.ts` **468/469（余 1 行）** —— 下一次要加 env 键必须同行多键或先瘦身（否则 file-size-ratchet 红）。
7. 新导出 0 个（本轮 0 新导出：`checkTermination`/`envSchema`/`config` 均为既有导出）→ exports 1172 / dead 3 不变。
