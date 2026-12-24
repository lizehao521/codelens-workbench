# 轮 50 · RunState 成本账数值口径（写侧 / 投影侧）+ 成本超阈值触发接线

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。模式：混合（互审诊断 → 2a 修复·精炼·增强）。
> 轮次：50。基线（开工实测）：typecheck 0 / build 0 / 全量 **531 文件·1601 suites·4102 用例全绿** / 棘轮 1264/1264 / selfcheck 12/12 / env 85=85 / arch PASS / reanchor 776=776（drift 0 / added 0）。
> 写范围：server/src、server/tests、docs、CAPABILITY-LEDGER.md（未写 `.self-upgrade` / `.env` / `codelens-run` / `server/candidates` / `client`）。
> 写前备份：`codelens-run/backups/20261224-06*`（逐文件时间戳 `.bak`）。
> 仓库无 .git（git status exit 128），回滚以写前时间戳 `.bak` 为准。

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/agent/run-state.service.ts:36-37,68,75`（`costTokenThreshold`） | **死配置**：构造选项 `costTokenThreshold` 存进私有字段 `this.costTokenThreshold = opts.costTokenThreshold ?? 8000` 后**全仓再无一次读取**（rg：3 处命中全在定义/赋值行）；`runtime.ts:250` 构造时也只传 `everyRun`。而 `agent-finish.ts:88` 注释写「默认只在有实质变化（文件改动/不可逆/审批/错误/**成本超阈值**）时出卡」、`types/run-state.ts:217` 的 `triggers` 注释写「（文件改动 / 不可逆 / 错误降级 / 审批 / **成本阈值**）」——**契约写了、实现缺席** | 空转 / 假绿：高 token 的只读 run（无文件改动 / 无审批 / 无错误）→ `triggers=[]` → `hasMaterialChange=false` → `agent-finish.ts:107` 不发 `run_report` 帧 → 用户看不到这次 run 烧了多少 token；`RUN_REPORT_EVERY=1` 才每轮必报（等于把「成本可见」寄托在噪声开关上） | 接线：`buildRunReport` 增 `costTokenThreshold` 选项 + `costThresholdHit`（threshold 缺省 / 非有限 / ≤0 = 关闭）；`RunStateService.buildReport` 传 `this.costTokenThreshold`；命中 → `triggers.push('成本超阈值')`。**只算 prompt+completion**（`costTokenThreshold` 注释原文：「成本触发阈值（prompt+completion）」；复核 / 槽位用量分账不计入） |
| **A2** | `server/src/services/agent/run-state.service.ts:195-202`（`addReviewCost`） | `state.cost.reviewPromptTokens += promptTokens` / `reviewCompletionTokens += completionTokens` —— **不判有限非负**（与 R46-C2 / R47-C1 / R47-C2 / R48-C1 / R49-C1..C3 已收口的「有限非负」不一致） | 脏数字入账：`NaN` → `JSON.stringify` 写 `null`（数字凭空消失，读侧 `null + x` 又变成另一笔数）；`Infinity` → `null`；负值 → **冲减**复核账。下游 `buildRunReport` 的 `totalTokens` 变 NaN → summary 打出「token NaN（复核 NaN）」 | 写侧口径统一：`sanitizeCost`（新模块 `run-cost-caliber.ts`，复用 R47-C2 `finiteTokenCount`） |
| **A3** | `server/src/services/agent/run-state.service.ts:279-280`（`finish`）+ `:189-191`（`cost()`） | `finish` 直写 `state.cost.promptTokens = usage.promptTokens`；`cost()` 直写 `state.cost = { ...state.cost, ...cost }` —— 两处同样不判有限非负（`cost()` 是 refine / reasoner 槽位用量的唯一入口，`finish` 是执行 usage 的唯一入口） | 同 A2：三个 token 写入口（cost / addReviewCost / finish）都没有口径闸 | 同 C2 单：三入口统一 `sanitizeCost` |
| **A4** | `server/src/services/agent/run-state-report.ts:61,113-131,135-136`（`buildRunReport`） | **投影侧不筛**：`totalTokens` 直加四个 token 字段、`summary` 直拼 `state.cost.reviewPromptTokens + state.cost.reviewCompletionTokens`、`slotCost` 三账与 `durationMs` 全直出 | legacy 脏 `state_json`（旧版本写下的 null / 负值 / NaN）→ 汇报卡数字失真（`token NaN` / `耗时 NaN s` / `null`）；且 `report_json` 反序列化后仍是脏的 | 投影口径 = 有限非负（`sanitizeCost(state.cost)` 后取数，全部报告字段同源） |
| **A5** | `server/src/services/agent/review.service.ts:180-183` | `usage = { promptTokens: result.usage?.promptTokens ?? 0, … }` 未判有限非负 | adapter 入口已被 R47-C2 收口（`finiteTokenCount`）→ 现有路径脏数字进不来 → 不构成漏放 | **不立项 · 登记**（下游 C2 兜住；要动须与 adapter 口径一起评审） |
| **A6** | `server/src/services/judge/insight.ts` / `stats.ts`（**protected**） | R48/R49 已登记的两处读侧口径 | 仍在 D4 保护名单内 | **不立项**（protected，沿用登记） |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | protected `server/tests/run-state.test.ts:112-124` | `finish` 只钉正常数字（2000 / 500 / 11 / 7），**无 NaN / Infinity / 负值**判据 | 不可验证 = 默认可疑（故障分支正好全裸） | 与 C1/C2 同单：新判据 13 例 |
| **B2** | `run-state-report.ts::buildRunReport` | 投影工资（`totalTokens` / `summary` / `slotCost` / `durationMs`）**全仓 0 条脏数字判据**；`costTokenThreshold` 0 判据（接线前后都测不出） | 假绿高危：`triggers` 契约写「成本阈值」但无人钉，谁实现都算「绿」 | 与 C1/C3 同单 |
| **B3** | `run-state.service.ts::cost / addReviewCost / finish` | 三个 token 写入口 0 数值口径判据（`run-state.test.ts` 只测正常值） | 三处写入口口径漂移无人知 | 与 C2 同单 |

### 闸三问

- **A2 / A3 / A4 / B1 / B2 / B3** → 判据=新 `server/tests/run-state-cost-intake-finite.test.ts`（6 例）+ 新 `server/tests/run-report-cost-finite.test.ts`（7 例，含投影 4 例 + 阈值 3 例）；闸门=`sanitizeCost`（新模块 `server/src/services/agent/run-cost-caliber.ts`，写侧三入口 `cost` / `addReviewCost` / `finish` + 投影侧 `buildRunReport` **共用**）+ `finiteTokenCount`（R47-C2 单一事实源）；账本=`state_json`（`agent_runs`）/`report_json`（`agent_runs`）——脏数字不入库、不被投影打出。
- **A1（接线）** → 判据=同两文件中的阈值 6 例（`buildRunReport` 3 例 + `RunStateService` 3 例：构造选项 1000 → 1000 触发 / 999 不触发；默认 8000 → 9000 触发 / 5000 不触发；NaN 阈值 → 关闭）；闸门=`buildRunReport`（`run_report` **唯一出口**：SSE 帧 + `report_json` 同源）+ `RunStateService.buildReport` 唯一传参点；账本=`RunReport.triggers`（跨轮可回查的「为什么出卡」）。

### 登记（不立项）

- A5 `review.service.ts` usage 未判有限非负：adapter 入口已被 R47-C2 收口，现路径不可达；写侧 C2 已兜住（`addReviewCost` 统一 `sanitizeCost`）。
- A6 protected 读侧两处（`judge/insight.ts::aggregateDeepUsage`、`judge/stats.ts::tokensOf`）沿用 R47/R48/R49 登记，要动须 guardian 受控变更。

### 假设（写进记录，按最小可行解释开工）

- **H1**：`costTokenThreshold` 的语义按代码注释「成本触发阈值（prompt+completion）」实现 —— **只算 prompt+completion**，复核 / 槽位用量按 DL-08 分账不计入。
- **H2**：默认值沿用代码里既有的 `?? 8000`（不新增 env：加 env 会动 `.env.example` + README 表 + env 闸三处，属另一张单）。
- **H3**：接线后 `triggers` 标签取 `成本超阈值` —— 与 `client/src/lib/run-report-view.ts` 的 `LEGACY_BUDGET_TRIGGERS` 词表一致（客户端认识这个标签；它只把该标签从「风险项」展示里滤掉，不否认证件本身）。客户端 `visibleTriggers` 当前 0 个 src 调用方（静态可达口径：仅库内），本轮 0 client 改动。
- **H4**：`durationMs` 一起夹 0（非有限 → 0）—— 它不是 token 计数，但 `summary` 的「耗时 NaN s」同样是投影失真；不套 `finiteTokenCount` 语义到时长判定（只看有限非负）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R50-C1** | 修复 | 空转 A4 / 裸奔 B2 | `server/src/services/agent/run-state-report.ts`（投影：`sanitizeCost` 取数 + `costThresholdHit`）+ 新 `server/src/services/agent/run-cost-caliber.ts` | N/A（非新功能） | 判据=新 `tests/run-report-cost-finite.test.ts` 7 例；闸门=`buildRunReport`（run_report 唯一出口）；账本=report_json | 新 7 例红→绿 + protected `run-state.test.ts` 12 / `session-search-snapshot.test.ts` 8 零回归 | `codelens-run/backups/20261224-063123-448534__…run-state-report.ts.bak` | **验收绿** |
| **R50-C2** | 增强 | 空转 A2 / A3 / 裸奔 B3 | `server/src/services/agent/run-state.service.ts`（`cost` / `addReviewCost` / `finish` 三入口统一 `sanitizeCost`）+ `server/src/services/agent/run-cost-caliber.ts`（新模块） | N/A | 判据=新 `tests/run-state-cost-intake-finite.test.ts` 6 例（含 3 例写侧）；闸门=三个 token 写入口；账本=state_json | 新 6 例红→绿 + 行数棘轮（run-state.service 351/357 余 6） | `codelens-run/backups/20261224-063139-685575__…run-state.service.ts.bak` | **验收绿** |
| **R50-C3** | 增强（接线单 · 来源「未接线」） | 空转 A1 / 裸奔 B2 | `run-state-report.ts::BuildRunReportOptions.costTokenThreshold` + `run-state.service.ts::buildReport` 传 `this.costTokenThreshold` + `types/run-state.ts` triggers 注释对齐 | **自用回路**：agent loop 每次收尾 → `agent-finish.finishRun` → `runState.finish` → `buildRunReport`（阈值） → `report.triggers` → `hasMaterialChange` → SSE `run_report` + `report_json`（自用痕迹：`docs/review/round50-vitest.json` + 验用探针输出） | 判据=阈值 6 例（含 `RunStateService` 构造选项 3 例）；闸门=`buildRunReport` 唯一出口；账本=`RunReport.triggers` | 新 6 例红→绿（接线前 `triggers=[]`）；自用验用探针 `SELFUSE-HIT triggers=["成本超阈值"] hasMaterialChange=true` | 同 R50-C1/C2 `.bak` | **验收绿** |
| **R50-C4** | 增强（文档面 · 0 src） | 交付定义 | 本执行文档 / 主日志轮 50 段 / `CAPABILITY-LEDGER.md` / 探针自删 | N/A | 判据=三处落盘 + 探针 0 残留；闸门=账本；账本=本文件 + CAPABILITY-LEDGER | 三处落盘 + `docs/review/_tmp50-*` 自删 | 同源 `.bak` | **验收绿** |

---

## ③ 执行（逐张红→绿）

### 红（改动前，同一命令两次实跑）

`cd server && node node_modules/vitest/vitest.mjs run tests/run-report-cost-finite.test.ts tests/run-state-cost-intake-finite.test.ts`
→ **exit 1**：2 文件 / 13 例 / **9 failed · 4 passed**。

- `run-report-cost-finite.test.ts`（7）：4 failed —— `expected NaN to be +0`（`report.promptTokens`）、`expected { promptTokens: NaN, durationMs: -2, … } to match object { promptTokens: 0, durationMs: 0, … }`（分槽三账）、`expected null to be +0`（JSON 往返，Infinity → null）、`expected [] to include '成本超阈值'`（阈值接线缺席）。3 passed（正常值零漂移 / 未达阈值·缺省·非法阈值不触发 / 只算 prompt+completion）。
- `run-state-cost-intake-finite.test.ts`（6）：5 failed —— `expected null to be +0`（`addReviewCost(NaN, -5)` → JSON null）、`expected NaN to be +0`（`finish` usage NaN）、`expected null to be +0`（`cost()` Infinity → null）、`expected [] to include '成本超阈值'`（构造选项 1000）、`expected [] to include '成本超阈值'`（默认 8000）。1 passed（NaN 阈值视为关闭）。

### R50-C2 / R50-C1 实现（新模块 + 写侧三入口 + 投影侧）

- **新模块 `server/src/services/agent/run-cost-caliber.ts`**（40 行）：`sanitizeCost(record)` —— 13 个数值字段走 `finiteTokenCount(v, 0)`（有限非负），`reasonerDegraded` 只认 `=== true`，缺字段按 0 补齐（形状归一化）。复用 R47-C2 的 `finiteTokenCount`（单一事实源），不重造口径。
- **写侧（`run-state.service.ts`，350 → 353 行，上限 357 余 4）**：
  - `import { sanitizeCost } from './run-cost-caliber.js'; import { finiteTokenCount } from '../../providers/usage-number.js';`（同行两 import，与 `agent-loop.service.ts:30` 同风格 → 只 +1 行）
  - `cost()`：`state.cost = sanitizeCost({ ...state.cost, ...cost });`
  - `addReviewCost()`：`state.cost = sanitizeCost({ ...state.cost, reviewPromptTokens: finiteTokenCount(state.cost.reviewPromptTokens, 0) + finiteTokenCount(promptTokens, 0), reviewCompletionTokens: finiteTokenCount(state.cost.reviewCompletionTokens, 0) + finiteTokenCount(completionTokens, 0) });`（**两维各自夹差**：`cur + NaN` 不会把既有累计冲成 0）
  - `finish()`：`state.cost = sanitizeCost({ ...state.cost, promptTokens: usage.promptTokens, completionTokens: usage.completionTokens });`（2 行压 1 行）
- **投影侧（`run-state-report.ts`，159 → 174 行）**：`const cost = sanitizeCost(state.cost);` 后 `totalTokens` / `slotCost` 三账 / `durationMs` / `summary` 复核数 / 返回 `promptTokens`·`completionTokens` 全部取 `cost.*`（**同源**：报表里不再有任何 `state.cost.*` 直读）。
- **为什么 `sanitizeCost` 放在写侧与投影侧共用**：写侧是「脏数字不得入账」，投影侧是「账本里的脏数字不得打出」（legacy `state_json` / 外部写 / 未来新写入口）。两处同一函数 = 不可能口径漂移。

### R50-C3 实现（`costTokenThreshold` 接线 · 行为变化）

```ts
// run-state-report.ts
export interface BuildRunReportOptions {
  everyRun: boolean;
  detail?: string | null;
  /** R50-C3：成本触发阈值（**只算 prompt+completion**）。用量 ≥ 阈值即算「有实质变化」→ 出卡。 */
  costTokenThreshold?: number;
}
function costThresholdHit(billedTokens: number, threshold: number | undefined): boolean {
  return typeof threshold === 'number' && Number.isFinite(threshold) && threshold > 0 && billedTokens >= threshold;
}
// buildRunReport 内（错误/降级之后、异常终止之前）：
if (costThresholdHit(cost.promptTokens + cost.completionTokens, opts.costTokenThreshold)) triggers.push('成本超阈值');
```

```ts
// run-state.service.ts::buildReport（唯一传参点）
return buildRunReport(state, { everyRun: this.everyRun, detail, costTokenThreshold: this.costTokenThreshold });
```

- **为什么 fail-closed 关闭**：阈值缺省 / `NaN` / `±Infinity` / `0` / 负数 → 不触发（回到只看 `triggers` 的既有行为）；`costTokenThreshold: NaN` 的判据钉死「配置写错不得变成恒出卡」。
- **行为变化边界**：`runtime.ts:250` 构造 `new RunStateService(db, { everyRun: config.runReportEvery })` → `costTokenThreshold` 取默认 **8000** → 一次 run 的 `promptTokens + completionTokens ≥ 8000` 时 `triggers` 增一项 `成本超阈值` 且 `hasMaterialChange=true`（`agent-finish.ts:107` 据此发 `run_report` 帧）。既有 protected 判据（`run-state.test.ts` 2518 tokens / `token-budget-adaptive.test.ts` 1320·5030 / `model-orchestration-e2e.test.ts` 假上游无 usage）全部在阈值之下 → 零回归；全量回归兜底（见 ④）。
- **顺手对齐的注释漂移**（同一张单，0 行为变化）：`types/run-state.ts:217` 的 `triggers` 说明由「（文件改动 / 不可逆 / 错误降级 / 审批 / 成本阈值）」改为实际八项；`run-state.service.ts:36` 的选项注释补「已接线（非有限 / ≤0 = 关闭）」。

### 绿（改动后，同一命令）

`cd server && node node_modules/vitest/vitest.mjs run tests/run-report-cost-finite.test.ts tests/run-state-cost-intake-finite.test.ts`
→ **exit 0**：2 文件 / **13 passed**。
`cd server && node node_modules/typescript/bin/tsc --noEmit` → **exit 0**（0 错；红阶段该命令对 `costTokenThreshold` 多属性报错也一并转绿）。

### 相关判据零回归（首轮定向实跑）

`cd server && node node_modules/vitest/vitest.mjs run tests/run-state.test.ts tests/session-search-snapshot.test.ts tests/model-orchestration-e2e.test.ts tests/token-budget-adaptive.test.ts tests/runs-audit.test.ts tests/runs-list-limit-boundary.test.ts tests/run-resume.test.ts tests/data-plane-access.test.ts`
→ **exit 0**：8 文件 / **48 passed**（含 protected `run-state.test.ts` 12 例「纯问答不出卡」「2518（复核 18）」「triggers equal ['文件改动','不可逆操作','审批','错误/降级']」等）。

### 自用验用（R50-C3 接线 · 探针 `docs/review/_tmp50-selfuse.ts`，收口自删）

`cd server && node node_modules/tsx/dist/cli.mjs ../docs/review/_tmp50-selfuse.ts`
→ **exit 0**，输出（与 `runtime.ts:250` 同款构造：不传 `costTokenThreshold` → 默认 8000）：

```
SELFUSE-HIT triggers= ["成本超阈值"] hasMaterialChange= true
SELFUSE-MISS triggers= [] hasMaterialChange= false
SELFUSE-DIRTY prompt= 0 completion= 7 summary= "耗时 0.0s；token 7（复核 0）"
```

- HIT = `finish(9000, 0)` → 出卡（接线前是 `[]`，`hasMaterialChange=false`）；
- MISS = `finish(5000, 0)` → 仍不出卡（「默认只在有实质变化时出卡」未被破坏）；
- DIRTY = `finish(NaN, 7)` → `promptTokens 0` / `completionTokens 7` / summary 无 NaN（`耗时 0.0s` 不是 `NaN s`）。

---

## ④ 验收（守护门禁表 · 均已实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 通过 | **0** |
| 全量回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round50-vitest.json` | **533 文件 / 1607 suites / 4115 用例全绿**（基线 531·1601·4102 +2 文件·+6 suites·+13 例；本轮新红 0；既有红 0） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85 OK | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1267/1267 达标 · 0 越线**（上限表未动；run-state.service 353/357 余 4；新模块 40 行 / 两判据文件 ≤300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 465→466；exports 1171→**1172**（+`sanitizeCost`）；dead **3** 全 protected 不变；零引用 0 / 类方法 77→0 / clientDead 25 不变） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **776** / 现扫 **778**；drift 0 / missing 0 / **added 2**（`run-report-cost-finite` / `run-state-cost-intake-finite`）→ 提案待 guardian | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <6 路径>` | **0/6 命中**（baseline 776） | **0** |
| 探针自删 | `docs/review/_tmp50-*.mjs` / `_tmp50-selfuse.ts` 全删 | 0 残留 | **0** |

### 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R50-C1 | 50 | 修复 | 空转 A4 / 裸奔 B2 | `buildRunReport` 投影口径 = 有限非负（`sanitizeCost` 同源）+ 新判据（4 例投影） | — | **验收绿** |
| R50-C2 | 50 | 增强 | 空转 A2 / A3 / 裸奔 B3 | 写侧三入口（`cost` / `addReviewCost` / `finish`）统一 `sanitizeCost` + 新判据（3 例写侧） | — | **验收绿** |
| R50-C3 | 50 | 增强（接线单） | 空转 A1 / 未接线 | `costTokenThreshold` 死配置接线（`buildRunReport` + `buildReport` 传参）+ `triggers` 增「成本超阈值」+ 新判据 6 例 + 自用验用 | 自用中（验用） | **验收绿** |
| R50-C4 | 50 | 增强（文档面） | 交付定义 | 执行文档 + 主日志 + 账本 + 探针自删 | — | **验收绿** |

**自用确认**：R50-C3 为接线单（`costTokenThreshold` 死配置 → 生产生效），自用痕迹 = 验用探针输出（`SELFUSE-HIT triggers=["成本超阈值"] hasMaterialChange=true`）+ 常驻判据随全量回归（`docs/review/round50-vitest.json`）。其余单为修复 / 增强 → N/A。

### 收口总结

轮 50 把 R45–R49 立起的「**有限非负**」token 数值口径从「读侧入口 / 决策侧 / 占用率投影」推进到**汇报卡成本账**（`state.cost`），并把同一区域里唯一的**死配置**接上线：

1. **R50-C2（增强）** 写侧 —— `RunStateService` 的三个 token 写入口（`cost()` / `addReviewCost()` / `finish()`）统一 `sanitizeCost`（新模块 `run-cost-caliber.ts`，复用了 R47-C2 的 `finiteTokenCount`）。旧实现 `+=` / `=` 直写 → `NaN` / `Infinity` 经 `JSON.stringify` 变成 `null`（数字凭空消失），负值还能**冲减**复核账。
2. **R50-C1（修复）** 投影侧 —— `buildRunReport` 把 `state.cost` 换成 `sanitizeCost(state.cost)` 后同源取数（`totalTokens` / `slotCost` 三账 / `durationMs` / `summary` 复核数 / 报告字段），`token NaN` / `耗时 NaN s` / JSON `null` 三类失真一次收口；legacy 脏 `state_json` 也被兜住。
3. **R50-C3（增强 · 接线单）** —— `costTokenThreshold`（构造选项 + 默认 8000）此前**存进字段后从未读取**，而 `agent-finish.ts:88` 注释与 `RunReport.triggers` 注释都写着「成本超阈值 / 成本阈值」→ 契约漂移。本轮接进 `buildRunReport`（`costThresholdHit`：阈值缺省 / 非有限 / ≤0 = 关闭），命中 → `triggers.push('成本超阈值')` → `hasMaterialChange=true` → `agent-finish` 发 `run_report`。只算 `prompt+completion`（复核 / 槽位按 DL-08 分账不计入）。

**读数**：typecheck 0 / build 0 / 全量 **533·1607·4115 全绿**（新红 0 · 既有红 0）/ env 85=85 / arch PASS / 棘轮 **1267/1267·0 越线** / selfcheck 12/12 / reanchor **776→778**（added 2，提案待 guardian）/ check-protected **0/6**。

### 剩余风险

1. protected 读侧未动（只登记）：`judge/insight.ts::aggregateDeepUsage`（负值 totals≠ΣbyModel / Infinity→null / 字符串拼串）、`judge/stats.ts::tokensOf`（只 finite 不 nonneg）→ 在 D4 名单，要动须 guardian 受控变更。
2. **H2 未做**：默认阈值 8000 仍是代码内常量（无 env）——要按部署调阈值须另立新功能单（加 env 会动 `.env.example` + README env 表 + env 闸 85→86）。
3. **H3 客户端展示面未动（0 client 改动）**：`client/src/lib/run-report-view.ts::visibleTriggers` 仍把 `成本超阈值` 归在 `LEGACY_BUDGET_TRIGGERS`（仅从「风险项」展示里滤掉），且该函数当前 **0 个 src 调用方（仅库内）**；client 侧接线 / 词表清理须 client 写范围。
4. `review.service.ts` usage 未判有限非负（A5 登记）：adapter 入口已被 R47-C2 收口，写侧 C2 已兜住。
5. 候选池腐化（`server/candidates`：11 fail + 9 空壳 + 5 文件断言漂移，非写范围）→ 沿用 R48/R49 登记。
6. `agent_reviews` 仍只写不读（R48-C2 删 `listByRun` 后）→ 要读侧须立新功能单。
7. adapter 仍顶格 710/710；`agent-loop.service.ts` 等零余量文件未动。
8. 新导出 1 个（`sanitizeCost`：exports 1172 / dead 3 全 protected 不变）。
9. D4 待重锚：added 2 → 776→778，待 guardian `--apply`。
