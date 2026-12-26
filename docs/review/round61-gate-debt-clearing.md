# 轮 61 · gate 债务清债执行（存量 X2L-cross-hotspot 68 → 27 · -41 · gate 70 回归 / 0 阻断）· 混合（互审诊断 → 2a 修复·精炼）

> 主输入（靶区单）：`docs/review/round61-gate-debt-clear.md`（商汤小浣熊立单，2026-12-25 · 68 条）。
> 主文档：本文件；产物：`docs/review/round61-gate-probe.json` · `docs/review/round61-vitest.json` · `docs/review/round61-client-vitest.json` · `docs/review/_r61_scoped_*.json`（逐组 scoped 复扫）· `CAPABILITY-LEDGER.md`。
> 写范围（实改）：`server/src` 31 文件 + `client/src` 6 文件（共 37 源文件）；**未写**：`scripts/`、`scripts/review/review-baseline.json`、`docs/review/gate-debt.json`（R56 台账）、`docs/review/repro/manifest.json`、`.self-upgrade/`、`.env*`、`desktop/`（写范围外）、`server/tests/`（0 改动 / 0 新增判据文件）。
> 写前备份：`codelens-run/backups/` 逐文件 `.bak`（本轮 37 源文件 + 账本 1 份，共 40+ 份，时间戳 `2026-12-25T15-11…` ~ `2026-12-25T15-29-45-959Z__CAPABILITY-LEDGER.md.bak`）。
> 对标素材：DeepSource 健康仪表盘（只 flag 不修 / baseline 豁免）→ CodeLens 不照抄：**存量不豁免**（R58 差距 16 立场延续），逐条消 A 或消 B 清到 0。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问）

### 0. 开工基线（实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck server | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| typecheck client | **exit 0** | 同上（cwd=client） |
| gate 基线探针（轮 60 终态） | **PASS exit 0：71 回归 / 0 阻断**（665 文件 / 1446 finding：P1 156 / P2 271 / P3 1019） | `docs/review/round60-gate-probe.json` |
| X2L 计数 | **68**（散 56 文件） | 同上 |
| 行数棘轮 | 1292/1292 达标 / 0 越线（存量豁免 91 件） | `node scripts/check-file-size.mjs` |
| D4 体检 | 基线 801 / 现扫 801；drift 0 / missing 0 / added 0 | `node scripts/reanchor-baseline.mjs --check` |
| protected 核对（56 靶文件） | **6/56 文件命中 protected → 7 条热点不可改** | `docs/review/_r61_protected.mjs` |
| 全量测试（轮 60 终态） | 556 文件 / 1673 suites / 4258 例全绿 | `docs/review/round60-vitest.json` |
| client（轮 60 终态） | 70 文件 / 184 suites / 360 例全绿 | `docs/review/round60-client-vitest.json` |

**68 条属实确认**：逐条核对 `round60-gate-probe.json` 的 X2L 68 条 (file, line, symbol, evidence) 与执行单表格一致（误差 0）。
**X2L 判据口径**（`scripts/review/cross-review.mjs`）：同一函数区间内同时命中 A 方向（logic→quality）与 B 方向（quality→logic）即热点（P1）；**消 A 或消 B 任一即不再是热点**。
**可达上限**：68 − 7（protected：`services/eval/suites.ts` 1 · `services/judge/*` 3 · `services/rsi/generation-evidence.test.ts` 1 · `services/rsi/rsi-bridge.service.ts` 2）− 1（`desktop/main.cjs` 写范围外）= **60 可达**。
**行数天花板约束**（硬）：`client` 4 文件 slack=0（ToolApprovalBar 410/410 · ModelMarket 528/528 · ProviderZone 422/422 · api-rsi 519/519）；mcp-manager 357/358 · path-jail 356/357 · checkpoint 1434/1437 · model-sync 668/673 · agent-loop 1511/1543；其余按 300 行限（context-manager.service 293 → 299）。

### 1. 双清单

#### 方向一（外循环：以代码逻辑审质量 → 空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| A1 | 22 处 `L2Q-empty-catch`（11 个热点函数内） | catch 体 0 语句，异常被静默吞（`rsi-apply:261` · `monotonic-gate:250` · `mcp-manager:184/256` · `model-sync:244/639` · `baseline-verifier:127` · `redline-verifier:39` · `workbench-verifier:162/185` · `effect-preview:205/255` · `test-run:228/229` · `build-info:53/93` · `json-repair:44/107` · `eval-propose:56/155`） | 失败被当成功路径：诊断/清理/落盘失败无痕迹，排障无信号（P1） | 补可审计留痕（`console.warn/debug` 摘要，不打印令牌/响应体），原注释语义保留，不改业务分支（R59 统一处置） |
| A2 | 13 处 `L2Q-promise-catch-swallow`（10 个热点函数内） | `.catch(() => {})` / `.catch(() => null)` / `.catch(() => undefined)` 把失败静默转成功（AppShell:82 · AgentWorkbench:213 · ToolApprovalBar:96 · ProviderZone:224 · api-rsi:490 · probe-tool-support:80 · agent-loop:953 · model-sync:435 · checkpoint:1081/1208/1274 · fs-read:46/148 · agent-finish:114） | 下游看到假成功；「晚到 reject」语义只靠空箭头表达（P2） | 具名留痕（`console.debug/warn` 摘要），**返回语义逐字保持**（null / undefined / void） |
| A3 | 6 处 `L2Q-sort-no-comparator` / 1 处 `L2Q-reduce-no-initial` / 2 处 `L2Q-parseint-no-radix` | `[...].sort()` 默认字典序（policy-diff:40 · permission-contract:78/193/205/248 · fs-glob:130 · json-format:38）· `candidates.reduce(fn)` 无初值（shadow-verdict.parser:71）· `parseInt(x)` 无 radix（ModelMarket:310/318） | 数字序/空数组 TypeError/0x 歧义（P2/P3） | 补 `(a,b)=>(a<b?-1:a>b?1:0)`（与默认字符串 sort 逐值等价）· reduce 补首元素初值 · `parseInt(x, 10)` |
| A4 | 14 处 `L2Q-async-without-await`（5 个热点函数内） | `async` 无 `await`：测试 mock ×3（context-manager.service.test:97/123/147）· controller ×2（rsi-reflection:36/80）· 同步 IIFE（agent-finish:120）· tool handler ×4（json-format:72 · rsi-exec:34 · time-now:31 · eval-propose:129）· 内层匿名（agent-finish） | 调用方误以为做了异步编排；异常变 rejected promise（P3） | 去 `async`（返回 Promise 的保持契约：controller 改 `void`；time-now 抽 `computeTimeNow` + `Promise.resolve().then`） |
| A5 | `L2Q-await-in-loop`（22 个热点函数） | 循环内 `await`：流式读/重试/串行落盘（checkpoint ×4 · model-sync ×2 · agent-loop · call-resolver · native-channel · react-channel · agent-verify · fs-list · http-request · sandbox-walk · tool-forge · adapt-merge · heldout · review · rate-limit · DataZone · serverSessionStore · path-jail） | 串行延迟/并发语义（P2，多数为语义必须） | 本轮**不做主攻**（语义必须）；改用「消 B」路径（见 B1–B3）或递归化（path-jail） |

#### 方向二（内循环：以代码质量审逻辑 → 裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| B1 | `Q2L-non-null-assertion`（6 处，5 个热点） | `!` 隐藏 null 分支：security-pattern:69/79 · rsi-exec:63（`sysExecTool.handler!`，而 `ToolDefinition.handler` 本非可选）· eval-propose:169（`staged!`）· checkpoint:985（`runs[i]!`）· context-manager:250（`rows[anchorIdx]!`） | 编译器放弃判空，运行期错位难查（P3） | 守卫替代：`?? ''` / `?.` / 去冗余 `!` / `runs.slice(0, overflow)` |
| B2 | `Q2L-deep-nesting`（2 处热点） | rate-limit withLock maxDepth=4（for→catch→if→if）· review.service review maxDepth=4（for→for→catch→三元） | 嵌套 >4 层分支组合难心算（P3） | 抽 `breakStaleLock` / 抽 `errorMessage`（深度 4 → 3，语义逐字不变） |
| B3 | `Q2L-long-line` / `Q2L-high-cyclomatic` / `Q2L-duplicate-block`（3 处热点） | context-manager:282（293 字符单行）· json-format handler cyc=16（阈值 16，差 1）· path-jail nearestExistingAncestorAsync 重复块（sync/async 前奏 3 语句） | 单行压缩语义 / 圈复杂度越线 / 复制粘贴漂移（P3） | 拆行 · 抽 `modeSummary`（cyc 16 → 14）· for(;;) 改递归 `climbAncestorAsync`（消 A 顺带） |
| B4 | 7 处 protected 热点（6 文件） | `eval/suites.ts`（promotedSuites）· `judge.deep-target` · `judge.deep` · `judge.service` · `rsi/generation-evidence.test.ts` · `rsi-bridge.service.ts` ×2 | D4 尺子：protected 不可改 | **登记不豁免**（不动 protected 文件；交 guardian 立单） |
| B5 | 1 处写范围外热点 | `desktop/main.cjs:328` createMainWindow（A=promise-catch-swallow · B=long-function） | 本轮写范围不含 `desktop/` | 登记（写范围外，另轮/另授权） |

### 2. 闸三问（逐项）

- **A1** → 判据 = scoped `--files` 复扫（12 文件 `L2Q-empty-catch` 12 → 0）+ 全量 `--gate` 复读；闸门 = `cross-review --gate`（failOn P0/P1）+ 守护门禁链；账本 = `CAPABILITY-LEDGER.md` 轮 61 行 + `docs/review/round61-gate-probe.json`。
- **A2** → 判据 = scoped 复扫（10 文件 `L2Q-promise-catch-swallow` 13 → 0）+ `--gate`；闸门 = 同上；账本 = 同上。
- **A3** → 判据 = scoped 复扫（`L2Q-sort-no-comparator` 6 → 0 · `L2Q-reduce-no-initial` 1 → 0 · `L2Q-parseint-no-radix` 2 → 0）+ `--gate`；闸门 = 同上；账本 = 同上。
- **A4** → 判据 = scoped 复扫（`L2Q-async-without-await` 14 → 0）+ time-now 24 例判据复跑 + 全量 4258 例；闸门 = typecheck（server/client）+ `--gate`；账本 = 同上。
- **A5** → 判据 = 不适用（本轮不做主攻）；闸门 = `--gate` 复读确认不新增；账本 = 剩余风险登记。
- **B1–B3** → 判据 = scoped 复扫对应规则归 0 + `--gate` 复读（X2L 归 0）；闸门 = `--gate`；账本 = 同上。
- **B4 / B5** → 判据 = `check-protected` 0/37 命中（证明未触碰 protected）+ `reanchor --check` drift 0；闸门 = D4 体检；账本 = 本文件 ④ 剩余风险 + 账本口径边界行。

---

## ② 立项（变更单表）

> 混合模式（§4）：**2a 诊断 → 2a 修复·精炼**（本轮无 2b 重构 / 无 2c 新功能：只做消 A / 消 B 的最小等价改动，不改外部可观察行为）。
> 一张单只做一件事：C1 空 catch 留痕 / C2 promise-catch 留痕 / C3 三小规则消 A / C4 async 去 async + 消 B / C5 收尾 4 热点。

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R61-C1** | 修复 | 空转 A1 | 12 文件（`server/src` 11 + eval-propose）· 22 处空 catch | catch 体 0 语句 → 补 `console.warn/debug` 摘要（不打印敏感值），注释语义保留 | scoped：12 文件 `L2Q-empty-catch` **12 → 0**；X2L **15 → 4**（11 个热点清零）；`--gate` 新回归 0 | 判据=scoped+gate；闸门=`--gate`；账本=ledger 轮 61 | 写前 `.bak`（`2026-12-25T15-11-57-929Z__…`） | **验收绿** |
| **R61-C2** | 修复 | 空转 A2 | 10 文件（client 5 + server 5）· 13 处 `.catch` | `.catch(() => {})` / `() => null` / `() => undefined` → 具名留痕，返回语义逐字保持 | scoped：`L2Q-promise-catch-swallow` **13 → 0**；X2L 19 → 8（10 个热点清零）；`--gate` 新回归 0 | 同上 | 同上（`…T15-13…`） | **验收绿** |
| **R61-C3** | 修复 / 精炼 | 空转 A3 | 5 文件 · sort 6 处 / reduce 1 处 / parseInt 2 处 | 默认字典序 → 显式码元 comparator；reduce 补首元素初值；`parseInt(x, 10)` | scoped：三条规则 **6/1/2 → 0**；X2L 5 → 0（5 热点清零）；`--gate` 新回归 0 | 同上 | 同上 | **验收绿** |
| **R61-C4** | 修复 / 精炼 | 空转 A4 · 裸奔 B1 | 9 文件（含 3 测试文件） | 去 `async`（返回 Promise 契约保持）+ 消 B（non-null ×5 · long-line 1 · high-cyclomatic 1） | scoped：`L2Q-async-without-await` **14 → 0** · `Q2L-non-null-assertion` 9 → 0（本组）· `Q2L-long-line` 1 → 0 · `Q2L-high-cyclomatic` 1 → 0；X2L 16 → 4（11 热点清零）；`--gate` 新回归 0 | 同上 | 同上 | **验收绿** |
| **R61-C5** | 修复 / 精炼 | 空转 A4 · 裸奔 B2/B3 | 4 文件（time-now · rate-limit · path-jail · review.service） | time-now 抽 `computeTimeNow`（消 async）；rate-limit 抽 `breakStaleLock`（深度 4→3）；path-jail 递归 `climbAncestorAsync`（消 await-in-loop）；review 抽 `errorMessage` + 去 `!` | scoped：X2L **4 → 0**；`--gate` 新回归 0；time-now 判据 24 例全绿 | 同上 | 同上 | **验收绿** |

**等价 / 零行为变化论证**

1. **空 catch 补留痕（C1）**：只加一条 `console.warn/debug`（错误摘要，`String(err)` 或 `err.message`），不改任何分支/返回值；原注释「为何可忽略」保留 → 只是不再静默。R59 统一处置同型。
2. **promise-catch-swallow（C2）**：`.catch(() => null)` → `.catch((err) => { console.debug(…); return null; })`（返回 null 不变）；`.catch(() => {})` → `.catch((err) => { console.debug(…); })`（仍 void）；`.catch(() => undefined)` → `.catch((err) => { console.debug(…); })`（仍 undefined）。`stat/lstat/json/close` 失败路径的返回值逐字保持。
3. **sort comparator（C3）**：`Array.prototype.sort()` 默认 = 转字符串后按 UTF-16 码元比较；`(a, b) => (a < b ? -1 : a > b ? 1 : 0)` 对字符串逐值等价（不用 `localeCompare`：locale 相关，不等价）。
4. **reduce 初值（C3）**：`candidates.length === 0` 已在前面 early-return → `const [first, ...rest] = …; if (first === undefined) return …; rest.reduce(fn, first)` 与无初值 reduce（首元素作累加器、从下标 1 起）**逐值等价**。
5. **parseInt radix（C3）**：`parseInt(x, 10)` 锁十进制（输入是 `type="number"` 的值，无 0x/0 前缀场景，行为不变）。
6. **去 async（C4）**：
   - 测试 mock `vi.fn(async () => '…')` → `vi.fn(() => '…')`：`deps` 为 `any`，`await '…'` 等价（ContextManager 只 `await this.deps.summarize(...)`）。
   - controller `async …(): Promise<void>` → `…(): void`：路由 `(req, res) => controller.method(req, res)` 不消费返回 Promise（Express 接受 void）。
   - `void (async () => {…})()` → `void (() => {…})()`：整段已包 try/catch，无 await，异常仍在 catch 内（不再变 unhandled rejection，更严）。
   - time-now：主体抽 `computeTimeNow`，handler 改 `(args) => Promise.resolve().then(() => computeTimeNow(args))` —— 返回仍 `Promise<ToolOutcome>`；**抛错仍走 rejection**（与原 async 语义一致）；24 例判据复跑全绿。
7. **消 B（C4/C5）**：`lines[i]!` → `lines[i] ?? ''`（i < length 恒有值）· `m[0]!` → `(m[0] ?? '')` · `sysExecTool.handler!` → `sysExecTool.handler`（类型本就必填）· `staged!.implPath` → `staged?.implPath ?? '(未生成)'`（该三元分支仅 accepted 时求值，staged 必非空）· `runs[i]!.run_id` → `runs.slice(0, overflow)` 逐项等价 · `rows[anchorIdx]!` → `rows[anchorIdx]?.content ?? null`（anchorIdx=-1 时同为 null）· `breakStaleLock` 与 `errorMessage` 是**原样搬迁**（判定顺序不变）· `modeSummary` 三形态文案逐字保留（cyc 16 → 14）· path-jail `for(;;)` → 递归：命中即返回 / 到根返回 target / 否则上溯，**逐分支等价**（外层 `nearestExistingAncestorAsync` 去 `async` 后返回类型仍 `Promise<string>`）。

---

## ③ 执行（五类变更 · 逐张单红→绿）

### 2a 修复·精炼（R61-C1 ~ R61-C5）

**R61-C1（空 catch 补可审计留痕）** — 12 文件 / 22 处
- 改法示例：`} catch { /* 基线检查失败不阻断主流程 */ }` → `} catch (err) { console.warn('[rsi-apply] 基线检查异常（不阻断主流程）:', err instanceof Error ? err.message : String(err)); }`。
- 红→绿：改前 12 文件 X2L **15** → 改后 **4**（清零 11：rsi-apply · monotonic-gate · mcp-manager · model-sync probeModelAvailability · baseline-verifier · redline-verifier · workbench-verifier · effect-preview · test-run · build-info · json-repair）。
- **当场抓到的 3 个新回归**（scoped 复扫 `--files`）：`Q2L-deep-nesting` mcp-manager / eval-propose / json-repair（`err instanceof Error ? … : …` 三元在嵌套 catch 里 +1 深度）→ 3 文件摘要改 `String(err)`（无分支）→ 复扫 **regressions 0**。

**R61-C2（promise-catch-swallow 具名留痕）** — 10 文件 / 13 处
- 改法示例：`res.json().catch(() => null)` → `res.json().catch((err) => { console.debug('[model-sync] 模型列表响应非 JSON，按格式异常处理:', String(err)); return null; })`；`void abortAgentRun(sessionId).catch(() => undefined)` → `.catch((err) => { console.debug(…); })`；`reissueApproval(...).catch(() => { /* 注释 */ })` → 单行 `.catch((err) => console.debug(…))`（ToolApprovalBar slack=0：3 行 → 1 行，-2 行）。
- 红→绿：scoped 10 文件 X2L **19 → 8**（清零 10：AppShell · AgentWorkbench · ToolApprovalBar · ProviderZone · api-rsi · probe-tool-support · agent-loop executeToolRound · model-sync processModelsListResponse · checkpoint resolveSafeSource · fs-read）；`L2Q-promise-catch-swallow` 13 → 0。

**R61-C3（sort / reduce / parseInt 消 A）** — 5 文件
- 红→绿：scoped X2L **5 → 0**（ModelMarket · permission-contract · shadow-verdict.parser · fs-glob · policy-diff）；`L2Q-sort-no-comparator` 6 → 0 · `L2Q-reduce-no-initial` 1 → 0 · `L2Q-parseint-no-radix` 2 → 0。

**R61-C4（async-without-await 去 async + 消 B）** — 9 文件
- 红→绿：scoped X2L **16 → 4**（清零 11：context-manager.service compact · context-manager.service.test ×3 · agent-finish · security-pattern · eval-propose · json-format · rsi-exec · rsi-reflection · checkpoint prune）；`L2Q-async-without-await` 14 → 0 · `Q2L-non-null-assertion` 9 → 0（本组）· `Q2L-long-line` 1 → 0 · `Q2L-high-cyclomatic` 1 → 0。

**R61-C5（收尾 4 热点）** — 4 文件
- time-now：`handler: async (args) => {…}` → 抽 `computeTimeNow(args): ToolOutcome` + `handler: (args) => Promise.resolve().then(() => computeTimeNow(args))`（+`ToolOutcome` 类型导入）。红→绿：X2L 1 → 0；`L2Q-async-without-await` 1 → 0；判据 24 例全绿（`time-now-large-offset-invalid-date` 6 · `tools-selftest` 10 · `governance-budget-enablement` 5 · `governance-denial-mapping` 3）。
- rate-limit：抽 `breakStaleLock(lock)`（锁残留判定原样搬迁）→ withLock `maxDepth 4 → 3`。红→绿：X2L 1 → 0；`Q2L-deep-nesting` 1 → 0；`L2Q-empty-catch` 6 → 5。
- path-jail：`for(;;)` → `climbAncestorAsync` 递归（外层去 `async` 保持 `Promise<string>`）。红→绿：X2L 1 → 0；`L2Q-await-in-loop` 3 → 2；`Q2L-duplicate-block` 5 → 3。
- review.service：catch 内三元抽 `errorMessage`（深度 4 → 3）+ `CHECKERS[dim]!` 去 `!`。红→绿：X2L 1 → 0；`Q2L-deep-nesting` 1 → 0；`Q2L-non-null-assertion` 1 → 0。
- **当场抓到的 1 个新回归**：path-jail 外层 `async` 无 await → `L2Q-async-without-await` 0 → 1 → 去外层 `async` → 复扫 **regressions 0**。

### 新发回归处置表（不放过）

| 新发 | 规则 | 位置 | 处置 | 复扫 |
|---|---|---|---|---|
| catch 内三元 +1 深度 | Q2L-deep-nesting（P3） | mcp-manager · eval-propose · json-repair | 摘要改 `String(err)`（无分支） | 归 0 ✓ |
| 外层 async 无 await | L2Q-async-without-await（P3） | path-jail `nearestExistingAncestorAsync` | 去 `async`（返回类型 `Promise<string>` 保持） | 归 0 ✓ |

### 治理口径零侵入（核对）

`scripts/` 0 改动 · `scripts/review/review-baseline.json` 0 改动（不重锚）· `docs/review/gate-debt.json`（R56 台账）0 改动 · `docs/review/repro/manifest.json` 0 改动 · `.self-upgrade/` 0 改动 · `desktop/` 0 改动 · `server/tests/` 0 改动（0 新增判据文件）。

---

## ④ 测试备注（目的 / 运行方式 / 预期结果）

| 判据 | 目的 | 运行方式 | 预期结果（实测） |
|---|---|---|---|
| 全量 server vitest（556 / 1673 / 4258） | 防回归（37 源文件改码） | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round61-vitest.json` | **4258 passed / 0 failed**（实测 success:true） |
| 全量 client vitest（70 / 184 / 360） | 防回归（6 client 文件） | `cd client && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round61-client-vitest.json` | **360 passed / 0 failed**（实测） |
| time-now 判据 24 例 | 抽 `computeTimeNow` 后 handler 行为不变 | `cd server && npx vitest run tests/self-upgrade/time-now-large-offset-invalid-date.test.ts tests/tools-selftest.test.ts tests/governance-budget-enablement.test.ts tests/governance-denial-mapping.test.ts` | 24/24 绿（实测） |
| 读账本判据 20 例 | 账本更新不破判据 | `cd server && npx vitest run tests/persona-codelens.test.ts tests/scripts/scan-capabilities.test.ts` | 20/20 绿（实测） |
| `cross-review --gate` | 闸门复读（failOn P0/P1） | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round61-gate-probe.json` | exit **0**；**70 回归 / 0 阻断**（轮 60：71/0；新增 0 / 消解 1） |
| scoped `--files` 逐组复扫 | 改动文件 0 新回归 + 热点归 0 | `node scripts/review/cross-review.mjs --files <改动文件…> --json docs/review/_r61_scoped_*.json --quiet` | 6 组全部 **regressions 0**；X2L 逐组下降 |
| 行数棘轮 | 天花板不越线 | `node scripts/check-file-size.mjs` | **1292/1292 达标 / 0 越线**（exit 0） |
| D4 体检 | 未触碰 protected | `node scripts/reanchor-baseline.mjs --check` | 801/801；drift 0 / missing 0 / added 0（exit 0） |
| protected 核对 | 37 改动文件全 free | `node scripts/review/check-protected.mjs <37 文件>` | **0/37 命中**（exit 0） |

---

## ⑤ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R61-C1 | 轮 61 | 修复 | 空转（L2Q-empty-catch 11 热点） | 12 文件 22 处空 catch 补可审计留痕（`console.warn/debug` 摘要）；3 个新发 deep-nesting 当场改 `String(err)` | — | **验收绿** |
| R61-C2 | 轮 61 | 修复 | 空转（L2Q-promise-catch-swallow 10 热点） | 10 文件 13 处 `.catch` 具名留痕，返回语义逐字保持 | — | **验收绿** |
| R61-C3 | 轮 61 | 修复 / 精炼 | 空转（sort 3 · reduce 1 · parseInt 1 热点） | 5 文件：显式码元 comparator 6 处 · reduce 补初值 · parseInt radix 10 | — | **验收绿** |
| R61-C4 | 轮 61 | 修复 / 精炼 | 空转（async-without-await 5 热点）· 裸奔（non-null 等 6 热点） | 9 文件：去 async（mock ×3 / controller ×2 / IIFE / 3 handler 类）· 消 B（non-null 5 · long-line 1 · high-cyclomatic 1） | — | **验收绿** |
| R61-C5 | 轮 61 | 修复 / 精炼 | 空转 + 裸奔（收尾 4 热点） | time-now 抽 `computeTimeNow` · rate-limit 抽 `breakStaleLock` · path-jail 递归 · review 抽 `errorMessage` + 去 `!`；1 个新发 async 回归当场修 | — | **验收绿** |

**对账读数（改前 → 改后）**：X2L-cross-hotspot **68 → 27**（-41）· P1 **156 → 94**（-62）· P2 **271 → 247**（-24）· P3 **1019 → 998**（-21）· total **1446 → 1339**（-107）· gate 回归 **71 → 70**（新增 0 / 消解 1）· 阻断 **0 → 0** · 全量 server **556 / 1673 / 4258**（全绿）· client **70 / 184 / 360**（全绿）。

**剩余 X2L 27 条**（不豁免，登记排队）：protected 7（`services/eval/suites.ts` 1 · `services/judge/*` 3 · `services/rsi/generation-evidence.test.ts` 1 · `services/rsi/rsi-bridge.service.ts` 2）+ 写范围外 1（`desktop/main.cjs`）+ 在范围内待清 19（DataZone · serverSessionStore · agent-loop runLoop · call-resolver · native-channel · react-channel · adapt-merge · heldout-service · model-sync ×2 · checkpoint ×4 · agent-verify · fs-list · http-request · sandbox-walk · tool-forge）。

---

## 守护门禁表（命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck server | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 无输出（通过） | **0** |
| typecheck client | `node node_modules/typescript/bin/tsc --noEmit`（cwd=client） | 无输出（通过） | **0** |
| build server | `node node_modules/typescript/bin/tsc`（cwd=server） | 无输出（通过） | **0** |
| 全量测试 server | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round61-vitest.json`（cwd=server） | 556 文件 / 1673 suites / **4258 passed** / 0 failed | **0** |
| 全量测试 client | 同上（cwd=client → `round61-client-vitest.json`） | 70 文件 / 184 suites / **360 passed** / 0 failed | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 键 = README 86 项 · 独立读取键 1 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 1292 文件 / 1292 达标 / 0 越线 | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 12/12 PASS（注册 30 · 路由 27/27 · 调度 8 · CLI 76 · 接线 468 · 导出 1179/死 3） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 801/801；drift 0 / missing 0 / added 0 | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <37 文件>` | 0/37 命中 protected | **0** |
| gate 探针 | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round61-gate-probe.json` | **PASS**：70 回归 / 0 阻断 · X2L 27 | **0** |

## 能力账本更新（CAPABILITY-LEDGER.md）

- 4 锚点（`_r61_apply_ledger.mjs`，写前备份 `2026-12-25T15-29-45-959Z__CAPABILITY-LEDGER.md.bak`）：① 最近扫描行前置轮 61 段（X2L 68→27 · gate 70/0 · 全量 4258）② 全量测试行补「轮 61 清债 0 新增判据文件」③ §4 新增 R61 行（改码 37 文件 · 验收证据 · 自用）④ §6 新增轮 61 段（消 A/消 B 口径 · 行数天花板 · 新发回归当场修 · protected/desktop 登记）。
- 账本判据复跑：`tests/persona-codelens.test.ts` 3 + `tests/scripts/scan-capabilities.test.ts` 17 → **20/20 绿**。

## 收口总结

- 本轮把存量 **X2L-cross-hotspot 68 处（56 文件）清到 27**（**-41 / -60.3%**），可达 60 中清 41（68.3%）；**消 A 37 处 · 消 B 4 处**（部分为 A/B 双消）。
- 全部改动是**最小等价改动**：空 catch/promise-catch 补留痕不改分支、sort 补 comparator 逐值等价、reduce 补初值逐值等价、去 async 保持 Promise 契约、消 B 用守卫替代 `!` / 抽 helper 降深度与圈复杂度。
- **零新回归**（gate 回归 71 → 70，新增 0 / 消解 1）；`--gate` exit 0 保持；全量 server 4258 + client 360 全绿；行数棘轮 1292/1292；D4 801/801 drift 0 added 0；protected 0/37；治理口径 0 侵入。
- 过程中抓到的 **4 个新发点**（3 deep-nesting + 1 async-without-await）全部当场修 + 复扫归 0（不放过）。

## 剩余风险

1. **27 条 X2L 未清**：protected 7（不可改，交 guardian 立单）· desktop 1（写范围外）· 在范围内 19（多为 `L2Q-await-in-loop` + `Q2L-high-cyclomatic` / `Q2L-long-function` 的语义必须组合，需 2b 重构级改动：checkpoint ×4 · model-sync ×2 · agent-loop runLoop · call-resolver · native-channel · react-channel · adapt-merge · heldout-service · agent-verify · fs-list · http-request · sandbox-walk · tool-forge · DataZone · serverSessionStore）。
2. **`L2Q-await-in-loop`（P2 非阻断）保留在流式/重试/串行落盘循环**（语义必须，非本轮靶区）；本轮只把 path-jail 一处 `for(;;)` 递归化。
3. **既有 70 条 gate 回归**（含 69 条轮 60 前既有 + 0 新增）仍在：非本轮靶区（P2/P3 为主），按清债单继续排队；`review-baseline.json` 未重锚（立场不变）。
4. **行数天花板逼近**：context-manager.service 299/300（余 1）· mcp-manager 357/358 · path-jail 355/357 · checkpoint 1434/1437 · model-sync 670/673 —— 后续改这些文件须先看天花板。
5. **时间戳备份依赖**：仓库无 `.git`，回滚按 `codelens-run/backups/` 时间戳 `.bak` 逐文件还原（本轮 40+ 份）。
