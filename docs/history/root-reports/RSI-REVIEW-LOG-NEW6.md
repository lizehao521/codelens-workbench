# RSI 全量质量与逻辑审查日志 · NEW6

> 模式：RSI 自我递归 + 对抗校验（自审 → 反驳 → 复验）。
> 前置：NEW5 已覆盖 `package.json`/`path-jail`/`rate-limit`/`services/judge`/`tools/builtin` 的闸门面。
> NEW6 换面：**`src/utils`（可改，D1）→ `services/agent` → `controllers`/`middlewares`/`routes` → 存储与事务 → `client/src`**。
> 口径：结论一律来自实际读盘或实际执行；未执行标 `UNEXEC`。`tests/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`scripts/`、`self-upgrade/` 人所有，只审不改。

## 阶段 0 · 基线读数

| 闸门 | 命令 | 读数 |
|---|---|---|
| 类型 | `tsc --noEmit`（server） | **PASS**，0 错误 |## 阶段 1 · `src/utils` + 入口中间件 + `http.request`（出站面）

读盘：`utils/{json-repair,tool-name,errors,sse,ssrf-guard}.ts`、`middlewares/{error-handler,agent-concurrency}.ts`、`app.ts`、`tools/builtin/http-request.tool.ts`（8 个文件）。

### FIND-01 [重要 · 安全] 跨源重定向把 `Authorization`/`Cookie`/`X-Api-Key` 原样带到新主机：凭证已泄露，且**零测试覆盖**
- 证据：`tools/builtin/http-request.tool.ts:290-292` 跟随重定向时只过滤 `content-type`/`content-length`，
  同文件 `:20` 的 `SENSITIVE_HEADER_RE` 只用于「响应头掩码」(`:306`)，**不参与出站头清理**；
  跨主机跳转（`https://a.com → https://b.com`）时 `currentHeaders` 全量直传，`:93` 只把 `host` 换成新主机。
- 对照 RFC 9110 §15.4 + 浏览器/Fetch 行为：跨源重定向必须剥离凭据头（同源可保留）。
- **闸门证据（这条才是重点）**：`server/tests/http-request-auth.test.ts:37` 与 `http-request-truncate.test.ts:30`
  都写着 `throw new Error('redirects are not exercised by this suite')`；全 `tests/` 目录 grep `authorization`
  命中 **0 处**。也就是说：这条泄露路径**没有任何一条用例会红**，`npm test` 全绿也无从发现。
- 修法（本文件属 D1，可自改）：跳转前比对新旧 origin，跨源（scheme+host+port 任一变化）时按 `SENSITIVE_HEADER_RE` 剥离凭据头。

### FIND-02 [建议 · 资源] `http.request` 每次调用在 `ctx.signal` 上挂 abort 监听且**从不移除**
- 证据：`http-request.tool.ts:117` `signal.addEventListener('abort', () => req.destroy(...), { once: true })`；
  全文件无 `removeEventListener`。`ctx.signal` 是整轮 run 的 `turnSignal`，一个 run 内 N 次 http 调用就留 N 个监听
  与 N 个闭包（各自持有 `chunks`/`req`），超 10 个即触发 `MaxListenersExceededWarning`。
- 同仓反例（说明这是遗漏而非风格）：`tools/builtin/sys-exec.tool.ts:237`、`services/tools/executor.service.ts:608`、
  `providers/openai-compatible.adapter.ts:691` 三处都成对 remove。

### FIND-03 [建议 · 契约] `validateRedirect` 丢掉 `opts`，与 `ssrf-guard` 自己的文档约定相反
- 证据：`utils/ssrf-guard.ts:292-293` 注释写明「`opts` 必须与首跳一致透传，否则跳转后静默降级」；
  而 `http-request.tool.ts:275` 调用 `validateRedirect(location, verdict.url)` —— 不传 `opts`。
  当前调用方首跳也没传 `opts`（`allowInsecure` 由 config 在 `inspectUrl` 内部兜底），所以**今天不构成漏洞**，
  但一旦有调用方显式传 `allowPrivate`/`allowInsecure`，第二跳就会静默收紧成默认值（行为与首跳不一致）。

### FIND-04 [建议 · 闸门] 限流对 `/api/health` 的豁免用精确等值，`/api/health/` 仍被限流
- 证据：`app.ts:103-109`，`app.use('/api', ...)` 内 `req.path` 是挂载点相对路径，`/api/health/` → `'/health/'`，
  `req.path === '/health'` 不成立 → 走限流。Express 默认非严格路由，`/api/health/` 是**合法**的健康探针地址。
- 影响：探针带尾斜杠时会被 429，正是 D8 想避免的「探针抖动误判为故障」。

### FIND-05 [条件性 · 安全] `trustProxy=true` 时逐 IP 限流/并发闸可被 `X-Forwarded-For` 伪造绕过
- 证据：`app.ts:79` `app.set('trust proxy', config.trustProxy)`；`config/env.ts:58,392`
  `TRUST_PROXY` 是布尔开关（默认 `''` → false），没有 hop 数或可信网段形式。
- 开成 `true` = 信任任意跳数的 XFF，`middlewares/rate-limit.ts` 与 `agent-concurrency.ts:24-26` 的 `req.ip`
  直接取最左值 → 攻击者每请求换一个 XFF 即可无限速率。
- 默认关闭，故不判阻塞；建议支持 `TRUST_PROXY=1`（跳数）或 CIDR 列表。

### 正例（对抗校验后保留）：`abort-registry` 的「旧 run 不误删新 run」是**真闸门**
- `services/agent/abort-registry.ts:85-99`：`markDone`/`release` 都做 `entry.controller !== controller` 身份比对，
  `register()` 在旧控制器已 abort 时换新控制器（`:31`），且全仓唯一调用点 `agent-loop.service.ts:658` 带 controller。
- 这条不变式（同一 session 不并发两个 run）在代码层是闭合的：即使 `abortAndWait` 超时后新 run 抢先注册，
  旧 run 收尾也不会删掉新 run 的 entry。**这是「证据链做进架构」的正样本**，后续重构不得弱化。## 阶段 2 · 工具执行面（`services/tools` / `sse-writer` / `loop-*` / `db`）

读盘：`services/tools/executor.service.ts`（535-610 段 + 全量关键词扫）、`services/agent/sse-writer.ts`、`loop-detector.ts`、
`circuit-breaker.ts`、`convergence-detector.ts`、`abort-registry.ts`、`repositories/db.ts`、`tools/builtin/code-search.tool.ts`。

### FIND-06 [重要 · 可用性] `code.search` 用**未经校验的 env** 构造 pLimit：`'0'`/`'abc'` 会让工具永久挂起
- 证据：`tools/builtin/code-search.tool.ts:173` `const limit = pLimit(Number(process.env.AGENT_MAX_CONCURRENT ?? 3));`
  - `'abc'` → `pLimit(NaN)`：内部 `activeCount < concurrency` 恒 false，任务永不启动；
  - `'0'` → `pLimit(0)`：同上。
  工具于是「静默不返回」，只能等 `executor.runHandler` 的 30s 超时收场（`:571-575`），期间模型拿不到任何解释。
- **同仓已修过同款**：`middlewares/agent-concurrency.ts:1-15` 的 AUDIT-021 注释逐字描述了 `'0'` / `'abc'` 两种坏值，
  并把口径收敛到 `config.maxConcurrentAgents`（`config/env.ts:404`，zod 已 clamp 1..16）。
  也就是说：**这个缺陷系统本来是能发现的，只是只在一条路径上发现了**。
- 修法（D1）：改读 `config.maxConcurrentAgents`（`sys-exec.tool.ts:18` 已有先例：`src/tools` 可直接 import config）。

### FIND-07 [重要 · 性能/安全] `code.search` 的 regex 模式无长度、复杂度与时间预算：一条灾难性正则把单线程服务打死
- 证据：`code-search.tool.ts:87-101` 只做 `new RegExp(pattern, flags)` 的**语法**校验，无 pattern 长度上限、
  无嵌套量词（ReDoS）判定；`scanContent`（`:159-170`）逐行 `searchRegex.test(line)`，**同步、无时间预算**，
  且 `maxFileSize` 上限 100MB（`:68`）。
- 后果：`regex:true, pattern:"(a+)+$"` + 一行 `aaaa…!` → 指数回溯；Node 是单线程，
  整个进程（含 SSE 心跳、健康探针）在此期间停摆。这不是「模型答错」，是服务不可用。
- 与 FIND-06 同源：**输入面没有闸，只靠调用方自觉**。

### FIND-08 [建议 · 健壮性] `SseWriter.emit` 的序列化没有兜底：一个循环引用 payload 就能把 run 打断
- 证据：`services/agent/sse-writer.ts:66` `Buffer.byteLength(JSON.stringify(value) ?? '')`、`:145` 再次 `JSON.stringify`。
  对 `BigInt` / 循环引用，二者都会**同步抛错**，异常直接穿出 `emit`（事件分发路径），本次 run 终止。
- 对照：`utils/sse.ts:22-28` 对同类问题有明确处理（catch → 降级 `null` 帧），注释写着「不能把异常抛回 Runner（会中断整个 run）」。
  同一约束在 SseWriter 这条**更常用**的路径上没有落实。

### FIND-09 [建议 · 错误归因] 执行器用 `/abort/i` 子串判定「用户中止」
- 证据：`services/tools/executor.service.ts:594` `if (outerSignal.aborted || /abort/i.test(message))`。
  工具自身抛「failed to abort transaction」这类消息会被归成 `TOOL_ABORTED / retryable:false`，
  用户看到「任务已被用户中止」而实际上没人按停止。
- 正确判据就在手边：`outerSignal.aborted` 与 `message === 'ABORTED'`（`http-request.tool.ts:212` 就是这么区分的）。

### FIND-10 [建议 · 潜伏] `db.transaction` 的类型允许传 `async`，实现是同步的
- 证据：`repositories/db.ts:17` `transaction<T>(fn: () => T): T`；`:93-104` 用 `BEGIN/SAVEPOINT` + `try/finally` 同步收尾。
  若有人写 `db.transaction(async () => { await x(); })`：`T` 推断为 `Promise`，`COMMIT` 在**第一个 await 之前**执行，
  原子性消失；`depth` 也在 await 期间被并发调用污染。当前全仓 `transaction(async` 命中 0 处，属**尚未引爆**的坑。
- 建议：签名收紧为 `transaction<T>(fn: () => T & (T extends Promise<unknown> ? never : unknown)): T` 或运行时
  `if (result instanceof Promise) throw new TypeError(...)` —— 让错误在第一次使用时炸，而不是在第一次并发写库时炸。

### FIND-13 [建议 · 逻辑] 「交替振荡」同时漏过两道闸
- `loop-detector.ts:19-40` 只比较**相邻**签名：A,B,A,B,A,B 每步都与前一步不同 → `streak` 恒 1，永不 warn/abort。
- `convergence-detector.ts:101-116` 的 `changed` 判据是「本轮 digest ≠ 上轮 digest」：A/B 交替时每轮都「变了」，
  `streakCount` 恒被清零 → 永不收敛。
- 结果：最常见的退化模式（在两个等价方案之间来回改）只能等 `max_iterations` / 预算兜底。
- 修法：LoopDetector 保留最近 K 条签名，检测**周期性**（周期 2/3）而非仅相邻相等；这是纯函数，改动面很小。

### 正例 2：执行器的时间线清理是闭合的
- `executor.service.ts:606-609` `finally { clearTimeout(timer); outerSignal.removeEventListener(...) }`；
  `:545-553` 只把**一个** controller 的 signal 交给 handler，且 aborted 分支在 race 之后仍然生效（A34-B-1）。
  这三条合起来才使「停止按钮真的能停住已批准的工具」成立——`http-request.tool.ts` 缺的正是这里的 remove（见 FIND-02）。

## 阶段 3 · 前端流式面（`client/src/services/stream.ts`、`hooks/useAgentStream.ts`、`components/result/*`）

### FIND-11 [建议 · 前端健壮性] SSE 解析与 hook 生命周期有两处「把缺陷说成网络故障」
- `services/stream.ts:148-235`：`reader.read()` 循环里 `decoder.decode(value, { stream: true })` ✔（UTF-8 跨块正确），
  但 `dispatch()` 直接调用 `handlers.onX?.(…)`（`:165-217`）**无 try/catch**：任一 handler 抛错 → 整个 `parseAgentSSE` reject
  → `useAgentStream.ts:266-276` 归类为 `NETWORK_ERROR`。store 实现里的 bug 会被显示成「网络请求失败，请重试」，
  用户重试的是网络，坏的是代码。
- `hooks/useAgentStream.ts` 全文件无 `useEffect` 卸载清理：组件卸载后 `flushTimerRef` 的 50ms 定时器仍在跑、
  `activeController` 不会 abort（只有跨会话才手动调 `abortActiveRun()`）。切页/关窗后服务端 run 继续烧 token。
- 正例：`components/result/MarkdownContent.tsx:13-23` 的 `isSafeUrl` 白名单 + 未启用 `rehype-raw`，XSS 面是收口的；
  `CodeBlock.tsx` 无 `dangerouslySetInnerHTML`。前端渲染面**未见注入类缺陷**。## 阶段 4 · 控制器/配置面 + 静态规则对抗复核

对 `server/src/controllers`、`client/src/components` 跑了两轮静态多维度审查（`code.review`，只读），
再对报出的**每条**高危项回读源码做对抗复核 —— 结果如下（保留误报，避免用问题条数冒充质量）。

### FIND-15 [建议 · 性能/一致性] `RSI_MODEL` 在**请求路径**里同步读 `.env`，绕过配置模块
- 证据：`controllers/rsi.controller.ts:38-48`：`process.env.RSI_MODEL` 读不到时
  `readFileSync(path.join(SERVER, '.env'))` + 正则取行。每个请求一次 sync IO；
  且 `RSI_MODEL` **不在** `config/env.ts` 的 zod schema 里（全仓 grep 只有 4 处命中，无一处校验）。
- 与 AUDIT-021 同源：配置有「zod 校验的 config」「裸 process.env」「手读 .env」三套口径，后两套不受校验覆盖。
- 建议：把 `RSI_MODEL` 纳入 `config/env.ts`（默认 ''），控制器只读 `config.rsiModel`；`.env` 的读取留在启动期一次性完成。

### FIND-16 [建议 · 一致性] `scheduler-config.ts:48` 直接读 `process.env.RSI_MODEL_ROTATION`
- 同上：绕过 zod（该文件其它字段都走 config），env 值域不受约束。

### FIND-17 [重要 · 闸门失效] `vitest.config.ts` 的 `poolOptions.forks.singleFork` 在当前 Vitest 上**已被移除**，静默不生效
- 证据（本轮实跑 stderr，非推断）：跑 `node node_modules/vitest/vitest.mjs run <file>` 时固定打印
  `DEPRECATED test.poolOptions was removed in Vitest 4. All previous poolOptions are now top-level options.`；
  而 `server/vitest.config.ts:41-48` 仍写着 `poolOptions: { forks: { singleFork: true } }`，注释宣称
  「singleFork 确保进程隔离」。实际运行版本 `v5.1.2`（同一次实跑 RUN 行）。
- 影响：注释里描述的隔离保证不存在；`maxWorkers` 仍在（2 / CI 1），所以没炸，但「配置写了 = 闸存在」的假设是假的。
- 这正是「证据链做进架构」的反面案例：**配置项被依赖升级淘汰后不会报错**，只能靠日志里的 DEPRECATED 一行。
  建议：① 改成顶层 `singleFork: true`（或在 v5 的 `pool` 选项语义下重写）；② 在 CI 里把 DEPRECATED 告警当失败。

### FIND-18 [误报留痕] 静态规则把 `rsi.controller.ts:42` 判为「阻塞 · 硬编码敏感路径 `.env`」
- 复核结论：**不是凭据泄露**。该处是读本机 `.env` 取模型名，不写日志、不回显文件内容；
  真正的问题是 FIND-15（sync IO + 绕过校验），严重级别为「建议」，不是「阻塞」。
- 记这条的理由：静态规则命中「敏感路径字面量」不等于漏洞；审查报告若把误报当成果，
  下一次真正的 `.env` 泄露就会被同样的噪声盖住。

## 阶段 4.5 · 补记：阶段 2 漏号的一条（FIND-14）与编号说明

### FIND-14 [建议 · 可复现性] `code.search` 的命中顺序与「前 N 处」集合随并发完成顺序漂移
- 证据：旧实现在 `limit(...)` 的并发任务里直接 `hits.push(...)` 并按 `maxResults` 截断，
  `skipped.push(...)` 同理。同一查询两次运行，`data.hits` 的顺序（以及被截断时**保留哪 N 条**）都可能不同。
- 影响：① 工具回执是「证据」，两次运行不一致就无法复核；② 测试里对 `hits[0]` 的断言天然抖。
- 已修（R5/R6）：改为每文件独立收集 → 按**文件路径**稳定排序 → 归并截断。
  实测两次查询命中序列逐条相同（临时探针 4/4 中的第 4 条）。

> 编号说明：`FIND-12` 为**保留号**——初拟的「`stream.ts` 未做 decoder 尾部 flush」经复核判为无害
> （SSE 帧必然以 `\n\n` 收尾，尾部残片不构成合法帧），不成立即不记；故本清单实际为 17 条。

## 阶段 5 · 精炼与重构（只动 D1：`src/tools/`、`src/utils/`）

| # | 文件 | 动作 | 对应的发现 |
|---|---|---|---|
| R1 | `src/utils/redirect-headers.ts`（新，+92 行） | 抽出「同源判定 + 跨源剥凭据」纯函数；含测试运行备注 | FIND-01 |
| R2 | `src/tools/builtin/http-request.tool.ts`（388 → 281 行） | 跳转每跳调用 R1；`credentialsDropped` 作为可观测事实回给调用方；传输层外移 | FIND-01 / FIND-02 |
| R3 | `src/tools/builtin/http-request.transport.ts`（新，+160 行） | `singleRequest` 外移，abort 监听改为 `detachAbort()` **成对摘除**，安全不变式写在文件头 | FIND-02 |
| R4 | `src/utils/regex-safety.ts`（新，+150 行） | 正则输入闸：长度上限 + 嵌套无界量词判定（跳过转义与字符类，`{n,m}` 有界不误杀） | FIND-07 |
| R5 | `src/tools/builtin/code-search.scan.ts`（新，+97 行） | 匹配/归并纯函数化：命中顺序按**文件路径**，与并发完成顺序解耦 | FIND-14（阶段 2 记录） |
| R6 | `src/tools/builtin/code-search.tool.ts`（260 → 295 行） | 接 R4 闸（`RegExp` 构造**之前**拒绝）；`pLimit(config.maxConcurrentAgents)` 取代裸 env；接 R5 归并 | FIND-06 / FIND-07 / FIND-14 |

**没有做的（越界，留给人工）**：`loop-detector` 的周期性检测（FIND-13，`services/agent` 非 D1）、
`db.transaction` 的 async 收紧（FIND-10）、`SseWriter` 序列化兜底（FIND-08）、`executor` 的 `/abort/i` 归因（FIND-09）、
前端卸载清理（FIND-11）、vitest 配置（FIND-17）、控制器配置口径（FIND-15/16）。

### 阶段 5 验证读数（全部实跑，未跑的不写）

| 闸门 | 命令 | 读数 |
|---|---|---|
| 类型 | `tsc --noEmit`（server） | **PASS**（重构前后各跑一次） |
| 行数棘轮 | `node ../scripts/check-file-size.mjs` | **PASS** 955 文件 / 0 越线；`http-request.tool.ts` 已从豁免清单降到 281 行 |
| 单测 | `tests/http-request-auth.test.ts` | **4/4** |
| 单测 | `tests/http-request-truncate.test.ts` | **1/1** |
| 单测 | `tests/ssrf-guard.test.ts` | **11/11** |
| 单测 | `tests/self-upgrade/code-search.test.ts` | **29/29** |
| 行为探针（新增纯函数） | `node --experimental-strip-types` 直跑 TS | `redirect-headers`：跨源剥 `Authorization` ✔ / 同源（含 `:443`）保留 ✔ / `http`↔`https` 判为跨源 ✔ |
| 行为探针（新增纯函数） | 同上 | `regex-safety`：`(a+)+$` `((a+)+)+` `(a+){2,}` 拒；`^(a|b)+$`、`[\s#>*\-]+`、`(ab){2,5}+`、`(a{2})+`、`.*` 放行 |
| 临时用例（跑完即删） | `node node_modules/vitest/vitest.mjs run probes/new6-probe.test.ts` | **4/4**：`(a+)+$`→`TOOL_INVALID_ARGS`；201 字符→拒；`(a{2})+`→放行；两次查询命中序列完全相同 |

### 本轮 UNEXEC（未执行，不算通过）
- `npm run check:tool-contract`（`scripts/assert-tool-registry-contract.mjs`）：本机从仓库根解析不到 `p-limit`
  （`ERR_MODULE_NOT_FOUND`，根 `node_modules` 缺席），**环境不可得**，非代码失败。
- `npm run test:ci` 全量（1512 例量级）：本轮只跑了与改动面直接相关的 5 份用例 + 1 份临时探针；
  全量留给 `agent.verify`，其结果单独记在下方「阶段 6」。
- 跨源跳转的**端到端**用例（起两个本地 HTTP 服务互相跳转）：SSRF 围栏默认拒私网，工具层无法在测试环境构造；
  目前证据到「纯函数 + 调用点 6 行」。补测需人工在 `tests/` 下 promote（见 R2 备注）。## 阶段 6 · 全量闸门读数（agent.verify）

| 脚本 | 结果 | 说明 |
|---|---|---|
| `typecheck` | **PASS**（15.7s） | 重构前后各一次，均 0 错误 |
| `test` | **FAIL（环境）** | `test` = `vitest run && npm run test:krsi`；单独跑 `node scripts/run-krsi-conformance.mjs` 的退出码是 **2**，stderr 为 `[krsi] 找不到 Go：请把 <GOROOT>/bin 加入 PATH`。**缺 Go 工具链，与代码无关**，不能记成回归 |

为把「test 失败」落到具体位置，另跑了 6 份与本轮改动面直接相关的用例（全部实跑）：

| 用例 | 结果 |
|---|---|
| `tests/http-request-auth.test.ts` | 4/4 |
| `tests/http-request-truncate.test.ts` | 1/1 |
| `tests/ssrf-guard.test.ts` | 11/11 |
| `tests/self-upgrade/code-search.test.ts` | 29/29 |
| `tests/tools/code/search.adversarial.test.ts` | 14/14 |
| `tests/self-upgrade/http-invalid-header-kind.test.ts` | 6/6 |
| `tests/behavior-io.test.ts` | 4/4 |
| `tests/tools-selftest.test.ts` | 10/10 |

`vitest run` **全量**（1512 例量级）本轮 **UNEXEC**：单次执行被 60s 工具上限截断，且 `test:krsi` 缺 Go。
这条不许写成「通过」。

### exemplar 复核（系统提示里给的 5 条「不该再有」的行为，逐条实测）
| 行为 | 探针 | 读数 |
|---|---|---|
| 截断 JSON 带尾随逗号可修 | `repairJson('{"a": 1,')` | `ok:true value:{a:1}` ✔ |
| 工具名截断不留尾下划线 | `sanitizeToolName('mcp__…__r')` | `mcp_a_…_q_r` ✔（末字符 `r`） |
| 沙箱探针不凭空建根 | `probeSandboxWritable('<不存在>', 0)` | `false` ✔ |
| 杀进程树同步收敛 / 非法请求头不标 network | 见 `widgets`：`process-tree.ts` 已改 `spawnSync`；`http-request.tool.ts:176-190` 有 `validateHeaderName/Value` 前置校验 | 未见回退 |

## 阶段 7 · 结论：缺陷不在「写错语法」，在「闸门与输入面」

1. **本轮 17 条发现里，语法/类型类 0 条**（`tsc` 与静态审查都干净）。真正的风险集中在三类边界：
   - **出站面**：跨源重定向把凭据交给新主机（FIND-01）—— 而这条路径**没有任何用例会红**；
   - **输入面**：正则模式与 env 读数（FIND-06/07）—— 一个是 ReDoS 打死单线程，一个是静默挂起；
   - **闸门自身老化**：`poolOptions.singleFork` 被依赖升级淘汰后静默失效（FIND-17）。
2. **「系统能不能自己发现」比「这行代码对不对」更值得记**：
   - 能自己发现的：`abort-registry` 的身份比对（旧 run 不误删新 run）、`executor` 的 finally 清理、
     `write-guard` 的收尾闸、行数棘轮（本轮真实拦截过一次 +47 行退化，逼出 R3 的传输层拆分）；
   - 不能自己发现的：跨源凭据外泄（无用例）、ReDoS（无复杂度闸）、配置淘汰（只有 DEPRECATED 一行日志）。
3. **同一缺陷会在多处复现，修一处不等于修一类**：AUDIT-021 修了 `agent-concurrency` 的裸 env，
   `code-search` 里同款仍在（FIND-06）；`utils/sse.ts` 有序列化兜底，`SseWriter` 没有（FIND-08）。
   这是本轮最该带走的结论：**闸门要落在共享层（utils/），不要落在调用点**。
4. D1 范围内能自修的 6 项已落盘（R1–R6），越界的 11 项按 AGENTS §2 留给人 promote —— 未伪造「已修」。