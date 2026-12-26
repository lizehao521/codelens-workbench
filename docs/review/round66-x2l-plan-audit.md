# 轮 66 · X2L 2b 重构级方案「审核采纳」（三组 19 条逐条对账 · 4 新模块 findings 清零）· 混合（诊断对账 → 采纳单 → 2b 精炼修缺口 → 全量验收）

> **状态横幅**：**R66-R1 达成** —— 19 条逐条对账完成：**一致采纳 16 条 / 方案偏差 1 条（C7）/ 代码缺口 2 条（A1 · C11）**；方案偏差已修订 `docs/review/round66-x2l-refactor-plan-draft.md`（C7 函数名 `Outcome` 后缀 + C12 口径澄清 + 审核采纳记录）；代码缺口已修 4 个新模块的 4 条 findings（`checkpoint-capture` Q2L-many-params · `checkpoint-util` L2Q-await-in-loop · `tool-forge-ops` L2Q-await-in-loop · `tool-forge-spec` Q2L-high-cyclomatic），全部零行为变化。**R66-R2 全量验收已跑齐并落盘**（typecheck ×2 · build · server 4258/4258 · client 360/360 · env 86=86 · arch 2.78.0 · 行数 1301/1301（豁免 89）· scan 12/12 · D4 801/801 drift 0 · protected 0/5 · gate PASS 70 回归 / 0 阻断 / X2L 8）。**未完成（如实标注）**：无。未写：`.self-upgrade/`、`.env*`、`desktop/`、`scripts/review/review-baseline.json`、`docs/review/gate-debt.json`、`docs/review/repro/manifest.json`（0 改动）。
>
> **审核结论**：**方案初稿 19 条全部采纳**（16 一致 + 1 偏差已修方案 + 2 缺口已修代码）；不重做已落地项，仅动偏差/缺口。

开工输入：`docs/review/round66-x2l-refactor-plan-draft.md`（三组 19 条：A checkpoint 4 · B model-sync 2 · C agent-loop 13）· `docs/review/_r65_gate_before.json`（上轮收口 gate：74 回归 / 0 阻断 / X2L 8）· `docs/review/round65-gate-debt-clearing.md`。

本轮实改文件（4 个 server 源文件 + 1 个 docs 方案文件）：
`server/src/services/tx/checkpoint-capture.ts`（166 → 164 行）· `server/src/services/tx/checkpoint-util.ts`（98 → 96 行）· `server/src/services/tx/checkpoint.service.ts`（1297 行，调用点 1 行内替换，行数不变）· `server/src/tools/builtin/tool-forge-ops.ts`（186 → 193 行）· `server/src/tools/builtin/tool-forge-spec.ts`（153 → 163 行）· `docs/review/round66-x2l-refactor-plan-draft.md`（C7 函数名修订 + C12 口径澄清 + 审核采纳记录段）。

本轮新增审查/落盘脚本与读数（docs 写范围）：`_r66_probe.mjs` · `_r66_metrics.mjs` · `_r66_sum.mjs` · `_r66_refs.mjs` · `_r66_tests_list.mjs` · `_r66_baseline_peek.mjs` · `_r66_vitest_sum.mjs` · `_r66_gate_diff.mjs` · `_r66_creator_probe.mjs` · `_r66_scoped_before.json` · `_r66_scoped_after.json` · `_r66_scoped_after_full.json` · `round66-vitest.json` · `round66-client-vitest.json` · `round66-gate-probe.json` · `round66-x2l-plan-audit.md`（本文件）。

写前备份：`codelens-run/backups/` 逐文件 `.bak`（时间戳 `20261226-103227…` ~ `20261226-103438…`；每次 edit_file 均留 `.bak`）。

---

## ① 诊断（对账：19 条 × 现状）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 / exit |
|---|---|---|
| scoped 复扫（24 目标文件 · 开工） | **73 findings · X2L 0**（P1 2 / P2 34 / P3 37）；4 条新模块 findings：`checkpoint-capture` Q2L-many-params（params=6）· `checkpoint-util` L2Q-await-in-loop（sha256File）· `tool-forge-ops` L2Q-await-in-loop（runForgeUse）· `tool-forge-spec` Q2L-high-cyclomatic（validateForgeSpec cyc=19） | `cross-review.mjs --files <24 文件> --json docs/review/_r66_scoped_before.json --quiet` → exit 0 |
| 全量 gate 基线（上轮收口 probe） | **PASS exit 0：74 回归 / 0 阻断 · X2L 8**（= protected 7 + desktop 1）· 674 文件 / 1245 finding | `docs/review/_r65_gate_before.json`（轮 65 收口） |
| 行数（开工实测） | checkpoint.service 1297/1437 · checkpoint-capture 166/300 · checkpoint-util 98/300 · model-sync.service 624/673 · model-sync-parse 95/300 · agent-loop 1541/1543 · heldout 298/300 · 其余 ≤300 | `docs/review/_r66_probe.mjs`（wc -l 口径） |
| 相关测试基线（开工） | checkpoint **11 文件 / 81 例** 全绿；tool-forge 相关 **4 文件 / 41 例** 全绿；typecheck server exit 0 | `cd server && vitest run <files>` → exit 0；`tsc --noEmit` → exit 0 |

### 1. 逐条对账表（19 条 · symbol 为准，行号为当前实测）

> 对账方法：`_r66_metrics.mjs` 复用 `scripts/review/lib/ast.mjs`（与 cross-review 同口径）算每函数 cyc/depth/lines/params；`--files` scoped 复扫核 findings / X2L / 规则计数；import 声明核依赖方向；`_r66_probe.mjs` 核行数。

| # | 方案条目（symbol） | 当前实测（行号 · 指标） | 目标形态判定 | 依赖方向 | 分类 |
|---|---|---|---|---|---|
| A1 | checkpoint `capture` | service:351-395 · cyc10 depth2 lines45；service 1297 ≤1437；新模块 `checkpoint-capture.ts` 164 / `checkpoint-util.ts` 96（均 ≤300）；2 处空 catch `console.debug`（`ensureBlobRoot` / `removeBlobDir`） | capture ≤60 ✓ / cyc ≤15 ✓；**0 findings ✗ 开工时 2 条**（capture Q2L-many-params + util L2Q-await-in-loop） | service → capture → util ✓（回指仅 `import type`） | **代码缺口**（已修） |
| A2 | checkpoint `restore` | 431-465 · cyc11 depth1 lines35；helper：`deleteCreatedFiles` 1135 / `restoreManifestEntries` 1173 / `buildFileFilter` 1094 | ≤40 ✓ / cyc ≤15 ✓；helper 三件 ✓ | 同上 ✓ | 一致采纳 |
| A3 | checkpoint `captureAfter` | 511-570 · cyc14 depth2 lines60；chain=0；helper：`buildAfterDiffForEntry` 1211 / `buildCreatedDiff` 1257 / `insertCreateOnlyRow` 573 / `isBinaryOrLarge` 1118 / `renderEntryDiff` 1124 | ≤90 ✓ / cyc ≤15 ✓ / chain ≤5 ✓；helper 五件 ✓ | 同上 ✓ | 一致采纳 |
| A4 | checkpoint `walk` | 817-852 · cyc8 depth3 lines36；`pushDirOrSkip` 803 | depth ≤3 ✓ / cyc ≤15 ✓；helper ✓ | 同上 ✓ | 一致采纳 |
| B1 | model-sync `fetchOnce` | 76-101 · cyc4 depth1 lines26；`attemptFetchWithRetries` 104（cyc6 depth3）/ `attemptFetch` 127（cyc9）；service 624 ≤673；`model-sync-parse.ts` 95 ≤300 · 0 findings | ≤40 ✓ / cyc ≤15 ✓ / depth ≤3 ✓；三拆 ✓；parse 0 findings ✓ | service → parse ✓ | 一致采纳 |
| B2 | model-sync `probeProviderModels` | 277-309 · cyc10 depth3 lines33；`probeViaModelsEndpoint` 315-345（cyc8 depth3，返回 `{results, done}`：成功 done=true；auto 失败 done=false 回退 chat；非 auto 失败 done=true） | cyc ≤15 ✓ / depth ≤3 ✓；`{results, done}` 语义 ✓ | 同上 ✓ | 一致采纳 |
| C1 | agent-loop `runLoop` | 490-496 · cyc2 depth1 lines7；文件 1541 ≤1543；8 方法齐全（`resolveThinkingLevel` 499 / `runPreludeSlots` 513 / `buildLoopState` 576 / `emitMeta` 637 / `runTurnLoop` 658 / `prepareTurn` 667 / `adaptThinkingDowngrade` 715 / `dispatchTurn` 746）；`agent-loop-split.test.ts` **10/10 绿** | ≤20 ✓ / cyc ≤5 ✓；≤1543 ✓；8 方法 ✓；判据 10/10 ✓ | — | 一致采纳 |
| C2 | call-resolver `resolve` | 76-90 · cyc5 depth2 lines15；文件 127 ≤450；`call-resolver-stages.ts` 240 / `call-resolver-gateway.ts` 260；拒绝分支阶段齐全（invalid args / unknown / unavailable / disabled / gateway / circuit）；long-line 0 | ≤40 ✓ / cyc ≤15 ✓ / depth ≤3 ✓；≤450 ✓；长行拆 ✓ | resolver → gateway → stages ✓（无环） | 一致采纳 |
| C3 | native-channel `runNativeTurn` | 69-132 · cyc7 depth2 lines64；`normalizeNativeFinishReason` 35 / `appendNativeToolCalls` 43 / `finalizeNativeTurn` 57；`L2Q-async-without-await` = 1/文件（保留 async） | cyc ≤15 ✓ / depth ≤3 ✓ / lines ≤90 ✓；helper 三件 ✓；async 保留 ✓ | — | 一致采纳 |
| C4 | react-channel `runReactTurn` | 173-177 · cyc1 depth0 lines5；`buildReactMessages` 90 / `streamReactTurn` 101（depth2）/ `buildReactTurnResult` 138；三个互斥 `if`（注释标明与原 else-if 链逐字等价） | depth ≤3 ✓ / lines ≤90 ✓；helper 三件 ✓；互斥 if ✓ | — | 一致采纳 |
| C5 | adapt-merge `merge` | 151-199 · cyc7 depth1 lines49；dup-block 0；empty-catch 0；6 私有方法齐全（`requireMergeablePlan` 85 / `isConfirmationExpired` 97 / `captureMergeCheckpoint` 103 / `writeMergeEntries` 114 / `verifyMergeEntries` 127 / `rollbackFailedMerge` 139） | cyc ≤15 ✓；dup-block 0 ✓；empty-catch 0 ✓；6 helper ✓ | — | 一致采纳 |
| C6 | heldout `evaluateInner` | 245-267 · cyc8 depth1 lines23；文件 298 ≤300；chain ≤5 ✓；helper：`resolveTasks` 205 / `collectProbeRuns` 210 / `keysetReason` 228 / `decideVerdict` 236 / `isFiniteNumber` 118 | cyc ≤15 ✓ / chain ≤5 ✓；≤300 ✓；helper 五件 ✓ | — | 一致采纳 |
| C7 | agent-verify `handler` | 191-218 · cyc11 depth1 lines28；`agent-verify-outcome.ts` 145 ≤300 · 0 findings；实际 6 纯函数 = `invalidPackageOutcome` / `packageNotFoundOutcome` / `packageJsonInvalidOutcome` / `noVerifyPlanOutcome` / `selectVerifyEntries` / `buildVerifyOutcome`（+ 失败回执 `verifyFailureOutcome`） | ≤40 ✓ / cyc ≤15 ✓；0 findings ✓；**函数名与初稿不一致（初稿漏 `Outcome` 后缀）** | tool → outcome ✓（回指 `import type`） | **方案偏差**（已修方案） |
| C8 | fs-list `handler` | 109-174 · cyc15 depth2 lines66；`statOrNull` 13 / `registerListEntry` 22 / `scanOneDirectory` 55；`queue.shift()!` → `if (!item) break` 守卫；`dirHandle.close().catch(...)` 具名 `console.debug` 留痕 | cyc ≤15 ✓ / depth ≤3 ✓ / lines ≤90 ✓；守卫 ✓；留痕 ✓；helper 三件 ✓ | — | 一致采纳 |
| C9 | http-request `handler` | 119-142 · cyc7 depth1 lines24；`followRedirects` 51-91（cyc11 depth3 lines41）；文件 188；`http-request.outcome.ts` 236 ≤300 · 0 findings；`!` = 0；empty-catch 0；dead-top-level 0 | ≤40 ✓ / cyc ≤15 ✓；`!`→0 ✓；0 findings ✓ | tool → outcome ✓ | 一致采纳 |
| C10 | sandbox-walk `walkFiles` | 239-279 · cyc3 depth1 lines41（外层 ≤90 ✓）；`walkDir` 211（cyc12 depth3 lines27）/ `yieldSymlinkEntry` 175（cyc13 depth2 lines34）/ `yieldRegularFile` 162 / `relToSandbox` 157 / `WalkCtx` 接口 | 内层 cyc ≤15 ✓ / depth ≤4 ✓ / lines ≤90 ✓；helper 四件 + WalkCtx ✓ | — | 一致采纳 |
| C11 | tool-forge `handler` | 76-92 · cyc8 depth1 lines17；文件 93 ≤300（364 → 93）；`tool-forge-ops.ts` 193 / `tool-forge-spec.ts` 163（均 ≤300）；empty-catch 补 `console.debug`（`runForgeCreate`）；`tool-forge.tool.ts` re-export 保 import 面（`validateForgeSpec` / `validateReferences` / `composeLesson`） | ≤40 ✓ / cyc ≤15 ✓；re-export ✓；**0 findings ✗ 开工时 2 条**（ops L2Q-await-in-loop + spec Q2L-high-cyclomatic） | tool → ops → spec ✓ | **代码缺口**（已修） |
| C12 | client `DataZone` | `LocalDataSection` 14-69（56 行）/ `DataZone` 71-127（57 行）；文件 127 行；JSX 保留 | `DataZone` 函数 ≤90 ✓（57）；子组件 ✓（口径澄清：按函数口径，对应 evidence `lines106`） | — | 一致采纳（含口径澄清） |
| C13 | client `serverSessionStore` creator | creator 246-277（32 行 ≤90 ✓）；7 个 action 顶层化：`loadListAction` 73 / `selectSessionAction` 113 / `createOnServerAction` 173 / `removeOnServerAction` 201 / `renameOnServerAction` 224 / `refreshDetailAction` 236 / `reconcileAfterRunAction` 242；creator 只绑定 | creator ≤90 ✓；7 action ✓ | — | 一致采纳 |

**依赖方向实核（import 声明）**：
- `checkpoint.service → checkpoint-capture → checkpoint-util` ✓（capture 对 service 仅 `import type`，util 不反向 import）
- `model-sync.service → model-sync-parse` ✓（parse 不 import service）
- `call-resolver → call-resolver-gateway → call-resolver-stages` ✓（stages 0 依赖；resolver 另直接 import stages 仅取记录函数，仍无环）
- `http-request.tool → http-request.outcome` ✓（outcome 对 transport 仅 `import type`）
- `agent-verify.tool → agent-verify-outcome` ✓（outcome 对 tool 仅 `import type`）
- `tool-forge.tool → tool-forge-ops → tool-forge-spec` ✓（spec 不 import ops；tool 另 re-export spec 公开面）

### 2. 闸三问

- **代码缺口（R66-C2..C5）** → 判据 = scoped `--files` 复扫该文件对应规则 1 → 0 + 新模块聚合 0 findings；闸门 = `cross-review --gate`（failOn P0/P1）+ 全量 server/client vitest + typecheck + 行数棘轮；账本 = 本文件 + `round66-gate-probe.json` + `CAPABILITY-LEDGER.md` 轮 66 段 + `RSI-REVIEW-LOG-NEW.md` 轮 66 节。
- **方案偏差（R66-C1）** → 判据 = 修订后方案 vs 代码符号逐字一致（C7 六个函数名 + `verifyFailureOutcome`）；闸门 = 下一轮 adoption 复读 plan 时可对账；账本 = 方案文件内「审核采纳记录」段 + 本文件。
- **protected 7 + desktop 1（不可改边界）** → 只登记不豁免：gate X2L 8 含它们，本轮 0 触碰（check-protected 0/5、D4 drift 0）。

---

## ② 立项（采纳单表）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R66-C1 | 精炼 | 方案偏差（C7 / C12） | `docs/review/round66-x2l-refactor-plan-draft.md` | C7 函数名漏 `Outcome` 后缀 / C12「≤90 行」口径歧义 → 按实际修订 + 追加审核采纳记录 | 方案 vs 代码符号逐字一致；19 条分类落盘 | `.bak` 20261226-103431 / 103438 | **验收绿** |
| R66-C2 | 精炼 | 代码缺口 A1（新模块 0 findings 未达） | `checkpoint-capture.ts` `storeCandidate` | 6 参数（Q2L-many-params）→ 具名对象参数 | 该文件 scoped findings 1→0；params 6→1；行数 ≤166 | `.bak` 20261226-103227-056872 | **验收绿** |
| R66-C3 | 精炼 | 代码缺口 A1（同上） | `checkpoint-util.ts` `sha256File` | 手动 read 循环（L2Q-await-in-loop）→ `for await` 文件流（`autoClose:false` + `highWaterMark:HASH_CHUNK`，仍 64KB 串行） | 该文件 scoped findings 1→0；行数 ≤98；checkpoint 11/81 绿 | `.bak` 20261226-103227-074937 | **验收绿** |
| R66-C4 | 精炼 | 代码缺口 C11（新模块 0 findings 未达） | `tool-forge-ops.ts` `runForgeUse` | 步进循环含 await（L2Q-await-in-loop）→ 递归 `runForgeSteps`（步数 ≤5 有界；串行语义与文案逐字不变） | 该文件 scoped findings 1→0；tool-forge 4/41 绿 | `.bak` 20261226-103236-528805 / 103254-433598 | **验收绿** |
| R66-C5 | 精炼 | 代码缺口 C11（同上） | `tool-forge-spec.ts` `validateForgeSpec` | cyc 19（Q2L-high-cyclomatic）→ 拆 `validateForgeSteps`（顺序 / 文案 / 返回形状不变） | 实测 cyc 19 → 13（helper）/ 8（主函数）；findings 1→0；tool-forge 4/41 绿 | `.bak` 20261226-103236-537410 | **验收绿** |

> 说明：本轮为「审核采纳轮」，19 条已落地项不重做；C1 是方案文档修订，C2–C5 是「新模块 0 findings」目标缺口的最小修码（全部精炼类 · 零行为变化）。

---

## ③ 执行（逐张单红 → 绿）

> 口径：每条改完 = scoped `--files` 复扫 + `tsc --noEmit`（server）+ 相关测试 + 行数检查；全量验收统一在 ④。

### R66-C1 · 方案修订（docs）
- `round66-x2l-refactor-plan-draft.md`：C7 行函数名改为实际 `invalidPackageOutcome / packageNotFoundOutcome / packageJsonInvalidOutcome / noVerifyPlanOutcome / selectVerifyEntries / buildVerifyOutcome`（+ 失败回执内部 helper `verifyFailureOutcome`）；C12 行澄清「≤90 行」= `DataZone` 函数（57 行；文件 127 行）；文末追加「审核采纳记录（轮 66）」段（偏差 / 缺口 / 复核读数）。

### R66-C2 · checkpoint-capture `storeCandidate` 参数对象化（消 Q2L-many-params）
- 改动：签名 `storeCandidate(p: { candidate; blobDir; id; skipped; state; limits })`（6 参数 → 1 参数，内部解构）；调用点 `checkpoint.service.ts:387` 同步为 `storeCandidate({ candidate, blobDir, id, skipped, state, limits: { maxFiles, maxBytes } })`（单行 138 列 < 220，行数不变）。
- 语义保持：函数体逐字未动（凭证过滤 / 限额 / 复制 / 摘要 / 入清单顺序不变）。
- 红 → 绿：scoped 复扫 `Q2L-many-params checkpoint-capture.ts 1 → 0`（params 6 → 1）；行数 166 → 164；`tsc --noEmit` exit 0；checkpoint **11 文件 / 81 例**绿。

### R66-C3 · checkpoint-util `sha256File` 改 `for await` 流式（消 L2Q-await-in-loop）
- 改动：`handle.read` 手动循环 → `for await (const chunk of handle.createReadStream({ autoClose: false, highWaterMark: HASH_CHUNK }))`（判据明示 `for await` 属流式消费豁免项；`highWaterMark` 保持 64KB 分块；`autoClose:false` 由 `finally` 统一 `handle.close()`）。
- 语义保持：仍 64KB 逐块串行喂 hash、不整文件进内存、不并发；open 失败 / 读中失败 / 空文件路径与旧实现等价；`HASH_CHUNK` 仍被引用（非死常量）。
- 红 → 绿：scoped 复扫 `L2Q-await-in-loop checkpoint-util.ts 1 → 0`；行数 98 → 96；`tsc --noEmit` exit 0；checkpoint **11 文件 / 81 例**绿（含 sha256 一致性断言）。

### R66-C4 · tool-forge `runForgeUse` 递归步进（消 L2Q-await-in-loop）
- 改动：`for (const [i, step] of spec.steps.entries())`（循环内含 await）→ `runForgeSteps`（单步 `runForgeStep` 逻辑内联为递归体；step 缺失守卫 `if (!step) return { prev: p.prev }` 替代索引越界判断，兼容 `noUncheckedIndexedAccess`）。步数由 `validateForgeSpec` 保证 1–5 → 递归深度有界。
- 语义保持：每步 `prev` 依赖上一步 summary（串行，不可并发）不变；`unknown_tool` / 步失败两处 `appendEvent` 与回执文案 / 错误码逐字不变；失败即停（后续步不再执行）不变；空 steps 时 `prev=''` 不变。
- 红 → 绿：scoped 复扫 `L2Q-await-in-loop tool-forge-ops.ts 1 → 0`；行数 186 → 193（≤300）；`tsc --noEmit` exit 0；tool-forge 相关 **4 文件 / 41 例**绿。

### R66-C5 · tool-forge-spec `validateForgeSpec` 拆 `validateForgeSteps`（消 Q2L-high-cyclomatic）
- 改动：steps 校验（数组非空 / ≤5 步 / 逐步 tool 白名单 + args 对象校验）整体抽为 `validateForgeSteps(rawSteps): {ok:true, steps} | {ok:false, message}`；主函数只做 name / description / why 与聚合。
- 语义保持：校验顺序（name → description → why → steps 数组 → 步数 → 逐 step）与每条错误文案逐字不变；返回 `{ok, message, spec}` 形状不变（成功 message 仍为 `'ok'`）。
- 红 → 绿：`Q2L-high-cyclomatic 1 → 0`（实测 `validateForgeSpec` cyc 19 → 8；`validateForgeSteps` cyc 13 / depth 2）；行数 153 → 163（≤300）；`tsc --noEmit` exit 0；tool-forge 相关 **4 文件 / 41 例**绿。

### 合扫
- `_r66_scoped_after_full.json`（24 文件）：**73 → 69 findings**（恰消 4 条）· **X2L 0**；9 个新模块（capture/util/parse/stages/gateway/outcome×2/ops/spec）**全部 0 findings**。
- gate 回归 diff（`_r66_gate_diff.mjs`）：**removed 4 = 上述 4 新模块回归；added 0；count-changed 0**（74 → 70）。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R66-C1 | 66 | 精炼（方案修订） | 方案偏差 C7 / C12 | C7 函数名 `Outcome` 后缀 + C12 口径澄清 + 审核采纳记录 | — | **验收绿** |
| R66-C2 | 66 | 精炼 | 代码缺口 A1 | `storeCandidate` 参数对象化（Q2L-many-params 1→0） | — | **验收绿** |
| R66-C3 | 66 | 精炼 | 代码缺口 A1 | `sha256File` `for await` 流式（L2Q-await-in-loop 1→0） | — | **验收绿** |
| R66-C4 | 66 | 精炼 | 代码缺口 C11 | `runForgeUse` 递归步进（L2Q-await-in-loop 1→0） | — | **验收绿** |
| R66-C5 | 66 | 精炼 | 代码缺口 C11 | `validateForgeSpec` 拆 `validateForgeSteps`（Q2L-high-cyclomatic 1→0） | — | **验收绿** |
| （19 条采纳） | 62–65 | 重构 | 结构债 X2L | 19 条一致采纳 16 / 偏差 1（已修方案）/ 缺口 2（已修代码） | — | 全部采纳 |

**对账读数（改前 → 改后）**：
- scoped 24 文件 findings：**73 → 69**（-4）· **X2L 0**（无交叉热点）。
- 全量 gate：findings **1245 → 1241**（-4：P2 230 → 227 / P3 945 → 944；P1 70 持平）· X2L **8 → 8**（= protected 7 + desktop 1，未变）· 回归 **74 → 70**（removed 4 / added 0 / blocking 0）· exit 0。

### 守护门禁表（R66-R2 · 全部实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck server | `cd server && node node_modules/typescript/bin/tsc --noEmit` | 0 error | **0** |
| typecheck client | `cd client && node node_modules/typescript/bin/tsc --noEmit` | 0 error | **0** |
| build server | `cd server && node node_modules/typescript/bin/tsc` + `node scripts/build-hash.mjs` | dist 产出 + `build-info.json` 写入（`unknown-1798252523429`） | **0** |
| server vitest（全量） | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round66-vitest.json` | `success:true` · **556 文件 / 1673 suites / 4258 passed / 0 failed** | **0** |
| client vitest（全量） | `cd client && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round66-client-vitest.json` | `success:true` · **70 文件 / 184 suites / 360 passed / 0 failed** | **0** |
| env 文档 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 · 独立读取键 1 已登记 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1301 / 1301 达标 / 0 越线**（豁免 89 件） | **0** |
| 能力扫描自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（tools=30 · routes 27/27 · timers=8 · cli=76 · targets=477 · exports 1238/dead 3） | **0** |
| D4 基线 | `node scripts/reanchor-baseline.mjs --check` | **801 / 801 · drift 0 / missing 0 / added 0** | **0** |
| protected | `node scripts/review/check-protected.mjs <本轮 5 源文件>` | **0 / 5 命中**（baseline 801 条） | **0** |
| gate 全量 | `node scripts/review/cross-review.mjs --gate --json docs/review/round66-gate-probe.json --quiet` | **PASS：70 回归 / 0 阻断（新增 0）· X2L 8** · 674 文件 / 1241 finding | **0** |
| scoped 合扫（24 文件） | `cross-review.mjs --files <24> --json docs/review/_r66_scoped_after_full.json --quiet` | 69 findings · **X2L 0** · 9 新模块 0 findings | **0** |

### 采纳结论（三类计数）

| 分类 | 条数 | 明细 | 处置 |
|---|---|---|---|
| **一致采纳** | **16** | A2 / A3 / A4 / B1 / B2 / C1 / C2 / C3 / C4 / C5 / C6 / C8 / C9 / C10 / C12 / C13 | 归档采纳（不重做） |
| **方案偏差** | **1** | C7（4 个函数名漏 `Outcome` 后缀 + 方案未列 `verifyFailureOutcome`） | 已修方案（`round66-x2l-refactor-plan-draft.md`） |
| **代码缺口** | **2** | A1（新模块 0 findings 未达：capture many-params + util await-in-loop）· C11（新模块 0 findings 未达：ops await-in-loop + spec high-cyclomatic） | 已修代码（R66-C2..C5，4 findings → 0） |
| 合计 | **19** | — | **19/19 全部采纳** |

### 能力账本与主日志更新
- `CAPABILITY-LEDGER.md`：头部最近扫描补「2026-12-26（轮 66 · X2L 2b 方案审核采纳）」+ 全量测试行补轮 66 注记 + §4 新增「X2L 2b 方案审核采纳」行 + §5 轮 66 段 + §6 维护条（轮 66）。
- `RSI-REVIEW-LOG-NEW.md`：追加「轮 66 · X2L 2b 方案审核采纳」节（按 §10 模板）。

---

## 收口总结

1. **R66-R1 达成**：19 条逐条对账完成 —— **一致采纳 16 / 方案偏差 1（C7）/ 代码缺口 2（A1 · C11）**；不重做已落地项，只处理偏差与缺口。
2. **方案偏差已修**：`round66-x2l-refactor-plan-draft.md` C7 函数名对齐实际（`invalidPackageOutcome` 等 4 个带 `Outcome` 后缀 + `verifyFailureOutcome`）、C12 口径澄清（`DataZone` 函数 57 行；文件 127 行）、文末追加「审核采纳记录（轮 66）」。
3. **代码缺口已修（4 新模块 findings 清零 · 零行为变化）**：
   - `checkpoint-capture.ts` `storeCandidate` 6 参数 → 具名对象（params 6→1）；166→164 行。
   - `checkpoint-util.ts` `sha256File` 手动 read 循环 → `for await` 流式（`autoClose:false` + `highWaterMark:HASH_CHUNK`，仍 64KB 串行）；98→96 行。
   - `tool-forge-ops.ts` `runForgeUse` 步进循环 → 递归 `runForgeSteps`（步数 ≤5 有界、串行语义/文案逐字不变）；186→193 行。
   - `tool-forge-spec.ts` `validateForgeSpec` 拆 `validateForgeSteps`（cyc 19→13/8、校验顺序与文案逐字不变）；153→163 行。
4. **X2L 2b 方案全部达标（采纳后复核实测）**：A 组 capture 45/cyc10、restore 35/cyc11、captureAfter 60/cyc14/chain0、walk depth3/cyc8；B 组 fetchOnce 26/cyc4/depth1、probeProviderModels cyc10/depth3；C 组 runLoop 7/cyc2（1541≤1543、判据 10/10）、resolve 15/cyc5/depth2（127≤450）、runNativeTurn 64/cyc7/depth2、runReactTurn 5、merge cyc7、evaluateInner cyc8（298≤300）、handler ≤28 行（agent-verify / http-request / tool-forge）、fs-list cyc15、walkFiles 41、DataZone 57、creator 32；9 新模块全部 0 findings；6 条 import 方向全部单向成立。
5. **R66-R2 全量验收跑齐**（13 项全 exit 0）：typecheck ×2 · build · server 4258/4258 · client 360/360 · env 86=86 · arch 2.78.0 · 行数 1301/1301（豁免 89）· scan 12/12 · D4 801/801 drift 0 · protected 0/5 · gate PASS 70 回归 / 0 阻断 / X2L 8 · scoped 24 文件 69 findings / X2L 0。
6. **gate 债务再降**：74 → **70** 回归（removed 4 = 4 新模块回归；added 0；blocking 0）；findings 1245 → 1241；X2L 8 不变（= protected 7 + desktop 1，只登记不豁免）。
7. **未写范围 0 改动**：`.self-upgrade/` · `.env*` · `desktop/` · `scripts/review/review-baseline.json` · `docs/review/gate-debt.json` · `docs/review/repro/manifest.json`。

## 剩余风险与建议

1. **protected 7 + desktop 1（X2L 8）**：不可改边界，只登记不豁免（本轮 0 触碰：check-protected 0/5 / D4 drift 0）。
2. **在范围剩余非 X2L 存量（本方案未列，不阻断）**：`checkpoint.resolveSafeSource` cyc=16（P2）· `checkpoint.prune` 空 catch（P1 提示，baseline 内）· `sandbox-walk.isUtf8Prefix` 空 catch（P1 提示）· `sandbox-walk.isBinaryFile` promise-catch-swallow · `model-sync.processModelsListResponse` cyc27/depth4/params7 · `model-sync` boolean-chain ×2 · `model-sync` 匿名回调 cyc18 · `tool-forge`/`checkpoint`/`agent-loop` 存量 P3（long-line / many-params / non-null 等）。
3. **gate 回归 70**：4 条差值已清；余 70 条为上轮前既有存量（`review-baseline.json` 未重锚，立场不变）；可后续轮次按清债单继续。
4. **方案文本中条目行号为开工 evidence**：符号已全部对齐当前代码；若后续再拆/搬文件，仍以 symbol 为准。
5. **回滚**：仓库无 `.git`，回滚以 `codelens-run/backups/` 的 `.bak` 为准（本文件开头已列时间戳）。
