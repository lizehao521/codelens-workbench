# X2L 2b 重构级方案 · 评审文档（三组 19 条 · 轮 66 审核采纳）

> **文档元信息**
> - 版本：v1.1（评审定稿 · 轮 67 同步）· 日期：2026-12-26 · 状态：**评审通过（19/19 采纳）** · 轮 67 同步结论：19/19 一致 + 2 处行数读数修订（C10 / C13）+ 0 代码改动（见 §八）
> - 评审范围：立单 `docs/review/round62-gate-debt-clear.md` 的 19 条 X2L-cross-hotspot（在范围内，不含 protected 7 + desktop 1）
> - 汇总来源：`docs/review/round66-x2l-refactor-plan-draft.md`（方案初稿）· `docs/review/round66-x2l-plan-audit.md`（对账报告）· 守护独立复验 `docs/review/_guardian66-gate-probe.json`
> - 落地轮次：轮 62 → 63 → 64 → 65（清债）· 轮 66（审核采纳）

---

## 一、评审结论摘要

| 项 | 结论 |
|---|---|
| **采纳结果** | 19/19 全部采纳：**一致采纳 16 · 方案偏差 1（C7 函数名）· 代码缺口 2（A1·C11 新模块 0 findings）** |
| **清债效果** | X2L-cross-hotspot **27 → 8**（= protected 7 + desktop 1 不可改边界）；19 条在范围内全部归 0 |
| **gate** | 回归 **74 → 70**（新增 0 / 阻断 0）· X2L 8 · 674 文件 / total 1241 finding（P1 70 / P2 227 / P3 944） |
| **测试** | 全量 server **556 文件 / 1673 suites / 4258 例**全绿 + client **70 / 184 / 360** 全绿；typecheck ×2 + build exit 0 |
| **门禁** | 行数 **1301/1301**（豁免 89）· D4 **801/801 drift 0** · protected **0/5**（本轮改动）· env 86=86 · arch 2.78.0 · scan 12/12 |
| **9 新模块** | `checkpoint-capture` / `checkpoint-util` / `model-sync-parse` / `call-resolver-stages` / `call-resolver-gateway` / `http-request.outcome` / `agent-verify-outcome` / `tool-forge-spec` / `tool-forge-ops` —— **全部 0 findings** |

---

## 二、三组方案汇总

### A 组 · checkpoint（4 条）

| # | 条目（symbol · 当前行） | 改动文件 | 目标形态 | 对账结果 |
|---|---|---|---|---|
| A1 | `capture` · 351-395 | `checkpoint.service.ts` + **新** `checkpoint-capture.ts`（164 行）+ **新** `checkpoint-util.ts`（96 行） | capture ≤60 行 / cyc ≤15；service ≤1437；新模块 ≤300 且 0 findings；2 处空 catch 补留痕 | **代码缺口 → 已修**（cyc10/45 行达标；`storeCandidate` 6→1 参数、`sha256File` for-await 流式后 0 findings） |
| A2 | `restore` · 431-465 | `checkpoint.service.ts` | ≤40 行 / cyc ≤15；helper `deleteCreatedFiles` / `restoreManifestEntries` / `buildFileFilter` | 一致采纳（cyc11/35 行） |
| A3 | `captureAfter` · 511-570 | `checkpoint.service.ts` | ≤90 行 / cyc ≤15 / chain ≤5；helper ×5 + 谓词 | 一致采纳（cyc14/60 行/chain 0） |
| A4 | `walk` · 817-852 | `checkpoint.service.ts` | depth ≤3 / cyc ≤15；抽 `pushDirOrSkip` | 一致采纳（depth3/cyc8） |

### B 组 · model-sync（2 条）

| # | 条目（symbol · 当前行） | 改动文件 | 目标形态 | 对账结果 |
|---|---|---|---|---|
| B1 | `fetchOnce` · 76-101 | `model-sync.service.ts` + **新** `model-sync-parse.ts`（95 行） | ≤40 行 / cyc ≤15 / depth ≤3；service ≤673；parse ≤300 且 0 findings | 一致采纳（cyc4/26 行；`attemptFetchWithRetries` 6 / `attemptFetch` 9） |
| B2 | `probeProviderModels` · 277-309 | `model-sync.service.ts` | cyc ≤15 / depth ≤3；抽 `probeViaModelsEndpoint`（返回 `{results, done}`） | 一致采纳（cyc10/depth3；回退语义逐字保留） |

### C 组 · agent-loop（13 条）

| # | 条目（symbol · 当前行） | 改动文件 | 目标形态 | 对账结果 |
|---|---|---|---|---|
| C1 | `runLoop` · 490-496 | `agent-loop.service.ts` + `agent-loop-split.test.ts`（判据同步） | 只留编排 ≤20 行 / cyc ≤5；文件 ≤1543；8 方法 | 一致采纳（cyc2/7 行；判据 10/10） |
| C2 | `resolve` · 76-90 | `call-resolver.ts`（127 行）+ **新** `call-resolver-stages.ts`（240）+ **新** `call-resolver-gateway.ts`（260） | ≤40 行 / cyc ≤15 / depth ≤3；单向 resolver → gateway → stages | 一致采纳（cyc5/15 行；无环） |
| C3 | `runNativeTurn` · 69-132 | `native-channel.ts` | cyc ≤15 / depth ≤3 / ≤90 行；3 helper；保留 async | 一致采纳（cyc7/64 行） |
| C4 | `runReactTurn` · 173-177 | `react-channel.ts` | depth ≤3 / ≤90 行；3 helper；互斥 if | 一致采纳（5 行编排） |
| C5 | `merge` · 151-199 | `adapt-merge.service.ts` | cyc ≤15；dup-block 0；empty-catch 0；6 私有方法 | 一致采纳（cyc7/49 行） |
| C6 | `evaluateInner` · 245-267 | `heldout-service.ts`（298 行） | cyc ≤15 / chain ≤5；≤300；4 helper + 谓词 | 一致采纳（cyc8/23 行） |
| C7 | `handler` · 191-218 | `agent-verify.tool.ts` + **新** `agent-verify-outcome.ts`（145） | ≤40 行 / cyc ≤15；新模块 ≤300 且 0 findings | **方案偏差 → 已修方案**（实际 6 函数带 `Outcome` 后缀；代码本身达标 cyc11/28 行） |
| C8 | `handler` · 109-174 | `fs-list.tool.ts` | cyc ≤15 / depth ≤3 / ≤90 行；`!` 守卫；promise-catch 留痕；3 helper | 一致采纳（cyc15/66 行） |
| C9 | `handler` · 119-142 | `http-request.tool.ts`（188 行）+ **新** `http-request.outcome.ts`（236） | ≤40 行 / cyc ≤15；`!`→0；empty-catch 0；dead-top-level 0 | 一致采纳（cyc7/24 行） |
| C10 | `walkFiles` · 239-279 | `sandbox-walk.ts`（279 行） | 外层 ≤90；内层 cyc ≤15 / depth ≤4 / ≤90；4 helper + WalkCtx | 一致采纳（外层 41 行；walkDir cyc12） |
| C11 | `handler` · 76-92 | `tool-forge.tool.ts`（93 行）+ **新** `tool-forge-spec.ts`（163）+ **新** `tool-forge-ops.ts`（193） | ≤40 行 / cyc ≤15；新模块 ≤300 且 0 findings；re-export 保 import 面 | **代码缺口 → 已修**（`runForgeUse` 递归、`validateForgeSpec` cyc 19→8 后 0 findings） |
| C12 | `DataZone` · 71-127 | `DataZone.tsx`（127 行） | `DataZone` 函数 ≤90 行；抽 `LocalDataSection` | 一致采纳（函数 57 行；口径澄清：按函数而非文件） |
| C13 | creator · 246-277 | `serverSessionStore.ts`（282 行） | creator ≤90 行；7 action 顶层化 | 一致采纳（creator 32 行） |

---

## 三、依赖顺序

### 3.1 组内顺序（已落地）

```
A 组：A4 walk → A1 capture（含「内联→越线→拆模块」两次迭代）→ A2 restore → A3 captureAfter
B 组：B1 fetchOnce（解析原语先落 model-sync-parse）→ B2 probeProviderModels
C 组：C1 runLoop（阻断优先）→ C3/C4/C8/C5/C6/C10/C12/C13（小体量单维度）
     → C7/C11（中体量；C11 slack 0 先验证「拆新模块 + re-export」）
     → C9/C2（大体量：cyc53 最大头 / 需 2 模块防环）
```

### 3.2 跨组顺序

```
C 组（agent-loop 主干，C1 阻断优先）
  ↓（「拆新模块」模式成熟）
A 组（checkpoint：slack 3 + 11 文件 81 测试，语义最敏感）
  ↓（解析原语复用）
B 组（model-sync：边缘路径收尾）
```

**理由**：① 阻断优先（C1 越线 exit 1）；② 先验证模式再动高依赖面（C11 slack 0 先证「拆模块 + re-export」）；③ 主干 → 敏感 → 边缘；④ import 方向约束（C2 在 gateway/stages 之后；C9 在 outcome 之后）。

### 3.3 import 方向实核（全部单向，无环）

| 链路 | 实核 |
|---|---|
| `checkpoint.service → checkpoint-capture → checkpoint-util` | ✓（capture 对 service 仅 `import type`；util 不反向） |
| `model-sync.service → model-sync-parse` | ✓ |
| `call-resolver → call-resolver-gateway → call-resolver-stages` | ✓（stages 0 依赖） |
| `http-request.tool → http-request.outcome` | ✓（对 transport 仅 `import type`） |
| `agent-verify.tool → agent-verify-outcome` | ✓ |
| `tool-forge.tool → tool-forge-ops → tool-forge-spec` | ✓（tool 侧 re-export 保测试 import 面） |

---

## 四、验证矩阵（统一口径 · 每条必过）

| 判据 | 通过线 | 实测 |
|---|---|---|
| scoped X2L | 该文件 X2L 1 → 0 | 19/19 归 0（24 文件合扫 X2L 0） |
| 规则不增 | 逐规则 ≤ baseline | 一致（合扫 73 → 69，恰消 4 条新模块 findings） |
| typecheck | server + client exit 0 | ✓ |
| 相关测试 | checkpoint 11/81 · call-resolver 6/52 · http-request 7/41 · tool-forge 4/41 · agent-verify 11 · model-sync 3/16 | 全绿 |
| 行数 | 存量 ≤ ceiling；增量 ≤300；缩到 ≤300 移除豁免 | 1301/1301（豁免 89） |
| 全量 | server 4258 / client 360 | ✓ |
| 静态门禁 | env 86=86 · arch 2.78.0 · scan 12/12 · D4 801/801 drift 0 · protected 0/N | ✓ |
| gate | ≤ 基线回归 / 新增 0 / 0 阻断 | 70 / 0 / 0 |

**语义等价说明（19 条共用）**：判定顺序不变 / 返回值逐字不变 / 错误码与文案逐字不变 / 并发语义不变（`L2Q-await-in-loop` 保留）/ 日志不含敏感值。

---

## 五、评审发现与修正

| # | 类型 | 条目 | 发现 | 修正动作 | 结果 |
|---|---|---|---|---|---|
| 1 | 方案偏差 | C7 | 初稿函数名漏 `Outcome` 后缀（实际 `invalidPackageOutcome` 等 6 个 + `verifyFailureOutcome`） | 修订方案初稿（C7 行 + C12 口径澄清 + 追加采纳记录段） | 已修（方案 v1.0 定稿） |
| 2 | 代码缺口 | A1 | `checkpoint-capture.storeCandidate` 6 参数（many-params）+ `checkpoint-util.sha256File` 循环 await | 参数对象化（6→1）；改 `for await` 文件流（仍 64KB 串行） | 2 条 findings → 0 |
| 3 | 代码缺口 | C11 | `tool-forge-ops.runForgeUse` 循环 await + `tool-forge-spec.validateForgeSpec` cyc 19 | 步进改递归 `runForgeSteps`；抽 `validateForgeSteps`（cyc 19→8） | 2 条 findings → 0 |
| 4 | 口径澄清 | C12 | 「≤90 行」歧义（文件 127 行 vs 函数 57 行） | 明确按**函数**口径（对应 evidence `lines106`） | 已澄清 |

**修正后合扫**：24 文件 **73 → 69 findings**（恰消 4 条）· X2L 0 · 9 新模块全 0 findings · gate 回归 diff **removed 4 / added 0 / count-changed 0**。

---

## 六、风险与边界

1. **protected 7 + desktop 1**（X2L 8）：`services/eval/suites.ts` · `services/judge/*` 3 · `services/rsi/generation-evidence.test.ts` · `services/rsi/rsi-bridge.service.ts` ×2 · `desktop/main.cjs` —— 只登记不豁免，本方案不覆盖。
2. **在范围剩余非 X2L 存量**（不在 19 条内，按清债单排队）：`checkpoint.resolveSafeSource` cyc16 · `checkpoint.prune` 空 catch · `sandbox-walk.isUtf8Prefix` 空 catch / `isBinaryFile` catch-swallow · `model-sync.processModelsListResponse` cyc27/depth4/params7 · `model-sync` boolean-chain ×2。
3. **gate 余 70 回归**：前轮既有存量；`scripts/review/review-baseline.json` 立场不重锚（既有债每轮可见）。
4. **行号漂移**：方案条目 `file:line` 为开工 evidence，后续再拆分仍以 **symbol** 为准。
5. **回滚**：仓库无 `.git`，按 `codelens-run/backups/` 时间戳 `.bak` 还原。

---

## 七、评审签署

| 项 | 内容 |
|---|---|
| 评审结论 | **通过（19/19 采纳）** |
| 评审依据 | 逐条对账表（audit §1）+ 守护独立复验（`_guardian66-*`：server 4258 / client 360 / gate 70/0 / D4 801/801 / protected 0/5） |
| 待办 | ① protected 7 + desktop 1 另立单（guardian）；② 在范围剩余非 X2L 存量按清债单排队；③ gate 余 70 回归继续排队 |
| 版本记录 | v1.0（2026-12-26）评审定稿 · v1.1（2026-12-26 · 轮 67 同步：C10 279 行 / C13 282 行读数修订 + §八 同步记录）· 关联 `round66-x2l-refactor-plan-draft.md` / `round66-x2l-plan-audit.md` |

---

## 八、同步记录（轮 67 · 评审文档 ↔ 代码/账本）

> 轮次 67（执行指令：同步评审文档，不重做 19 条）· 方式：19 条逐条对账（symbol 为准）+ 关键读数复跑 + import 声明核 + 评审发现落地核。
> 证据：`_r67_probe.mjs`（行数 wc -l 口径）· `_r67_metrics.mjs`（同 `ast.mjs` 口径）· `_r67_scoped_before.json`（24 文件复扫）· `round67-gate-probe.json`（全量 gate）· `round67-vitest.json` / `round67-client-vitest.json`（全量复跑）。

### 8.1 三类分类

| 分类 | 数量 | 明细 | 处置 |
|---|---|---|---|
| **一致（无需动作）** | 19 条 + 6 读数 + 6 依赖 + 4 发现 | 见 8.2 / 8.3 / 8.4 | 归档 |
| **文档需更新** | **2 处** | C10 `sandbox-walk.ts` 278 → **279 行**；C13 `serverSessionStore.ts` 281 → **282 行** | 已修订（本文件 v1.1） |
| **代码需更新** | **0 处** | 文档声称已达成项实测全部达成；`server/src` / `client/src` 0 改动 | 无需动作 |

### 8.2 19 条条目复核（symbol · 当前行号 · 目标形态）

- **A 组（4/4 一致）**：`capture` 351-395（cyc10/depth2/lines45）· `restore` 431-465（cyc11/lines35；helper `deleteCreatedFiles` 1135 / `restoreManifestEntries` 1173 / `buildFileFilter` 1094）· `captureAfter` 511-570（cyc14/lines60/chain 0；helper ×5）· `walk` 817-852（cyc8/depth3；`pushDirOrSkip` 803）；`checkpoint.service.ts` 1297 ≤1437 · `checkpoint-capture.ts` 164 · `checkpoint-util.ts` 96（≤300）· 0 findings；2 处空 catch 留痕（capture:40 / capture:49 `console.debug`）。
- **B 组（2/2 一致）**：`fetchOnce` 76-101（cyc4/depth1/lines26；`attemptFetchWithRetries` 104 cyc6 / `attemptFetch` 127 cyc9）· `probeProviderModels` 277-309（cyc10/depth3；`probeViaModelsEndpoint` 315 返回 `{results, done}`，成功 `done:true`、auto 失败 `done:false` 回退 chat）；`model-sync.service.ts` 624 ≤673 · `model-sync-parse.ts` 95 · 0 findings。
- **C 组（13/13 一致）**：`runLoop` 490-496（cyc2/lines7；1541 ≤1543；8 方法齐；`agent-loop-split.test.ts` **10/10**）· `resolve` 76-90（cyc5/depth2/lines15；127 ≤450；stages 240 / gateway 260）· `runNativeTurn` 69-132（cyc7/lines64；3 helper；async-without-await 1/文件）· `runReactTurn` 173-177（lines5；3 helper；3 互斥 if）· `merge` 151-199（cyc7/lines49；dup-block 0 / empty-catch 0；6 helper）· `evaluateInner` 245-267（cyc8/depth1/lines23；298 ≤300；4 helper + `isFiniteNumber`）· agent-verify `handler` 191-218（cyc11/lines28；6 `Outcome` 函数 + `verifyFailureOutcome`；outcome 145 · 0 findings）· fs-list `handler` 109-174（cyc15/depth2/lines66；`!` 守卫；close 留痕；3 helper）· http-request `handler` 119-142（cyc7/lines24；188 行；outcome 236 · 0 findings；`!` 0；empty-catch 0；dead-top-level 0）· `walkFiles` 239-279（cyc3/lines41；`walkDir` cyc12/depth3；4 helper + `WalkCtx`；文件 **279** 行 —— 文档原文 278 已改）· tool-forge `handler` 76-92（cyc8/lines17；93 行；spec 163 / ops 193 · 0 findings；re-export `validateForgeSpec` / `validateReferences` / `composeLesson`）· `DataZone` 71-127（57 行；`LocalDataSection` 14-69；文件 127）· creator 246-277（32 行；7 action 顶层化；文件 **282** 行 —— 文档原文 281 已改）。

### 8.3 关键读数复核（本轮实跑）

| 读数 | 评审文档 | 本轮实测 | 判定 |
|---|---|---|---|
| X2L | 8 | **8**（= protected 7 + desktop 1） | 一致 |
| gate | 70 回归 / 0 阻断 · 674 文件 / 1241 finding（P1 70 / P2 227 / P3 944） | **PASS · 70 / 0** · 674 / 1241（P1 70 / P2 227 / P3 944） | 一致 |
| scoped 24 文件 | 69 findings · X2L 0 | **69**（P1 2 / P2 31 / P3 36）· X2L 0；与轮 66 收口 removed 0 / added 0 | 一致 |
| 9 新模块 | 全部 0 findings | **9/9 = 0** | 一致 |
| 全量测试 | server 556 / 1673 / 4258 + client 70 / 184 / 360 | **556 / 1673 / 4258（0 failed）+ 70 / 184 / 360（0 failed）** | 一致 |
| 相关测试分组 | checkpoint 11/81 · call-resolver 6/52 · http-request 7/41 · tool-forge 4/41 · agent-verify 11 · model-sync 3/16 | **逐组复算一致**（轮 65 口径文件组；agent-loop-split 10/10） | 一致 |
| 行数 | 1301/1301（豁免 89） | **1301 扫 / 1301 达标 / 0 越线（豁免 89）** | 一致 |
| D4 | 801/801 drift 0 | **801 / 801 · drift 0 / missing 0 / added 0** | 一致 |
| protected | 0/5（轮 66 改动） | **轮 66 改动 5 源文件 0/5**；轮 67 改动文件 0 命中（baseline 801 条） | 一致 |
| env / arch / scan | 86=86 · 2.78.0 · 12/12 | **86=86 · 2.78.0 · 12/12** | 一致 |

### 8.4 依赖（6/6）与评审发现（4/4）

- **依赖方向（import 声明实核）**：① `checkpoint.service → checkpoint-capture → checkpoint-util`（capture 回指 service 仅 `import type`；util 0 反向）· ② `model-sync.service → model-sync-parse`（parse 只 import schema）· ③ `call-resolver → call-resolver-gateway → call-resolver-stages`（stages 不反向 import；无环）· ④ `http-request.tool → http-request.outcome`（outcome 对 transport 仅 `import type`）· ⑤ `agent-verify.tool → agent-verify-outcome`（outcome 回指 tool 仅 `import type`）· ⑥ `tool-forge.tool → tool-forge-ops → tool-forge-spec`（spec 不 import ops；tool re-export 保 import 面）—— **全部单向无环**。
- **评审发现 4 条**：① C7 方案偏差 → `round66-x2l-refactor-plan-draft.md` 已修（`invalidPackageOutcome` 等 6 函数名 + `verifyFailureOutcome`）· ② A1 代码缺口 → `storeCandidate` params 6→1、`sha256File` `for await`，2 findings → 0 · ③ C11 代码缺口 → `runForgeSteps` 递归（ops）+ `validateForgeSpec` cyc 19→8（spec 拆 `validateForgeSteps`），2 findings → 0 · ④ C12 口径澄清 → 按 `DataZone` 函数口径（57 行；文件 127 行）已写入方案。**4/4 落地**。
- **行数口径说明（本次 2 处修订的根源）**：轮 65 方案对「末行无换行」的 5 个文件按带换行口径计数（少 1）：`sandbox-walk.ts` 279→记 278 · `serverSessionStore.ts` 282→记 281 · `adapt-merge.service.ts` 254→记 253 · `agent-verify.tool.ts` 225→记 224 · `model-sync.service.ts` 624→记 623。本评审文档引用了前两处 → 已按 `wc -l` 实测修订；其余三处本文件未引用行数（不动）。

### 8.5 结论

- **同步后版本**：v1.1（2026-12-26）—— 只改 2 处行数读数 + 追加本段；19 条条目、读数、依赖、发现逐字保持。
- **未改代码**：`server/src` / `client/src` 0 触碰；D4 drift 0；行数 1301/1301；gate 70 / 0 不变。
- **归档**：`CAPABILITY-LEDGER.md`（「X2L 2b 评审文档 v1.0」锚点）+ `RSI-REVIEW-LOG-NEW.md` 轮 67 节 + 本段。
