# RSI 全量质量与逻辑审查 · NEW14

> 模式：RSI 自我递归对抗（审查 → 反证 → 收敛 → 重构 → 复验）
> 契约基线：`docs/agent/spec.md`（唯一契约来源）、`AGENTS.md`（操作约定）、`docs/agent/CODELENS-MANUAL.md`（v2.75.0 自述）
> 本文只写**跑过的事实**；未跑的标 `UNEXEC`。阶段内单阶段读文件 ≤ 12。
> 主线判据（用户纪律 5）：**证据链与闸门是否做进架构** —— 每个发现都要回答「系统有没有能力自己发现并拦住它」，
> 以及最坏形态：**闸门在读数表里存在、运行时静默放行**（看得见、拦不住）。

---

## 阶段 0 · 基线锚点（实跑）

| 项 | 读数 | 方式 |
|---|---|---|
| 内置测量集 | **129/129 通过，score=1.000，12 套件全绿** | 工具实跑 `eval_run`（无 suite 参数 → 全部） |
| `server/src` 顶层 | 14 项（`app.ts` / `runtime.ts` / `plan-wiring.ts` + 11 目录） | `fs_list` |
| `server/src/tools/builtin` | **52 个文件**（28 个工具定义 + 策略/扫描/安全子模块） | `fs_list` |
| `server/src/utils` | 15 个文件 | `fs_list` |
| 前一轮（NEW13）四条待办是否已修 | **N13-1 已修**、**N13-2 已修**（下附反证）；N13-3/N13-4 本轮不复查（属建议项，非闸门） | 逐行 + 探针实跑 |

**阶段 0 结论**：测量集满分 ⇒ 「已修形状」不再复现，本轮必须挖**尚未被任何判据覆盖**的新形状。
按用户纪律 5 排序，优先审 5 类「会把错误读成通过」的闸门：
① 输入闸（正则/路径/URL）② 命令闸 ③ 错误分类闸 ④ 计数与截断闸 ⑤ 证据落盘闸。

---

## 阶段 1 · 输入闸与命令闸（`server/src/utils` + `server/src/tools/builtin`）

### 1.1 本阶段实读 / 实跑

**实读（9 个文件）**：`utils/regex-safety.ts`(136)、`utils/ssrf-guard.ts`(300)、`utils/errors.ts`(155)、
`utils/async-handler.ts`(12)、`tools/builtin/code-search.tool.ts`(296, 关键段 90–118)、
`tools/builtin/code-search.scan.ts`(67)、`tools/builtin/full-test-policy.ts`(171)、
`tools/builtin/sys-exec.policy.ts`(617, 关键段 328–430)、`config/env.ts`(检索 `execToolAllowlist`)。

**实跑（3 组探针，`node --experimental-strip-types`，原始 stdout 摘录见各条证据）**：
① `checkRegexPattern` 7 例；② `/((a+))*$/` 的实测耗时阶梯；③ `fullTestVerdict` 12 例写法矩阵。

### 1.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据（实跑/逐行） |
|---|---|---|---|---|
| N14-1 | **重要（安全·闸门静默放行，ReDoS 绕行只需一层包装组）** | `utils/regex-safety.ts:71-83` | `hasNestedUnboundedQuantifier` 在「组闭合」时只把**本组被无界量词修饰**这一事实传给父组；当本组**没有被修饰**（纯包装组）时，组**内部**已记录的无界量词既不判红、也**不上抛**。于是 `((a+))*` 比 `(a+)+` 只多一层括号，就从「拒」变成「放行」。 | 探针：`"(a+)+$" → ok:false`、`"((a+))*" → ok:true`、`"((a+)?)*" → ok:true`。耗时阶梯（同一条正则，仅改输入长度）：`n=16→13.58ms、18→7.73ms、20→35.30ms、22→120.78ms`（每 +2 字符约 ×3.5，指数）。调用链逐行确认：`code-search.tool.ts:96` 过闸 → `:110` `new RegExp` → `code-search.scan.ts:32-34` **同步逐行 `regex.test`**，`p-limit` 并发只并发读盘、不并发匹配 ⇒ 一条 `n=40` 的行足以把单线程事件循环按分钟级卡死（SSE 心跳/健康探针同命运）。 |
| N14-2 | **建议（同一家族第三次复发：按拼写枚举，不按语义归一）** | `tools/builtin/full-test-policy.ts:97-106` | 全量测试闸 `npmTestScript` 只认 `npm`/`npm.cmd`；`yarn test` / `pnpm test` / `pnpm run test` / `bun test` 全部 `ALLOW`。这些命令跑的**就是同一个 `package.json` 的 `test` 脚本**。N13-1 修的是「npm 别名」，本条是「换了包管理器」——闸门的判据仍是**命令名枚举**而不是「包管理器 + run <脚本名>」的语义。 | 探针 12 例矩阵：`npx ["vitest"] → DENY`、`npx ["-y","vitest"] → DENY`、`node ["node_modules/vitest/vitest.mjs"] → DENY`、`vitest [] → DENY`、**`yarn ["test"] → ALLOW`**、**`pnpm ["test"] → ALLOW`**、**`pnpm ["run","test"] → ALLOW`**、**`bun ["test"] → ALLOW`**。可达性打分（不掩盖）：`evaluateExecCommand` 在 `sys-exec.policy.ts:420` 还有白名单，默认白名单若不含 pnpm/yarn，本条是**潜在**缺口（`EXEC_TOOL_ALLOWLIST` 由部署方配置，加一个 `pnpm` 就变成现实缺口）——所以定级「建议」而不是「重要」，但**修法必须是归一化，不是再补四条拼写**。 |
| N14-3 | 建议（可读性·证据链位置错位） | `tools/builtin/full-test-policy.ts:157` | 文件尾部的「测试运行备注」用 `}/*` 直接贴在最后一个 `}` 后面（无换行分隔），且备注里的**回归信号**（`把 npmTestScript 改回 positionals[0]==='run' 必须转红`）指向的是 `candidates/new13-full-test-alias.candidate.ts`——**该判据尚未 promote 进 `tests/`**，即「能发现并拦住」这一步目前只有人肉探针，没有自动化闸。 | 逐行：第 157 行 `}/*`；第 164-165 行自述「候选判据尚未进 `tests/`」。⇒ 证据链存在（文档写得很清楚），但**闸门不在**：改坏 `npmTestScript` 时 CI 不会红。 |
| N14-4 | 建议（判定语义） | `utils/regex-safety.ts:29-34` | `isUnboundedBraceQuantifier` 对**未闭合** `{` 返回 `endIndex = openIndex`，而调用点有两套处理（第 91 行 `if (brace.endIndex > i)` 有守卫、第 79 行 `i = brace.endIndex` 无守卫）。当前无实际后果（未闭合 `{` 在 `new RegExp` 阶段会抛），但两处语义不一致，属于「下一个人改动时会踩」的形状。 | 逐行对比 79 vs 89-93。 |

### 1.3 反证（哪些**没有**复现，避免误报）

| 形状 | 复现？ | 实测 |
|---|---|---|
| N13-1 `npm t` / `npm tst` / `npm run-script test` / `npm rum test` 绕过全量测试闸 | **否（已修）** | 6 例全 `DENY`，文案统一为 `npm 脚本 "test"` / `"test:ci"`；`npm run build` 与 `vitest run tests/x.test.ts` 放行。修法正确：`canonicalTestScript` 把别名收敛成规范名再判，而非枚举写法。 |
| N13-2 `INTERPRETER_FLAGS` 层不可达（闸门看得见、运行时不存在） | **否（已修）** | `grep INTERPRETER_FLAGS` 全仓库 0 命中；改为 `DENIED_RULES` 表内联 `inlineFlags`，判定在 `sys-exec.policy.ts:373-384` 与「命令名被禁」同一条分支先行给出更具体原因。 |
| `SSRF` 五重判定有洞（IPv6 文本形式绕过 / 尾点绕过 / 内嵌凭据） | **否** | 逐行核对：IPv6 走 `ipv6ToBytes` 后**按 16 字节数值**判（`::ffff:10.0.0.1`/`64:ff9b::/96`/`2002::/16` 全覆盖）、FQDN 尾点两侧归一、`username/password` 显式拒、每个 A/AAAA 记录全查且「连已验证 IP、不重解析」。 |
| `AppError` 错码静默降级 500 | **否** | `STATUS_BY_CODE` 用 `Record<ErrorCodeValue, number>`（漏配编译期红）+ `knownCode`/`isKnownErrorCode` 运行期可观测。这是「闸门做进类型系统」的正例。 |
| `code.search` 结果抖动（并发读盘顺序影响「前 N 处」） | **否** | `scanFileHits`/`mergeFileHits` 纯函数化 + 按路径稳定排序；`regex` 禁 `g/y` 标志的契约写在文件头。 |---

## 阶段 2 · 判据塔（`server/src/services/judge`）

### 2.1 本阶段实读 / 实跑

**实读（4 个文件）**：`tool-discipline.ts`(428)、`criteria.ts`(270)、`eval-rate.ts`(209)、`config` 检索。
**实跑**：`lifecycleStats` 两组构造事件探针（原始 stdout 见下）；闸 3 判别力探针
`server/scratch/n14-gate3-probe.ts`（28 工具 × tests/ 全文，按「整行只有注释」分类）。

### 2.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据（实跑/逐行） |
|---|---|---|---|---|
| N14-5 | **重要（证据链可被时序伪造，闸判满分）** | `judge/tool-discipline.ts:250-266` | 生命周期闸第 ④ 阶段「真实使用（tool_used）」只问「本代窗口里出现过同名 `tool_used`」，**不看这条 use 发生在 create 之前还是之后，也不看 `from_library`**。于是「先从能力库 use 了个同名工具，再造一个同名工具，删掉、答完三问」= **6/6 = 1.0 满分**，而新造的工具一次都没被真正用过。这与该文件自己的注释（第 188 行「被真实调用成功」）不符。 | 探针：事件 `[used(x,from_library:true,ts=1), created(x,why≥8,steps=2,refs=1,ts=2), removed(x,ts=3), lesson(x,ts=4)]` → `{"hit":6,"missing":[],"score":1}`。逐行：`:250` `used = new Set(scope.filter(tool_used).map(name))` 无 ts 比较，`:263` `used.has(name)`。 |
| N14-6 | 建议（判定取值错位，造成**假红**） | `judge/tool-discipline.ts:258` | `created.find((e) => e.name === name)` 取**最早**一条创建记录。同一个工具被「先草稿后补写理由/补步骤」重记一次时，闸仍按旧记录判 —— 该得的分拿不到。 | 探针：`[created(y,why:'short',steps:1,refs=1), created(y,why:'a much longer reason text',steps=3,refs=2), used(y)]` → `{"hit":3,"score":0.5,"missing":["创建理由","回收","沉淀配对"]}`，其中「创建理由」缺失是**旧记录**造成的假红。 |
| N14-7 | 建议（闸 3 判据是文本包含，非断言） | `judge/tool-discipline.ts:370-377` | 写闸复用用 `body.includes(identifier)` 扫 `tests/**` 全文，**字符串字面量里的工具名同样算覆盖**（注释已被排除，字面量没有）。文件自称「三闸里最不会永真的一条」——它确实不是永真，但它的判别力来自「仓库碰巧怎么写测试」，不来自「测试是否真的断言了这个工具」。 | 探针 `n14-gate3-probe.ts`：`TOTAL 28 WEAK 0` —— 28 个工具**每一个都有非注释行命中**，当前**没有**假通过实例。所以本条不是现有缺陷，而是**残留风险**：运行方式与预期已写进探针文件，任何人加工具时可用它复查。 |

### 2.3 反证（哪些**没有**复现，避免误报）

| 形状 | 复现？ | 实测 |
|---|---|---|
| 「工具 status=success」被当成「做成了事」（`npm test` 返回 1 仍计成功） | **否（已修）** | `criteria.ts:82-96`：带 `exit_code` 的调用一律要求 `exit_code === 0`，并在 detail 单列「其中 N 次退出码非 0（不计入成功）」。这是把闸做进**读数口径**的正例。 |
| 单元崩塌被聚合率抵消（修 A 打坏 B 仍判 improved） | **否（已修）** | `eval-rate.ts:74-113` 逐套件比较；套件**整条消失**按回退计（`comparable += 1` 且进 regressions），题数变化单列 `incomparable` 排除出分母。 |
| 自我修改把阈值拧松（把通过线降到 0.2 以下） | **否** | `criteria.ts:34-45` `THRESHOLD_BOUNDS` 双向 clamp，非法值回落**默认值**而非下界（注释解释了为何不用下界兜脏数据）。 |
| 生命周期闸在「没造过工具」时假装通过 | **否** | `dynamicToolLifecycleGate:205-212` 无事件文件即 `unexec`，C4 口径正确。 |---

## 阶段 3 · HTTP 面与鉴权闸（`server/src/routes` + `middlewares` + `app.ts` 装配）

### 3.1 本阶段实读 / 实跑

**实读（8 个文件）**：`middlewares/management-guard.ts`(108)、`middlewares/rate-limit.ts`(142)、
`routes/index.ts`(116)、`routes/policy.routes.ts`(16)、`routes/anchors.routes.ts`(25)、
`routes/rsi-proposals.routes.ts`(33)、`routes/skills.routes.ts`(23)、`app.ts`(装配段 92–130)。
**实跑**：全仓检索 `managementGuard|x-codelens-confirm|MANAGEMENT_FORBIDDEN`（22 命中）、`app.use(`（15 命中）、`trust proxy`（4 命中）。

### 3.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据（逐行 + 检索） |
|---|---|---|---|---|
| N14-8 | **重要（安全·闸门覆盖面：同类风险端点有的挂闸、有的裸奔）** | `routes/*` 与 `app.ts:100-118` | 管理面鉴权只挂在 **6** 个路由文件（`checkpoints` / `mcp` / `plugins` / `rsi-apply` / `sandbox-grants` / `sandbox-permissions`）。同一风险家族里未挂闸的写端点：**`POST /api/v1/policy/rollback`**（直接改 π，即闸门阈值/策略本身）、**`DELETE /api/v1/anchors/session/:sessionId`**（删记忆锚）、**`POST /api/v1/skills` + `DELETE /api/v1/skills/:name`**（技能内容会被后续会话**匹配并当作步骤复用**，等于远程注入可执行流程）、**`POST /api/v1/rsi/proposals`**（写提案制品进 Minis 推送闭环）。`app.ts` 全局只挂了 helmet/cors/压缩/`express.json`/限流/并发闸，**没有任何 API 级鉴权**。 | 检索证据：22 处 `managementGuard` 命中里，路由侧只有上述 6 个文件（其余是中间件自身定义与 `MANAGEMENT_FORBIDDEN` 错误码）。逐行：`policy.routes.ts:14` `router.post('/policy/rollback', …)` 无中间件；`anchors.routes.ts:21` `router.delete('/session/:sessionId', …)` 无中间件；`skills.routes.ts:19-20` POST/DELETE 无中间件；`rsi-proposals.routes.ts:21` POST 无中间件；`app.ts:100-118` 限流后**直接** `app.use('/api', createApiRouter(...))`。 |
| N14-9 | 建议（meta：闸门的**装配**本身没有闸） | `routes/index.ts`（整体） | 现有判据能拦「工具注册表不一致」（`orphanToolsGate`）、能拦「工具无测试覆盖」（`writeGateReuse`），却**没有任何判据拦「新路由没挂管理闸」**。N14-8 这种漏挂不是某一次写错，而是**结构性可复发**：谁新增一个写端点，CI 全绿。要「把证据链与闸门做进架构」，这里缺的是一条静态契约（路由清单 × 是否敏感 → 必须挂 `managementGuard`），而不是再修一个文件。 | 逐行：`routes/index.ts:82-114` 全部 `v1.use(...)` 无统一鉴权钩子；每个路由文件自带（或不带）中间件 —— 即「默认裸奔，逐文件自证」，与 `errors.ts` 的 `Record<ErrorCodeValue,number>`（漏配编译期红）正好是相反的设计取向。 |

### 3.3 反证（哪些**没有**复现，避免误报）

| 形状 | 复现？ | 实测 |
|---|---|---|
| 未配置 `ADMIN_TOKEN` 时管理面仍然可写（应该 fail-closed） | **否** | `management-guard.ts:80-107`：无令牌 → 仅 loopback（取 `req.socket.remoteAddress`，**不信任** `X-Forwarded-For`）；配置了渠道令牌后 **loopback 也要令牌**（有意收紧）。 |
| 令牌比较可被计时侧信道爆破 | **否** | 先 `createHash('sha256')` 再 `timingSafeEqual`，长度与前缀差异都不泄露。 |
| 限流器被「100k 个不同 IP」一次性清空（自伤式 DoS） | **否（已修，AUDIT-022）** | `rate-limit.ts:63-77`：先回收过期桶，仍满才驱逐**最陈旧的一个**；注释写清了旧实现 `buckets.clear()` 的后果。 |
| 429 没有可执行重试信息（客户端盲目重试） | **否** | `rate-limit.ts:124-131` 同时下发 `Retry-After` / `X-RateLimit-Limit|Remaining|Reset`。 |
| `TRUST_PROXY` 开着却不校验来源，导致 `req.ip` 可伪造绕过限流 | **部分**（配置相关，非代码缺陷） | `app.ts:79` `app.set('trust proxy', config.trustProxy)`，默认 false；开着就必须由部署方保证前置代理会覆写 `X-Forwarded-For` —— 已在 `env.ts` 里做成显式旋钮，风险落在配置面。**记录为前置条件，不再单列缺陷。** |---

## 阶段 4 · 智能体循环与前端（`services/agent` + `client/src`）

### 4.1 本阶段实读 / 实跑

**实读（7 个文件）**：`agent/write-guard.ts`(199)、`agent/loop-budget.ts`(123)、
`tools/builtin/fs-write.tool.ts`(关键段 80–130)、`tools/builtin/path-jail.ts`(关键段 40–80)、
`client/src/services/stream.ts`(245)、`client/src/lib/error-kind.ts`(199)、`client/src/services` 目录。
**实跑**：`writeScopeFor` 6 例路径探针（原始 stdout 见下）。

### 4.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N14-10 | **建议（纵深防御：闸门靠调用方自觉）** | `services/agent/write-guard.ts:125-137` | 写范围锁是纯函数契约，但**只做字符串前缀比较、不做词法归一化**：`src/../../etc/passwd` 实测 `allowed:true`；同时 `./src/x.ts`（合法）实测 `allowed:false`。当前唯一调用方 `fs-write.tool.ts:115` 传的是 `path-jail` 的 `sandboxRelative = path.relative(root, realTarget)`（天然归一化），所以**今天不可利用**；但「纯函数被当作安全边界、安全性却由调用方的上游归一化保证」正是要消掉的形状。 | 探针：`"src/a.ts"→allowed`、`"src/../../etc/passwd"→allowed`（真缺口）、`"src/utilss/a.ts"→拒`（前缀边界已正确，注释里那条修过了）、`"./src/x.ts"→拒`（假红）、`"src//a.ts"→allowed`。调用方归一化证据：`path-jail.ts:60` `path.relative`，`:61` 只拒 `'..'` / `^\.\.[/\\]` / 绝对路径。 |
| N14-11 | 建议（前端**静默丢事件**，协议漂移不可观测） | `client/src/services/stream.ts:161-163` | 未知事件名 `return`、`data` 解析失败 `return`——两条都是**静默丢弃**，既不计数也不上报。服务端改一个事件名，UI 表现为「模型什么都没做」，而没有任何一层能回答「丢了多少条」。既有的 `onWarning` 通道就在旁边却没接。 | 逐行：`:161` `if (!EVENT_NAMES.includes(eventName)) return;`、`:163` `if (data === null) return;`。 |

### 4.3 反证（哪些**没有**复现，避免误报）

| 形状 | 复现？ | 实测 |
|---|---|---|
| 异常收尾（context_full / circuit_open）仍允许写文件 → 写出半截内容把核心文件弄坏 | **否（已修，正是 write-guard 存在的理由）** | `write-guard.ts:55-68`：`WRITE_GATE_FINISH_REASONS` 命中即拒，理由写明「改用只读工具盘点现状」；占用率 ≥ 阈值同样拒。 |
| 写范围锁的 `/src/utils` 误匹配 `/src/utilss` | **否** | `writeScopeFor` 比较用「精确相等 或 前缀 + `/`」，实测 `src/utilss/a.ts` 被拒。 |
| 写入后语法坏了也算成功（孤片、重复粘贴的函数体） | **否** | `write-guard.ts` 的 `firstSyntaxError` 用 `ts.createSourceFile` 逐文件单遍解析，且**只取第一条诊断**（注释解释了为什么不做全量诊断）。 |
| 主循环被迭代数/工具数硬掐，压缩后本可以继续 | **否（与用户 2026-12-03 的口径一致）** | `loop-budget.ts:5-10`：停止条件只有 abort，迭代/工具数只记账不停止；token 硬顶 = 上下文窗口 × 系数。 |
| SSE 在 CRLF 分隔下把整条流当一帧、只在收尾派发 | **否（已修）** | `stream.ts:225` 归一化 `\r\n`/`\r` 后再切帧，注释写明「不归一化则一帧都不派发」。 |
| 前端错误分类靠 `code` 字符串，新码静默落 500/unknown | **否** | `error-kind.ts` 主索引是 `kind`，`Record<ToolErrorKind, …>` 漏配编译期红，未知 kind 有兜底分支。 |

---

## 阶段 5 · 复验与回归（实跑）

| 项 | 读数 | 说明 |
|---|---|---|
| `tsc --noEmit`（`server`） | **0 错误** | 改完两个文件后实跑 |
| `tests/self-upgrade/code-search.test.ts` | **29/29 通过** | 覆盖 `code.search` 全文（含正则闸调用点） |
| `tests/tool-selection-policy.test.ts` | **4/4 通过** | 钉「完整 vitest / npm test 必须走 agent.verify」 |
| `tests/self-upgrade/full-test-guard-miss-dash-run.test.ts` | **5/5 通过** | 钉 `--run` 形态与 `npm run test:ci` |
| `agent_verify(package=server)` | **红灯（`test` 脚本）** | **唯一可复现的红是既存债，与本轮改动无关**：`file-size-ratchet.test.ts` 的「清单里不得混进已达标文件（棘轮必须能收紧）」1 failed / 32 skipped。实测量：`http-request.tool.ts` **285 行**、`ssrf-guard.ts` **300 行**，两者仍在 `scripts/file-size-baseline.json` 的豁免清单里，而 `limit = 300`（断言要求 `lines > limit`）。⇒ 该红点是 `scripts/`（**D4，必须人**）的清单收紧，已列入待办；`agent_verify` 全量 `test` 的**总用例数未取到**（工具未回显），标 UNEXEC，不写成「通过」。 |
| 内置测量集 | **129/129 通过**（改动前基线，改动后未重跑） | 改动后未重跑标 UNEXEC；两处改动都不在这 12 个套件的靶子里。 |---

## 阶段 6 · 精炼与重构（只动 D1 路径，逐文件落盘 + `tsc` 复验）

> 路径分级依据 `docs/agent/CODELENS-MANUAL.md` §7.2：D1（`src/tools/`、`src/utils/`）= 可全自动；
> D2（`services/`、`controllers/`、`routes/`）= 首次需人；D4（`services/{judge,rsi,eval}/`、`scripts/`、`self-upgrade/`）= 永不。
> ⇒ 本轮落地改的只有 D1 的两个文件；D2/D4 的补丁写进 `server/candidates/n14-human-promote.md`，等人 promote。

### 6.1 `server/src/utils/regex-safety.ts`（ReDoS 闸）

- **改了什么**：组闭合分支上抛条件由 `groupIsUnbounded` 改为 `frame.hasUnboundedQuantifier || groupIsUnbounded`，
  并给「未闭合 `{`」补上与另一分支一致的 `if (brace.endIndex > i + 1)` 守卫（N14-4）。
- **为什么这样改而不是加一条特判**：根因是「包装组把内层信息截断」，不是「漏了 `((a+))*` 这一种写法」。
  改在上抛点，等于把闸门的**判定对象**从「本组有没有被无界量词修饰」校正为「本组（含包装）内部是否存在
  无界量词」，此后任意层数包装都自动成立 —— `(((a+)))*` 实测同步转 DENY，无需再加规则。
- **取舍写进代码**：`(?:x(a+))*` 会被判 DENY（必选字面量打头其实不炸），这是显式选的假阳性方向，
  与文件头「保守、可解释，宁可少放行」一致；备注里写死「不要当成缺陷修回去」。
- **复验**：13 例探针 —— 7 例应拒全 DENY、6 例应放全 ALLOW（见阶段 6.3 读数）；`tsc` 干净；`code-search` 29/29。
- **测试备注**：文件尾新增 `/* ── 测试运行备注（NEW14 增补）*/` 块，含目的 / 运行方式（`node --experimental-strip-types` 一行命令）/
  预期结果（逐条 ok:false / ok:true）/ 回归信号（改哪两行必须转红）/ 闭环验证（耗时阶梯实测值）。

### 6.2 `server/src/tools/builtin/full-test-policy.ts`（全量测试闸）

- **改了什么**：把 `npmTestScript` 重构成 `packageManagerTestScript`（返回 `{manager, script}`），
  新增 `PACKAGE_MANAGER_ALIASES`（npm / yarn / pnpm / bun 及 `.cmd`/`.exe` 归一化）；
  `NPM_VALUE_FLAGS → PM_VALUE_FLAGS`（并入 `--cwd` / `--dir` / `-c` / `--filter` / `--filter-prod` /
  `--store-dir` / `--virtual-store-dir` 等三家新增的取值开关）；`npmPositionals → pmPositionals`；
  `NPM_RUN_ALIASES → PM_RUN_ALIASES`；顺手修掉 `}/*` 紧贴（N14-3）。
- **为什么**：N13-1（npm 别名）与 N14-2（换包管理器）是**同一个根因**——判据落在「命令名拼写」上。
  这次把判据落在「包管理器 + 脚本名」的语义上，并让**报错文案带 manager**（`pnpm 脚本 "test"`），
  这样下一次出现「又换了个跑法」时，读日志的人能一眼看出闸门认的是语义而不是拼写。
- **兼容性**：npm 系文案保持 `npm 脚本 "test"` 一字未变 → 既有 4 例判据（`tool-selection-policy` 等）不受影响，实测 4/4、5/5。
- **复验**：13 例写法矩阵（含 `yarn --cwd server test`、`pnpm --filter client run test` 这类「开关吃值后仍要归位」的形态）全符合预期。
- **测试备注**：文件尾新增 `/* ── 测试运行备注（NEW14 增补：包管理器归一化）*/` 块，含目的 / 必拒必放清单 /
  运行方式（候选判据在 `tests/` 之外，按仓库规矩只能给 `node --import tsx` 一行命令）/ 预期结果 / 两条回归信号。

### 6.3 复验读数（改后实跑，原样摘录）

```
regex 闸：((a+))* DENY  ((a+)?)* DENY  (((a+)))* DENY  (?:x(a+))* DENY  (a+)+$ DENY
          ((a{1,5})+)+ DENY  (?:a+)+ DENY  (a+){2,} DENY
          (a+)(x)* ALLOW  ^(a|b)+$ ALLOW  (ab){2,5}+ ALLOW  (a{2})+ ALLOW  .* ALLOW
全量测试闸：npm test DENY  npm t DENY  npm rum test:ci DENY  yarn test DENY  pnpm test DENY
          pnpm run test DENY  bun test DENY  yarn --cwd server test DENY
          pnpm --filter client run test DENY
          yarn build ALLOW  pnpm run lint ALLOW  npm run build ALLOW
          node node_modules/vitest/vitest.mjs run tests/x.test.ts ALLOW
```

---

## 阶段 7 · 待办（需人 / 未执行）

| 项 | 归属 | 动作 |
|---|---|---|
| N14-5 / N14-6（生命周期闸时序伪造 + 首条创建记录） | **D4** `services/judge/` | 照 `server/candidates/n14-human-promote.md` §1 打补丁，并把两条判据 promote 进 `tests/` 后重锚基线 |
| N14-10（写范围锁不归一化 `..`） | **D2** `services/agent/` | 同文档 §2；今天不可利用，但属于「闸门靠调用方自觉」的存量形状 |
| N14-8 / N14-9（管理面闸覆盖面 + 装配无闸） | **D2/D3** `routes/`、`config/`、`scripts/` | 同文档 §3：白名单式路由契约 + 每个写方法核对，漏登记即红 |
| `file-size-ratchet` 唯一红灯（`http-request.tool.ts` 285、`ssrf-guard.ts` 300 仍在豁免清单，`limit=300`） | **D4** `scripts/` | 从 `scripts/file-size-baseline.json` 移除这两条（**收紧**，不是抬 ceiling）；本条为**既存债**，与 NEW14 改动无关 |
| 内置测量集改动后未重跑 | — | **UNEXEC**（改动不在这 12 个套件靶子内；未跑不写「通过」） |
| N14-7（闸 3 文本包含判定）、N14-11（前端静默丢事件） | 观察项 | 前者当前 28/28 无假通过（探针 `server/scratch/n14-gate3-probe.ts` 可复查），后者建议接 `onWarning` 计数 |

**本轮最该记住的一条**：三个闸门家族（全量测试闸 / 管理面闸 / 写范围锁）都出现了同一个病——
**判据钉在「见过的写法」上，而不是「语义」上**。修一个写法只会把下一个写法留成洞。
反例已经在仓库里：`errors.ts` 的 `Record<ErrorCodeValue, number>` 与 `STATUS_BY_CODE`
把「漏配」变成编译期错误，那才是「闸门做进架构」的样子。