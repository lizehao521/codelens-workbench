# 轮 49 · token 数值口径 决策侧 / 投影侧收口（occupancyRatio · 降档判定 · 槽位累计）

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。模式：混合（互审诊断 → 2a 修复·精炼·增强）。
> 轮次：49。基线（开工实测）：typecheck 0 / build 0 / 全量 **528 文件·1595 suites·4084 用例全绿** / 棘轮 1262/1262 / selfcheck 12/12 / env 85=85 / arch PASS / reanchor 773=773（drift 0 / added 0）。
> 写范围：server/src、server/tests、docs（未写 `.self-upgrade` / `.env` / `codelens-run` / `server/candidates` / `client`）。
> 写前备份：`codelens-run/backups/20261224-05*`（逐文件时间戳 `.bak`）。

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/agent/token-estimator.ts:68-70`（`occupancyRatio`） | 注释契约写「clamped to [0, 2]」，实现只挡 `contextWindow <= 0`：**NaN 窗口**（`NaN <= 0` 为 false）→ `estimated / NaN` → **返回 NaN**；**负的 estimatedTokens** → 返回**负数**（越出 [0,2]）。（R48-A6 只登记未立项 → 本轮立项） | **静默 fail-open**：`ContextView.occupancy` 为 NaN 后，写闸投影 `occupancy >= 0.9`（`write-guard`）与 75% 压缩触发 `occupancy > 0.75`（`context-manager:143`）对 NaN 恒 **false** → 该拦的写入不拦、该压的不压；硬限文案 `Math.round(occupancy * 100)` 打出「NaN%」；`writeOccupancyForTurn` 把 turn usage 的 NaN 传播成 `Math.max(0.2, NaN)` = NaN | 有限非负口径收口：非有限窗口 → 0；NaN / 负估算 → 0；`+Infinity` 估算保持顶格 2（errs high） |
| **A2** | `server/src/services/agent/budget-downgrade.ts:32-34`（`decideThinkingDowngrade`） | 守卫只写 `tokenBudget <= 0`：**NaN 预算**（`NaN <= 0` false）→ `used / NaN = NaN` → `NaN < ratio` 也是 **false** → 落进降档分支 = **算不出比例反而降档**；调用点（`agent-loop.service.ts:681-688`）同行还记下 `ratio = 0` 的降档记录，文案「预算使用 0% ≥ 90%」自相矛盾 | 假绿 / fail-open：片6 预算降档**唯一决策点**在 NaN 预算下无故下调思考档位，且一条不可信数字进 `runReport.downgrades[]` | `!(used / budget >= ratio)`：比例算不出来（NaN）一律不触发；非有限预算 = 无预算 |
| **A3** | `server/src/services/agent/slot-usage.ts:31-32`（`mergeSlotUsage`） | 只判 `Number.isFinite`，**不判非负** —— 与 R46-C2（usage_json 读侧）/ R47-C1（校准地板）/ R47-C2（adapter 入口）/ R48-C1（试用探测）已收口的「有限非负」不一致；负的 `part` 会**冲减**累计 | 槽位用量是 `RunReport.slotCost`（refine / reasoner / execute 三账分列；DL-08「槽位不占执行预算」）的唯一来源 → 负数入账 = 明细失真（`calls` 仍 +1，账却变小） | 复用 R47-C2 模块 `finiteTokenCount(v, 0)`（单一事实源） |
| **A4** | `server/src/services/governance/budget-authority.ts:56-62`（`issueBudget`） | 不校验 `isValidBudget`（`delegateBudget` 已校验） | 脏预算签发后，下游 `preflight` 首行 `isValidBudget` 判 false → `terminate + block`（**已 fail-closed**）→ 不会漏放 | **不立项 · 登记**（下游已兜住） |
| **A5** | `server/src/services/governance/budget-authority.ts:104-109`（`noteTurnTokens`） | 采样值不做有限性判断 | `velocityBreaker`（`budget-guard.ts:141`）对 NaN/Infinity/负样本 **fail-closed 跳闸** → 不会伪装低消耗绕过熔断 | **不立项 · 登记**（已 fail-closed） |
| **A6** | `server/src/services/judge/insight.ts` / `stats.ts`（**protected**） | R48 已登记的两处读侧口径（totals≠ΣbyModel / tokensOf 只 finite 不 nonneg） | 仍在 D4 保护名单内 | **不立项**（protected，沿用登记） |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | protected `server/tests/token-estimator.test.ts:93-98` | `occupancyRatio` 只钉 4 个正常点（0.5 / 2 / 0 / 0），**无 NaN / 负值 / 非有限窗口**判据 | 不可验证 = 默认可疑（故障分支正好全裸） | 与 A1 同单：新判据 7 例（含写闸投影下游证明） |
| **B2** | protected `server/tests/budget-downgrade.test.ts:33-67` | `decideThinkingDowngrade` 只钉 `tokenBudget` 0 / -100 与正常 ratio，**无 NaN / Infinity** 判据（NaN 那一支正是 fail-open 分支） | 判据覆盖不到故障分支 | 与 A2 同单：新判据 6 例 |
| **B3** | `slot-usage.ts::mergeSlotUsage` | 全仓 **0 判据**（`server/tests` + `server/src` 均 0 引用，只有 4 处生产调用：refine / reasoner 槽位各 2） | 纯函数裸奔（不可验证 = 默认可疑） | 与 A3 同单：新判据 5 例 |

### 闸三问

- **A1 / B1** → 判据=新 `server/tests/occupancy-ratio-finite.test.ts`（7 例：NaN 估算 → 0 / NaN 窗口 → 0 / 负估算 → 0 / 非有限窗口 → 0 / +Inf 估算顶格 2 / **写闸投影下游**（turn usage NaN 不得把 occupancy 顶成 NaN）/ 既有契约 4 点零漂移）；闸门=`occupancyRatio` 是 `ContextView.occupancy`（`context-manager:218`）· 压缩触发（`:143`）· 硬限文案（`:204`）· 写闸投影（`write-occupancy.ts:18`）四处**同源唯一出口**；账本=**不适用** · 理由：纯函数不落库、不记账。
- **A2 / B2** → 判据=新 `server/tests/thinking-downgrade-finite.test.ts`（6 例：NaN 预算 / NaN 用量 / NaN 比例 → null；Infinity 预算 → null；+Infinity 用量仍触发；既有 899/900/逐档零漂移）；闸门=`decideThinkingDowngrade`（片6 预算降档唯一决策点，`agent-loop.service.ts:673`，由 `AGENT_BUDGET_DOWNGRADE_ENABLED` 默认关）；账本=**不适用** · 理由：降档证据走内存 runState（`downgrades[]`），不落库；数值口径由本守卫保护。
- **A3 / B3** → 判据=新 `server/tests/slot-usage-finite.test.ts`（5 例：负 token 不得冲减 / 非有限按 0 且合法分量保留 / 负 duration 夹 0 / 正常累加 / 纯函数不改入参）；闸门=`mergeSlotUsage`（槽位用量累计**唯一入口**，4 处生产调用 `refine-slot:90,102` / `reasoner-slot:94,102`）；账本=**不适用** · 理由：槽位用量只活在内存 `RunReport.slotCost`，不落库。

### 登记（不立项）

- A4 `issueBudget` 不校验预算形状：下游 `preflight` 已 fail-closed（非法预算 = terminate + block），不构成漏放。
- A5 `noteTurnTokens` 不校验采样值：`velocityBreaker` 对非法样本 fail-closed 跳闸，不构成绕过。
- A6 protected 读侧两处（`judge/insight.ts::aggregateDeepUsage`、`judge/stats.ts::tokensOf`）沿用 R47/R48 登记，要动须 guardian 受控变更。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R49-C1** | 修复 | 空转 A1 / 裸奔 B1 | `server/src/services/agent/token-estimator.ts:68-80`（+ 新 `server/tests/occupancy-ratio-finite.test.ts`） | N/A（非新功能） | 判据=新 7 例；闸门=occupancy 四处同源出口；账本=不适用（纯函数） | 新 7 例红→绿 + protected `token-estimator` 13 例 / `prompt-usage-calibration-finite` 5 例 / `write-occupancy` 3 例零回归 | `codelens-run/backups/20261224-054928-034396__…token-estimator.ts.bak` | **验收绿** |
| **R49-C2** | 修复 | 空转 A2 / 裸奔 B2 | `server/src/services/agent/budget-downgrade.ts:30-36`（+ 新 `server/tests/thinking-downgrade-finite.test.ts`） | N/A | 判据=新 6 例；闸门=`decideThinkingDowngrade`（片6 唯一决策点）；账本=不适用（内存 runState） | 新 6 例红→绿 + protected `budget-downgrade` 8 例零回归 | `codelens-run/backups/20261224-054948-544208__…budget-downgrade.ts.bak` | **验收绿** |
| **R49-C3** | 增强 | 空转 A3 / 裸奔 B3 | `server/src/services/agent/slot-usage.ts:25-43`（+ 新 `server/tests/slot-usage-finite.test.ts`） | N/A | 判据=新 5 例；闸门=`mergeSlotUsage`（4 处生产调用唯一入口）；账本=不适用（内存 RunReport 明细） | 新 5 例红→绿 + typecheck/build 0 | `codelens-run/backups/20261224-055005-488747__…slot-usage.ts.bak` | **验收绿** |
| **R49-C4** | 增强（文档面 · 0 src） | 交付定义 | 本执行文档 / 主日志轮 49 段 / `CAPABILITY-LEDGER.md` / 探针自删 | N/A | 判据=三处落盘 + 探针 0 残留；闸门=账本；账本=本文件 + CAPABILITY-LEDGER | 三处落盘 + `docs/review/_tmp49-*` 自删 | 同源 `.bak` | **验收绿** |

---

## ③ 执行（逐张红→绿）

### R49-C1（修复 · `occupancyRatio` 有限化）

- **红**：`cd server && node node_modules/vitest/vitest.mjs run tests/occupancy-ratio-finite.test.ts` → **exit 1**，7 tests / **4 failed**：`expected NaN to be +0`（estimatedTokens=NaN）、`expected NaN to be +0`（contextWindow=NaN）、`expected -0.005 to be +0`（负估算）、`expected NaN to be 0.2`（**写闸投影下游**：turn usage NaN → occupancy NaN）。3 passed（非有限窗口 0 / +Inf 顶格 2 / 正常 4 点）。
- **改**：`token-estimator.ts` 的 `occupancyRatio` 重写为：

```ts
export function occupancyRatio(estimatedTokens: number, contextWindow: number): number {
  if (!Number.isFinite(estimatedTokens)) return estimatedTokens > 0 ? 2 : 0; // +Inf → 顶格；NaN / -Inf → 0
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return 0; // 不可算（NaN / ±Inf / 0 / 负）→ 0
  return Math.min(2, Math.max(0, estimatedTokens / contextWindow));
}
```

  docblock 补 R49-C1 口径说明（6 行）。**为什么这么写**：`+Infinity` 估算保持顶格 2 = errs high（宁可多压一次，不可漏压）；NaN / −Inf / 负值 = 「不可算」→ 0（与「缺失/非法按 0」的既有写闸语义一致，但**不再**是 NaN 传染）。
- **绿**：同命令 → **exit 0，7/7 passed**；protected `tests/token-estimator.test.ts` **13/13** + `tests/prompt-usage-calibration-finite.test.ts` **5/5** + `src/services/agent/write-occupancy.test.ts` **3/3** 零回归（合计 28 passed）。

### R49-C2（修复 · `decideThinkingDowngrade` NaN fail-closed）

- **红**：`node node_modules/vitest/vitest.mjs run tests/thinking-downgrade-finite.test.ts` → **exit 1**，6 tests / **3 failed**：`expected 1 to be null`（tokenBudget=NaN）、`expected 1 to be null`（used=NaN）、`expected 1 to be null`（ratio=NaN）。3 passed（Infinity 预算 null / +Inf 用量 1 / 既有 899·900·逐档）。
- **改**：`budget-downgrade.ts`：

```ts
if (!Number.isFinite(p.tokenBudget) || p.tokenBudget <= 0) return null; // 非有限 / 非正 = 无预算
if (p.current <= 0) return null;
if (!(p.used / p.tokenBudget >= p.ratio)) return null; // NaN 比例一律不触发
```

  取反写法 `!(比例 >= ratio)` 把「算不出比例」这一整类（`used` NaN / `ratio` NaN）一次性归到「不触发」，而 `used = +Infinity` 仍触发（真爆表 → 往省成本方向 errs）。既有分支顺序（enabled → 预算 → current → 比例）不变。
- **绿**：同命令 → **exit 0，6/6 passed**；protected `tests/budget-downgrade.test.ts` **8/8** 零回归（合计 14 passed）。

### R49-C3（增强 · `mergeSlotUsage` 口径统一）

- **红**：`node node_modules/vitest/vitest.mjs run tests/slot-usage-finite.test.ts` → **exit 1**，5 tests / **1 failed**：`expected -5 to be +0`（负 prompt 冲减累计）。4 passed（非有限按 0 / 负 duration 夹 0 / 正常累加 / 纯函数不改入参）。
- **改**：`slot-usage.ts` 新增 `import { finiteTokenCount } from '../../providers/usage-number.js'`；两行累加改 `finiteTokenCount(part.promptTokens, 0)` / `finiteTokenCount(part.completionTokens, 0)`；`durationMs` 口径不动（时长不是 token 计数，既有「非有限 → 0、负 → 0」保留）；docblock 补 R49-C3 口径两行。
- **绿**：同命令 → **exit 0，5/5 passed**；`tsc --noEmit` **0**。

---

## ④ 验收（守护门禁表 · 均已实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 通过 | **0** |
| 全量回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round49-vitest.json` | **531 文件 / 1601 suites / 4102 用例全绿**（基线 528·1595·4084 +3 文件·+6 suites·+18 例；本轮新红 0；既有红 0） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85 OK | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1264/1264 达标 · 0 越线** | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（exports 1171 不变 / dead 3 全 protected / 零引用 0 / 类方法 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **773** / 现扫 **776**；drift 0 / missing 0 / **added 3**（`occupancy-ratio-finite` / `slot-usage-finite` / `thinking-downgrade-finite`）→ 提案待 guardian | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <6 路径>` | **0/6 命中**（baseline 773） | **0** |
| 探针自删 | `docs/review/_tmp49-*.mjs` 全删 | 0 残留 | **0** |

### 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R49-C1 | 49 | 修复 | 空转 A1 / 裸奔 B1 | `occupancyRatio` 非有限 / 负值收口（+Inf 顶格 2）+ 新判据 7 例 | — | **验收绿** |
| R49-C2 | 49 | 修复 | 空转 A2 / 裸奔 B2 | `decideThinkingDowngrade` NaN fail-closed + 新判据 6 例 | — | **验收绿** |
| R49-C3 | 49 | 增强 | 空转 A3 / 裸奔 B3 | `mergeSlotUsage` 复用 `finiteTokenCount` + 新判据 5 例 | — | **验收绿** |
| R49-C4 | 49 | 增强（文档面） | 交付定义 | 执行文档 + 主日志 + 账本 + 探针自删 | — | **验收绿** |

**自用确认**：N/A（本轮无新功能 / 无接线单）。自用痕迹 = 三份新判据随全量回归常驻（`docs/review/round49-vitest.json`）。

### 收口总结

轮 49 把 R45–R48 立起的「**有限非负**」token 数值口径从「读侧入口」推进到**决策侧与投影侧**的最后三处窗口：

1. **R49-C1（修复）** `occupancyRatio` —— 把注释里的「clamped to [0,2]」变成事实（NaN 窗口 / NaN 估算 / 负估算全部 → 0；+Inf 顶格 2）。这一处是 `ContextView.occupancy`、75% 压缩触发、80% 硬限文案、写闸投影四处**同源出口**，NaN 一修四处同时收口（写闸投影下游另立 1 例判据钉死）。
2. **R49-C2（修复）** `decideThinkingDowngrade` —— NaN 预算/用量/比例从「误触发降档（且记下 ratio=0 的自相矛盾证据）」改为 fail-closed 不触发；+Inf 用量仍触发（省成本方向 errs）。
3. **R49-C3（增强）** `mergeSlotUsage` —— 槽位用量口径统一走 R47-C2 的 `finiteTokenCount`（负值不再冲减累计），并补上该模块**全仓第一份判据**（此前 0 判据 / 4 处生产调用）。

**读数**：typecheck 0 / build 0 / 全量 **531·1601·4102 全绿**（新红 0 · 既有红 0）/ env 85=85 / arch PASS / 棘轮 **1264/1264·0 越线** / selfcheck 12/12 / reanchor **773→776**（added 3，提案待 guardian）/ check-protected **0/6**。

### 剩余风险

1. protected 读侧未动（只登记）：`judge/insight.ts::aggregateDeepUsage`（负值 totals≠ΣbyModel / Infinity→null / 字符串拼串）、`judge/stats.ts::tokensOf`（只 finite 不 nonneg）→ 在 D4 名单，要动须 guardian 受控变更。
2. `issueBudget` / `noteTurnTokens` 不做形状校验（A4/A5）：下游 `preflight` / `velocityBreaker` 已 fail-closed 兜住 → 登记不改。
3. 候选池腐化（`server/candidates`：11 fail + 9 空壳 + 5 文件断言漂移，非写范围）→ 沿用 R48 登记。
4. `agent_reviews` 仍只写不读（R48-C2 删 `listByRun` 后）→ 要读侧须立新功能单。
5. adapter 仍顶格 710/710；`agent-loop.service.ts` 等零余量文件未动。
6. 无新导出（exports 1171 不变 / dead 3 全 protected）。
7. D4 待重锚：added 3 → 773→776，待 guardian `--apply`。
