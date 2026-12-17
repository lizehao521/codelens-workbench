# VERIFICATION-REPORT — 双向审查核实报告（第一向：文档 ↔ 代码）

> Feature：`bidir_review_fix`　阶段：2（双向核实）　日期：2026-12-15
> 输入：`docs/CODELENS-FIX-DOC.md`（66 项）＋ 真实代码
> 规则：本阶段未修改任何源码。每项执行"双重核实"：
> ① 原始问题真伪（确认 / 误报 / 需修正）
> ② 预置修复判据走查（满足 / 部分满足 / 不满足）
> 结论口径：**确认**=文档问题真实存在；**误报**=与代码不符；**需修正**=方向对但描述/路径/方案与现状有出入。

---

## 一、基线小节

（承 `FIX-TRACKER.md` §4.1）

| 套件 | 结果 | 状态 |
|---|---|---|
| server typecheck | exit 0 | 通过 |
| server unit | 271 文件 / 2173 passed | 通过 |
| server integration | 98 文件 / 942 passed / 3 skipped | 通过 |
| server suite-floor | krsi 二进制缺失（go 不可用） | UNEXEC-ENV |
| server task-metadata / tool-contract / file-size | PASS / PASS(28 工具) / PASS(1012 文件) | 通过 |
| server runtime-view / terminal-returns | skipped / OK | 跳过 / 通过 |
| client test | 63 文件 / 321 passed | 通过 |
| minis test / typecheck | 无测试文件 / exit 0 | UNEXEC-无测试面 / 通过 |
| evo server typecheck+build | exit 0 | 通过 |
| evo client build | exit 0 | 通过 |
| e2e | 未跑（延期至 P0 批次） | 计划内 |

---

## 二、逐项核实区

### 2.1 P0（6 项）

| 编号 | 结论 | 代码证据（文件:行号） | 证据强度 | 修复可行性 | 预置复核 | 缺口/处置 |
|---|---|---|---|---|---|---|
| H-1 | 确认（已修复） | `server/src/services/agent/agent-loop.service.ts:487-503` catch 块 `// FIX: H-1` + `runState?.finish(runId,'error',null,usage)` | 静态确证 | 已落地 | **满足** | 可选加固：502 行补 `void`（NEW-7） |
| H-2 | **需修正** | `server/src/services/agent/run-state.service.ts:94-108`：`enqueueWrite` 为同步直调（`Promise.resolve(fn())`），**无 writeQueues Map**；11 个 RMW 方法全部走它；`read():121-129` JSON.parse 失败静默 return null | 静态确证 | 可维持（单线程同步等价安全） | **部分满足** | ①方案与文档"Promise 队列"不符（名不副实，实为同步串行化）；②`read()` 静默吞错；③`next.finally` 无 catch。→ 修补清单（补 console.warn） |
| H-3 | 确认（已修复） | `client/src/stores/runStore.ts:80-83` beginRun→bumpDetailSeq；`serverSessionStore.ts:61-66,118,125,143` reqId 代次校验；`agent-stream-handlers.ts:129-133` onDone→reconcileAfterRun | 静态确证 | 已落地 | **满足** | 无实质缺口 |
| H-4 | 确认（已修复） | `server/src/services/rsi/rsi-bridge.service.ts:72-92` sessionLocks/withSessionLock；`:110-122` compare 被包裹；调用方 `agent-loop.service.ts:1395` fire-and-forget | 静态确证 | 已落地 | **满足** | generation 仍 `prevGeneration+1` 非 DB 原子（进程内锁缓解）；`next.finally` 无 catch（NEW-4） |
| W-1 | 确认（已修复） | `codelens-evolution-workbench/server/src/app.ts:16-28` checkReseedAuth（空 token→403、错 token→401）；`:111` listen `'127.0.0.1'`；`ops-router.ts:143-150` 同口径 | 静态确证 | 已落地 | **满足** | token 非恒定时间比较（低危，建议区） |
| W-2 | 确认（`&&` 已改，仍有前缀漏洞） | `codelens-evolution-workbench/server/src/ops-core.ts:126-135`：`normalized.startsWith(root) && !includes('..')`；`WORKSPACE='/workspace'` 无分隔符边界 | 静态确证 | 可行（path.resolve + base+sep 比较） | **部分满足** | `/workspace-evil/x.md` 可绕过 → 审查检查点（任务 4.5） |

### 2.2 P1（14 项）

> 计数勘误：文档 P1 标题"15 项"实为 **14 问题项 + 1 闸门**（tasks 2.3 已注明）。

| 编号 | 结论 | 代码证据（文件:行号） | 证据强度 | 修复可行性 | 预置复核 | 缺口/处置 |
|---|---|---|---|---|---|---|
| M-1 | 确认 | `agent-loop.service.ts:935-939` `// FIX: M-1` 收敛判定前 `if (budget.aborted) finish('aborted')` | 静态确证 | 已落地 | **满足** | 无 |
| M-4 | 确认 | `context-manager.service.ts:51-63` `// FIX: M-4` JSON.parse 后 `Array.isArray`，非数组 console.warn 跳过 | 静态确证 | 已落地 | **满足** | 无 |
| M-5 | 确认 | `rsi/ledger-verify.ts:358-369` `// FIX: M-5` `next_manifest == null` 守卫 | 静态确证 | 已落地 | **满足** | 无 |
| M-6 | 确认 | `agent-loop.service.ts:704-712` `// FIX: M-6` delete(710) 先于 release(712) | 静态确证 | 已落地 | **满足** | 无 |
| M-10 | 确认 | `judge/judge.service.ts:244-271` `// FIX: M-10` `db.transaction(()=>{insertRun; insertVerdicts})` | 静态确证 | 已落地 | **满足** | 文档路径 `judge/judge.repository.ts` 实际为 `server/src/repositories/judge.repository.ts`（NEW-6） |
| M-11 | **需修正** | `code-review/adversary.service.ts:116-124` `// FIX: M-11` catch 返回 `[]` → disputes 空 → `converged=true` | 静态确证 | 易（降级标记 unexec） | **部分满足** | 目标"不穿透 500"达成，但文档要求降级为 **unexec**，实际静默当"无争议收敛" → 修补清单 |
| M-17 | 确认 | `client/src/components/agent/AuditView.tsx:106-127` `// FIX: M-17` loadSeqRef 代次守卫（成功/失败/finally 三处） | 静态确证 | 已落地 | **满足** | 无 |
| M-18 | 确认 | `client/src/hooks/useChartData.ts:62-69,109-112` `// FIX: M-18` dispose→terminate，仅卸载时 | 静态确证 | 已落地 | **满足** | 无 |
| M-19 | **需修正** | `client/src/services/api-rsi.ts:467-471` getRsiIterations 已校验；`:491-493` `planRsiDomain` 仍 `return (await res.json()) as RsiDomainPlan` 零校验 | 静态确证 | 易（补同口径校验） | **部分满足** | 文档覆盖两者，实修仅一处 → 修补清单 |
| M-20 | 确认 | `client/src/services/api-rsi.ts:398-407` `// FIX: M-20` score 缺失→null、id `Number.isFinite` 过滤 | 静态确证 | 已落地 | **满足** | id 兜底 0 可能撞号（低，建议区） |
| M-21 | 确认 | `client/src/services/stream.ts:139-166,193-194` `// FIX: M-21` isWellFormed 守卫（tool_call 必填 callId/name/arguments） | 静态确证 | 已落地 | **满足** | default 分支仅对象存在性检查（符合文档最低要求） |
| E-1 | 确认 | `minis-evolution-engine/evolution-engine.ts:295-315` `// FIX: [E-1]` config 变量逐项赋值 | 静态确证 | 已落地 | **满足** | --once 空实现、parseInt 无 NaN 防护（非 E-1 范围） |
| E-2 | 确认 | `minis-evolution-engine/codelens-client.ts:337-352` `// FIX: [E-2]` `!verifyResponse.ok ? 'timeout'` | 静态确证 | 已落地 | **满足** | 无 |
| E-3 | **需修正** | `minis-evolution-engine/scorer.ts:251-253` `// FIX: [E-3]` 传 context.knownBugs；但 `evolution-engine.ts:315` CLI 入口仅传 `{config}`，`this.knownBugs = options.knownBugs ?? []`（98）→ CLI 下仍空 | 静态确证 | 易（入口注入） | **部分满足** | 端到端仍为空 → 修补清单 |

### 2.3 P2-已修（9 项）

| 编号 | 结论 | 代码证据（文件:行号） | 证据强度 | 修复可行性 | 预置复核 | 缺口/处置 |
|---|---|---|---|---|---|---|
| M-7 | 确认 | `agent-loop.service.ts:718` `detachWriter`（finalizeRun 于 :504 finally 无条件调用） | 静态确证 | 已落地 | **满足** | 无 |
| M-13 | 确认 | `client/src/stores/runStore.ts:129,150` applyDone/failRun 均 `pendingGrant:null` | 静态确证 | 已落地 | **满足** | 无 |
| M-14 | 确认 | `serverSessionStore.ts:119,149,154` 错误路径回滚 `prevPersisted` | 静态确证 | 已落地 | **满足** | 无 |
| M-15 | 确认 | `serverSessionStore.ts:192,204` `wasActive` 条件写指针 | 静态确证 | 已落地 | **满足** | 无 |
| M-16 | 确认 | `client/src/stores/toolCallStore.ts:285` markRetry `error:undefined` | 静态确证 | 已落地 | **满足** | 无 |
| W-3 | 确认 | `evo-workbench/server/src/ops-router.ts:85-99` `[W-3]` BEGIN/COMMIT/ROLLBACK 手动事务 | 静态确证 | 已落地 | **满足（语义等价）** | 非 db.transaction API，语义等价 |
| W-4 | 确认 | `evo-workbench/server/src/app.ts:99-109` SIGINT/SIGTERM → db.close() | 静态确证 | 已落地 | **满足** | 无 |
| W-6 | 确认 | `evo-workbench/client/src/api.ts:8-9,20-21` AbortController+setTimeout，finally clearTimeout | 静态确证 | 已落地 | **满足** | 无 |
| W-7 | 确认 | `evo-workbench/client/src/components/RoundDetail.tsx:58` `p.total > 0 ? ... : 0` | 静态确证 | 已落地 | **满足** | 无 |

### 2.4 P2-未修（12 项，新编码）

| 编号 | 结论 | 代码证据（文件:行号） | 证据强度 | 修复可行性 | 备注 |
|---|---|---|---|---|---|
| M-2 | 确认 | `server/src/services/tools/executor.service.ts:444` DB `errorKind:'revised'` vs `:465` outcome `kind`（reject→'not_found'）；`:302` 决定 kind | 高 | 可行 | DB 与 outcome 统一（DB 跟随 outcome 口径） |
| M-3 | 确认 | `rsi/cross-generation-verdict.ts:97-102` catch 后仍 `throw mapEvidenceError`；`cross-generation-contract.ts:197-208` throw；`refuseCrossGenerationVerdict(:136)` 不含非法转换 | 高 | 可行 | 非法转换映射 refused |
| M-8 | **需修正** | `providers/openai-compatible.adapter.ts:585` 监听挂 run 级 signal；`:626-630` 注释"不能统一摘除"；非流式 chat→post 重试累积 | 高 | 需调整 | 按流式/非流式分层摘除 |
| M-9 | 确认 | `agent/context-manager.service.ts` 全文无锁/队列（buildView:110 → compact:141） | 高 | 可行 | per-session 互斥 |
| M-12 | 确认（路径修正） | `services/code-review/report.repository.ts:91,92,133,134,173` 5 处 JSON.parse 无 try/catch；另 `services/post-sync-verify/report.repository.ts:53,54` 2 处（NEW-3） | 高 | 可行 | 主目标 code-review；两文件均修 |
| W-5 | 确认 | `evo-workbench/server/src/ops-core.ts:29-42` 规则顺序 '修复'/'已修复' 先于 '驳回'/'误报'；'降级观察' 先于 '对抗真 finding' | 中高 | 可行 | 调整规则顺序+收紧正则 |
| E-4 | 确认 | `minis-evolution-engine/scorer.ts:3` 注释 40/30/20/10 vs `:19-24` 实际 50/0/30/20 | 高 | 可行 | 统一权重（变异权重为 0 需恢复） |
| E-5 | 确认 | `scorer.ts:259` get(candidate.targetPath) vs `:322-324` key 来自 `extractFilesFromPatch` | 中高 | 可行 | 统一 key |
| E-6 | 确认 | `proposal-generator.ts:703` 解构 strategies 但 `:723` 循环用常量 STRATEGIES | 高 | 可行 | 改用 strategies |
| E-7 | 确认 | `proposal-generator.ts:557-566` hunk header 用整文件行数，与实际截取区段不符 | 中 | 可行 | 按实际 hunk 计算 header |
| E-8 | 确认（需调整） | `minis-evolution-engine/types.ts:132-134` `{} as Interface` 值导出；值引用仅 `evolution-engine.ts:9,333` | 高 | 需调整 | 删除值导出 + 改 type-only |
| E-9 | **需修正** | 实际在**根** `scripts/generate-token-docs.ts:7-8`（非 minis/scripts/）；根 package 无 `"type"`（默认 CJS），`__dirname` 可用 | 中 | 需调整 | 先定运行方式；改动无害但原判不成立 |

### 2.5 P3（24 项）

> 全部 24 项均可在真实文件定位；默认"确认延期"。归属需修正：L-3 文件应为 `run-state-report.ts`（且"死代码"不成立）、L-9/L-10 模块应为前端、L-1 补 `agent-finish.ts:87`。

| 编号 | 是否仍存在 | 证据（文件:行号） | 备注 |
|---|---|---|---|
| L-1 | 存在 | `agent-finish.ts:87-88` reportedRuns.add；全仓无 delete/clear | 无界增长成立 |
| L-2 | 存在 | `run-state.service.ts:264-298` finish 无幂等标志；与 H-2 队列无重叠 | 与 H-2 独立 |
| L-3 | **需修正** | 实际 `run-state-report.ts:26-35`；budget 分支可命中（非死代码） | 文档描述错误 |
| L-4 | 存在 | `openai-compatible.adapter.ts:182,191,201` `parsed.message.slice` 无 typeof 校验 | — |
| L-5 | 存在 | 服务端 `adapter.ts:352-357` 按行；客户端 `stream.ts:263-268` 按帧 | — |
| L-6 | 存在 | `native-channel.ts:89` Math.random | — |
| L-7 | 存在 | `react-parser.ts:135-157` scanBalancedObject 无代码块上下文检查 | — |
| L-8 | 存在 | `manifest-builder.ts:321-334` scorable 缺 verdict 才补 absent | 有意设计，可保留低 |
| L-9 | 存在（模块应为前端） | `client/src/services/stream.ts:251-262` MAX_FRAME_BYTES=1<<20 超限 throw | DOC-3 |
| L-10 | 存在（模块应为前端） | `RsiIterationGate.tsx:61-79` load 无 seq ref | DOC-4 |
| L-11 | 存在 | `runStore.ts:80-96` 未清 meta | — |
| L-12 | 存在 | `useModelMarket.ts:213-221` 不检查 providersLoading | — |
| L-13 | 存在 | `ToolCallCard.tsx:92-96` retryCount<3 | — |
| L-14 | 存在 | `RsiIterationGate.tsx:61-79` cleanup 仅 clearInterval，无 cancelled | — |
| L-15 | 存在 | `AppShell.tsx:67,76` setItem 不在 try/catch | — |
| L-16 | 存在 | `ProviderZone.tsx:133-137` 不验证 defaultModel 有效性 | — |
| L-17 | 存在 | `McpZone.tsx:99-113` load 无取消 | — |
| L-18 | 存在（弱） | `ToolApprovalBar.tsx:68-88` 依赖 busy，跨过期后锁死 | — |
| L-19 | 存在 | `api-observability.ts:82` 解析失败伪装 conflict 空 | — |
| L-20 | 存在 | `api-judge.ts:139-143` 无 `?? []` | — |
| L-21 | 存在 | `api-rsi.ts:513-516` 手写错误解析未走 redactSecrets | — |
| L-22 | 存在 | `ModelMarket.tsx:310,318` parseInt 无 NaN 检查 | — |
| L-23 | 存在 | `ToolCallCard.tsx:222-224` review.usage 无缺失防护 | — |
| L-24 | 存在 | `api-http.ts:13-16` withQuery 类型不含 null | — |

---

## 三、预置修复复核区

| 编号 | 判据走查 | 缺口 | 处置 |
|---|---|---|---|
| H-1 | 满足 | 502 行 finish 未 void/await（NEW-7） | 直接进验证 |
| H-2 | **部分满足** | 无真队列（同步直调）；read() 静默吞错；finish Promise fire-and-forget 风险 | 进修补清单（最小修补：console.warn 可观测性） |
| H-3 | 满足 | — | 直接进验证 |
| H-4 | 满足 | next.finally 无 catch → unhandledRejection 风险（NEW-4） | 直接进验证（建议区记录） |
| W-1 | 满足 | token 非恒时比较（低危） | 直接进验证 |
| W-2 | **部分满足** | startsWith 前缀绕过 `/workspace-evil` | 审查检查点（任务 4.5） |
| M-1/M-4/M-5/M-6/M-10/M-17/M-18/M-20/M-21 | 满足 | — | 直接进验证 |
| M-11 | **部分满足** | catch 降级 `[]`→converged，未标 unexec | 进修补清单 |
| M-19 | **部分满足** | planRsiDomain 零校验 | 进修补清单 |
| E-1/E-2 | 满足 | — | 直接进验证 |
| E-3 | **部分满足** | CLI 入口未注入 knownBugs | 进修补清单 |
| M-7/M-13/M-14/M-15/M-16/W-3/W-4/W-6/W-7 | 满足 | — | 直接进验证 |

**修补清单汇总（阶段 3 处理）**：H-2（可观测性）、M-11（降级语义）、M-19（planRsiDomain 校验）、E-3（入口注入）+ W-2（审查检查点）。

---

## 四、文档矛盾澄清区

| # | 矛盾 | 澄清结论 | 佐证 |
|---|---|---|---|
| DOC-1 | §七"3 个高严重度" vs §一 H×4 | **三重不一致**：§一列 H-1~H-4 共 4 项；§七称 3 个；"降级 3 条（H1/H2/M3）"与 H-1/H-2 仍在 §一冲突；算术 5-2-2=1≠3。建议改为"原 7 项 → 降级 3 → 撤销 2 → 保留 H-3/H-4 共 2 项"，H-1/H-2 标注"已修复/已降级" | `CODELENS-FIX-DOC.md:12,38,75,98,452,455` |
| DOC-2 | "幽灵 M-22" | 确认悬空引用：M-22 仅出现在 `:439` P2 路线图，全文正文止于 M-21。建议删除或补写 | `:439` |
| DOC-3 | L-9 模块归属 | 属**前端**（`client/src/services/stream.ts`），模块列写"后端"错误 | `:355` |
| DOC-4 | L-10 模块归属 | 属**前端**（`RsiIterationGate.tsx`），模块列写"后端"错误 | `:356` |
| DOC-5 | W-8 未入批次 | 确认 W-8 不在 P0/P1/P2/P3 任一批次。建议拆分 W-8a（evo 9 处，升中）/ W-8b（server 11 处，保持低） | `:401,409-443` |
| DOC-6 | §七撤销 2 条误报与 M-1/M-8 编号复用 | 确认编号复用：被撤销的"judge 异步/anyFail 遮蔽"已消失，M-1/M-8 号被新问题占用。建议加后缀区分 | `:452,133,203` |
| W-8 | 定级建议 | 吞错点实测 **20 处**（server 11 + evo-workbench 9，client 0）。建议 W-8a 升"中"（UI 静默失败）、W-8b 保持"低"（best-effort）。**请用户拍板** | Grep 统计 |
| PATH-1 | M-12 路径 | 修正为 `services/code-review/report.repository.ts`（5 处）；另 `services/post-sync-verify/report.repository.ts` 2 处 | Glob 确认 |

---

## 五、新发现附录（NEW-1 起，不擅自入批次）

| 编号 | 发现 | 证据 | 建议 |
|---|---|---|---|
| NEW-1 | L-3 文件归属错误且"死代码"判断不成立 | `run-state-report.ts:26-35`；`agent-loop.service.ts:621` budget 写入后必命中 | 文档勘误 |
| NEW-2 | E-9 实际文件为根 `scripts/generate-token-docs.ts`（非 minis/scripts/），根为 CJS，`__dirname` 可用 | 文件系统 + `package.json` 无 `"type"` | 核实运行方式后再定 |
| NEW-3 | M-12 另涉 `services/post-sync-verify/report.repository.ts`（2 处 JSON.parse） | `:53,54` | 一并修复 |
| NEW-4 | H-4 `next.finally(...)` 未 catch → unhandledRejection 风险 | `rsi-bridge.service.ts:88-90` | 加 `.catch` |
| NEW-5 | W-8 吞错点实为 20 处（server 11 + evo 9） | Grep 统计 | 拆分定级 |
| NEW-6 | M-10 文档路径偏差：`judge/judge.repository.ts` → `repositories/judge.repository.ts` | `judge.service.ts:162` | 文档勘误 |
| NEW-7 | H-1 502 行 `finish()` 未 await/void | `agent-loop.service.ts:502` | 可选加固 |
| NEW-8 | H-2 `start()` 用 `INSERT OR REPLACE` 不走队列（初始化场景，风险低） | `run-state.service.ts:110-119` | 记录 |

---

## 六、核实阶段 src 无变更断言

- 快照基线：`tmp/fix-baseline-manifest.txt`（606 文件，生成于所有核实动作之前）
- 核实结束对比：见阶段 2 闸门（任务 2.8）快照 diff 结果
- 核实过程只读：5 个核实子代理均声明未修改源码；本报告仅新增临时文件 `tmp/verify-*.md` 与本报告

---

## 七、核实结论统计

| 结论 | 数量 | 明细 |
|---|---|---|
| 确认 | 55 | H-1/H-3/H-4/W-1 + P1 11 项 + P2已修 9 项 + P2未修 9 项 + P3 24 项（存在性）= 55 |
| 需修正 | 11 | H-2、W-2(部分)、M-11、M-19、E-3、M-8、E-8（需调整）、E-9、L-3、L-9/L-10（归属）、M-10/M-12/E-9 路径类 |
| 误报 | 0 | — |

> 说明：上表按"原始问题真伪"统计，归属/路径类修正计入"需修正"；预置复核"部分满足"5 项（H-2/M-11/M-19/E-3/W-2）全部进入修补清单或审查检查点。

---

*报告完成于阶段 2（任务 2.1~2.7）。等待用户确认 6 处矛盾澄清与 W-8 定级后放行阶段 3。*