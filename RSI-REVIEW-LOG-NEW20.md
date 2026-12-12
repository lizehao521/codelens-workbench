# RSI-REVIEW-LOG-NEW20 — 全量质量与逻辑审查（第 20 轮）

> 日期：2026-12-12
> 范围：全项目代码质量与逻辑审查；本轮靶子见 §0.2。
> 对抗模式：`code.review` 上游本轮返回 HTTP 503（CodeArts 凭据过期，APIG.0602），按 NEW19 同一处置改用「静态闸门 + 分层深读 + 可执行探针」；上游对抗审查记 **UNEXEC**，不作通过。
> 纪律：逐目录分阶段推进，每阶段读文件 ≤12；每阶段清单立即追加落盘；全部阶段完成前不动源码（S-3/S-4/S-5/S-8 等修复在 §5 精炼阶段统一落盘）；未跑项写 UNEXEC，不伪造读数。

## 0. 执行基线

### 0.1 结构与验证面

- 工程：`server/`（Node 22 + TypeScript + Express + SQLite）、`client/`（React/Vite）、`scripts/`（跨平台构建/门禁）。
- 服务端验证声明：`server/package.json` 的 `verify = ["typecheck", "test"]`；`test` = `vitest run && npm run test:krsi`。
- 手册：`docs/agent/CODELENS-MANUAL.md` v2.75.0（已读）；`docs/agent/spec.md` 为唯一契约来源。
- 受保护目录：`tests/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`scripts/`、`self-upgrade/`（AGENTS.md §2）。本轮若按用户明确指令改动 `server/scripts/`，必须 `attribution=human` 并重锚 `.self-upgrade/baseline.json`。

### 0.2 本轮靶子

| # | 靶子 | 完成判据 |
|---|---|---|
| ①-1 | S-3 `agent-loop.service.ts:1337` finish() 每次终局拉全表调用行 | 仓储层新增带 `created_at >= ?` 的查询，finish 不再全表拉取 |
| ①-2 | S-4 `update.service.ts:207-214/333-335` 版本单调守卫写后校验 | 改为单语句 CAS：`MAX(version)+1 = expected` 才插入，冲突 0 行落库 |
| ①-3 | S-5 `call-resolver.ts:70-73` repairJson 修复后直接改写 arguments | 原始字节落 `args_repaired_from` 审计列 |
| ①-4 | S-8 `agent-loop.service.ts:806-813` 熔断复检在 executeBatch 之后 | 复核前移到 resolve 之后、执行之前 |
| ② | G1 第二层 `executor.service.ts recordFailure` 绕过 `renderToolObservation` | 失败 observation 走统一渲染+`sanitizeUntrustedText`；失败大输出归档 |
| ③ | G2 `run-krsi-conformance.mjs` SKIP 语义 | `KRSI_RESULT=SKIP` + `KRSI_STRICT=1` 严格开关 + 回执 `skipped` 位 |
| ④ | M1 红名单机械化 | `summarize-candidates.mjs` 从 `tmp/cand-report.json` 渲染，禁止手抄 |
| ⑤ | 静态判据：终局 return 路径 | AST 扫描 `runLoop/finishWithFinalAnswer` 每条 return 必须先经 `finish()`/`closeFailedRun()` |

## 1. 阶段一：`services/agent` 深读（本阶段读文件 ≤12）

读取：`agent-loop.service.ts`、`call-resolver.ts`、`update.service.ts`、`turn-ir.ts`、`run-state.service.ts`、`circuit-breaker.ts`、`agent-loop.helpers.ts`、`convergence-detector.ts`（8 个）。

### 1.1 发现清单

| ID | 严重度 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| A-01 / S-3 | P2 性能 | `agent-loop.service.ts:1337-1339` | `finish()` 每次终局都 `listBySession(session.id)` 拉整个会话的 `tool_calls`，再在内存按 `created_at >= runStartedAt` 过滤。长会话每次收尾 O(全表)，且是同步 DB 读压在终局路径。 | 代码：`const calls = this.deps.toolCalls.listBySession(session.id); const runCalls = runStartedAt ? calls.filter(...)`；仓储只有 `listBySession`。 | §5.1 新增 `listBySessionSince(sessionId, sinceCreatedAt)`，`finish()` 改调它 |
| A-02 / S-4 | P2 并发正确性 | `update.service.ts:207-214`、`333-335`；`policy.repository.ts:78-89` | 版本单调守卫是**写后校验**：`insertVersion()` 先 `INSERT ... SELECT MAX+1 RETURNING` 落库，再比较 `written !== parent+1` 抛错。并发/多进程下后写者先落一条超版本，再抛错——调用方看到失败，库里多了一条 π'，重试产生双版本。 | `insertVersion()` 只保证单语句取 MAX，不校验「当前 MAX 是否仍等于 parent」。 | §5.2 改成 CAS：`INSERT ... SELECT ... WHERE (SELECT COALESCE(MAX(version),0)+1) = expected`；返回 null 即冲突且零行落库 |
| A-03 / S-5 | P2 审计保真 | `call-resolver.ts:70-73`（实际 92-106）、`turn-ir.ts:9-17` | `repairJson` 修好截断 JSON 后直接改写 `call.arguments`/`rawArguments`，不记录「修复过」事实；`tool_calls.args_json` 只存修复后的参数，模型原始字节不可回溯，审计面与真实字节不符。 | `if (repairResult.ok && repairResult.repaired) { call.arguments = ...; call.rawArguments = JSON.stringify(...) }`，无字段保存原串。 | §5.3 `ToolCallIR` 增 `argsRepairedFrom`；`tool_calls` 增 `args_repaired_from` 列并落库 |
| A-04 / S-8 | P2 语义/可读性 | `agent-loop.service.ts:802-814` | 熔断复检（`reportedCircuit.has`）放在 `executeBatch` 之后；而真正的熔断判据在 `resolver.resolve()` 内（把 open 调用剔出 `items`）。位置与语义相反：已熔断的重复请求会先执行本轮其余工具，再中止。 | `resolved.circuitBlocked` 由 resolve 产生，却在执行后遍历；`resolved.items` 与 `circuitBlocked` 同源于 resolve。 | §5.4 把 `observations` 初始化与 `reportedCircuit` 复核整体前移到 `resolve()` 之后、checkpoint/executeBatch 之前 |
| A-05 | P3 可读性 | `agent-loop.service.ts:944-1002` | `finishWithFinalAnswer` 方法体整体多缩进 10 空格（`private` 起始于列 3，内部却按列 13 排版），与类内其他方法不一致；不影响解析但增加审读成本。 | 第 953 行起每行多出固定缩进。 | §5 精炼时统一缩进（不增行数） |
| A-06 | P3 可读性 | `agent-loop.service.ts:940` | `return { terminated: false };` 缩进为 4 空格，与同级语句 6 空格不一致。 | 同上。 | §5 修正缩进 |
| A-07 | P3 设计观察 | `agent-loop.service.ts` 多出口 | `runLoop` 有 5 条 return，其中 2 条依赖 `runTurn`/`executeToolRound` 的「terminated 已在本方法内 finish」口头契约；无机械判据，下一代新增分支容易漏收尾。 | `turnResult.kind === 'terminated'` 直接 `return;`；`round.terminated` 直接 `return;`。 | §6 新增 AST 静态判据 `check-terminal-return-paths.mjs`，把口头契约变成闸门 |

### 1.2 边界与结论

- `CircuitBreaker` 本身语义正确：阈值 3 次连续失败、成功清零、只有 failed/timeout 计数；S-8 的问题只在 loop 的复核时机，不在 breaker。
- `run-state.service.ts` 无新缺陷；其「只落结构化事实、不落参数正文」与 `tool_calls.args_json` 审计列职责不同，未混用。
- `convergence-detector` 的 `FAILED_TOOL_STATUSES` 含 `skipped`，而 `circuit-breaker.recordFailure` 只认 failed/timeout（AC-03/D-6），两者口径一致，无缺陷。
- 阶段结论：4 个用户指定靶子全部复现，另记 3 条 P3 可读性/架构观察；无 P0/P1 新增缺陷。

## 2. 阶段二：`services/tools` 深读（本阶段读文件 ≤12）

读取：`executor.service.ts`、`observation-render.ts`、`observation-render.test.ts`、`settle-error.ts`、`security-gateway.ts`、`effect-preview.ts`（6 个）。

### 2.1 发现清单

| ID | 严重度 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| T-01 / G1 | **P1 安全** | `executor.service.ts:689-735`（`recordFailure`） | 失败的 observation 完全绕开 `renderToolObservation` 与 `sanitizeUntrustedText`，用字符串模板直接拼 `outcome.error?.message`。若工具把外部内容塞进 error.message（`http_request` 响应体、MCP 上游错误、文件内容），该内容未经 `[neutralized-boundary]` 包裹与消毒就回灌模型——提示注入通道。成功路径 `recordSuccess` 走统一渲染，两条通道不对称。 | `recordFailure` 的 `observation: \`工具 ${toolCall.tool_name} 执行失败（${kind}）：${outcome.error?.message ?? outcome.summary}${suggestion...}\``；`renderToolObservation` 内部 `wrapUntrustedObservation` → `sanitizeUntrustedText`。 | §5.5 让 `recordFailure` 调 `renderToolObservation({status:'failed', error:...})`；渲染层新增失败语义 |
| T-02 / G1b | P2 证据链 | `executor.service.ts:692-700` | 失败的大输出**从不归档**：`artifactPath: null`、`truncated: false`，`inlinePreview` 直接 `serialized.slice(0, INLINE_PREVIEW_CHARS)`。超过预览上限的失败证据在审计面只剩前缀，且 DB 谎报 `truncated=false`。 | `recordFailure` 的 `toolResults.insert({ ..., artifactPath: null, truncated: false })`；`maybeWriteArtifact` 只在 `recordSuccess`（`:623`）调用。 | §5.5 同一补丁：`truncated = serialized.length > INLINE_PREVIEW_CHARS`，`await maybeWriteArtifact(...)` |
| T-03 / G1c | P3 可维护性 | `observation-render.ts:231-258` | 渲染器只有「执行成功」文案；失败语义需要模板扩展，否则无法复用统一消毒通道。 | `renderObservationBody` 的兜底和结尾都是 `工具 ${toolName} 执行成功`。 | §5.5 给 `ObservationInput` 增 `status?: 'success' | 'failed'`、`error?: {...}`，失败时文案改为「执行失败（kind）：message + 建议」 |
| T-04 | P3 设计观察 | `executor.service.ts` 的 `recordFailure` vs `recordSuccess` | 两个记录函数各自组装 `tool_results` 插入、SSE `tool_result`、`ExecutionOutcome` 返回，重复面较大；差异只在成功/失败字段。受 754 行 ceiling 约束，本轮不做大拆分，仅在 §5.5 内联精炼并保留结构。 | 两函数 60+ 行高度同构。 | 记录为后续拆分候选（`recordOutcome` 统一），本轮不扩大改动面 |
| T-05 | P3 安全观察 | `security-gateway.ts`、`effect-preview.ts` | 抽查未见新缺陷：SSRF 预检查在路径/审批之前；`FS_PURGE_OPERATIONS` 与 `FS_DELETE_OPERATIONS` 均按不可逆处理；effect preview 对超 500KB 文件跳过 diff 不阻断审批（文档化取舍）。 | 读源码 + 常量表。 | 无改动 |

### 2.2 边界与结论

- 成功路径的 `renderToolObservation` 以 `wrapUntrustedObservation` 统一打边界，失败路径是唯一漏口（G1 第二层）；本轮把该口封死。
- `observation-render.test.ts` 现有 9 例均只覆盖成功语义；本轮补失败语义时保持原用例不变（新增可选字段不改变旧行为）。
- 阶段结论：G1 的完整根因是「记录器分叉 + 渲染器只有成功语义 + 归档只在成功路径」，三者必须同一补丁修；单改 `recordFailure` 的字符串拼接仍会绕开 token 预算与边界标记。

## 3. 阶段三：`scripts/` 与验证闸门深读（本阶段读文件 ≤12）

读取：`server/scripts/run-krsi-conformance.mjs`、`server/scripts/krsi-conformance.ts`、`server/src/tools/builtin/agent-verify.tool.ts`、`server/src/tools/builtin/verify-package-dir.ts`、`server/scripts/check-self-upgrade.mjs`、`scripts/check-file-size.mjs`、`server/package.json`（7 个）。

### 3.1 发现清单

| ID | 严重度 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| G-01 / G2 | P2 可用性/可审计性 | `server/scripts/run-krsi-conformance.mjs:24-31,40-52,67-71` | 缺 Go 工具链时脚本直接 `process.exit(2)`（或 build/run spawn 失败 exit 2），没有机器可读的 `KRSI_RESULT=SKIP`；也没有 `KRSI_STRICT` 严格开关。后果：`npm test`（`vitest run && npm run test:krsi`）在无 Go 的机器上恒红；若有人为省事把缺 Go 改 exit 0，则又没有回执能区分「跳过」与「通过」。 | 三处 `process.exit(2)` 均无 reason 行；脚本无 strict 分支。 | §5.6 加 `KRSI_RESULT=SKIP reason=...`（宽松 exit 0）/ `KRSI_RESULT=FAIL`（strict exit 1）；支持 `KRSI_STRICT=1` 与 `--strict` |
| G-02 / G2b | P2 回执保真 | `server/src/tools/builtin/agent-verify.tool.ts:32-40,135-145,260-290` | `VerifyCheckResult` 无 `skipped` 位；`summarizeResults` 的 `ok` 只看 failed。若 krsi 输出 SKIP 但退出 0，会被统计成 passed；若退出非 0，又被算 failed。两种都不对——**「跳过了什么」必须永远可见且不能算通过**。 | `passed: !timedOut && code === 0 && signal === null`；`failedChecks = results.filter((r) => !r.passed)`。 | §5.6 增 `skipped: boolean`；`runOne` 识别 `KRSI_RESULT=SKIP`；`summarizeResults` 单独 `skippedChecks`；`data`/summary 回显 |
| G-03 / M1 | P2 证据链 | 缺失 `server/scripts/summarize-candidates.mjs`；`server/tmp/cand-report.json` 已存在 197KB | 红名单只能人抄：NEW19 实测「人抄一次就错两个数」。候选池自检（G5）在报告不是脚本渲染时没有意义。 | `tmp/cand-report.json` 含 `numTotalTestSuites=212`（实际 testResults 77）、`numFailedTestSuites=15`（实际 12 条 status!=='passed'），口径已漂移；9 个文件 asserts=0。 | §5.7 新建脚本，唯一数据源 `tmp/cand-report.json`，输出 markdown 表 + `--json`；禁止手写数字 |
| G-04 / ⑤ | P2 架构闸门 | `agent-loop.service.ts` 的 `runLoop`/`finishWithFinalAnswer` | 终局收口目前靠注释和口头契约（「terminated 已在本方法内 finish」），没有静态判据。S-1 的教训是「收尾动作分散在多个出口」，下一代新增 return 仍可能漏收尾。 | `runLoop` 5 条 return 中 2 条无直接 finish 调用；`finishWithFinalAnswer` 1 条 return。 | §6 新建 AST 扫描 `server/scripts/check-terminal-return-paths.mjs`，覆盖 `runLoop`/`finishWithFinalAnswer` + 委派契约（`runTurn`/`executeToolRound`） |
| G-05 | P3 门禁观察 | `scripts/check-file-size.mjs:23` | 扫描根含 `server/scripts`，新建脚本必须 ≤300 行；当前 `agent-loop.service.ts`（1539/1539）、`executor.service.ts`（754/754）、`update.service.ts`（392/392）、`call-resolver.ts`（450/450）均**零余量**。 | file-size-baseline 实测封顶。 | 本轮所有源码修复必须保持/压低行数；新增逻辑优先抽小模块或同义压缩 |
| G-06 | P3 门禁观察 | `server/scripts/check-self-upgrade.mjs:135-155` | `scripts/` 在受保护清单内，任何改动必须 `attribution=human` 并重锚 baseline；本轮按用户明确指令修改 `server/scripts/`，将执行 `--baseline` 重锚并保留 `attribution=human` 说明。 | 受保护前缀表 + AGENTS §2。 | §7 落盘后重锚 |

### 3.2 边界与结论

- `krsi-conformance.ts` 自身的 10 个用例和四态判决（0/1/2/3）健全；问题只在「入口脚本如何报告环境不可用」与「agent-verify 如何收执」两头。
- `check-file-size.mjs` 自证逻辑存在且严格（含 UNEXEC/孤儿/只降不升），本轮不改。
- 阶段结论：G2 必须三层同改（入口脚本 → 回执结构 → 汇总语义），只改任一层都会产生「跳过被当通过」或「环境缺失被判失败」。

## 4. 阶段四：`repositories` / `services/memory` / `utils` 交叉核对（本阶段读文件 ≤12）

读取：`policy.repository.ts`、`tool-call.repository.ts`、`tool-result.repository.ts`、`db.ts`、`schema.ts`（tool_calls/tool_results 段与迁移尾部）、`digest.ts`、`json-repair.ts`（7 个）。

### 4.1 发现清单

| ID | 严重度 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| R-01 | P2 数据模型 | `schema.ts:54-82`（`tool_calls` DDL） | 审计列只有 `args_json`（执行时参数），没有保存「模型原始字节」的列；S-5 修复事实无处落地。 | DDL 无 `args_repaired_from`；`sessions.controller.ts:175` 直接 `safeParseJson(row.args_json)`。 | §5.3 增列 `args_repaired_from TEXT`（新库 DDL + 旧库 migration 018） |
| R-02 | P3 迁移 | `schema.ts:476-768`（`applyMigrations`） | 迁移框架已有 17 版；新增列必须同时改 `SCHEMA_SQL` 与 `applyMigrations`，否则旧库缺列导致 insert 报错。现有代码对 `sessions.thinking_level` 用 `PRAGMA table_info` 幂等检查，模式可复用。 | `schema_migrations` 表 + v17 先例。 | §5.3 按 v18 迁移，`PRAGMA table_info(tool_calls)` 幂等加列 |
| R-03 | P3 查询 | `tool-call.repository.ts:118-123` | `listBySession` 有 `ORDER BY created_at ASC`，顺序正确；S-3 需要的是同一查询加时间下界，可复用索引 `idx_toolcalls_session(session_id, created_at)`——新增方法必须保留 ORDER BY。 | 索引存在（schema:84）。 | §5.1 `listBySessionSince` 使用同索引、同排序 |
| R-04 | 观察 | `db.ts:68-77` | `get<T>` 对「0 行」返回 `undefined`，`INSERT ... RETURNING` 的 CAS 冲突可用 `undefined` 判定；无缺陷。 | 源码。 | 无改动 |
| R-05 | 观察 | `digest.ts:34-57` | `canonicalizeArgs` 已处理环状/超深结构、`__proto__` 原型污染、volatile 字段；S-5 的 `args_digest` 计算沿用，无缺陷。 | 源码注释与实现一致。 | 无改动 |
| R-06 | P3 一致性 | `tool-result.repository.ts:26-50` | `truncated` 入参 boolean 落库 1/0，读取类型声明 `number`；`recordFailure` 目前传 false 且预览实际被 `INLINE_PREVIEW_CHARS` 截断，造成 DB 事实错误（见 T-02）。 | `inlinePreview: serialized.slice(0, INLINE_PREVIEW_CHARS)` + `truncated: false`。 | §5.5 传真实 `truncated` |

### 4.2 边界与结论

- `policy_versions` 的版本唯一性依赖 DDL 的 UNIQUE/PK；CAS 必须由 SQL 单语句保证，应用层比较不可替代（这也是 S-4 的本质）。
- 现有仓储层普遍以显式列名插入，新增 `args_repaired_from` 不会影响旧行（NULL）；读取用 `SELECT *` 的消费方需允许该字段。
- 阶段结论：数据模型能承载 S-5 证据，只需一次幂等迁移；无 P0/P1 新增缺陷。

## 5. 阶段五：API / 可观测面 / 客户端接口面（本阶段读文件 ≤12）

读取：`sessions.controller.ts`、`trace.repository.ts`、`client/src/services/api-sessions.ts`、`client/src/types`（引用结构）、`server/src/services/observability`（目录清单）（5 个）。

### 5.1 发现清单

| ID | 严重度 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| C-01 / S-5b | P2 审计透明度 | `sessions.controller.ts:170-180` | 会话详情把 `row.args_json` 解析后直接作为 `arguments` 返回；S-5 修复后 DB 有了 `args_repaired_from`，但 API 不返回该字段，前端与审计人仍无法知道「这条参数是修复后的」。 | `arguments: safeParseJson(row.args_json),`；无其他字段。 | §5.3 同步返回 `argsRepairedFrom: row.args_repaired_from`（可选字段，旧客户端不受影响） |
| C-02 | P3 类型 | `client/src/types`（SessionDetail） | 前端类型若不含 `argsRepairedFrom` 会忽略 extra 字段；本轮只做后端兼容字段，不改客户端类型，避免跨端联动风险。 | `api-sessions.ts` 以 `SessionDetail` 强转。 | 记录为后续类型同步候选 |
| C-03 | 观察 | `trace.repository.ts:78-90` | `listTraces` 已加 `started_at DESC, rowid DESC` 二级键，避免同毫秒并列刷新顺序漂移；实现与注释一致，无缺陷。 | 源码。 | 无改动 |
| C-04 | 观察 | `sessions.controller.ts:140-143` | 会话归属校验走 `assertSessionOwned`，设备令牌 + 空哈希恢复码路径有专门注释；抽查未见越权绕过。 | 源码。 | 无改动 |

### 5.2 边界与结论

- 本轮全栈检查重点是「审计事实是否能从 DB 一路到达 API」：S-5 的 `args_repaired_from` 若只落 DB 不暴露 API，审计面仍不完整，故 C-01 与 S-5 同批修复。
- 客户端无源码改动（避免类型面扩散）；接口为向后兼容的可选字段。
- 阶段结论：无 P0/P1 新增缺陷；记录 2 条 P3 后续项。

## 6. 阶段六：证据链与闸门架构核对（全阶段总表）

### 6.1 缺陷 × 可发现性 × 可拦截性矩阵

| 缺陷 | 修复前「谁能发现」 | 修复前「谁拦住」 | 修复后落点（证据链） |
|---|---|---|---|
| S-3 终局全表拉取 | 只能靠人读代码/压测；无性能判据 | 无 | 仓储方法签名本身表达「时间下界」；`finish()` 调用点可用 SQL 审计；新增单测可对 stub repo 断言只调用 `listBySessionSince` |
| S-4 版本写后校验 | 并发下只能靠事后发现双版本 | 无（后写者已经落库） | `INSERT ... WHERE MAX+1=expected` 单语句 CAS，冲突零行；SQL 即证据，不再依赖先写后比 |
| S-5 修复事实丢失 | 只能对比模型原始输出与 DB | 无 | `tool_calls.args_repaired_from` + API `argsRepairedFrom`；原始字节与执行字节并列可查 |
| S-8 熔断复检错位 | 读代码/行为观察 | 无 | 复核移到 `resolve()` 后、执行前；执行批次前即终止，杜绝「熔断后又跑一批」 |
| G1 失败观察绕过消毒 | 提示注入成功时不可见 | 无 | `recordFailure → renderToolObservation` 单一渲染通道，`wrapUntrustedObservation` 对成功/失败一视同仁 |
| G2 SKIP 不可见 | 环境缺 Go 时 CI 红/或被人为改绿 | 无 | `KRSI_RESULT=SKIP` 机器可读 + `skipped` 回执位 + `KRSI_STRICT=1` 严格开关 |
| M1 红名单手抄 | 每次靠人复读 JSON | 无 | `summarize-candidates.mjs` 单一数据源渲染；脚本输出即报告 |
| 终局 return 漏收口 | 只能靠评审记忆 | 无 | AST 判据 `check-terminal-return-paths.mjs`：每条 return 必经 `finish`/`closeFailedRun`（含委派契约 `runTurn`/`executeToolRound`） |

### 6.2 「闸门做进架构」的三条落地原则

1. **单一出口**：失败终局只能走 `closeFailedRun()`，成功/终止终局只能走 `finish()`；任何 return 由 AST 判据钉住（⑤）。
2. **证据随错误走**：G1 不再赌执行器渲染器记得消毒；失败结果也进 `renderToolObservation`，审计 `tool_results` 记录 `truncated` 与 `artifactPath` 的真实值（T-02）。
3. **报告必须机械生成**：M1 的候选红名单从 `tmp/cand-report.json` 渲染；G2 的跳过从进程输出 `KRSI_RESULT=SKIP` 自动进入回执 `skipped`，人不可改写。

### 6.3 评审结论

- 用户指定 8 项靶子（S-3/S-4/S-5/S-8 + G1/G2/M1 + ⑤）全部可复现、有明确根因、有可执行修法。
- 全项目其余抽查（agent 辅助模块、tools 安全网关、仓储、utils、controller/API、client 服务层）未发现 P0/P1 新增缺陷；记录 P3 改进项 6 条（A-05/A-06/A-07、T-03/T-04、C-02）。
- 精炼重构按「不改公共导出签名、不抬行数棘轮、不碰未授权目录」推进，详见 §7。
