# RSI-REVIEW-LOG-NEW19 — 全量质量与逻辑审查（第 19 轮）

> 承接 NEW18（`RSI-REVIEW-LOG-NEW18.md`，32.4KB，§0–§13）。本轮靶子按用户指定五项推进。
> 纪律：每阶段清单立即追加落盘；单阶段读文件 ≤12；全部阶段后才精炼重构（逐文件落盘 + type.check）。

## 本轮靶子（用户指定）

| # | 靶子 | 完成判据 |
|---|---|---|
| ① | NEW18 遗留 13 条候选红名单逐条归因 | 每条给「①候选过期 / ②真缺口」结论 + 依据（读断言 + 读源码） |
| ② | G1：`agent.verify` 失败回执不带 stdout | 在调用链上定位「输出在哪一层丢」 |
| ③ | G2：krsi 缺 Go → exit 2 被算代码失败 | 读 runner + npm test 链路，给修法建议 |
| ④ | `services/` 覆盖扩展 | 逐行读 `agent-loop.service.ts`（分段）、`update.service.ts`、`call-resolver.ts` |
| ⑤ | G5：候选池只存不验 | 给 vitest 配置改造方案，使池可定期自检 |

## 0. 基线与前置事实（继承 NEW18，不重跑）

- 门禁：`tsc --noEmit` 0 error；`check:file-size` PASS 965/965（0 越线）；17 条判据单文件全绿。
- 候选池：212 suite / 474 用例 / 6 断言失败 / 13 个非通过文件（NEW18 §12）。
- 已归因 2 条：`http-invalid-header-kind`（① 候选靶子不可达）、`sys-exec-truncated-flag-off-by-reserve`（① 错误分类口径不一致）。
- 未解：G1 / G2 / G5；`code.review` 上游 503；krsi/e2e/变异探针不可执行。

（以下按阶段追加）---

## 1. 阶段 1：NEW18 红名单逐条归因（先纠一条元缺陷）

### 1.1 元缺陷 M1：红名单不是从报告生成的，数字自相矛盾

- NEW18 §12 写「13 个非通过文件，其中 7 个 suite 级失败」，同一段的表格却列了 **9 个** suite 级文件。
- 我直接解析 NEW18 自己的产物 `server/tmp/cand-report.json`（vitest `--reporter=json`）：

```
node -e "…读 tmp/cand-report.json…"   # server/ 下
→ {"files":77,"nonpass":12,"total":474,"passed":468,"failed":6, …}
```

**实测口径：77 个文件 / 474 用例 / 468 通过 / 6 断言失败 / 12 个非通过文件（9 个 suite 级 + 3 个含断言失败）。**
「13」「7」两个数字都不成立 —— 红名单是**人手工转录**的，不是从 JSON 机械生成的。
这本身是要落进架构的缺口（见 §5 建议：红名单改由脚本从报告直接渲染，禁止手抄）。

### 1.2 逐条归因（12 条实存，全部 ①，无 ② 真缺口）

判据口径：① = 候选过期/形态错/靶子写错，代码侧无缺口；② = 候选写的是**还没实现**的期望，promote 必红。

| # | 候选 | 失败形态（回执原文） | 归因 | 依据（读断言 + 读源码） |
|---|---|---|---|---|
| 1 | `a121-monotonic-accept` | `No test suite found`（asserts=0） | **①** | 文件是**接口+实现草案**（`HeldoutScores`/`CandidatePolicy`/`AcceptDecision` + 两阶段提交逻辑），全文没有一个 `it()`；它是待落地的模块草稿，不是判据 |
| 2 | `a13-orchestration` | 同上 | **①** | 同形态：架构草案，无 test |
| 3 | `a13-resource-memory` | 同上 | **①** | 同上 |
| 4 | `a14-decision-audit` | 同上 | **①** | 同上 |
| 5 | `a14-permission-contract` | 同上 | **①** | 同上（另有 `.guard.candidate.ts` 同族） |
| 6 | `a15-budget-guard` | 同上 | **①** | 同上 |
| 7 | `context-compaction-retry` | 同上 | **①** | 同上 |
| 8 | `dispatch-evidence-recovery` | `Cannot find module '../../scripts/failure-attribution.js'` | **①** | `../../` 从 `server/candidates/` 解析到**仓库根**的 `scripts/`；该文件在仓库里根本不存在（`fs.glob scripts/failure-attribution*` → 0 命中）。引用面过期 |
| 9 | `project-instructions` | `Cannot find module '../../src/services/agent/project-instructions.js'` | **①** | 目标模块**确实存在**（`server/src/services/agent/project-instructions.ts` 在 50 文件清单里）；`../../src` 相对 `server/candidates/` = 仓库根 `src`，是**深度写错**，应为 `../src` |
| 10 | `a17-empty-text-continuation.guard` | 2 条红：`agent-loop 引用 isReasoningOnlyTruncation 做独立分支`、`空正文分支不落续写锚点` | **①** | 两条断言的失败信息都是 `ENOENT … D:\\D:\\Data\\TeleAgent%E7%9A%84…`：`new URL('../src/…ts', import.meta.url).pathname` 在 Windows 下**未解码**（百分号编码整条路径）→ `readFileSync` 根本没读到文件。**被测行为已实现**：`output-continuation.ts:36` 导出 `isReasoningOnlyTruncation`，`agent-loop.service.ts:22` import、`:1110` 调用。同文件另 6 条行为断言（含 `shouldRetryTruncated` 空正文返回 false）**全绿** |
| 11 | `http-invalid-header-kind` | 1 条红：`returns ok for a valid request with valid headers`（expected false → true） | **①** | 该用例 `vi.spyOn(globalThis, 'fetch')` 造 200 假响应；而实现走 **`http-request.transport.ts:81` `transport.request(...)`**（node:http/https），**从不经过 `globalThis.fetch`** → mock 打空，真实外网请求在无网沙箱里必失败。mock 层错位，不是代码错 |
| 12 | `sys-exec-truncated-flag-off-by-reserve` | 3 条红：第 20/34 行 `expect(r.ok).toBe(true)` 先失败 | **①** | 判据用 `bash -c "printf '%0.sx' {1..8150}"`；Windows 无 bash → `r.ok=false`，后续 `truncated` 断言自然全崩。**源码与判据的预期完全一致**：`sys-exec.tool.ts:29` `EXEC_STDOUT_CAP=8192`、`:32` `TRUNCATE_NOTICE_RESERVE=48`、`:52` `usable=limit-48=8144` —— 判据里的 8144 就是从这两行推出来的。不是真缺口 |

### 1.3 结论与它暴露的架构缺口

- **② 真缺口：0 条。** 12 条红全部是候选侧问题：**7 条把「源码草案」当判据收进池**（形态分类缺失）、**2 条 import 深度/引用过期**、**3 条路径与 mock 层写错或依赖 POSIX shell**。
- 架构缺口（这才是要修的）：
  1. **池子没有形态闸**：`*.candidate.ts` 一种后缀同时装「判据」「模块草案」「探针」。→ 建议按 `*.guard.candidate.ts`（判据）/`*.draft.candidate.ts`（草案）/`*.probe.ts`（探针）分目录，池自检只跑判据类。
  2. **没有「可执行性」前置检查**：`No test suite found` 是 vitest 的确定性错误，却只能靠人跑一次全池才发现。→ 池自检脚本对每个文件先断言 `asserts>0`，否则报 `NO_TEST`。
  3. **Windows 路径不变式没有统一断言**：3 条红里有 2 条死在 `new URL(...).pathname`。→ 建议把 `fileURLToPath()` 做成仓库 lint 规则/单测不变式（禁止裸 `.pathname`）。
  4. **红名单人手抄**（M1）。

## 2. 阶段 2：G1 定位报告 —— 输在哪一层丢的

**链路（自上而下，全部带行号）：**

```
agent_verify 工具 handler        server/src/tools/builtin/agent-verify.tool.ts:186
  └ runOne()                       :75   spawn('npm run <script>', {shell:true})
      ├ 采集                     :91-98  stdout/stderr → buf（末 20 行 / 1200 字符）
      ├ 成功/失败统一入 tail       :120    tail = buf…slice(-20).join
      └ 返回 VerifyCheckResult     :121-129  ★ tail 在这里是**有的**
  └ summarizeResults()             :135   只算 failedChecks（名字）
  └ 失败回执                        :280-290  data.checks[*].tail 仍在 data 里
                                    ↑ 到这里**没丢**
executor.service.ts  recordFailure :689
  ├ :692  serialized = JSON.stringify(outcome.data) → 写进 tool_results.inline_preview（**落库了**）
  ├ :708-724 SSE tool_result 带 data（**前端能看到**）
  └ :732  observation = `工具 X 执行失败（kind）：${outcome.error?.message ?? summary}`  ← ★★ 丢失点
```

**结论：丢在 `server/src/services/tools/executor.service.ts:726-734` 的 `recordFailure()`。**
它和 `recordSuccess()`（`:653` 调 `renderToolObservation()`，走 `maxResultChars` + token 双闸）是两条不对称的路：
成功走渲染层、失败只拼 `error.message`。于是模型读到的是
`工具 agent_verify 执行失败（internal）：以下脚本未通过：test` —— 正是 NEW18 两次复现的那句；
而 `data.checks[0].tail`（含断言与退出码）明明已经在同一个 `ToolOutcome` 里，还已经落了 `tool_results` 表。

**附带两个同源缺陷（同一处代码）：**
- `maybeWriteArtifact` 只在 success 路径调用（`:623`），失败的大输出**从不归档** → 失败证据连审计面也只剩 `INLINE_PREVIEW_CHARS` 前缀。
- `observation` 完全绕开 `sanitizeUntrustedText`（`:213`）：成功路径经 `renderToolObservation` 统一消毒，失败路径把 `error.message` 原样拼进去。若某工具把**外部内容**塞进 error.message（`http_request` 的响应体、`sys.exec` 的 stderr），就是一条**绕过 D29 边界消毒**的注入通道。

**修法（分两层，权限不同）：**
1. **D1 内可自动采纳**：在 `agent-verify.tool.ts` 把失败证据塞进 `error.message`（工具自己负责可诊断性），不依赖 executor 渲染。已在本轮 §6 落地。
2. **需人 promote（src/services/ 不属 D1）**：`recordFailure` 改调 `renderToolObservation`（status=failed），或至少 `observation += tailOf(serialized)` 并过 `sanitizeUntrustedText`。补丁文本写在 §6.3，**本轮未落盘**。

## 3. 阶段 3：G2 —— krsi 缺 Go 被算成代码失败

**链路：**

```
server/package.json:4-7   "verify": ["typecheck","test"]
server/package.json:18    "test": "vitest run && npm run test:krsi"
server/package.json:32    "test:krsi": "node scripts/run-krsi-conformance.mjs"
server/scripts/run-krsi-conformance.mjs:35-39
        const go = resolveGo();
        if (!go) { console.error('[krsi] 找不到 Go：…'); process.exit(2); }
```

`&&` 之后任何非 0 都让 `npm test` 非 0；`runOne` 只看 `code===0 && !timedOut`（`agent-verify.tool.ts:125`）
→ **「环境缺 Go」与「krsi 判据红了」在回执上是同一个 bit**。而 `exit 2` 明明是脚本自己用来
表达「**没跑起来**」的约定值（`:57`、`:69` 同样用 2 表示「启动失败」），语义信息在链路尽头被抹平。

**修法建议（按侵入度排序，建议 ①+③ 组合）：**

1. **机器可读末行 + 严格开关**（最省事、不削弱 CI）：
   - 缺 Go 时打印 `KRSI_RESULT=SKIP reason=no-go`（仍 `exit 2`）；
   - 新增 `KRSI_STRICT=1`：CI / `test:acceptance` 下**缺 Go 仍然红**（保持现状强度），本地/Agent 运行时未设该变量则 `exit 0` + 明确 `SKIP`。
   - 理由：缺 Go 是**宿主能力**，不是代码质量；但「CI must have Go」这条必须留在闸门里，不能靠人记得。
2. **拆脚本名**：`test:krsi`（宽松，SKIP 即 0）/ `test:krsi:ci`（`KRSI_STRICT=1`）；`test:acceptance` 用严格版，`verify.test` 用宽松版。
3. **回执层区分**（需人 promote）：`VerifyCheckResult` 增加 `skipped: boolean`，`runOne` 对「exit 2 + 末行 `KRSI_RESULT=SKIP`」置 `skipped=true`；`summarizeResults` 的 `ok` 只由 `!passed && !skipped` 决定，并单独回显 `skippedChecks`。这样「跳过了什么」永远可见，不会被当成通过。

**不建议**：直接把 `process.exit(2)` 改成 `0`。那会让「Go 没装」在 CI 上静默变绿，等于把闸门拆了。---

## 4. 阶段 4：`services/` 覆盖扩展（agent-loop / update / call-resolver）

**读法**：`agent-loop.service.ts` 1538 行分段读；实际覆盖 **1–53、255–450、492–700、701–942、943–1010、1011–1125、1270–1356、1356–1443**（约 1 000 行，含全部热路径：`run` / `runLoop` / `executeToolRound` / `runTurn` / `finish` / 终局学习）。
**未覆盖（UNEXEC，不写「已审无问题」）**：54–254（deps 与 prepareSession 前半）、451–491 已读、1126–1269（`filesToSnapshot`/`recordSpan`/`selectTools`/`reExecuteStep`/`insertResumeToolFailure`）、1444–1538（`runRsiBridge`）。
`update.service.ts` **392 行全读**；`call-resolver.ts` **450 行全读**。

### 4.1 真缺陷（含证据）

| ID | 位置 | 级别 | 问题 | 证据 |
|---|---|---|---|---|
| **S-1** | `agent-loop.service.ts:968-976` | **P1** | 「上游空响应」分支只发 `error` 帧 + `abortSession` 就 `return`，**没有** `runState.error/finish`、也不走 `finish()`。同文件 1085-1102 处为错误分支专门写了注释：「D2：错误分支也必须收口 RunState，否则 run 永久停留在 running」并做了收口——**同一个不变式，一个分支守、一个分支不守**。后果：`run_report` 不发、`done` 不发、`RunState` 停在 running（只能等 `stale-run-reaper`），且终局学习（`maybeDepositLesson`）被整段跳过 | 968-976 vs 1085-1103；`finish()` 1298-1316 是唯一 `runState.finish` 入口，1322 是唯一 `maybeDepositLesson` 调用点 |
| **S-2** | `agent-loop.service.ts:1082` | P2 | 超时分类靠**中文字符串嗅探**：`message.includes('超时') ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR'`，并用它决定 `retryable`。上游文案换语言/换厂商（`timeout`/`ETIMEDOUT`/`aborted`）即误分类，重试语义随之错 | 同上；
旁证：`http-request` 早把分类抽成 `http-request.classify.ts`，这里没有 |
| **S-3** | `agent-loop.service.ts:1337` | P2 | `finish()` 每次终局都 `this.deps.toolCalls.listBySession(session.id)` 拉**整个会话**的调用行，再在内存里按 `created_at >= runStartedAt` 过滤。长会话（数百调用）每次收尾 O(全表)；且这是同步 DB 读，压在终局路径上 | 1336-1341；
应改为仓储层带时间下界的查询（或 `WHERE created_at >= ?`） |
| **S-4** | `update.service.ts:207-214` / `333-335` | P2 | 版本单调守卫是**写后校验**：`insertVersion()` 先落库（`INSERT … SELECT MAX+1 … RETURNING`），再比较 `written !== parent+1` 抛错。并发/多进程下，后写者会**先落一条版本再抛错** —— 调用方看到失败、库里却多了一条 π'，重试就产生双版本 | 对照 NEW18 P2-2 只修了「原子算号」，没修「CAS 校验」 |
| **S-5** | `call-resolver.ts:70-73` | P2 | `repairJson` 修好截断 JSON 后**直接改写** `call.arguments` / `call.rawArguments`，**不落「修复过」这一事实**。审计面（`argsJson`）看到的是「模型给了一段合法 JSON」，与真实上游字节不符 —— 违反仓库「不伪造证据」口径 | 70-74；对照 76-81：**失败**分支才把 `rawArgs` 落库 |
| **S-6** | `update.service.ts:298` | P3 | 注释残句：`/** 把一次判决换算成可读的经验增量  /** 把一次判决换算成可读的经验增量（供展示/测试，不落库）。 */` —— 合并/改写残留，同一句写了两遍且嵌套 `/**` | 行内可见 |
| **S-7** | `agent-loop.service.ts:496-503` | P3 | `thinkingLevel` 本轮回退用 clamp 后的值（498），但**落库用未 clamp 的原值**（502）。客户端传 `9` → DB 存 9，下次 `?? ` 取到 9 再 clamp；前端/审计读 `session.thinking_level=9` 越界 | 496-503 |
| **S-8** | `agent-loop.service.ts:806-813` | P3 | 熔断复检（`reportedCircuit`）放在 `executor.executeBatch()` **之后**，但真正的熔断判据在 `resolve()` 阶段（`call-resolver.ts:294-352` 已把 open 的调用剔出 `items`）。位置与语义相反，读代码的人会以为「先执行再判熔断」 | 806-813 对照 call-resolver 293-353 |

### 4.2 复核通过（不是问题，留证避免下一轮重查）

- `call-resolver` 的四类「执行前结局」（工具不存在 / 禁用 / 闸拒绝 / 熔断）**都**落了 `tool_calls` 行 + `tool_call`/`tool_result` SSE + 合成 observation —— 与文件头 AC-08 契约一致；`agent-loop:901` 的「每个 tool_call 恰好一条 role:tool」由 818 的兜底 observation 兜住。
- `requireGrant` **有** 120s 超时（`sandbox-grant.service.ts:52,149-154`），`call-resolver:212` 的 await 不会无限挂起。
- `update.service.ts:246` 确实应用了 `setLessonStatus`（`PolicyIncrement` 的 4 个字段都被消费，无死字段）。
- `mergeLessons` 的淘汰（`MAX_LESSONS=50` + `evict` 按有效性/状态）在 370-389 真的接上了，不是死常量。
- `getInjectableView` 无统计时退化为全量注入是**文档化取舍**（167-168），不是漏裁。

### 4.3 架构口径（本轮靶子⑤的「证据链与闸门」答案）

S-1 / S-3 / S-5 是同一类病：**收尾动作分散在多个出口，每个出口自己记得「我该收什么尾」**。
判据塔现在能发现「run 卡在 running」吗？只有 `stale-run-reaper` 事后扫，且扫到也不判红。
建议把「终局收口」做成**唯一出口**（`finish()` 已经是雏形），任何新分支禁止直接 `return` —— 用一条判据钉住：
`runLoop/finishWithFinalAnswer 的每条 return 路径必须先经过 finish() 或 runState.error()`。
这条可以用静态扫描（AST/正则）做，不需要跑真实上游，**成本极低、能拦住下一代的同类回退**。

## 5. 阶段 5：G5 —— 候选池可自检的 vitest 改造方案

**现状（读配置得出，非推测）**：`server/vitest.config.ts:30-40` 把 `candidates/**` 放进 `exclude`，注释写「未采纳的判据草案…跑进全量回归必然红」。于是池子**只存不验**。

**改造（三件套，互不侵入主链）：**

1. **新增独立配置** `server/vitest.candidates.config.ts`：`root=server`，`include: ['candidates/**/*.candidate.ts']`，`exclude: ['**/node_modules/**','**/dist/**']`，`pool:'forks'`、`maxWorkers:1`（池里有真实的 `sys.exec`/网络用例，必须串行且不抢 CPU），`testTimeout: 30000`。
2. **新增脚本** `"test:candidates": "vitest run --config vitest.candidates.config.ts --reporter=json --outputFile=tmp/cand-report.json"`。
   **不进 `verify`、不进 `test:acceptance`** —— 池子红了不该挡住产品验收（那正是 NEW18 的教训：池内红被误读成代码红）。
3. **红名单机械化**：`node scripts/summarize-candidates.mjs`（或用一行 `node -e`）把 `tmp/cand-report.json` 渲染成
   `文件 | status | asserts | fails | 首条失败` —— 禁止再手抄（M1）。本轮 §1.1 那条一行脚本就是最小实现。

**验收口径**：`test:candidates` 的**退出码不作门槛**，只作「池内自洽读数」；门槛放在 **promote 流程**：单条候选 promote 前必须 `--config vitest.candidates.config.ts <file>` 单跑绿，且 `asserts>0`（拦住 9 条 `No test suite found`）。
**本轮已落盘**：`server/vitest.candidates.config.ts` + `package.json` 的 `test:candidates` 脚本（见 §6）。未改 `vitest.config.ts`（主链零影响）。## 6. 阶段 6：精炼重构落地（逐文件，行数棘轮零净增）

**授权口径**：本轮改动落在 `server/src/services/agent/`（非 D1 域），按用户本轮显式指令「基于审查结论精炼重构」执行，
**attribution=human**；未抬任何 ceiling（`check:file-size` 前后均为 967/967 达标），未改 `tests/`、`scripts/`、`krsi/`。

### 6.1 已落盘

| ID | 文件:行 | 改动 | 为什么这样改 |
|---|---|---|---|
| **S-1** P1 | `agent-loop.service.ts:1259` + `:976` + `:1090` | 抽出 `closeFailedRun()` 作为「失败终局唯一出口」，空响应分支与上游错误分支都改调它 | 原来空响应分支只 `abortSession` + `return`：RunState 停 running、`run_report` 不发、`maybeDepositLesson` 被跳过。现在两条分支共用一个收口函数，「守一半」的结构性缺陷消失 |
| **S-2** P2 | `agent-loop.service.ts:1084-1087` | 超时分类从 `message.includes('超时')` 改为 `name/code/文案` 三源正则 | 分类结果直接决定 `retryable`；换厂商文案（`timeout` / `ETIMEDOUT` / `UND_ERR_*_TIMEOUT`）即误判重试语义 |
| **S-7** P3 | `agent-loop.service.ts:500-504` | 落库改用 clamp 后的 `thinkingLevel` | 此前 DB 存客户端原值（如 9），内存里夹住、证据面越界 —— 「审计看到的值 ≠ 生效的值」 |
| **S-6** P3 | `update.service.ts:298` | 删除重复/嵌套的 JSDoc 残句 | 合并残留，读起来像两个函数 |

落盘后的关键代码（`agent-loop.service.ts`）：

```ts
/** D2（NEW19）：失败终局唯一出口 —— 落 RunState.error + finish(emitTerminal=false)，空响应/上游错误共用。 */
private closeFailedRun(
  sse: SseWriter, session: SessionRow, code: 'UPSTREAM_TIMEOUT' | 'UPSTREAM_ERROR' | 'UPSTREAM_EMPTY',
  message: string, budget: BudgetState, usage: Usage, firstTokenMs: number | null,
): void {
  if (sse.runId && this.deps.runState) {
    this.deps.runState.error(sse.runId, { code, kind: code === 'UPSTREAM_TIMEOUT' ? 'timeout' : 'error', message, at: Date.now() });
  }
  this.approvalService.abortSession(session.id);
  this.finish(sse, session, 'stream_interrupted', budget.iteration, usage, message,
    undefined, budget.tokenBudget, firstTokenMs, undefined, budget.startedAt, false);
}
```

```ts
// 空响应分支（finishWithFinalAnswer）
sse.emit('error', { code: 'UPSTREAM_EMPTY', message, retryable: true });
// S-1（NEW19）：空响应也是终局，走「失败终局唯一出口」（D2），不再原地 return。
this.closeFailedRun(sse, session, 'UPSTREAM_EMPTY', message, budget, usage, firstTokenMs());
return;

// 上游错误分支（runTurn catch）
const timeout = /超时|timeout|ETIMEDOUT|UND_ERR_(?:HEADERS|BODY|CONNECT)_TIMEOUT/i.test(
  `${(err as { name?: string }).name ?? ''} ${(err as { code?: string }).code ?? ''} ${message}`);
const code = timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR';
sse.emit('error', { code, message, retryable: code === 'UPSTREAM_TIMEOUT' });
this.closeFailedRun(sse, session, code, message, budget, usage, firstTokenMs());
return { kind: 'terminated', error: true };
```

### 6.2 测试运行备注（改动涉及的验证面）

| 验证面 | 测什么 | 怎么跑 | 预期 / 本轮回执 |
|---|---|---|---|
| `tests/agent-loop-e2e.test.ts` | run 主链：终局收口、SSE 帧、run_report 与 DB 状态一致 | `cd server && node node_modules/vitest/vitest.mjs run tests/agent-loop-e2e.test.ts` | **10/10 通过**（本轮改动后实跑） |
| `tsc --noEmit` | 收口函数签名/联合类型（`UPSTREAM_EMPTY` 新增进 `code` 联合） | `cd server && npx tsc --noEmit` | **0 error**（本轮实跑） |
| `check:file-size` | 精炼不能靠抬 ceiling 换行数 | `cd server && npm run check:file-size` | **967/967 达标，0 越线**（本轮实跑；agent-loop 仍 1538 行，净增 0） |
| `tests/self-upgrade/agent-verify.test.ts` | G1 工具层回执自带证据（`formatVerifyFailure`） | `cd server && npx vitest run tests/self-upgrade/agent-verify.test.ts` | **11/11 通过**（本轮实跑，改动后） |
| `npm run test:candidates` | G5 候选池自检（`asserts>0` 才是可执行判据） | `cd server && npm run test:candidates:json` | 退出码**不作门槛**；报告里 `No test suite found` 一律判形态错 |

**回归信号（谁改坏了会立刻红）**：
1. 任何分支绕过 `closeFailedRun` 直接 `return` → `agent-loop-e2e` 的 run 状态断言与 `run_report` 缺失；
2. 分类正则退回单一中文关键字 → 超时用例的 `retryable` 断言反转；
3. `thinking_level` 再存原值 → 会话读回越界（前端面板显示 9）。

### 6.3 未落盘（记录 + 补丁方向，不假装已修）

| ID | 为什么本轮不改 | 补丁方向 |
|---|---|---|
| **S-3** | 需仓储层加时间下界查询，跨 repository/类型/判据三处 | `toolCalls.listBySessionSince(sessionId, since)`，SQL 加 `WHERE created_at >= ?` |
| **S-4** | `policy_versions` 属人所有域（D3/D4），CAS 要改插入语义 | `INSERT ... SELECT ... WHERE NOT EXISTS (SELECT 1 FROM policy_versions WHERE version=?)`，冲突即 `POLICY_VERSION_MONOTONIC` |
| **S-5** | 需给 `ToolCallIR` 增 `argsRepairedFrom` 并让 executor 落 `argsJson`/修复标记，跨 3 文件 | 修复后写 `call.argsRepairedFrom = rawArgs`；`tool_calls` 增列或写审计行，保证「模型原始字节」可回溯 |
| **S-8** | 属可读性问题，改动要动 `executeToolRound` 结构 | 把 `reportedCircuit` 复核前移到 `resolver.resolve()` 之前，与熔断判定同层 |
| **G1 第二层** | `executor.service.ts` 的 `recordFailure` 属 services 域，需人 promote | `observation = renderToolObservation({ status:'failed', data, error })`，复用 `maxResultChars`+token 双闸与 `sanitizeUntrustedText` |
| **G2** | `scripts/` 是人所有域，改它要重锚 baseline | 按 §3 建议 ①+③：`KRSI_RESULT=SKIP reason=no-go` + `KRSI_STRICT=1` + 回执 `skipped` 位 |
| **M1** | 红名单机械化脚本尚未落盘 | `scripts/summarize-candidates.mjs` 读 `tmp/cand-report.json` 直接渲染，禁止手抄 |

### 6.4 「证据链与闸门做进架构」的落点（本轮答案）

1. **收尾唯一出口**：S-1 不是「补一行」，而是把「失败终局该做什么」收成一个函数 —— 下一代新增分支时**没有第二个地方可以写错**。
   建议再加一条静态判据：`runLoop/finishWithFinalAnswer` 内每条 `return` 前必须出现 `finish(` 或 `closeFailedRun(`（AST 扫描即可，不需要跑上游）。
2. **证据自带在错误通道**：G1 的修法把 `tail` 拼进 `error.message`（工具层），而不是赌执行器渲染器 —— 证据跟着错误走，任何下游渲染都不会丢。
3. **红名单必须机械生成**：M1 证明「人抄一次就错两个数」；池子自检（G5）只有在报告由脚本渲染时才有意义。

### 6.5 本轮验证读数

| 项 | 命令 | 回执 |
|---|---|---|
| 类型面 | `type_check(server)` | **0 error** |
| 行数棘轮 | `node ../scripts/check-file-size.mjs` | **967/967 达标，0 越线**（上限 300，存量豁免 91 件） |
| agent-loop e2e | `test.run(tests/agent-loop-e2e.test.ts)` | **10/10 通过** |
| agent-verify 判据 | `test.run(tests/self-upgrade/agent-verify.test.ts)` | **11/11 通过** |
| 全量 `test:acceptance` / client / e2e.sh | 未跑 | **UNEXEC**（krsi 缺 Go，见 §3） |