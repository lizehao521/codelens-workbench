# 轮 48 · token 数值口径读侧收口（试用探测）+ 死方法废弃 + 治理 P2 判据转正 · 执行文档

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。模式：混合（互审诊断 → 2a 修复·精炼·增强）。
> 轮次：48。基线（开工实测）：typecheck 0 / build 0 / 全量 **526 文件·1588 suites·4072 用例全绿** / 棘轮 1259/1259 / selfcheck 12/12 / env 85=85 / arch PASS / reanchor 771=771（drift 0 / added 0）。
> 写范围：server/src、server/tests、docs（未写 `.self-upgrade` / `.env` / `codelens-run` / `server/candidates`）。
> 写前备份：`codelens-run/backups/20261224-*`（逐文件时间戳 `.bak`）。

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/agent/trial-health.service.ts:235-236`（`readUsage`） | 试用探测**直读**上游响应 `res.json().usage`（不经 adapter），仍只判 `typeof usage.prompt_tokens === 'number' ? … : 0` → 负值 / `1e999`（JSON.parse → **Infinity**）原样进 `state.tokens` | **假绿**：R45–R47 立起的「有限非负」口径没覆盖试用探测面。`GET /agent/trial-status`（`AgentController.trialStatus` → `trialUpstream.health.tokens`）把**负 token 账**吐给前端；Infinity 经 `res.json()` 变成 **null** → client 类型契约 `tokens: { promptTokens: number; completionTokens: number }` 在 number 位置收到 null（`api-agent.ts:36`） | 复用 R47-C2 口径模块 `finiteTokenCount(v, 0)`（有限非负）：非法当「没给」→ 0 |
| **A2** | `server/src/services/agent/review.service.ts:207-236`（`ReviewService.listByRun`） | **0 引用死方法**：全仓 `listByRun` 命中 8 处，7 处在 checkpoint 仓储（同名不同类）+ 1 处就是定义本身；`server/tests` / `client/src` / `scripts` / `docs` / `candidates` 全 **0 命中**（连 protected 测试也没用）。扫描器的 `classMethodWiring` 只覆盖 `server/src/repositories` 12 类，**漏网** | **空转**：`agent_reviews` 写侧有账（`persist` 每次复核落库），读侧方法却没人用 → 注释宣称「供测试/报告查询」是**假背书**（B3）；删/留都无法从全量回归看出差别 | 精炼·废弃单：删方法 + 删注释（零行为变化：0 引用） |
| **A3** | `server/src/services/judge/insight.ts:164-189`（**protected**） | `aggregateDeepUsage` 读解码快照 `deep.usage` 无 finite / 非负守卫：负值被 `prompt + completion > 0` 门挡在 totals 外，却**无条件** `bucket.promptTokens += prompt` → **totals ≠ Σ byModel**；Infinity → `totalTokens` 序列化 null；非数字字符串走 `+=` 拼串 | 假绿 / 同源两套口径 | **不立项**（protected 文件：`src/services/judge/insight.ts` 在 D4 名单 → 只登记，不动刀） |
| **A4** | `server/src/services/judge/stats.ts:96-97`（**protected**） | `tokensOf` 只判 `Number.isFinite` 不判非负：`-5` 进桶/合计 → 可把一周 token 合计拉低甚至为负 | 假绿 | **不立项**（protected，只登记；R47 剩余风险 3 已登记，本轮沿用） |
| **A5** | `server/candidates/*`（候选池，**非写范围**） | 候选池自检（`vitest.candidates.config.ts`，474 例）：**11 失败 + 9 空壳文件**（7 个 `No test suite found` + 2 个 import 失效：`failure-attribution.js` / `project-instructions.js`）；失败面：a14 决策期望 `deny≠ask`、a15 B-F2 `0≠1`、a17 路径拼接 `C:\C:\…`、a43 `403≠400/200`、sys-exec truncated 期望 `security` 分类 | 池读数已不可信（草案腐化）；不进全量 → 不阻塞产品门禁 | 登记；本轮**只转正池内已绿**的 P2 治理判据（C3，7/7 绿） |
| **A6** | `server/src/services/agent/token-estimator.ts:68-70`（`occupancyRatio`） | `if (contextWindow <= 0) return 0` 漏 NaN（`NaN <= 0` 为 false → `estimated / NaN` → 返回 **NaN**）；调用处 `NaN > 0.75` 为 false → 压缩分支静默不进，SSE `occupancy: NaN` → JSON null | 低（当前 `contextWindow` 来自静态能力表/DB number，构造上难出 NaN）→ 只登记，不立项（避免无证据动刀） | 登记（后续若出现 NaN 来源再立项） |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `trial-health.service.ts::readUsage` 的脏数字分支 | **0 判据**：protected `tests/trial-resilience.test.ts` 只钉正值 `{prompt_tokens: 3, completion_tokens: 1}` 与「无 usage → tokens: null」；负值 / `1e999` / 字符串 无判据 | 不可验证 = 默认可疑 | 与 A1 同单：新判据文件 5 例 |
| **B2** | 治理 P2 拦截面：`createMonotonicApplyHookFromJudgeRepo`（enforce 两阶段）/ `rollbackByVersion` / `createHeldoutShadow` 组合根 | **全量常驻判据 0 覆盖** —— 只有候选池草案 `server/candidates/heldout-p2-intercept.guard.candidate.ts`（`candidates/**` 被主配置 exclude，不进全量回归）。火线（enforce 回滚 / 组合根 env 闸）断了全量回归**不会红** | 判据裸奔（只存不验）→ R46 剩余风险 5 的建议至今未落地 | 与 C3 同单：转正 7 例常驻判据（异步等待改**轮询**去 flake；代码零改动） |
| **B3** | `review.service.ts:207` 注释「供测试/报告查询」 | 注释宣称的消费者不存在（0 引用，A2）→ 注释成为「假接线」 | 伪装的被用 | 与 A2 同单：连注释一起删 |

### 闸三问

- **A1 / B1** → 判据=新 `server/tests/trial-health-usage-finite.test.ts`（5 例：负值 → 0 / `1e999`→Infinity → 0 / 非数字·缺失 → 0 / 正常值零漂移 / 无 usage 仍 null）；闸门=`TrialHealthService.readUsage`（试用探测结果的唯一入口 → `/agent/trial-status` 的 `trialUpstream.health.tokens`）；账本=**不适用** · 理由：`state.tokens` 只活在内存诊断态，不落库/不记账。
- **A2 / B3** → 判据=全仓引用计数（`listByRun` 除定义外在 src/tests/client/scripts/docs 全 0 命中）+ 基线对照（全量 4072 用例逐例同绿）；闸门=typecheck + build + protected `tests/review.service.test.ts` / `tests/review-facts-projection.test.ts`；账本=**不适用** · 理由：无记账路径变化（只是删死代码）。
- **B2** → 判据=新 `server/tests/heldout-p2-intercept-guard.test.ts`（7 例：P2-1 钉住版本探针 2 例 / P2-2 幂等回滚 1 例 / P2-3 enforce reject→回滚 + accept·undecidable 保留 + observe 零副作用 3 例 / P2-5 组合根 env 闸 1 例）；闸门=`monotonicGate` enforce 两阶段（`runtime.ts:301`）+ `createHeldoutShadow`（`runtime.ts:273`）+ `rollbackByVersion`（`monotonic-gate.ts:265`）；账本=**不适用** · 理由：本轮只把已有行为的判据转正，不改行为/不改账。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R48-C1** | 修复 | 空转 A1 / 裸奔 B1 | `server/src/services/agent/trial-health.service.ts:235-236`（+ `usage-number.ts` 注释一行）+ 新 `server/tests/trial-health-usage-finite.test.ts` | N/A（非新功能） | 判据=新 5 例；闸门=试用探测 usage 入口；账本=不适用（内存诊断态） | 新 5 例红→绿 + protected `tests/trial-resilience.test.ts` 零回归 | `codelens-run/backups/20261224-045844-126161__…trial-health.service.ts.bak` | **验收绿** |
| **R48-C2** | 精炼 | 空转 A2 / 裸奔 B3 | `server/src/services/agent/review.service.ts:206-236` | N/A | 判据=0 引用证据；闸门=typecheck + build + protected review 判据；账本=不适用 | 删方法后 typecheck/build 0 错、全量用例数 −0 / 全绿（零行为变化） | `codelens-run/backups/20261224-045907-803717__…review.service.ts.bak` | **验收绿** |
| **R48-C3** | 增强 | 裸奔 B2 | 新 `server/tests/heldout-p2-intercept-guard.test.ts`（源：`server/candidates/heldout-p2-intercept.guard.candidate.ts`，候选文件不动） | N/A | 判据=新 7 例；闸门=monotonicGate enforce / rollbackByVersion / createHeldoutShadow；账本=不适用 | 新 7 例全绿 + 与原候选 7 例同覆盖（异步等待改轮询） | 新文件（无旧内容） | **验收绿** |
| **R48-C4** | 增强（文档面 · 0 src） | 交付定义 | 本执行文档 / 主日志轮 48 段 / `CAPABILITY-LEDGER.md` / 探针自删 | N/A | 判据=三处落盘 + 探针 0 残留；闸门=账本；账本=本文件 + CAPABILITY-LEDGER | 三处落盘 + `docs/review/_tmp48-*` 自删 | 同源 `.bak` | **验收绿** |

---

## ③ 执行（逐张红→绿）

### R48-C1（修复 · 试用探测 usage 读侧有限非负）

- **红**：`cd server && node node_modules/vitest/vitest.mjs run tests/trial-health-usage-finite.test.ts` → **exit 1**，5 tests / **2 failed**：`expected { promptTokens: -5, completionTokens: -1 } to deeply equal { promptTokens: 0, completionTokens: 0 }`；`expected { promptTokens: Infinity, completionTokens: 2 } to deeply equal { promptTokens: 0, completionTokens: 2 }`（3 passed：非数字、正常值、无 usage 零漂移）。
- **改**：`trial-health.service.ts` — 新增 `import { finiteTokenCount } from '../../providers/usage-number.js'`；`readUsage` 两行改 `finiteTokenCount(usage.prompt_tokens, 0)` / `finiteTokenCount(usage.completion_tokens, 0)` + R48-C1 注释 4 行（文件 **243 → 248 行**，≤300 未越线）；`usage-number.ts` docblock 补「R48-C1：试用探测读侧复用」2 行。
- **绿**：同命令 → **exit 0，5/5 passed**；protected `tests/trial-resilience.test.ts` **23/23** 零回归（合计 28 passed）。

### R48-C2（精炼 · 删除 0 引用死方法 `ReviewService.listByRun`）

- **证据（0 引用）**：全仓 `listByRun` 命中 8 处 → 7 处是 checkpoint 仓储（同名不同类）+ 1 处定义本身；`server/tests` / `client/src` / `scripts` / `docs` / `server/candidates` 全 **0 命中**（含 protected `tests/review.service.test.ts` / `tests/review-facts-projection.test.ts`）。
- **改**：`review.service.ts` 删 `listByRun` 方法 30 行（−820 B）+ 模块 docblock 补 R48-C2 一行（说明删了与为何删）；`agent_reviews` 写侧（`persist`）与 db-maintenance 保留期不动。
- **等价验收**：`tsc --noEmit` 0 / `tsc` 0；protected `tests/review.service.test.ts` **6/6** + `tests/review-facts-projection.test.ts` **10/10** 零回归；全量 **528 文件·1595 suites·4084 用例全绿**（用例数 = 基线 4072 + 新增 12，**无一条因本单增减**）。

### R48-C3（增强 · 治理 P2 拦截判据转正）

- **候选源**：`server/candidates/heldout-p2-intercept.guard.candidate.ts`（候选池自检 7/7 绿，已实跑：`vitest run --config vitest.candidates.config.ts candidates/heldout-p2-intercept.guard.candidate.ts` → 7 passed）——候选池被主配置 `exclude: ['candidates/**']`，不进全量回归。
- **改**：新增 `server/tests/heldout-p2-intercept-guard.test.ts`（7 例，**代码零改动**）：P2-1 探针执行器 2 例（`POLICY_VERSION_NOT_FOUND` 抛错 + 三判据读数 `toolSuccessRate 0.5 / tokensUsed 15`；缺省 assess → `semanticScore` 数字或 null 走 U4）；P2-2 `rollbackByVersion` 幂等回滚 1 例（回滚 = 前滚新版本 v2→v3；再次按 v2 无动作）；P2-3 enforce 两阶段 3 例（reject → 异步回滚到 v3 且 `evaluations=[2]`；accept/undecidable → fail-open 保留 v2；observe → 细判 0 次）；P2-5 组合根 1 例（`HELDOUT_SHADOW` 未开 → `undefined`；开且无 key → `undecidable` + `HELDOUT_U1`；finally 清 env）。
- **去 flake**：异步等待从候选稿的固定 `setTimeout(5)` 换成 `waitUntil(check, 1000ms)` 轮询（+ 一拍 `tick(20)` 兜误回滚窗口）——断言口径不变，只改等待方式。
- **绿**：`tests/heldout-p2-intercept-guard.test.ts` → **exit 0，7/7 passed**。

---

## ④ 验收（守护门禁表 · 均已实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 通过 | **0** |
| 全量回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round48-vitest.json`（cwd=server） | **528 文件 / 1595 suites / 4084 用例全绿**（基线 526/1588/4072 + 新 2 文件·7 suites·12 例：5 + 7）；**本轮新红 0**；既有红 0 | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85 OK | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1261/1261 达标 · 0 越线**（+2 新判据文件；trial-health 248/300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 465 / exports 1171 / dead 3 / endpoints 105·36 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **771** / 现扫 **773**；drift 0 / missing 0 / **added 2**（`tests/heldout-p2-intercept-guard.test.ts`、`tests/trial-health-usage-finite.test.ts`）→ 提案待 guardian `--apply` | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动文件全集 10 条>` | **0/10 命中 protected** | **0** |
| 候选池自检（诊断） | `node node_modules/vitest/vitest.mjs run --config vitest.candidates.config.ts …`（cwd=server） | 212 suites / 474 用例（463 pass / 11 fail / 9 空壳文件）→ 登记（非产品门禁） | 1（池内草案腐化，非本轮引入） |
| 探针自删 | `node -e fs.unlinkSync` `docs/review/_tmp48-grep.mjs` / `_tmp48-scan.json` / `_tmp48-candidates.json` | 已删（`left` 空） | **0** |

**自用确认**：N/A（修复 / 精炼 / 增强 · 非新功能）。本轮判据即自用痕迹：`trial-health-usage-finite.test.ts`（5）+ `heldout-p2-intercept-guard.test.ts`（7）随全量回归常驻。

---

## 能力账本更新（本轮已落）

- 文首「最近扫描」追加一行：试用探测 usage 读侧（R48-C1）+ 全量读数 528/1595/4084。
- §4 四行：扫描器自证 / vitest 汇总 / reanchor（771→773，added 2）/ check-protected 0/10。
- §5 轮 48 段（三条变更 + 读数）。
- §6 维护条目：R48-C1 / R48-C2 / R48-C3（各一条）。
- 主日志 `RSI-REVIEW-LOG-NEW.md` 轮 48 段（镜像）。

---

## 收口总结

轮 48 收了三件事（同一主题「tooken / 治理」下的三个面）：

1. **R48-C1（修复）**：R45–R47 的「有限非负」口径把最后一块**未保护**的 usage 读侧补齐——试用探测 `TrialHealthService.readUsage` 改走 `finiteTokenCount(v, 0)`：负值 → 0、`1e999`（Infinity）→ 0，`/agent/trial-status` 的 `trialUpstream.health.tokens` 不再吐负 token 账 / null（client 类型契约被破）；红→绿 5 例；protected `trial-resilience` 23 例零回归。
2. **R48-C2（精炼）**：`ReviewService.listByRun` 是**全仓 0 引用**的死方法（连 protected 测试也不用），连注释「供测试/报告查询」都是假背书 → 删除（−30 行）；typecheck/build 0 错、protected review 16 例零回归、全量用例数无增减（零行为变化）。
3. **R48-C3（增强）**：把 R46 剩余风险 5 的建议落地——治理 P2 拦截面（monotonicGate enforce 两阶段 / `rollbackByVersion` / `createHeldoutShadow` 组合根）此前**只有候选池草案**（不进全量回归 = 判据裸奔）→ 转正 7 例常驻判据，异步等待改轮询去 flake，代码零改动。

**读数**：typecheck 0 / build 0 / 全量 **528·1595·4084 全绿（新红 0 · 既有红 0）** / env 85=85 / arch PASS / 棘轮 **1261/1261 · 0 越线** / selfcheck **12/12** / reanchor **771→773（added 2，提案待 guardian）** / check-protected **0/10**。

## 剩余风险

1. **protected 读侧未动（只登记）**：`judge/insight.ts::aggregateDeepUsage`（负值只被 totals 的 `>0` 门挡掉却进 byModel → totals ≠ Σ byModel；Infinity → `totalTokens` null；字符串 `+=` 拼串）、`judge/stats.ts::tokensOf`（只 finite 不 nonneg）→ 两者在 D4 protected 名单，本轮**不改**；要动须 guardian 受控变更。
2. **候选池腐化（非写范围）**：`server/candidates` 474 例 / 11 fail + 9 空壳（7 个 `No test suite found`、2 个 import 失效）+ 5 个断言漂移（a14 / a15 / a17 / a43 / sys-exec）→ 池读数不可信；`server/candidates` 不在写范围，登记待后续（或由 guardian 清理）。
3. **`occupancyRatio` 的 NaN 窗（A6，只登记）**：`contextWindow` 为 NaN 时 `NaN <= 0` 为 false → 返回 NaN（压缩分支静默不进、SSE occupancy→null）；当前构造上难出 NaN，未立项；若后续 `resolveContextWindow` 出现 NaN 来源须立刻补闸。
4. **`agent_reviews` 仍为「只写不读」**：`listByRun` 删后该表只剩 persist 写侧 + db-maintenance 保留期；复核明细目前无读侧入口（run report 的复核开销走 `runState` 而非该表）→ 若要做「复核明细回读」须立**新功能单**（带入口 + 自用回路）。
5. **adapter 仍顶格 710/710**：本轮不动 adapter（只改 `usage-number.ts` 注释与 `trial-health`）；下轮动 adapter 须先腾行。
6. **D4 待重锚**：新增 2 判据文件 → `reanchor --check` added 2；本轮不写 `.self-upgrade/`，由 guardian 确认后 `--apply`（771 → 773）。
7. **无新导出**：`finiteTokenCount` 由 trial-health 复用，exports 1171 不变、dead 仍 3（全 protected）。

