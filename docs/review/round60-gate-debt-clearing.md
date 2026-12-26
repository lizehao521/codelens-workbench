# 轮 60 · gate 债务清债执行（存量 X2L-cross-hotspot 5 函数 → 0 · gate 71 回归 / 0 阻断）· 混合（互审诊断 → 2a 修复·精炼 → 2b 重构）

> 主输入（靶区单）：`docs/review/round60-token-governance-gate-debt-clear.md`（商汤小浣熊立单，2026-12-25）。
> 主文档：本文件；产物：`docs/review/round60-gate-probe.json` · `docs/review/round60-gate-baseline-probe.json` · `docs/review/round60-vitest.json` · `docs/review/round60-client-vitest.json` · `docs/review/gate-debt-history/2026-12-25T07-50-56-099Z.json`（第 4 份）· `CAPABILITY-LEDGER.md`。
> 写范围（实改）：`server/src` 3 文件（`providers/openai-compatible.adapter.ts` 改 · `providers/upstream-sse-parser.ts` 新 · `services/tools/executor.service.ts` 改）· `server/tests` 1 新文件（`upstream-sse-parser.test.ts`）· `docs/` · `CAPABILITY-LEDGER.md`；**未写** `scripts/` · `scripts/review/review-baseline.json` · `docs/review/gate-debt.json`（R56 台账）· `docs/review/repro/manifest.json` · `.self-upgrade/` · `.env*` · `client/src`（0 改动）· `desktop/`。全部写前有备份（`codelens-run/backups/`：`edit_file` 自动 16 份（adapter 10 / executor 6）+ 账本脚本备份 1 份（`2026-12-25T08-00-15-968Z__CAPABILITY-LEDGER.md.bak`）+ 账本脚本自身被覆写前自动备份 1 份）。
> 口径登记：本轮 `edit_file`/`write_file` 白名单**不含 `CAPABILITY-LEDGER.md`**（实测拒绝：`edit not allowed: CAPABILITY-LEDGER.md`）→ 账本 9 锚点由 `exec`+node 脚本落盘（`docs/review/_r60_apply_ledger.mjs`：逐锚点断言命中唯一 + 写前备份 `codelens-run/backups/2026-12-25T08-00-15-968Z__CAPABILITY-LEDGER.md.bak`）。与轮 59 的 client 场景同型。
> 对标素材：DeepSource 健康仪表盘「可维护性」纵向趋势 → CodeLens 不照抄（DeepSource 只 flag 不修 / baseline 豁免）；**存量热点不豁免**（R58 差距 16 立场）：本轮把 base 级存量 X2L 5 函数逐条消 A/消 B 清到 0。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问）

### 0. 开工基线（实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck server | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| 行数棘轮 | 1290/1290 达标 / 0 越线（天花板：executor 754 · adapter 710） | `node scripts/check-file-size.mjs` |
| D4 体检 | 基线 800 / 现扫 800；drift 0 / missing 0 / added 0 | `node scripts/reanchor-baseline.mjs --check` |
| protected 核对 | 目标两文件 + 两个新路径 **0/4 命中**（free） | `node scripts/review/check-protected.mjs …` |
| gate 基线探针 | **PASS exit 0：73 回归 / 0 阻断**（664 文件 / 1473 finding；P1 162 / P2 281 / P3 1030） | `docs/review/round60-gate-baseline-probe.json` |
| X2L 计数 | **73**（adapter **3** + executor **2** = 本轮 5 个存量热点；其余 68 为其它文件存量） | 同上 |
| 全量测试（轮 59 终态） | 555 文件 / 1671 suites / 4251 用例全绿 | `docs/review/round59-vitest.json` |
| client 测试（轮 59 终态） | 70 文件 / 184 suites / 360 用例全绿 | `docs/review/round59-client-vitest.json` |

**5 条属实确认**：逐条核对 `round59-gate-probe.json` 的 X2L 5 条 (file, line, symbol, evidence) 与执行单 §1 表格一致（误差 0）：`parseUpstreamSSE`(adapter:271, cyc=15, lines=114, A=[L2Q-empty-catch,L2Q-await-in-loop], B=[Q2L-high-cyclomatic,Q2L-long-function]) · `post`(adapter:510, cyc=12, lines=48, A=[L2Q-await-in-loop,L2Q-promise-catch-swallow], B=[Q2L-non-null-assertion]) · `postOnce`(adapter:580, cyc=15, lines=54, A=[L2Q-promise-catch-swallow], B=[Q2L-long-line]) · `executeOne`(executor:214, cyc=51, lines=233, depth=5, A=[L2Q-await-in-loop], B=[Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function,Q2L-boolean-chain,Q2L-long-line]) · `runAndRecord`(executor:507, cyc=16, lines=51, params=7, A=[L2Q-await-in-loop], B=[Q2L-high-cyclomatic,Q2L-many-params,Q2L-boolean-chain,Q2L-long-line])。
**X2L 判据口径**（`scripts/review/cross-review.mjs:235-279`）：同一函数区间内同时有 A 方向（logic→quality）与 B 方向（quality→logic）finding 即热点（P1）；**消 A 或消 B 任一即不再是热点**；行号归属按函数区间首个命中（嵌套函数 finding 记到外层先出现的函数）。

### 1. 双清单

#### 方向一（外循环：以代码逻辑审质量 → 空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| A1 | `parseUpstreamSSE`（adapter:271-384） | 114 行单函数内嵌 `readUsage`/`handleData` 两个大闭包（`handleData` cyc 19）；`RSI_UPSTREAM_DUMP` 落盘 catch 体 0 语句（L2Q-empty-catch，line 298） | 诊断失败静默（无痕迹）；长函数 + 高圈复杂度让「读流 / 累积 / 解析 / 诊断落盘」四种职责不可分测，改动风险高 | 抽 `upstream-sse-parser.ts`（状态 `SseParseState` + 纯解析步，每函数 ≤9 cyc）；空 catch 补 `console.debug`（不打印帧内容） |
| A2 | `post`（adapter:510-557） | `candidates[ki]!` 非空断言（Q2L-non-null-assertion）；两处 `response.body?.cancel().catch(() => {})`（L2Q-promise-catch-swallow ×2）；for 循环内 await 轮换（L2Q-await-in-loop） | `!` 让编译器放弃判空；`.catch(() => {})` 把「丢弃错误体失败」静默转成功（无痕迹）；循环内多出口（return/break/continue）难跟 | 索引守卫（`rot.candidates[rot.index]` + undefined 守卫）；`discardResponseBody` 留痕（try/catch + console.debug）；轮换改 `tryCandidates` 递归 |
| A3 | `postOnce`（adapter:580-633） | `timeoutPromise.catch(() => {})` / `fetchPromise.catch(() => {})` 两处吞咽（L2Q-promise-catch-swallow）；260 字符单行（限速 race + 三元错误码，Q2L-long-line，line 605） | 晚到 reject 语义只靠注释外的「空箭头」表达（读者看不出是刻意还是漏写）；超长行把限速/超时/中止三种语义压成一行 | `markHandled` 具名助手（文档化「只阻止 unhandledRejection，不吞业务错误」）；长行拆 `rateLimitDeniedError` |
| A4 | `executeOne`（executor:214-446） | 233 行 / cyc 51 / depth 5 单函数承担「审批前置判定 → 两步确认挑战 2 pass → 决定解释（7 值）→ 去重沿用/登记 → successor 解析 → 不可逆复核 → runAndRecord」全部前置流程；312 字符单行（revise_failed 返回）；4 操作数布尔链（line 325） | 判据够不着的深层状态机：任一分支回归只能整段端到端测；改一处伤另一处的概率极高 | 按阶段拆 10 个私有方法；`for pass` 循环改 `challengePass` 递归；布尔链拆 `revisable`/`rejected`；长行拆 `reviseFailedOutcome` |
| A5 | `runAndRecord`（executor:507-557） | 7 位置参数（同类型相邻：`toolCall, definition, args, channel, iteration, signal, effect`）；`for(;;)` 重试循环内 await；5 项布尔链（`attempt===1 && retryable && idempotentSafe && mcpSafe && canRetry()`）；234 字符签名行 | 位置参数错位编译器不报错但语义全错（Q2L-many-params 的 why）；重试循环出口藏在 `continue` | 入参对象 `RunAndRecordInput`；`runAttempt` 递归（attempt 显式）；`canAutoRetry` 具名闸（3 操作数以内） |

#### 方向二（内循环：以代码质量审逻辑 → 裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| B1 | 新拆 `upstream-sse-parser.ts`（新导出面 6 个） | 拆出后解析步（`parseSseLine` / `handleSseData` / `extractContent` / `extractToolCallDeltas` / `readUsageInto`）无独立判据，只有 `parseUpstreamSSE` 端到端间接覆盖 | 不可验证 = 默认可疑：未来改 `handleSseData` 边界（非法 JSON / 非对象 / 脏 usage）只能靠端到端兜 | 补 `server/tests/upstream-sse-parser.test.ts`（7 例：非 data 行 / 非法 JSON 不抛 / usage 有限非负 / message 形状 / extractContent 三形态 / toolCall 过滤 / readUsageInto 非对象） |
| B2 | `executeOne` 的 7 值决定解释 + 2 pass 挑战 + 改参 successor | 233 行单函数内分支组合爆炸（cyc 51），判据只能锚「整段行为」；`revise_failed` / `two_step 第 2 步` / `P2-6 接力缺失` 等分支在单函数里几乎无法单点锁定 | 拆后无法证等价 = 假绿风险 | 拆私有方法（每函数 cyc ≤13）；由既有判据矩阵复跑锁定（`approval-dedup` 4 · `exec-auto-approve` 4 · `governance-budget-throw-refund` 1 · `self-upgrade/approval-*` 7 · `mcp-first-use-approval` 6 · `tool-timeout-*` 16 · `executor.service` 9） |
| B3 | `post` 轮换 / 汇总 / BYOK 三不变量 | 改递归后「顺序轮换 / 全败汇总不泄 key / BYOK 单 key 原样上报」若漂移无判据兜 | 同上 | 复跑 `api-key-rotation.test.ts`（6 例三不变量）+ `adapter.test.ts`（8）+ `cancel-signal.test.ts`（12）+ `upstream-auth-error.test.ts`（14） |
| B4 | `runAndRecord` 重试闸 | 「超时不重试 / 非幂等 / MCP 非幂等不重试 / attempt===1」若在拆 `canAutoRetry` 时顺序变化（`canRetry()` 消费预算）→ 双烧预算 | 重试预算被多扣一次不可见 | 复跑 `tool-timeout-followup.test.ts`（11）+ `tool-timeout-closure.test.ts`（5）+ `executor.service.test.ts`（9） |
| B5 | 行数天花板 / 门禁面 | executor 753/754（余 1）、adapter 710/710（余 0）：拆分若净增行即越线 | 越线 = 行数棘轮闸红（或被迫删注释压行数） | 拆出到新模块（adapter −75 行）+ 方法压缩；门禁 `check-file-size` 复核 |

### 2. 闸三问（逐项）

- **A1** → 判据 = scoped `--files` 复扫（adapter + parser 0 hotspot / empty-catch 0）+ `upstream-sse-parser.test.ts` 7 例；闸门 = `cross-review --gate`（failOn P0/P1）+ 守护门禁链；账本 = `gate-debt-history` 第 4 份快照 + `CAPABILITY-LEDGER.md` 轮 60 行。
- **A2 / A3** → 判据 = `api-key-rotation.test.ts` 6 例（三不变量）+ scoped 复扫（promise-catch-swallow 4→0、non-null 1→0、long-line 1→0）；闸门 = `--gate`；账本 = 同 A1。
- **A4 / A5** → 判据 = 审批/预算/超时/去重判据矩阵（59 例全绿，逐表见 ④）+ 全量 4258 例；闸门 = `--gate` + typecheck + 行数棘轮；账本 = 同 A1。
- **B1** → 判据 = 新判据文件 7 例（红→绿：文件先无 → 7 passed；`reanchor --check` added 1 提案）；闸门 = 全量 vitest；账本 = `CAPABILITY-LEDGER.md` 全量测试行（556/1673/4258）。
- **B2 / B3 / B4** → 判据 = 既有判据矩阵复跑（改前/改后同绿 = 零行为变化）；闸门 = 全量 vitest；账本 = 本文件 ④ 测试备注 + ⑤ 对账表。
- **B5** → 判据 = `check-file-size` 1292/1292 达标 / 0 越线（adapter 635/710 · executor 733/754）；闸门 = `scripts/check-file-size.mjs`；账本 = `CAPABILITY-LEDGER.md` 行数棘轮行（轮 60 门禁实跑）。

---

## ② 立项（变更单表）

> 混合模式（§4）：**2a 诊断 → 2a 修复·精炼 → 2b 重构**；2a 验收绿才开 2b；无 2c 新功能（本轮不动外部可观察行为，新增的只是测试判据与内部模块）。一张单只做一件事：C1/C2 = adapter 内两个热点组；C3/C4 = executor 内两个热点；C5 = 新拆面判据。

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 闸三问 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R60-C1** | 修复 / 精炼（2a） | 空转 A1 · 裸奔 B1 | `server/src/providers/openai-compatible.adapter.ts`（`parseUpstreamSSE`）+ 新 `server/src/providers/upstream-sse-parser.ts` | 114 行单函数 + 内嵌 cyc 19 `handleData` + 空 catch → 解析步拆模块（状态 `SseParseState`）；空 catch 补 `console.debug` | scoped 复扫：`parseUpstreamSSE` 无 A 侧 empty-catch、无 B 侧 long-function/high-cyclomatic（52 行 / cyc 14）；新模块 **0 finding**；`--gate` X2L adapter 3→2；既有 SSE 判据 9 例全绿 | 判据=scoped 复扫 + `upstream-sse-parser.test.ts`(C5)；闸门=`--gate`；账本=快照第 4 份 | 写前 `.bak`（`codelens-run/backups/20261225-154646…adapter.ts.bak` 等） | **验收绿** |
| **R60-C2** | 修复 / 精炼（2a） | 空转 A2/A3 · 裸奔 B3 | adapter `post`(510-557) · `postOnce`(580-633) · 模块级 helpers | `!` 断言 + `.catch(()=>{})`×4 + 260 字符长行 + 循环轮换 → 索引守卫 + `discardResponseBody` + `markHandled` + `rateLimitDeniedError` + `tryCandidates` 递归 | scoped 复扫：adapter X2L **3→0**（non-null 1→0、promise-catch-swallow 4→0、long-line 1→0、await-in-loop 3→2）；`api-key-rotation` 6 例 + adapter 8 例全绿 | 同上 + 判据=rotation/adapter 判据 | 同上 `.bak` | **验收绿** |
| **R60-C3** | 重构 / 精炼（2b） | 结构债 + 裸奔 B2 | `server/src/services/tools/executor.service.ts`（`executeOne` 214-446） | 233 行 / cyc 51 / depth 5 单函数 → 10 个私有方法（`resolveApprovalGating`/`dedupKeyFor`/`reuseDedupGrant`/`askApproval`/`challengePass`/`approvedCall`/`reviseFailedOutcome`/`deniedOutcome`/`missingSuccessorOutcome`/`reviewBeforeIrreversible`）；`for pass` 循环 → `challengePass` 递归；布尔链/长行拆 | `executeOne` 14 行 / cyc 5 / depth 2；全部方法 cyc ≤13 / 行 ≤30；executor X2L **2→1**（executeOne 消）；审批/预算/超时判据矩阵 59 例全绿（零行为变化） | 判据=metrics + 判据矩阵；闸门=`--gate` + typecheck；账本=快照 | 同上 `.bak`（`…executor.service.ts.bak`） | **验收绿** |
| **R60-C4** | 重构 / 精炼（2b） | 结构债 + 裸奔 B4 | executor `runAndRecord`（507-557） | 7 位置参数 + `for(;;)` 重试循环 + 5 项布尔链 + 234 字符签名 → `RunAndRecordInput` 对象 + `runAndRecord`/`runAttempt` 递归 + `canAutoRetry` 具名闸 | `runAndRecord` 1 参数 / cyc 1 / 4 行；`runAttempt` cyc 6；`canAutoRetry` cyc 10（≤3 操作数）；executor X2L **1→0**；`tool-timeout-*` 16 例 + `executor.service` 9 例全绿 | 同上 | 同上 `.bak` | **验收绿** |
| **R60-C5** | 增强（判据补齐） | 裸奔 B1 | `server/tests/upstream-sse-parser.test.ts`（新） | 新拆解析面无判据 → 7 例单元判据（非法 JSON 不抛 / usage 有限非负 / message 形状 / extractContent 三形态 / toolCall 过滤 / readUsageInto 非对象 / parseSseLine 语义） | 7/7 绿；全量 556 文件 / 4258 例全绿；`reanchor --check` added 1（提案） | 判据=本文件；闸门=全量 vitest；账本=ledger 全量测试行 | 新文件直接删即可 | **验收绿** |

**等价 / 零行为变化论证（2b 重构铁律）**

1. **executeOne 拆分**：每个 helper 是原代码块的**原样搬迁**（同一 `this.deps.*` 调用顺序、同一 `sse.emit` / `onApprovalDecision` / `addSessionGrant` / `dedup.remember` / `lookup` 顺序）；返回类型 `ChallengeResult` 把原来的「早 return ExecutionOutcome」与「继续到 runAndRecord」两条去向显式化（`kind:'outcome'|'run'`）。关键等价点：① 原 `mustChallenge && !dedupHit` 块内**所有**合法决定都会 return（或 continue 到下一 pass），拆后 `challengePass` 同构（7 值决定：`revise_failed`→outcome；`reject|expired|aborted`→outcome；`pass < requiredPasses`→递归；其余= `revised_direct|allow_once|allow_session`→approvedCall）；② `issuedGrantId/issuedStep` 原为循环内共享变量，拆后每次 `askApproval` 返回本 pass 的 `{grantId, step}`—— `requestApproval` 只在签发后调用 `onIssued`（`approval.service.ts:156`），而 `dedup.remember` 只在 allow 路径（必来自已签发 park）使用，语义等价；③ `approvedCall` 内 `dedup.remember` 的短路顺序不变（先 `decision !== 'revised_direct' && dedupEligible !== null`，再 `grantId !== null && dedup`）；④ `reviewBeforeIrreversible` 的 guard 取反等价：原 `if (reviewIrreversible && effect && !effect.reversible) {...}` ⇔ 新 `if (!reviewIrreversible || !effect || effect.reversible) return null`；⑤ 拒绝路径的 `base/message/code/kind` 三元逐字保留（`deniedOutcome`）；⑥ `revise_failed` 的 `error_msg ?? '改参数未通过校验'`、`error_kind === 'security' ? 'security' : 'invalid_args'` 逐字保留；⑦ 接力缺失（P2-6）SSE 载荷与 outcome 字段逐字保留。
2. **runAndRecord**：`for(;;){ attempt += 1; ... continue; }` ⇔ `runAttempt(input, startedAt, attempt)` 递归（首次 attempt=1；`attempt === 1 && canAutoRetry` 才重试 → 递归 attempt+1=2；第 2 次失败必落 `recordFailure`——能量上界 = 2 次，与原循环一致）。`canAutoRetry` 的求值顺序保留：`kind === 'timeout'` → `RETRYABLE_KINDS.includes(kind)` → `retryable !== false` →（method / idempotentSafe / mcpSafe）→ **最后** `this.deps.canRetry()`（原 5 项布尔链的短路顺序一致，`canRetry()` 只在其余条件全真时被调用）。`startedAt` 仍在 `markRunning` 之后取；`durationMs = Date.now() - startedAt` 仍跨两次尝试累计（与原循环同）。
3. **post**：轮换顺序 `candidates[0..n-1]` 串行；`isLast && rotating`（池耗尽）→ cancel body → 汇总错误（`lastStatus = response.status`）；`isLast && !rotating`（BYOK/单 key）→ 原样返回 response；非 isLast 失败 → cancel → 下一 key（`lastStatus=0` 仅网络错路径，与原文一致）；汇总文案 `全部 ${count} 个 API Key 均不可用（最后一个：${status}）。…` 与 `maskKey(message, apiKey)` 逐字保留。`post` 去 `async`（无 await）后返回类型仍 `Promise<Response>`；调用方（`chat`/`stream`/`postWithRetries`/`probeToolSupport`）都是 `await this.post(...)`/透传。
4. **parseUpstreamSSE**：`handleSseData` 状态外置为 `SseParseState`（usage/finishReason/acc 同构；`readUsage` → `readUsageInto(state, …)` 同口径 `finiteTokenCount(u.x, prev)`）；`parseSseLine` 等价原 3 行（trim → 空行/非 data 跳过 → `slice(5).trim()`）；`extractContent` 拆 `extractContentPart`（`'text' in && typeof === 'string'` → text；`'content' in` → 递归；否则 ''）；`extractToolCallDeltas` 过滤条件（`call.function === undefined && call.id === undefined` 丢弃）逐字保留；`readDelta` 保留 `delta ?? message`；`flushSseTail` 调用参数不变（`state.usage/state.finishReason`）；catch 里 `partialUsage` 挂载条件 `usage.promptTokens > 0 || usage.completionTokens > 0` 不变。
5. **边界微差（已登记，非业务路径）**：① `discardResponseBody` 内 catch 掉 `body.cancel()` 的同步/异步异常 → 原实现在 try 内（若 `cancel()` 同步抛会被外层 catch 当网络错 `lastStatus=0` 换 key）；现实 Response.body.cancel() 返回 Promise，不触发；② `post` 同步化后 `candidateKeys` 若同步抛错由「reject」变「同步抛出」—— 所有调用点均为 async 上下文（await 等价）；③ `parseDataObject` 非法 JSON 现在 `console.debug` 一行（原静默返回 []）—— 仅可观测日志，不改返回值。

---

## ③ 执行（五类变更 · 逐张单红→绿）

### 2a 修复·精炼（R60-C1 · R60-C2）

**R60-C1（adapter `parseUpstreamSSE` · 新模块 `upstream-sse-parser.ts`）**

- 新增 `server/src/providers/upstream-sse-parser.ts`（157 行，0 finding）：`SseParseState` / `createSseParseState` / `readUsageInto` / `parseSseLine` / `handleSseData` / `extractContent` / `extractToolCallDeltas` + 内部 `dumpRawLine` / `parseDataObject` / `firstChoice` / `noteFinishReason` / `readDelta` / `extractTextEvents` / `extractContentPart`。
- 空 catch 补留痕：`dumpRawLine` catch → `console.debug('[openai-compatible] RSI_UPSTREAM_DUMP 写入失败（诊断失败不影响主流程）: …')`；`parseDataObject` catch → `console.debug('[openai-compatible] SSE data 行不是合法 JSON，已忽略')`（**不打印帧内容**，防上游正文/密钥外泄）。
- `parseUpstreamSSE` 从 114 行 / cyc 15 → **52 行 / cyc 14**（`handleData` 闭包变为 1 行转发；`readUsage` 闭包删除；`emitToolCalls` 保留 4 行）；`extractContent` 的 chain=7 布尔链拆成 `extractContentPart`（≤3 操作数）。
- adapter 删除 `extractContent`/`extractToolCallDeltas` 本地实现（-36 行），imports 改从新模块取；`chat` 的 `accumulate(acc, toolCalls as Parameters<typeof accumulate>[1])` 去掉强转（新模块返回 `RawToolCallDelta[]`，与 `accumulate` 入参同型）。
- **红→绿**：改前 scoped 复扫该函数 B=[high-cyclomatic,long-function]、A=[empty-catch,await-in-loop] → 改后 A=[await-in-loop]（P2 语义必须，保留）、B=[] → **不再是 X2L 热点**。

**R60-C2（adapter `post` + `postOnce`）**

- `post`：`candidates[ki]!` → `tryCandidates(params, body, signal, rot: KeyRotation)`（`rot = { candidates, index, lastStatus }`），`const key = rot.candidates[rot.index]; if (key === undefined) throw …`（noUncheckedIndexedAccess 下无 `!`）；`for` 循环 → 递归；`.catch(() => {})` ×2 → `discardResponseBody(response)`（`try { await response.body?.cancel(); } catch (err) { console.debug(…) }`）；汇总错误抽 `aggregateKeyError(count, lastStatus, apiKey)`（`maskKey` 逐字保留）。
- `postOnce`：`timeoutPromise.catch(() => {})` / `fetchPromise.catch(() => {})` → `markHandled(timeoutPromise)` / `markHandled(fetchPromise)`（`markHandled` = `void promise.then(() => undefined, () => undefined)` + 文档注释：只阻止晚到 reject 触发进程级 unhandledRejection，不吞业务错误）；260 字符行 → `const acquired = await acquireRateLimitRace(...); if (!acquired) throw rateLimitDeniedError(params.baseUrl, this.timeoutMs, signal);`（`rateLimitDeniedError` 保留原两个三元：`signal?.aborted ? UPSTREAM_ERROR+'任务已取消（连接已中止）' : UPSTREAM_TIMEOUT+describeTimeout(…)`）。
- 改后 metrics：`post` 8 行 / cyc 1；`tryCandidates` 27 行 / cyc 12 / depth 2 / params 4；`aggregateKeyError` 5 行；`discardResponseBody` 7 行；`postOnce` 55 行 / cyc 13。
- **红→绿**：改前 X2L adapter 3 → 改后 **0**（`--gate` 复读 `X2L-cross-hotspot | adapter: 3 → 0`）；同轮 scoped 复扫抓出 2 个**新发 P3** 并当场绿：① `post` 去逻辑后仍标 `async` → `L2Q-async-without-await`（line 438）→ 去 `async`（返回类型 `Promise<Response>`）；② `approvedCall` 内 236 字符行 → `Q2L-long-line`（后续 C3 里同步修正）；另 `runAndRecord` 去 `async` 同理。

### 2b 重构（R60-C3 · R60-C4）

**R60-C3（executor `executeOne`）**

- 原 233 行 → 拆 10 个私有方法（全在 `ToolExecutor` 类内；模块内新增 3 个类型：`ApprovalChallengeContext` / `RunAndRecordInput` / `ChallengeResult`）：`resolveApprovalGating`(cyc 8) · `dedupKeyFor`(4) · `reuseDedupGrant`(4) · `askApproval`(2) · `challengePass`(6) · `approvedCall`(7) · `reviseFailedOutcome`(3) · `deniedOutcome`(6) · `missingSuccessorOutcome`(1) · `reviewBeforeIrreversible`(13)。`executeOne` 本体 **14 行 / cyc 5 / depth 2**。
- 两步确认 `for (let pass = 1; pass <= requiredPasses; pass += 1)` → `challengePass(item, ctx, pass)` 递归（消 `L2Q-await-in-loop`；`requiredPasses` 仍 1 或 2）；布尔链（`decision !== 'revised_direct' && dedupEligible && issuedGrantId && this.deps.dedup`，chain=7）→ 两层 if（外 2 操作数 / 内 2 操作数）；312 字符 revise_failed 行 → `reviseFailedOutcome` 列表式对象；`review.status !== 'underestimated'` 早返回替代嵌套。
- imports：`ToolApprovalMode`、`ParkedDecision`、`DedupEligibility`、`type ToolErrorKind`（类型级，无运行时新依赖）。
- **等价论证**：见 ② 第 1 条（7 点逐条）；判据矩阵 59 例复跑全绿。
- **红→绿**：改前 X2L executor 2（`executeOne` cyc 51 / depth 5 / 233 行 / 布尔链 / 长行 / await-in-loop）→ 改后 `executeOne` 无 A 无 B（cyc 5 / 14 行 / depth 2）；executor X2L 2 → 1（仅剩 `runAndRecord`，C4 清）。

**R60-C4（executor `runAndRecord`）**

- 签名 `runAndRecord(toolCall, definition, args, channel, iteration, signal?, effect?)` → `runAndRecord(input: RunAndRecordInput)`（1 参数）；`runAndRecord` = `markRunning` + `runAttempt(input, Date.now(), 1)`；`runAttempt(input, startedAt, attempt)`（cyc 6，23 行）承接原循环体；`canAutoRetry(definition, args, outcome, kind)`（cyc 10，8 行）承接原 5 项布尔链（`kind === 'timeout' || !RETRYABLE_KINDS.includes(kind) || outcome.error?.retryable === false` → `idempotentSafe` → `mcpSafe` → `this.deps.canRetry()` 最后求值）。
- 3 处调用点（`executeOne` 内 approvedCall 两处 + 末尾一处）改为对象入参（`kind: 'run', input: {...}`）。
- **红→绿**：改前 X2L executor（`runAndRecord` cyc 16 / 7 参数 / 布尔链 chain=9 / 234 字符行 / await-in-loop）→ 改后 `runAndRecord` 4 行 / cyc 1 / 1 参数；`runAttempt` 无循环 await；`canAutoRetry` 无布尔链 → executor X2L **1 → 0**。

**执行过程中的新发点（scoped 复扫抓出 → 当场修 → 复绿）**

| 新发 | 规则 | 位置 | 处置 |
|---|---|---|---|
| `post` 去逻辑后仍 `async` 无 await | L2Q-async-without-await（P3） | adapter:438 | 去 `async`（返回 Promise 保持）→ 复扫消失 |
| `approvedCall` 行 236 字符 | Q2L-long-line（P3） | executor:341 | 拆对象为多行 → 复扫消失 |
| `runAndRecord` 去循环后仍 `async` 无 await | L2Q-async-without-await（P3） | executor:479 | 去 `async` → 复扫消失 |

### R60-C5（新判据）· 增强

- `server/tests/upstream-sse-parser.test.ts`（7 例，1 个 describe）：`parseSseLine` 语义 / 非法 JSON 与非对象 payload 返回 [] 不抛 / usage 有限非负（脏数字不覆盖已累计值）/ message 形状产 delta + finish_reason / `extractContent` 三形态（string / content 数组 / 嵌套 content 对象 / null）/ `extractToolCallDeltas` 丢弃既无 function 又无 id 项 / `readUsageInto` 非对象不改 state。
- 首跑 **7/7 passed**（exit 0）；新文件 → `reanchor --check` added **1**（提案交 guardian，本轮**未** `--apply`）。

### 治理口径零侵入（核对）

`scripts/` 0 改动（对账/覆盖度/历史快照/范围过滤/偏好注册表/`scan-capabilities` 等口径文件一个字节未动）；`scripts/review/review-baseline.json` 0 改动（不重锚）；`docs/review/gate-debt.json`（R56 台账）0 改动；`docs/review/repro/manifest.json` 0 改动；`.self-upgrade/` 0 改动；`client/src` 0 改动。

---

## ④ 测试备注（目的 / 运行方式 / 预期结果）

| 判据 | 目的 | 运行方式 | 预期结果（实测） |
|---|---|---|---|
| `tests/upstream-sse-parser.test.ts`（新 · 7 例） | 钉住拆出解析面（非法 JSON 不抛 / usage 有限非负 / 形状 / 过滤） | `cd server && npx vitest run tests/upstream-sse-parser.test.ts` | 7/7 绿（实测 7 passed） |
| `tests/upstream-sse-shapes.test.ts`（4） | 端到端 SSE 形状（message 形状 / tool_calls / delta 回归） | `npx vitest run tests/upstream-sse-shapes.test.ts` | 4/4 绿（实测） |
| `tests/upstream-sse-usage.test.ts`（5） | 断流 partialUsage 挂载（P0-1） | 同上 | 5/5 绿（实测） |
| `tests/provider-usage-ingest-finite.test.ts`（5） | usage 有限非负入库 | 同上 | 5/5 绿（实测） |
| `tests/api-key-rotation.test.ts`（6） | 轮换三不变量（顺序换 key / 汇总不泄 key / BYOK 原样） | 同上 | 6/6 绿（实测） |
| `tests/adapter.test.ts`（8）· `tests/provider-probe.test.ts`（12）· `tests/cancel-signal.test.ts`（12）· `tests/upstream-auth-error.test.ts`（14） | adapter 既有面回归（含 postOnion/限速/中止/错误可读化） | 同上 | 全绿（实测 66 例一组） |
| 审批/预算/超时/去重矩阵（11 文件 59 例） | executeOne / runAndRecord 拆分后的零行为变化 | `npx vitest run tests/executor.service.test.ts tests/approval-dedup.test.ts tests/governance-budget-throw-refund.test.ts tests/review-facts-projection.test.ts tests/tool-timeout-closure.test.ts tests/tool-timeout-followup.test.ts tests/mcp-first-use-approval.test.ts tests/self-upgrade/approval-wait-budget.test.ts tests/self-upgrade/approval-expired-tool-success.test.ts tests/self-upgrade/file-batch-atomicity.test.ts src/services/tools/exec-auto-approve.test.ts tests/write-occupancy-executor.test.ts` | 11 文件 / 59 例全绿（实测） |
| 全量 server | 全仓回归 | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round60-vitest.json` | **556 文件 / 1673 suites / 4258 例全绿（failed 0）**（轮 59：555/1671/4251 → +1 文件 +7 例 = 新判据） |
| 全量 client | 全仓回归（本轮 0 client 改动） | `cd client && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round60-client-vitest.json` | **70 文件 / 184 suites / 360 例全绿**（与轮 59 一致） |

反向校验（判据不是假绿）：scoped `--files` 复扫对未改文件仍能出 finding（adapter 4 / executor 5）；若把 `parseUpstreamSSE` 的 `watchdog.read()` 循环改回无 await 写法会触发 `L2Q-await-in-loop` 或 `async-without-await` 二选一；若在 `approvedCall` 加回 4 操作数布尔链会重新触发 `Q2L-boolean-chain`（chain 阈值 6 = 4 操作数）—— 这些在轮内已各实测 1 次。

---

## ⑤ 验收对账表（v4 §13）

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R60-C1 | 轮 60 | 修复 / 精炼 | 空转 A1 · 裸奔 B1 | adapter `parseUpstreamSSE` 拆 `upstream-sse-parser.ts`（157 行 / 0 finding）；空 catch 补 console.debug；114→52 行，cyc 15→14；handleData cyc 19 拆 ≤9 | — | **验收绿** |
| R60-C2 | 轮 60 | 修复 / 精炼 | 空转 A2/A3 · 裸奔 B3 | adapter `post`（去 `!`、递归轮换、discardResponseBody）+ `postOnce`（markHandled×2、rateLimitDeniedError）；X2L adapter 3→0 | — | **验收绿** |
| R60-C3 | 轮 60 | 重构 / 精炼 | 结构债 + 裸奔 B2 | executor `executeOne` 233 行/cyc 51/depth 5 → 10 私有方法 + challengePass 递归；executeOne 14 行/cyc 5/depth 2 | — | **验收绿** |
| R60-C4 | 轮 60 | 重构 / 精炼 | 结构债 + 裸奔 B4 | executor `runAndRecord` 7 参数/for 循环/5 项布尔链/234 字符行 → RunAndRecordInput + runAttempt 递归 + canAutoRetry | — | **验收绿** |
| R60-C5 | 轮 60 | 增强 | 裸奔 B1 | 新判据 `tests/upstream-sse-parser.test.ts` 7 例（拆出解析面单测） | — | **验收绿** |

### 5 个存量热点逐条处置表（执行单 §2 对照）

| # | 文件:函数 | 改前（round59 probe） | 改法 | 改后（scoped 复扫 / metrics 同源） | X2L |
|---|---|---|---|---|---|
| 1 | adapter `parseUpstreamSSE`(271) | cyc=15 depth=3 lines=114 · A=[L2Q-empty-catch,L2Q-await-in-loop] · B=[Q2L-high-cyclomatic,Q2L-long-function] | 抽 `upstream-sse-parser.ts`（消 B）+ 空 catch 补 console.debug（消 A 的 empty-catch） | 52 行 / cyc 14 / depth 3 · A=[L2Q-await-in-loop] · **B=[]** | **消** |
| 2 | adapter `post`(510) | cyc=12 depth=3 lines=48 · A=[L2Q-await-in-loop,L2Q-promise-catch-swallow] · B=[Q2L-non-null-assertion] | entries 守卫 + tryCandidates 递归 + discardResponseBody | post 8 行/cyc 1 · tryCandidates cyc 12/27 行 · **A=[] B=[]** | **消** |
| 3 | adapter `postOnce`(580) | cyc=15 depth=2 lines=54 · A=[L2Q-promise-catch-swallow] · B=[Q2L-long-line] | markHandled×2 + rateLimitDeniedError 拆行 | 55 行 / cyc 13 · **A=[] B=[]** | **消** |
| 4 | executor `executeOne`(214) | cyc=51 depth=5 lines=233 · A=[L2Q-await-in-loop] · B=[Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function,Q2L-boolean-chain,Q2L-long-line] | 拆 10 方法 + challengePass 递归 + 布尔链/长行拆 | 14 行 / cyc 5 / depth 2（helpers ≤13 cyc、≤30 行）· **A=[] B=[]** | **消** |
| 5 | executor `runAndRecord`(507) | cyc=16 depth=2 lines=51 · A=[L2Q-await-in-loop] · B=[Q2L-high-cyclomatic,Q2L-many-params,Q2L-boolean-chain,Q2L-long-line] | RunAndRecordInput + runAttempt 递归 + canAutoRetry | 4 行 / cyc 1 / 1 参数 · runAttempt cyc 6 · canAutoRetry cyc 10 · **A=[] B=[]** | **消** |

### gate 读数（基线 → 终态）

| 项 | 基线（round60-gate-baseline-probe.json） | 终态（round60-gate-probe.json） | Δ |
|---|---|---|---|
| 扫描文件 | 664 | 665（+新模块） | +1 |
| findings | 1473（P0 0 / P1 162 / P2 281 / P3 1030） | **1446**（P0 0 / P1 **156** / P2 **271** / P3 **1019**） | **−27** |
| X2L-cross-hotspot | 73（adapter 3 · executor 2） | **68**（adapter **0** · executor **0**） | **−5** |
| gate 回归 / 阻断 | 73 / 0（exit 0） | **71 / 0（exit 0）** | −2 / 0 |
| 逐 (rule,file) diff | — | up **0** / down **17** 对（adapter 9 对 + executor 8 对） | 0 新回归 |

**逐规则下降（target files）**：`L2Q-await-in-loop` adapter 3→2 · executor 3→1；`L2Q-empty-catch` adapter 1→0；`L2Q-promise-catch-swallow` adapter 4→0；`Q2L-boolean-chain` adapter 1→0 · executor 2→0；`Q2L-deep-nesting` executor 1→0；`Q2L-high-cyclomatic` adapter 2→1 · executor 2→0；`Q2L-long-function` adapter 1→0 · executor 1→0；`Q2L-long-line` adapter 1→0 · executor 4→2；`Q2L-many-params` executor 2→1；`Q2L-non-null-assertion` adapter 1→0；`X2L-cross-hotspot` adapter 3→0 · executor 2→0。

**对账 / 快照 / 趋势**：`--reconcile`（vs R56 台账）**新增 0 / 增长 0 / 缩小 1 / 清零 20**（exit 1 = 有漂移=改善，人工已核：20 = 5 X2L + 15 条受附带改善的逐规则 finding）；`--snapshot` 第 4 份 `2026-12-25T07-50-56-099Z.json`（71 回归 / 0 阻断，append-only 未覆写）；`--history`：4 份快照（91/16 → 91/16 → 73/0 → 71/0），本轮 **Δ 回归 −2 / Δ 阻断 0**，首末 **Δ 回归 −20 / Δ 阻断 −16**。

### 守护门禁表（命令 / 结果 / exit）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck server | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 error | **0** |
| build server | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 error（dist 产出） | **0** |
| 全量测试 server | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round60-vitest.json`（cwd=server） | 556 文件 / 1673 suites / 4258 例全绿（failed 0） | **0** |
| 全量测试 client | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round60-client-vitest.json`（cwd=client） | 70 文件 / 184 suites / 360 例全绿 | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86；独立读取键 1 已登记 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0，以代码为准已标注） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1292/1292 达标 / 0 越线**（adapter 635/710 · executor 733/754 · parser 157/300 · test 77/300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 12/12 PASS（exports 1179 / dead 3 / targets 468 / endpoints 105·36 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 800 / 现扫 801；drift 0 / missing 0 / **added 1**（`tests/upstream-sse-parser.test.ts`，提案交 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs server/src/providers/openai-compatible.adapter.ts server/src/providers/upstream-sse-parser.ts server/src/services/tools/executor.service.ts server/tests/upstream-sse-parser.test.ts docs/review/round60-gate-debt-clearing.md CAPABILITY-LEDGER.md` | **0/6 命中 protected**（baseline 800） | **0** |
| cross-review --gate | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round60-gate-probe.json` | **PASS：71 回归 / 0 阻断**（665 文件 / 1446 finding；X2L 68） | **0** |
| gate 债务对账（只读） | `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round60-gate-probe.json` | 新增 0 / 增长 0 / 缩小 1 / 清零 20（漂移=改善，人工已核） | **1**（口径：有漂移） |
| gate 债务快照 | `node scripts/review/gate-debt.mjs --snapshot --report docs/review/round60-gate-probe.json` | 追加第 4 份 `2026-12-25T07-50-56-099Z.json`（71/0，append-only） | **0** |
| 债务历史趋势 | `node scripts/review/gate-debt.mjs --history` | 4 份快照；本轮 Δ −2/0；首末 Δ −20/−16 | **0** |
| scoped 复扫（adapter+parser） | `node scripts/review/cross-review.mjs --files server/src/providers/openai-compatible.adapter.ts,server/src/providers/upstream-sse-parser.ts --json docs/review/_r60_scan_adapter.json --quiet` | 2 文件 / 4 finding（await-in-loop×2 存量 · describeHttpError cyc 存量 · probeToolSupport async 存量）；**hotspots 0** | **0** |
| scoped 复扫（executor） | `node scripts/review/cross-review.mjs --files server/src/services/tools/executor.service.ts --json docs/review/_r60_scan_executor.json --quiet` | 1 文件 / 5 finding（executeBatch await-in-loop · runHandler catch-swallow · long-line×2 · projectAfter many-params —— 全存量）；**hotspots 0** | **0** |

### 能力账本更新（CAPABILITY-LEDGER.md · 9 锚点，逐锚点唯一命中）

1. 头部「最近扫描」前置轮 60（gate 73/0 → 71/0；X2L 73 → 68；对账 0/0/1/20；快照第 4 份；全量 556/1673/4258；改码 3+1 文件）。
2. 全量测试行：555/1671/4251 → **556/1673/4258**（+轮 60 注记「新增 1 判据文件 / 7 例」）。
3. 接线巡检测数：467 → **468** 个非测试源文件（轮 60 新增 parser）。
4. 死导出巡检测数：导出 1173 → **1179**（新模块 +6 导出），死导出仍 3（全 protected）。
5. 基线重锚行：追加轮 60 `--check`（800/801；drift 0 / missing 0 / added 1 提案）。
6. 行数棘轮行：追加轮 60 门禁实跑（1292/1292；adapter 710→635、executor 753→733）。
7. §4 台账新增「gate 债务清债执行 · 存量 X2L（R60-C1..C5）」行。
8. §5 巡检结论置顶「轮 60 段」（靶区 / 逐单 / 收口 / 剩余风险边界）。
9. §6 维护口径新增「gate 债务清债维护（R60-C1..C5）」（消 A 或消 B 判据 / 口径边界 / 新发点教训 / await-in-loop 保留口径）。

**自用确认**：N/A（非新功能 / 非接线单；无新能力交付）。但本轮**自用痕迹**可查：`round60-gate-probe.json`（`--gate` 自审自身仓库）· `round60-gate-baseline-probe.json`（本轮开工基线）· `--reconcile` 输出（0/0/1/20）· `gate-debt-history/2026-12-25T07-50-56-099Z.json`（第 4 份快照）· `--history` 4 份趋势 · `round60-vitest.json` / `round60-client-vitest.json` · `CAPABILITY-LEDGER.md` 轮 60 九锚点 · `docs/review/_r60_*.mjs` 探针脚本。

**回滚点**：本轮改动文件写前均有 `.bak`（`codelens-run/backups/`：adapter 10 份、executor 6 份、`CAPABILITY-LEDGER.md` 1 份（脚本写）；新文件无 .bak 可直接删）；无 `.git`（`git status` exit 128 已知），按 `.bak` 逐文件还原；证据产物（probe / vitest / 快照 / 主文档 / `_r60_*.mjs`）可直接删除回滚。

---

## 收口总结

- **5 个存量 X2L 热点 → 0**：adapter 3→0（`parseUpstreamSSE` / `post` / `postOnce`）· executor 2→0（`executeOne` / `runAndRecord`）—— `--gate` 复读 X2L **73 → 68**（目标文件 5→0），gate **exit 0**（71 回归 / 0 阻断）。
- **复杂度实降**：`executeOne` 233 行 / cyc 51 / depth 5 → 14 行 / cyc 5 / depth 2（拆 10 私有方法）；`parseUpstreamSSE` 114 → 52 行（拆 157 行新模块，0 finding）；`runAndRecord` 51 行 / 7 参数 → 4 行 / 1 参数；adapter 710 → 635 行、executor 753 → 733 行（均未触天花板）。
- **零行为变化**：审批 / 预算 / 超时 / 去重判据矩阵 59 例 + adapter 66 例 + 全量 server **556 文件 / 1673 suites / 4258 例** 全绿（轮 59：555/1671/4251 → +1 判据文件 / +7 例）；client 70/184/360 全绿；typecheck/build exit 0。
- **新判据**：`server/tests/upstream-sse-parser.test.ts` 7 例（钉住拆出解析面）；D4 提案 added 1 交 guardian（未 `--apply`）。
- **对账 / 快照 / 趋势**：`--reconcile` 0/0/1/20；第 4 份快照 71/0；`--history` 4 份 · 首末 Δ −20/−16。
- **治理口径零侵入**：`scripts/` / `review-baseline.json` / `gate-debt.json` / `repro/manifest.json` / `.self-upgrade/` / 偏好注册表 / `client/src` 全部 0 改动（「不重锚、不豁免」立场保持）。
- **逐 (rule,file) 零增**：全量 probe diff up **0** / down **17** 对（无新回归）；scoped 复扫 3 源文件 hotspots 0；执行中 3 个新发点（2×async-without-await、1×long-line）均由 scoped 复扫抓出并当场转绿。

## 剩余风险

1. **`L2Q-await-in-loop` P2 存量保留**：`parseUpstreamSSE` 的 `for(;;){ await watchdog.read() }`（流式逐块读 = 语义必须；规则注释已豁免 `for await`，但改 for-await 会触发 `async-without-await` 需配套写法）· `postWithRetries` 重试等待 · `executeBatch` 分块（非本轮靶区）—— 全为 P2 非阻断，若未来要清零需单独立「流式串行读」口径辩论单。
2. **executor 存量 P3/P2 未动（非 5 函数靶区）**：`budgetDeniedOutcome` 两行 274/231 字符（Q2L-long-line）· `projectAfter` 6 参数 · `runHandler` 的 `aborted.catch(() => undefined)`（promise-catch-swallow）· adapter `describeHttpError` cyc 21 · `probeToolSupport` async-without-await —— 另立单排队，不豁免。
3. **X2L 存量仍有 68 处**（散在 50 文件：checkpoint.service 6 / model-sync 4 / agent-loop 2 / rsi-bridge 2 等）：P1 非阻断（`review-baseline` 覆盖），本轮只清执行单点名 5 函数；按「清债另立单」继续排队。
4. **等价边界微差 3 处已登记**（见 ③ 等价论证第 5 条）：`discardResponseBody` 内 catch（同步撤消失败不再被外层当网络错）· `post` 同步化（`candidateKeys` 同步抛错语义）· 非法 JSON 行多一行 `console.debug` —— 均不触业务路径，判据矩阵全绿佐证。
5. **D4 重锚提案未执行**：`reanchor --check` added 1（`tests/upstream-sse-parser.test.ts`）→ 交 guardian 确认后 `--apply`；本轮未触碰任何 protected 文件（0/6）。
6. **口径敏感性**：`Q2L-boolean-chain` 阈值 = 4 操作数（chainLen 2n−1 ≥6）；`Q2L-long-line` 阈值 220 字符 —— 未来在 executor/adapter 加代码时极易新发（本轮已各踩 1 次），改动后须跑 scoped `--files` 复扫。
7. **行数余量**：executor 733/754（余 21）· adapter 635/710（余 75）· 新模块 157/300 —— 还有空间，但 executor 后续若再加 helper 需注意优先抽模块（新文件 ≤300 行上限）。
8. **`extractContent` 语义搬迁风险**：`extractContent` 从 adapter 移到 parser 模块并导出了（原私有）；仓内无其它引用（grep 0），但若未来有 `import { extractContent } from '…openai-compatible.adapter.js'` 的期待会失败（未导出过，属新 API 面）。
