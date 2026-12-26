# X2L 2b 重构级方案 · 初稿（checkpoint / model-sync / agent-loop 三组）

> **用途**：交给 CodeLens 审核采纳的**方案初稿**。19 条 X2L（立单 `docs/review/round62-gate-debt-clear.md`）按三组列条目、改动文件、目标形态。
> **状态基线**：19 条已于轮 62-65 全部落地（守护复验 X2L 27 → 8 = protected 7 + desktop 1）。本初稿供 CodeLens 与现状对账：一致 → 采纳归档；有偏差 → 修正方案或代码。
> **口径**：X2L = 同函数区间同时命中 A（logic→quality）与 B（quality→logic）；**消 A 或消 B 任一即不再是热点**。2b = 拆 helper / 阶段拆分 / 提前 return / 守卫替代 `!` / 布尔链具名谓词 / 长行拆分，**外部行为逐字不变**。
> **硬约束**：存量文件只许缩不许涨；增量 ≤300；protected 7 + desktop 1 只登记不豁免；import 单向无环；`L2Q-await-in-loop` 不改并发语义。

---

## A 组 · checkpoint（4 条）

| # | 条目（file:line · symbol · 开工 evidence） | 改动文件 | 目标形态 |
|---|---|---|---|
| A1 | `server/src/services/tx/checkpoint.service.ts:391` · `capture` · cyc26 / lines143 / empty-catch×2 | `checkpoint.service.ts`（缩）+ **新** `checkpoint-capture.ts` + **新** `checkpoint-util.ts` | capture ≤60 行 / cyc ≤15；service ≤1437；新模块各 ≤300 且 0 findings；2 处空 catch 补 `console.debug` 留痕 |
| A2 | `checkpoint.service.ts:569` · `restore` · cyc27 / lines89 | `checkpoint.service.ts` | restore ≤40 行 / cyc ≤15；抽 `deleteCreatedFiles` / `restoreManifestEntries` / `buildFileFilter` |
| A3 | `checkpoint.service.ts:703` · `captureAfter` · cyc40 / lines179 / boolean-chain 7 | `checkpoint.service.ts` | captureAfter ≤90 行 / cyc ≤15 / chain ≤5；抽 `buildAfterDiffForEntry` / `buildCreatedDiff` / `insertCreateOnlyRow` + 谓词 `isBinaryOrLarge` / `renderEntryDiff` |
| A4 | `checkpoint.service.ts:1086` · `walk` · depth5 | `checkpoint.service.ts` | walk depth ≤3 / cyc ≤15；抽 `pushDirOrSkip`，软链/普通文件/目录三分支扁平化 |

**组内顺序**：A4 → A1 → A2 → A3（单维度先验证；A1 含「内联→越线→拆模块」两次迭代，尽早暴露行数风险）。
**依赖方向**：`checkpoint.service → checkpoint-capture → checkpoint-util`（单向；仅 `import type` 回指 service）。

---

## B 组 · model-sync（2 条）

| # | 条目（file:line · symbol · 开工 evidence） | 改动文件 | 目标形态 |
|---|---|---|---|
| B1 | `server/src/services/model-sync/model-sync.service.ts:75` · `fetchOnce` · cyc23 / depth4 / lines95 | `model-sync.service.ts`（缩）+ **新** `model-sync-parse.ts` | fetchOnce ≤40 行 / cyc ≤15 / depth ≤3；service ≤673；parse ≤300 且 0 findings；拆 `fetchOnce` / `attemptFetchWithRetries` / `attemptFetch` |
| B2 | `model-sync.service.ts:337` · `probeProviderModels` · cyc16 / depth4 | `model-sync.service.ts` | cyc ≤15 / depth ≤3；抽 `probeViaModelsEndpoint`（返回 `{results, done}`，保「成功/非 auto 失败即止、auto 失败回退 chat」原语义） |

**组内顺序**：B1 → B2（B1 的解析原语先落 `model-sync-parse.ts`，B2 复用）。
**依赖方向**：`model-sync.service → model-sync-parse`（单向）。

---

## C 组 · agent-loop（13 条）

| # | 条目（file:line · symbol · 开工 evidence） | 改动文件 | 目标形态 |
|---|---|---|---|
| C1 | `server/src/services/agent/agent-loop.service.ts:484` · `runLoop` · cyc32 / depth4 / lines256 | `agent-loop.service.ts`（+5 类型）+ `server/tests/self-upgrade/agent-loop-split.test.ts`（结构判据同步） | runLoop 只留编排 ≤20 行 / cyc ≤5；文件 ≤1543；拆 8 方法（resolveThinkingLevel / runPreludeSlots / buildLoopState / emitMeta / runTurnLoop / prepareTurn / adaptThinkingDowngrade / dispatchTurn）；判据 10/10 绿 |
| C2 | `agent/call-resolver.ts:60` · `resolve` · cyc29 / depth5 / lines330 | `call-resolver.ts`（缩）+ **新** `call-resolver-stages.ts` + **新** `call-resolver-gateway.ts` | resolve ≤40 行 / cyc ≤15 / depth ≤3；≤450；5 类拒绝分支拆阶段；长行拆；单向 `call-resolver → gateway → stages`（防 import-cycle） |
| C3 | `agent/native-channel.ts:34` · `runNativeTurn` · cyc17 / depth5 / lines91 | `native-channel.ts` | cyc ≤15 / depth ≤3 / lines ≤90；抽 `normalizeNativeFinishReason` / `appendNativeToolCalls` / `finalizeNativeTurn`；**保留 async**（口径：async-without-await 保持 1/文件） |
| C4 | `agent/react-channel.ts:89` · `runReactTurn` · depth4 / lines96 | `react-channel.ts` | depth ≤3 / lines ≤90；抽 `buildReactMessages` / `streamReactTurn` / `buildReactTurnResult`；嵌套 else-if → 3 个互斥 if |
| C5 | `fullstack-adapt/adapt-merge.service.ts:84` · `merge` · cyc24 / dup-block / empty-catch | `adapt-merge.service.ts` | cyc ≤15；dup-block 0；empty-catch 0；抽 6 私有方法（requireMergeablePlan / isConfirmationExpired / captureMergeCheckpoint / writeMergeEntries / verifyMergeEntries / rollbackFailedMerge） |
| C6 | `governance/heldout-service.ts:209` · `evaluateInner` · cyc22 / chain7 / slack 0 | `heldout-service.ts`（行数中性） | cyc ≤15 / chain ≤5；文件 ≤300；抽 `resolveTasks` / `collectProbeRuns` / `keysetReason` / `decideVerdict` + 谓词 `isFiniteNumber` |
| C7 | `tools/builtin/agent-verify.tool.ts:183` · `handler` · cyc21 / lines106 | `agent-verify.tool.ts`（缩）+ **新** `agent-verify-outcome.ts` | handler ≤40 行 / cyc ≤15；新模块 ≤300 且 0 findings；拆 6 纯函数（invalidPackageOutcome / packageNotFoundOutcome / packageJsonInvalidOutcome / noVerifyPlanOutcome / selectVerifyEntries / buildVerifyOutcome；失败回执内部 helper `verifyFailureOutcome`）※轮 66 修订：4 个 outcome 函数名带 `Outcome` 后缀（原初稿漏后缀） |
| C8 | `tools/builtin/fs-list.tool.ts:29` · `handler` · cyc28 / depth4 / lines116 | `fs-list.tool.ts` | cyc ≤15 / depth ≤3 / lines ≤90；`queue.shift()!` → 守卫；`close().catch(()=>{})` 具名留痕；抽 `statOrNull` / `registerListEntry` / `scanOneDirectory` |
| C9 | `tools/builtin/http-request.tool.ts:64` · `handler` · cyc53 / lines180 / `!`×19 | `http-request.tool.ts`（缩）+ **新** `http-request.outcome.ts` | handler ≤40 行 / cyc ≤15；`!` → 0（discriminated union）；empty-catch 0；dead-top-level 0；新模块 ≤300 且 0 findings |
| C10 | `tools/builtin/sandbox-walk.ts:142` · `walkFiles` · 外层131 / 内层 cyc28 / depth5 / lines93 | `sandbox-walk.ts` | 外层 ≤90 行；内层 cyc ≤15 / depth ≤4 / lines ≤90；嵌套生成器外搬 `walkDir` / `yieldSymlinkEntry` / `yieldRegularFile` / `relToSandbox` + `WalkCtx` |
| C11 | `tools/builtin/tool-forge.tool.ts:210` · `handler` · cyc27 / lines153 / slack 0 | `tool-forge.tool.ts`（缩，re-export 保 import 面）+ **新** `tool-forge-spec.ts` + **新** `tool-forge-ops.ts` | handler ≤40 行 / cyc ≤15；新模块各 ≤300 且 0 findings；empty-catch 补留痕；364 → ≤300 |
| C12 | `client/src/components/settings/DataZone.tsx:13` · `DataZone` · lines106 | `DataZone.tsx` | `DataZone` 函数 ≤90 行（轮 66 实测 57 行；文件 127 行）；抽 `LocalDataSection` 子组件（JSX 逐字保留）※轮 66 口径澄清：≤90 行按 `DataZone` 函数口径（对应 evidence `lines106`） |
| C13 | `client/src/stores/serverSessionStore.ts:68` · `<anonymous>` · lines193 | `serverSessionStore.ts` | creator ≤90 行；7 个 action 顶层化（loadList / selectSession / createOnServer / removeOnServer / renameOnServer / refreshDetail / reconcileAfterRun），creator 只做绑定 |

**组内顺序（已落地顺序）**：
```
C1（阻断优先：拆分 + 压行数 ≤1543 + 判据同步）
 → C3/C4/C8/C5/C6/C10/C12/C13（小体量，单维度）
 → C7/C11（中体量；C11 slack 0 先验证「拆新模块 + re-export」）
 → C9/C2（大体量：cyc53 最大头 / 需 2 模块防环）
```
**依赖方向**：`http-request.tool → http-request.outcome`；`agent-verify.tool → agent-verify-outcome`；`tool-forge.tool → tool-forge-ops → tool-forge-spec`；`call-resolver → gateway → stages`（全部单向）。

---

## 跨组依赖顺序

```
C 组（agent-loop 主干：C1 阻断优先 → 小件 → 模式验证 → 大体量）
  ↓（「拆新模块」模式成熟）
A 组（checkpoint：slack 3 + 11 文件 81 测试）
  ↓（解析原语复用）
B 组（model-sync：边缘路径收尾）
```

**理由**：① 阻断优先（C1 越线 exit 1，闸红状态下不能收口）；② 先验证模式再动高依赖面（C12 slack 0 先证「拆模块 + re-export」，A 组才敢用）；③ 主干 → 敏感 → 边缘（agent-loop 主链 → checkpoint 回滚能力 → model-sync 上游同步）；④ import 方向约束（C3 必须在 gateway/stages 之后；C10 必须在 outcome 之后）。

---

## 统一验证矩阵（每条）

| 判据 | 通过线 |
|---|---|
| scoped X2L | 该文件 X2L 1 → 0 |
| 规则不增 | 逐规则计数 ≤ baseline（high-cyclo / long-function / deep-nesting / non-null / boolean-chain / long-line / dup-block / many-params / empty-catch / dead-top-level） |
| typecheck | server + client exit 0 |
| 相关测试 | checkpoint 11/81 · call-resolver 6/52 · http-request 7/41 · tool-forge 4/36 · agent-verify 11 · model-sync 3/16 · 其余各自判据全绿 |
| 行数 | 存量 ≤ ceiling；增量 ≤300；缩到 ≤300 从 `file-size-baseline.json` 移除（棘轮收紧） |
| 全量 | server 4258 / client 360 全绿 |
| 静态门禁 | env 86=86 · arch 2.78.0 · scan 12/12 · D4 801/801 drift 0 · protected 0/N |
| gate | ≤ 基线回归 / 新增 0 / 0 阻断 |

**语义等价说明（每条必写）**：判定顺序不变 / 返回值逐字不变 / 错误码与文案逐字不变 / 并发语义不变（await-in-loop 保留）/ 日志不含敏感值。

---

## 审核采纳记录（轮 66）

> 逐条对账口径：symbol 为准（条目 `file:line` 为**开工 evidence**，行号已随拆分漂移）；指标用 `scripts/review/cross-review.mjs --files`（同 `ast.mjs` 口径）+ `check-file-size` 实测。
> 结论：**一致采纳 16 条 / 方案偏差 1 条 / 代码缺口 2 条**（偏差已改本方案，缺口已修代码；19 条全部采纳）。

### 方案偏差（已修方案 · 本文件）
- **C7**：实际函数名带 `Outcome` 后缀（`invalidPackageOutcome` / `packageNotFoundOutcome` / `packageJsonInvalidOutcome` / `noVerifyPlanOutcome`），另有失败回执内部 helper `verifyFailureOutcome` —— 上表已按实际修订。
- **C12 口径澄清**：`≤90 行` = `DataZone` 函数（实测 57 行；文件 127 行）—— 对应 evidence `lines106`。

### 代码缺口（已修代码 · 4 新模块 findings 清零 · 零行为变化）

| 缺口 | 文件 | 修法 | 复核读数 |
|---|---|---|---|
| A1 目标「新模块 0 findings」未达 | `checkpoint-capture.ts` | `storeCandidate` 6 参数 → 具名对象参数（调用点 `checkpoint.service.ts:387` 同步） | Q2L-many-params 1→0；params 6→1；166→164 行 |
| A1 目标「新模块 0 findings」未达 | `checkpoint-util.ts` | `sha256File` 手动 read 循环 → `for await` 文件流（`autoClose:false` + `highWaterMark:HASH_CHUNK`，仍 64KB 逐块串行、不并发、不整文件进内存） | L2Q-await-in-loop 1→0；98→96 行 |
| C11 目标「新模块 0 findings」未达 | `tool-forge-ops.ts` | `runForgeUse` 步进循环 → 递归 `runForgeSteps`（步数 ≤5 由校验保证，递归深度有界；仍串行、每步依赖上一步 summary，失败即停与审计文案逐字不变） | L2Q-await-in-loop 1→0；186→193 行 |
| C11 目标「新模块 0 findings」未达 | `tool-forge-spec.ts` | `validateForgeSpec` 拆 `validateForgeSteps`（校验顺序、错误文案、返回形状逐字不变） | Q2L-high-cyclomatic 1→0（cyc 19→13 / 8）；153→163 行 |

### 采纳后复核
- scoped 24 文件：**73 → 69 findings**（恰消 4 条新模块 findings）· **X2L 0**（无交叉热点）。
- 9 个新模块（`checkpoint-capture` / `checkpoint-util` / `model-sync-parse` / `call-resolver-stages` / `call-resolver-gateway` / `agent-verify-outcome` / `http-request.outcome` / `tool-forge-ops` / `tool-forge-spec`）**全部 0 findings**。
- 依赖方向单向成立：`checkpoint.service → checkpoint-capture → checkpoint-util` · `model-sync.service → model-sync-parse` · `call-resolver → gateway → stages` · `http-request.tool → http-request.outcome` · `agent-verify.tool → agent-verify-outcome` · `tool-forge.tool → tool-forge-ops → tool-forge-spec`（回指仅 `import type`）。
- 相关测试：checkpoint **11 文件 / 81 例** · tool-forge + 相关 **4 文件 / 41 例** · agent-loop-split **10/10** 全绿。
