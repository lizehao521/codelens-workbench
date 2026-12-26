# 19 条 X2L · 2b 重构级方案（按 checkpoint / model-sync / agent-loop 分组 · 改动面与依赖顺序）

> **状态**：19 条**已全部落地**（轮 62→63→64→65 清债链，守护独立复验确认：X2L 27 → 8 = protected 7 + desktop 1）。本文件是对照已落地实现的**重构级方案复盘**：分组、2b 改动面、依赖顺序、验证矩阵，供后续同类清债复用。
> **依据**：立单 `docs/review/round62-gate-debt-clear.md`（19 条 file/line/symbol/evidence）· 各轮收口正文 `round62/63/64/65-gate-debt-clearing.md` · 守护探针 `_guardian65-gate-probe.json`（674 文件 / total 1245 / P1 70 / X2L 8 / 74 回归 / 0 阻断）。
> **日期**：2026-12-26（轮 62-65 收口后补录）。

---

## 0. 口径与硬约束（方案前提）

| 项 | 定义 |
|---|---|
| **X2L 判据** | 同一函数区间内同时命中 A（logic→quality）与 B（quality→logic）即热点（P1）；**消 A 或消 B 任一即不再是热点**（`scripts/review/cross-review.mjs`） |
| **2b（重构级）** | 拆 helper / 按阶段拆分 / 提前 return 消嵌套 / 守卫替代 `!` / 布尔链具名谓词 / 长行拆分；**不改外部可观察行为**（错误码、SSE 帧形状、观察语、返回字段逐字不变） |
| **A 侧处理原则** | `L2Q-await-in-loop` 多为流式逐块读 / 串行重试 / 串行落盘（**语义必须**）→ 不改并发语义，**靠消 B 脱钩**；`L2Q-async-without-await`（native/react 通道）按口径保持 1/文件不消；`L2Q-empty-catch` / `L2Q-promise-catch-swallow` 可行处补具名留痕 |
| **行数天花板** | 存量文件「只许缩不许涨」；**增量一律 ≤300**（新模块必须 ≤300，否则再拆）；缩到 ≤300 的存量文件从 `scripts/file-size-baseline.json` 豁免清单移除（棘轮收紧，本轮 91 → 90 → 89） |
| **protected 边界** | protected 7（`services/eval/suites.ts` · `services/judge/*` 3 · `services/rsi/generation-evidence.test.ts` · `services/rsi/rsi-bridge.service.ts` ×2）+ `desktop/main.cjs` 1 → **只登记不豁免，不触碰** |
| **判据同步** | 结构判据（如 `agent-loop-split.test.ts`）随拆分演进**必须同步**，否则假红；改判据文件 → D4 drift → 由 guardian 重锚（本轮 drift 1 已重锚） |
| **import 方向** | 拆分后必须**单向无环**（新模块不得反向 import 回 service；公共原语下沉到不含反向依赖的模块，service 重导出保测试 import 面） |

---

## 1. 三组分组总表（19 条）

| 组 | 条数 | 条目（file:line · symbol · 开工 evidence） | 落地轮次 |
|---|---|---|---|
| **A · checkpoint 组** | 4 | `checkpoint.service.ts:391 capture`（cyc26/lines143 + empty-catch×2）· `:569 restore`（cyc27/lines89）· `:703 captureAfter`（cyc40/lines179 + chain7）· `:1086 walk`（depth5） | 轮 64（C11/C14）· 轮 65（C12/C13） |
| **B · model-sync 组** | 2 | `model-sync.service.ts:75 fetchOnce`（cyc23/depth4/lines95）· `:337 probeProviderModels`（cyc16/depth4） | 轮 65（C9/C10） |
| **C · agent-loop 组** | 13 | `agent-loop.service.ts:484 runLoop`（cyc32/depth4/lines256）· `call-resolver.ts:60 resolve`（cyc29/depth5/lines330）· `native-channel.ts:34 runNativeTurn`（cyc17/depth5/lines91）· `react-channel.ts:89 runReactTurn`（depth4/lines96）· `adapt-merge.service.ts:84 merge`（cyc24 + duplicate-block + empty-catch）· `heldout-service.ts:209 evaluateInner`（cyc22 + chain7，slack 0）· `agent-verify.tool.ts:183 handler`（cyc21/lines106）· `fs-list.tool.ts:29 handler`（cyc28/depth4/lines116）· `http-request.tool.ts:64 handler`（cyc53/lines180 + `!`×19）· `sandbox-walk.ts:142 walkFiles`（外层131 + 内层 cyc28/depth5/lines93）· `tool-forge.tool.ts:210 handler`（cyc27/lines153，slack 0）· `DataZone.tsx:13 DataZone`（lines106）· `serverSessionStore.ts:68 <anonymous>`（lines193） | 轮 62（C1/C2/C3）· 轮 63（C5/C6/C7/C8/C16/C18）· 轮 64（C15/C19）· 轮 65（C4/C17） |

---

## 2. A 组 · checkpoint（4 条）

### 2.1 为什么这组要放最后（依赖顺序理由）
- **slack 最小**：ceiling 1437、开工 1434（余 3）；抽 helper 必然增行 → 必须「拆新模块」才可行（该模式先在 tool-forge 验证）。
- **依赖面最广**：checkpoint 判据 **11 文件 / 81 测试**（capture/restore/prune/evidence/list-limit/retention/trigger/pin-gate/run-resume/runs-audit/disabled-noise），改错代价最高。
- **语义最敏感**：快照正文 = 回滚能力（sha256 闸、kept 语义、空文件合法性、`[skipped n: reason]` 可见性）。

### 2.2 2b 改动面（已落地）

| 条目 | 手法 | 新模块 | 行数/cyc 变化 |
|---|---|---|---|
| `capture`（cyc26/143） | 拆 4 helper（`ensureBlobRoot` / `removeBlobDir` / `storeCandidate` / `recordCapture`）+ 2 处空 catch 补 `console.debug`；首版内联致 1469/1437 越线 → **再抽新模块止血** | `checkpoint-capture.ts`（166 行 · `CaptureCandidate`/`CaptureState` + 4 函数，仅 `import type` 回指 service）· `checkpoint-util.ts`（98 行 · `DEFAULT_LABEL`/`isCredentialPath`/`buildLabel`/`skippedReport`/`bump`/`toPosix`/`sha256File`） | service 1434 → **1297**（≤1437）；capture 143 → ~42 行（cyc 8） |
| `walk`（depth5） | 抽 `pushDirOrSkip` + 分支扁平化（软链/普通文件/目录三类互斥合并） | 同文件 | depth **5 → 3**、cyc 13 → 8、-44 行 |
| `restore`（cyc27/89） | 抽 `deleteCreatedFiles`（cyc9）/ `restoreManifestEntries`（cyc5）/ `buildFileFilter` | 同文件 | cyc **27 → 11**；89 → ~34 行 |
| `captureAfter`（cyc40/179/chain7） | 抽 `buildAfterDiffForEntry` / `buildCreatedDiff` / `insertCreateOnlyRow` + 具名谓词 `isBinaryOrLarge` / `renderEntryDiff` | 同文件 | cyc **40 → 13**；179 → ~60 行；chain **7 → 0** |

### 2.3 A 组内顺序
`walk`（最小、depth 单点）→ `capture`（先内联再抽模块，验证行数止血路径）→ `restore`（cyc 单点）→ `captureAfter`（cyc+chain 双点，最大）。
**理由**：先做单维度（depth/cyc）验证模式，再做多维（cyc+chain）最大头；`capture` 的「内联→越线→抽模块」是本组唯一需要两次迭代的，放第二个以尽早暴露行数风险。

---

## 3. B 组 · model-sync（2 条）

### 3.1 为什么这组放最后（收尾）
- 边缘路径（上游模型同步 / 能力探测），非请求主链；slack 3（670/673）。
- 依赖面小：**3 文件 / 16 测试**（`model-sync.service` / `model-sync.integration` / `providers-registry-merge`）。
- 其「解析纯函数搬新模块」模式与 A 组同构，放在 A 之后可复用。

### 3.2 2b 改动面（已落地）

| 条目 | 手法 | 新模块 | 行数/cyc 变化 |
|---|---|---|---|
| `fetchOnce`（cyc23/depth4/95） | 拆 `fetchOnce`（4）/ `attemptFetchWithRetries`（6）/ `attemptFetch`（7）；解析纯函数外搬 | `model-sync-parse.ts`（95 行 · `normalizeOpenAiModels` 迁出 + `parseSourcePayload` + `describeParseFailure`） | service 670 → **623**（≤673）；depth **4 → 3** |
| `probeProviderModels`（cyc16/depth4） | 抽 `probeViaModelsEndpoint`（返回 `{results, done}`，保「成功/非 auto 失败即止、auto 失败回退 chat」原语义） | 同文件 | cyc **16 → 10 + 8**；depth **4 → 3** |

### 3.3 B 组内顺序
`fetchOnce`（主路径、三阶段拆分范式）→ `probeProviderModels`（回退语义复杂、依赖前者的解析模块）。
**理由**：`fetchOnce` 是 model-sync 的唯一同步入口，先拆它把「重试/解析/落盘」三阶段定型，`probeProviderModels` 再复用 `model-sync-parse.ts` 的解析原语。

---

## 4. C 组 · agent-loop（13 条）

### 4.1 为什么这组放最先
- **阻断优先**：`runLoop` 拆分首版致 `agent-loop.service.ts` 1574/1543 越线 → `check-file-size` exit 1（R62-R1 阻断）→ 必须先压回再谈其余。
- **主干路径**：agent-loop 是请求主链（run → prepareSession → runLoop → runTurn → executeToolRound），全量 4258 例覆盖最密；先稳住主干，后续组的回归信号才干净。
- **判据面**：`agent-loop-split.test.ts`（结构判据）+ `agent-loop-e2e.test.ts` + `agent-loop-extract.test.ts` —— 拆分必须同步结构判据（本轮 10/10 绿）。

### 4.2 2b 改动面（已落地）

| 条目 | 手法 | 新模块 | 行数/cyc 变化 |
|---|---|---|---|
| `runLoop`（cyc32/depth4/256） | 拆 8 私有方法：`resolveThinkingLevel` / `runPreludeSlots` / `buildLoopState` / `emitMeta` / `runTurnLoop` / `prepareTurn` / `adaptThinkingDowngrade` / `dispatchTurn`；`runLoop` 只留编排（8 行）；去 `session!`×2、长行拆 | 同文件（+5 类型 `TurnView`/`ProviderTools`/`PreludeSections`/`TurnPrep`/`LoopState`） | 1574 → **1541**（≤1543）；`runLoop` cyc 32 → ~2；结构判据同步 10/10 |
| `resolve`（cyc29/depth5/330） | 5 类拒绝分支拆阶段函数 + 长行（255 列）拆行；**拆 2 新模块防 import-cycle** | `call-resolver-stages.ts`（240 行 · 参数 JSON/幻觉名/不可用/禁用 + `insertSynthetic`）· `call-resolver-gateway.ts`（260 行 · `grantTarget`/`evaluateGateway`/网关拒绝/熔断/放行） | 445 → **127**；cyc **29 → 5+7**；depth **5 → 1**；依赖单向 `call-resolver → gateway → stages` |
| `runNativeTurn`（cyc17/depth5/91） | 抽 `normalizeNativeFinishReason` / `appendNativeToolCalls` / `finalizeNativeTurn`；保留 `async`（口径） | 同文件 | 132 行；cyc 17 → 4/4/4；depth 5 → ≤3 |
| `runReactTurn`（depth4/96） | 拆 `buildReactMessages` / `streamReactTurn` / `buildReactTurnResult`；嵌套 else-if → 3 个互斥 if | 同文件 | 177 行；depth **4 → 2** |
| `merge`（cyc24 + dup-block + empty-catch） | 抽 6 私有方法（`requireMergeablePlan` / `isConfirmationExpired` / `captureMergeCheckpoint` / `writeMergeEntries` / `verifyMergeEntries` / `rollbackFailedMerge`）；两段 catch 去重；空 catch 补留痕；`many-params` 红→绿（`{error, stage}` 单参） | 同文件 | 253 行；cyc 24 → ≤15；dup-block 1 → 0 |
| `evaluateInner`（cyc22 + chain7，slack 0） | 抽 `resolveTasks` / `collectProbeRuns` / `keysetReason` / `decideVerdict`；`isFiniteNumber` 谓词替代 4 操作数链；同步压注释保 300 | 同文件（slack 0 → 行数中性） | 298/300；cyc 22 → ≤15；chain **7 → 3** |
| `handler`（agent-verify cyc21/106） | 拆 6 纯函数（`invalidPackageOutcome` / `packageNotFoundOutcome` / `packageJsonInvalidOutcome` / `noVerifyPlanOutcome` / `selectVerifyEntries` / `buildVerifyOutcome`） | `agent-verify-outcome.ts`（145 行 · 仅 `import type` 回指） | 295 → **224**；cyc 21 → 9 |
| `handler`（fs-list cyc28/depth4/116） | 抽 `statOrNull` / `registerListEntry` / `scanOneDirectory`；`queue.shift()!` 守卫替代；`close().catch(()=>{})` 具名留痕 | 同文件 | 175 行；cyc 28 → ≤15；depth 4 → ≤3 |
| `handler`（http-request cyc53/180/`!`×19） | 拆 `parseRequestArgs` / `followRedirects` / `buildHttpOutcome`；`last!`×19 → 0（返回 discriminated union）；空 catch 补留痕；删死常量 `DEFAULT_TIMEOUT_MS` | `http-request.outcome.ts`（236 行 · 入参校验/失败形状/响应整形纯函数层，零 I/O） | 287 → **188**；cyc **53 → 6**；`!` **19 → 0**；dead-top-level 0 |
| `walkFiles`（外层131 + 内层 cyc28/depth5/93） | 嵌套生成器整体外搬：`walkDir` / `yieldSymlinkEntry` / `yieldRegularFile` / `relToSandbox` + `WalkCtx`（闭包变量显式化） | 同文件（模块级函数） | 278 行；内层 cyc 28 → ≤15；depth **5 → ≤4** |
| `handler`（tool-forge cyc27/153，slack 0） | 拆 3 操作函数 + 加载器 + 规格纯函数；**re-export 保 import 面**；空 catch 补留痕 | `tool-forge-spec.ts`（153 行 · 规格/校验/替换）· `tool-forge-ops.ts`（186 行 · create/use/recycle/load） | 364 → **93**；cyc 27 → 7 |
| `DataZone`（lines106） | 抽 `LocalDataSection` 子组件（「本机数据」section + clear state 整体外提），JSX 逐字保留 | 同文件（子组件） | 119 → **127**（≤300） |
| `serverSessionStore`（<anonymous> lines193） | 7 个 action 顶层化（`loadListAction`/`selectSessionAction`/`createOnServerAction`/`removeOnServerAction`/`renameOnServerAction`/`refreshDetailAction`/`reconcileAfterRunAction`），creator 只做绑定 | 同文件（模块级函数） | 265 → **281**（≤300） |

### 4.3 C 组内顺序（已落地顺序）
```
① runLoop（先解阻断：拆分 + 压行数 ≤1543 + 结构判据同步）
② 小体量工具/通道（native-channel · react-channel · fs-list · adapt-merge · heldout-service · sandbox-walk · DataZone · serverSessionStore）
③ 中体量（agent-verify · tool-forge[slack 0 → 先验证「拆新模块」模式]）
④ 大体量（http-request cyc53 → 拆 outcome 模块；call-resolver cyc29/330 → 拆 2 模块防环）
```
**理由**：
- `runLoop` 的越线是**硬闸阻断**（exit 1），必须第一个清；顺带把「结构判据同步」流程跑通（后续组无需再试错）。
- ② 组每条 <150 行、单维度（depth 或 lines），用于快速积累「拆 helper 不增行」的手感，并让 gate/scoped 基线保持干净。
- `tool-forge`（slack 0）必须先于 `checkpoint`（slack 3）：用最小文件验证「拆新模块 + re-export 保 import 面」这条唯一可行路径。
- ④ 放最后：`call-resolver` 需要**两个**新模块且依赖单向（`call-resolver → gateway → stages`），是全组唯一有 import-cycle 风险的；`http-request` cyc 53 是最大头，放在拆分范式最成熟时做。

---

## 5. 全局依赖顺序（三组之间）

```
C 组（agent-loop 主干）
  ├─ ① runLoop（阻断优先）
  ├─ ② 通道/工具小件
  ├─ ③ agent-verify / tool-forge（验证「拆新模块」模式）
  └─ ④ http-request / call-resolver（大体量、防环）
        ↓（模式成熟后）
A 组（checkpoint，slack 3 + 11 文件 81 测试）
  ├─ walk → capture（含「内联→越线→抽模块」两次迭代）→ restore → captureAfter
        ↓（解析原语复用）
B 组（model-sync，边缘路径收尾）
  └─ fetchOnce → probeProviderModels
```

**顺序理由汇总**：
1. **阻断优先**：`runLoop` 越线（1574/1543）是 exit 1 硬闸，任何其他组的工作都不能在「闸红」状态下收口。
2. **先验证模式，再动高依赖面**：`tool-forge`（slack 0）先证「拆新模块 + re-export」可行，`checkpoint` 才敢用同一路径（它 slack 只有 3 行且 81 个测试）。
3. **主干 → 边缘**：agent-loop 主链先稳（4258 全量覆盖最密），checkpoint（回滚能力，语义最敏感）次之，model-sync（上游同步，边缘）收尾。
4. **import 方向约束**：C 组内 `call-resolver` 必须在 `gateway`/`stages` 之后落地（单向依赖），`http-request` 必须在 `outcome` 之后；A/B 组的新模块一律 `service → 新模块` 单向。

---

## 6. 验证矩阵（每条统一口径）

| 判据 | 通过线 | 工具 |
|---|---|---|
| scoped X2L | 该文件 X2L **1 → 0** | `cross-review.mjs --files <改动文件> --json _rXX_scoped_*.json --quiet` |
| 规则不增 | 逐规则计数 ≤ baseline（high-cyclo / long-function / deep-nesting / non-null / boolean-chain / long-line / dup-block / many-params / empty-catch / dead-top-level） | 同上 JSON |
| typecheck | server + client exit 0 | `tsc --noEmit` |
| 相关测试 | 该文件判据全绿（checkpoint 11/81 · call-resolver 6/52 · http-request 7/41 · tool-forge 4/36 · agent-verify 11 · model-sync 3/16） | `vitest run <files> --reporter=dot` |
| 行数 | 存量 ≤ ceiling、增量 ≤300；缩到 ≤300 须从 `file-size-baseline.json` 移除（棘轮收紧） | `check-file-size.mjs` + `file-size-ratchet.test.ts` |
| 全量 | server 4258 / client 360 全绿 | `vitest run --reporter=json` |
| 静态门禁 | env 86=86 · arch 2.78.0 · scan 12/12 · D4 801/801 drift 0 · protected 0/N | 对应脚本 |
| gate | ≤ 基线回归 / 新增 0 / 0 阻断 | `cross-review.mjs --gate` |

**语义等价说明模板**（每条改动必须写）：判定顺序不变 / 返回值逐字不变 / 错误码与文案逐字不变 / 并发语义不变（await-in-loop 保留）/ 日志不含敏感值。

---

## 7. 风险与不可改边界

1. **protected 7 + desktop 1**：只登记不豁免，不触碰（本轮 `check-protected` 0/9、D4 drift 0）。
2. **结构判据同步**：`agent-loop-split.test.ts` 类判据随拆分演进必须改，改判据 → D4 drift → guardian 重锚（本轮 1 条，审计行已落）。
3. **行数棘轮是硬闸**：`capture` 首版内联 1469/1437 越线、`call-resolver` 445/450 拆后 128 需移除豁免——两次都证明「先量天花板，再决定同文件抽 helper 还是拆新模块」。
4. **`L2Q-await-in-loop` 保留**：call-resolver 1 / model-sync 2 / checkpoint 11 / http-request 1 均 ≤ baseline（语义必须）。
5. **仓库无 `.git`**：回滚以 `codelens-run/backups/` 时间戳 `.bak` 为准。
6. **gate 回归 74 未达 ≤70**：4 条差值来自轮 64 新模块（`checkpoint-util` await-in-loop · `checkpoint-capture` many-params · `tool-forge-ops` await-in-loop · `tool-forge-spec` high-cyclomatic）；`review-baseline.json` 立场不重锚，后续轮次可清这 4 条。

---

## 8. 复用模板（后续同类清债 6 步）

1. **量**：`cross-review --files` 取 X2L 清单 + 每条 evidence（cyc/depth/lines/params/chain + A/B 规则）。
2. **分组**：按「依赖面 × 语义敏感度 × slack」分三组：主干（先）· 高依赖（中）· 边缘（后）。
3. **排序**：阻断优先 → 模式验证（slack 0 文件）→ 小件批量 → 大体量（防 import-cycle）。
4. **改**：单维度先做（depth / cyc / lines 各一），多维最后；同文件抽 helper 优先，越线才拆新模块（单向 import + re-export 保面）。
5. **验**：每条 scoped 复扫 X2L 0 + 规则不增 + typecheck + 相关测试 + 行数；每批后全量。
6. **收**：结构判据同步 → D4 重锚（guardian）→ 棘轮收紧 → 账本 + 主日志 + 收口正文。
