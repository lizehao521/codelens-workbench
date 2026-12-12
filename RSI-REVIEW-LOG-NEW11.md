# RSI 全量质量与逻辑审查 · NEW11

> 模式：RSI 自我递归对抗（审查 → 反证 → 收敛 → 重构 → 复验）
> 契约基线：`docs/agent/spec.md`（唯一契约来源）、`AGENTS.md`（操作约定）
> 本文只写**跑过的事实**；未跑的标 `UNEXEC`。阶段内单阶段读文件 ≤ 12。

---

## 阶段 1 · 契约层与工具层公共件（utils / 工具策略）

### 1.1 本阶段实读文件（12）

`docs/agent/CODELENS-MANUAL.md`（头 48 行 + 第 200-221 行读数表）、`server/src/services`（目录清单）、
`server/src/tools`（目录清单）、`server/src/utils/json-repair.ts`（全文 299 行）、
`server/src/utils/tool-name.ts`（1-62）、`server/src/utils/sandbox-probe.ts`（1-53）、
`server/src/tools/builtin/process-tree.ts`（1-57）、`server/src/utils/ssrf-guard.ts`（1-300 分三段）、
`server/src/utils/redirect-headers.ts`（1-68）、`server/src/tools/builtin/process-death-verdict.ts`（1-57）、
`server/src/tools/builtin/full-test-policy.ts`（全文 42 行）。

### 1.2 问题清单（按严重度）

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| S1-1 | **重要（闸门旁路）** | `server/src/tools/builtin/full-test-policy.ts:26-33` | 只有出现 `run` / `--run` 才进入「无单文件目标即拒」分支；**裸 `vitest` / `npx vitest`（无 run、无目标）返回 null＝放行**，与文件自身 docstring「任何指向 vitest 且没有给出单文件目标的 argv 都必须被拒（code=INVALID_ARGS）」直接矛盾。`sys.exec` 因此可绕过 `agent.verify` 纪律跑全量，正是纪律 6 要拦的形状。 | 代码：`if (vitestAt >= 0)` 先切片，再 `if (!isNpmTest && !(runAt >= 0 && !target)) return null;`——`runAt === -1` 时恒 null。现有用例只覆盖 `run` 分支（`tests/tool-selection-policy.test.ts:45,47`）。 |
| S1-2 | 重要（可维护性/一致性） | `server/src/utils/json-repair.ts:82-299` | 四份**各写一遍**的引号/转义状态机（`fixSingleQuotes` / `fixTrailingCommas` / `fixMissingBraces` / `fixUnescapedChars`），圈复杂度 17/19/26（静态审查读数），且各份的 `escapeNext` 复位与「单引号是否算字符串」规则不完全一致 —— 一处修好、三处仍错是这类复制的典型失效。 | 静态审查报告 `7e438a5c`：`fixTrailingCommas` 17、`fixMissingBraces` 19、`fixUnescapedChars` 26、`repairJson` 15。 |
| S1-3 | 建议（闸门噪声） | `server/src/utils/approval-secret.ts:4,10,34` | 安全维度把「凭据文件路径字面量」判为**阻塞**级 3 条，但这里是**有意为之**的密钥落盘路径。闸门输出 3/12 为误报（25%），长期会训练出「阻塞也能忽略」的习惯 = 闸门失效。 | 静态审查报告 `7e438a5c` 的 `安全模式` 三条 `[敏感路径]`。 |
| S1-4 | 建议（结构债，非缺陷） | `fs-read.tool.ts:95`（62）、`code-search.tool.ts:43`（35）、`sys-exec.policy.ts:146`（39）、`http-request.tool.ts:64`（46） | 单函数圈复杂度远超 10，全部集中在「一个 use() 里顺序做完校验+IO+格式化」。风险不是当下的错，而是**边界条件漏测的温床**：每加一条分支就多一个没人覆盖的路径。 | 静态审查报告 `f0b801d3`（26 条中 18 条为复杂度）。 |

### 1.3 反证（避免重复修已修项 / 避免误判）

- `tool-name.ts`：`sanitizeToolName` 已在 cap **之后**再跑 `trimWireEdges`（第 53-57 行注释直接写了「否则线名以 `_` 收尾，再拼 `_N` 会出现 `__`」）→ 历史缺陷**已闭合**，本轮不动。
- `json-repair.ts`：`fixTrailingCommas` 已把「逗号后即输入末尾」并入删除条件（第 165-170 行）→ `repairJson('{"a": 1,')` 的截断尾逗号**已闭合**。
- `process-tree.ts`：已从 `spawn('taskkill')` 改为 `spawnSync` + 死亡确认轮询（第 14-20 行注释）→「异步拉起就返回」**已闭合**。
- `ssrf-guard.ts`：五重校验齐备——协议白名单、内嵌凭据、逐地址 A/AAAA 校验、只连已校验 IP、逐跳重验；IPv6 走**数值化**判决（`ipv6ToBytes`），`::ffff:` / `::/96` / 6to4 `2002::/16` / NAT64 `64:ff9b::/96` 都已拦，未见文本级绕过。
- `redirect-headers.ts`：跨源按 scheme+host+归一化 port 判定，且枚举表之外还有 `api[-_]?key|token|secret|…` 模式兜底 → 未见凭据随 302 外泄的缺口。

### 1.4 闸门能力评估（纪律 5：证据链与闸门做进架构）

- **能发现**：全量测试绕道（`full-test-policy`）、跨源凭据外泄（`redirect-headers`）、SSRF（`ssrf-guard`）、进程树复活（`process-tree` + `process-death-verdict`）都已做成**可单测纯函数**，这是正确方向。
- **尚不能拦住**：S1-1 的裸 `vitest` 形态 —— 纯函数本身可测，但**判定条件写窄了**，闸门存在但漏一种写法；这类「闸门漏写法」比「没有闸门」更危险，因为读数表会显示闸门存在。
- **噪声问题**：S1-3 说明安全维度当前对「有意的敏感路径」无豁免机制，阻塞级误报会稀释闸门权威。

---## 阶段 2 · 服务层：证据链与判据（agent / judge / plan）

### 2.1 本阶段实读文件（9）

`services/agent/budget-kind-evidence.ts`、`services/agent/final-answer-evidence.ts`、
`services/agent/async-handler`（utils）、`services/judge/` 目录清单、
`services/judge/plan-admission-criterion.ts`、`services/judge/plan-admission-evidence.ts`、
`services/memory/tool-call.repository.ts`（70-130）、`repositories/schema.ts`（54-85）、
`utils/errors.ts`（全文）。

### 2.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| S2-1 | **重要（证据链静默降级）** | `server/src/services/judge/plan-admission-evidence.ts:29-36` | 准入证据靠 `WHERE tool_name = 'fs.write'` **单值**匹配；而写入侧与闸门侧普遍**双名兼容**（`write-guard.ts:166` `toolName !== 'fs_write' && toolName !== 'fs.write'`、`plan-admission.ts:51`、`generation-diff.build.ts:14` `new Set(['fs.write','fs_write','fs-write'])`），`tool_calls` 表也**同时落** `tool_name` 与 `tool_wire_name`（`tool-call.repository.ts:93-101`）。一旦写入侧改落线名，证据查询恒空 → 判据永远 `unexec + weightExcluded`：**闸门还在，但永不触发**，读数上看不出任何异常。 | 同上；`SELECT … WHERE session_id = ? AND tool_name = 'fs.write' ORDER BY created_at DESC` 无 `LIMIT`、无第二排序键。 |
| S2-2 | 建议（判据可复算性） | 同上 `:32` | 排序键只有 `created_at`（毫秒）。同一毫秒内的两条 `fs.write` 由 SQLite 决定先后，**同一 run 两次复算可能取到不同条目**，`requestedItemId` 随之漂移 —— 判据报告的 `pass/fail` 会抖。 | `ORDER BY created_at DESC` 单键。 |
| S2-3 | 建议（幻觉证据门漏项） | `server/src/services/agent/final-answer-evidence.ts:17-18` | 零工具却声称「已通过 / 已跑完 / 已提交 / 已部署 / 已经完成」不会命中提示：正则只列了 `测试通过|全部通过|检查通过|验证通过|已(?:经)?(运行|执行|跑过|修改|写入|创建|删除|落盘|修复)`。`全部已通过` 中「全部」与「通过」不相邻，所以连 `全部通过` 也不中。 | 正则原文见该行。 |
| S2-4 | 正例（应写进规范） | `server/src/utils/errors.ts:61-106` | `STATUS_BY_CODE` 声明为 `Record<ErrorCodeValue, number>`：**新增错误码却忘配 HTTP 状态 = 编译失败**，闸门做进类型系统，早于任何 CI 脚本。 | 注释即写明该意图。 |

> 说明：S2-1/S2-2 都在 `services/`（D1 之外），本轮按用户显式授权改动，归因 `attribution=human`，**不自行 promote**。

---

## 阶段 3 · 前端：SSE 编排与状态机

### 3.1 本阶段实读文件（2）

`client/src/hooks/useAgentStream.ts`（全文 292 行，分三段）、`client/src` 递归清单（100 项）。

### 3.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| S3-1 | **重要（跨轮次串台 + 中止失效）** | `client/src/hooks/useAgentStream.ts:55,136-139,188,228,277-280` | `start()` 无重入闸：第二次调用直接覆盖模块级 `activeController` 与 `ctxRef`；旧流的 `finally` **无条件** `activeController = null; controllerRef.current = null`，把**新流**的句柄清空 → 中止按钮从此无效（`abortActiveRun()` 恒 false）；同时旧流回调每次现读 `ctxRef.current?.messageId`（:188、:228），会把**旧流的工具事件/通知写进新消息**。 | 全局单值 `ctxRef` + 无条件 finally + 回调按 ref 取 messageId。 |
| S3-2 | 中（状态机不一致） | `:168-171` | 12 个事件回调里，只有 `onStage` **没有** `if (settledRef.current) return`。`done` 之后迟到的 stage 帧会把运行态从「完成」拉回「运行中」。 | 对照 :173、:177、:187、:193、:197… 全部有守卫。 |
| S3-3 | 中（定时器泄漏） | `:75,110-116` | 组件卸载时没有 `useEffect` cleanup 清 `flushTimerRef`。切页/关面板后仍会触发一次 `flush()` 写 store（消费方是外部 store，不会报错，所以永远不会被发现）。 | 无 `useEffect` 出现在全文件。 |
| S3-4 | 建议（误导性签名） | `:118-128` | `settle(patch)` 收 `patch.error` 但函数体从未使用；调用点却都认真构造 error 字段，读代码的人会以为「错误已落库」。 | `patch.status` 是唯一被读字段。 |

---## 阶段 4 · 验证面与闸门自证

### 4.1 本阶段实跑记录（真实回执，非推测）

| 动作 | 结果 |
|---|---|
| `type.check(server)`（改动后） | **tsc --noEmit 无错误**（exit 0） |
| `type.check(client)`（改动后） | **tsc --noEmit 无错误**（exit 0） |
| `test.run` `server/tests/tool-selection-policy.test.ts` | **4/4 passed**（改动前后各跑一次，均绿） |
| `test.run` `server/tests/self-upgrade/full-test-guard-miss-dash-run.test.ts` | **5/5 passed**（改动后） |
| `test.run` `server/tests/plan-admission-evidence.test.ts` | **9/9 passed** |
| `test.run` `server/tests/plan-admission-criterion.test.ts` | **8/8 passed** |
| Node 探针（`--experimental-strip-types`）直接调 `fullTestVerdict` | `vitest [] => DENY`、`npx ["vitest"] => DENY`、`vitest ["run","tests/a.test.ts"] => ALLOW`、`vitest ["watch","tests/a.test.ts"] => ALLOW`、`vitest ["list"] => ALLOW`、`vitest ["--version"] => ALLOW`、`npm ["run","test:ci"] => DENY`（exit 0） |
| `agent.verify(package="client")` | **FAIL**：`以下脚本未通过：test`（跑两次，含 600s 超时档，无逐例输出） |
| 客户端 `.ts` 单测逐条 | `agent-workbench.mount` 3/3、`reasoning-stream` 5/5、`server-session-race` 5/5、`tool-call-hydration` 10/10、`agent-request` 8/8、`markdown-xss` 4/4、`run-stage-banner` 6/6、`run-report-view` 2/2 —— 合计 **43/43 passed** |
| 客户端 `.tsx` 单测 | **UNEXEC**：`test.run` 明确拒绝（`只接受 tests/ 下的 .test.ts`）；`rsi.exec` 白名单只有 `git,node`（`npx` 被拒）且随后熔断；`sys.exec` 两步确认过期 |

### 4.2 问题清单（验证面本身）

| # | 严重度 | 位置 | 问题 |
|---|---|---|---|
| S4-1 | **重要（验证闸门「能发现、不能定位」）** | `agent.verify` / `test.run` / `rsi.exec` / `sys.exec` 的组合 | 前端 `.tsx` 用例**没有任何单跑通道**：整包跑红时回执只有一句「test 未通过」，逐例信息拿不到。后果不是「少跑一次」，而是**Agent 只能猜着改**——猜完还是红，再猜。纪律 5 要求的「证据链」在这里断了：闸门红了，但没有指向具体用例的指针。 |
| S4-2 | 正例（闸门自证） | `fullTestVerdict` → `rsi.exec` | 本轮我试图用 `npm test` 跑客户端全量，被自己刚改的闸门当场拒绝：`sys.exec 不允许运行完整 vitest / npm test…（命中：npm 脚本 "test"）`。**闸门在真实调用链上生效**，不是只在单测里成立。 |
| S4-3 | 建议（流程） | `AGENTS.md` §3 | 规定「改 `src/` 后必须重跑对应验证」，但 client 全量在本环境下无法给出可用结论（工具层超时/无逐例）。建议把 client 验证拆成分片（按目录）脚本，让 Agent 能跑「分片全量」而不是整包黑箱。 |

---

## 阶段 5 · 精炼与重构（逐文件）

> 改动域说明：R1 在 D1（`src/tools/`）；R2 在 `client/src/hooks/`、R3 在 `services/judge/`，**均在 D1 之外**，
> 按用户本轮显式授权执行、归因 `attribution=human`，**不自行 promote**；受保护目录（`tests/`、`judge/`、`scripts/`、`self-upgrade/`）本轮零改动。

| 编号 | 文件 | 改了什么 | 为什么不是「为改而改」 | 复验 |
|---|---|---|---|---|
| R1 | `server/src/tools/builtin/full-test-policy.ts` | 判定条件从「有 `run` 才判」改为「**只要指向 vitest 且无测试文件目标就拒**」；抽 `npmTestScript` / `vitestArgv` / `reject` 三个纯函数；放行自省形态（`--version`/`--help`/`vitest list`） | 修 S1-1：裸 `vitest` / `npx vitest` 可绕过 `agent.verify` 纪律 | 4/4 + 5/5 + 7 例 Node 探针 |
| R2 | `client/src/hooks/useAgentStream.ts` | 每一轮持有自己的 `myCtx` / `startedAt` / `settled` / `isCurrent()`；回调统一 `accept()` 守卫（含 `onStage`）；`finally` 只清理**自己**；重入时先中止上一轮；卸载清 flush 定时器；`settle` 去掉未使用的 `error` 字段 | 修 S3-1（跨轮串台 + 中止句柄被旧轮清空）、S3-2（stage 无守卫）、S3-3（定时器泄漏）、S3-4（误导签名）。**重构自查时又抓到自己引入的一处回归**：`applyDone` 第二参数是 `elapsedMs`，我一度传了 `Date.now()`（纪元毫秒），已改回 `Date.now() - startedAt` —— 这条正好证明「重构必须跟着验证」不是形式主义 | tsc 干净；8 个客户端 `.ts` 用例 43/43 |
| R3 | `server/src/services/judge/plan-admission-evidence.ts` | `tool_name` 单值 → 三形态 `IN ('fs.write','fs_write','fs-write')`；排序加 `rowid DESC` 次序键；`LIMIT 1` | 修 S2-1（落线名时证据恒空 → 判据永远 unexec，闸门静默失效）、S2-2（同毫秒顺序不定 → 判据抖） | 9/9 + 8/8 |

### 5.1 本轮**没有**动的（诚实清单）

- **S2-3** `final-answer-evidence.ts` 正则漏「已通过 / 已跑完 / 已提交 / 已部署 / 全部已通过」：位于 `services/agent/`（D1 之外且非本轮授权范围），只出诊断与建议补丁，未落盘。
- **S1-4 / 静态审查 18 条复杂度**（`fs-read` 62、`http-request` 46、`fs-write` 42、`sys-exec.policy` 39…）：拆分属 D2 级结构变更，牵扯 300 行棘轮与判据指纹，本轮不冒进；给出方向（把 `use()` 内的校验/IO/格式化三段拆成独立纯函数）。
- **S1-3** 安全维度对「有意敏感路径」的阻塞级误报：属判据侧配置（`judge/` 受保护），需人改。
- **client 全量**：`agent.verify` 红、`.tsx` 无法单跑 → **UNEXEC（未定位）**，已在 S4-1 记为验证面缺口，不掩饰成「通过」。

---

## 结论（一段话）

本轮真正的收获不是「又找到几个 bug」，而是**三个闸门的失效方式被指出来了**：
S1-1 是**闸门漏写法**（裸 `vitest` 绕过，读数表却显示闸门存在）；
S2-1 是**证据链静默降级**（改名即永不触发，没有任何告警）；
S3-1 是**状态机没有「本轮」概念**（旧轮回调写进新消息，中止句柄被旧轮清空）；
S4-1 是**验证面只能判红、不能定位**（`.tsx` 无单跑通道）。
前三个已在本轮改掉并有实测回执；第四个只能靠工具面加能力，本轮只能如实标注 UNEXEC。

**UNEXEC 汇总**：`server npm run test:acceptance` 全量、`client npm test` 全量（红，未定位）、`scripts/e2e.sh`、变异探针 —— 均未执行。