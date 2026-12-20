# RSI-REVIEW-LOG-NEW8 — 全量质量与逻辑审查（六职位 × RSI 自递归对抗）

> 运行态锚点：本文件由 NEW8 轮次创建，逐阶段追加。
> 纪律：逐目录推进；单阶段读文件 ≤12；发现即落盘；全部阶段完成后再做精炼重构 + `type.check`。
> 契约来源：`docs/agent/spec.md`（唯一契约）；操作约定：`AGENTS.md`；运行态自述：`docs/agent/CODELENS-MANUAL.md` v2.75.0。

## 0. 方法与证据口径

- **职位矩阵**：产品设计师（旅程断点/可观测性/降级透明/成本可感知）、安全工程师（注入/重定向/SSRF/路径/白名单）、运维工程师（降级链路/背压/进程树/兜底健康面）、测试工程师（假绿/假阴性/验证面窄于验收面/ReDoS）、架构师（契约一致性/收敛权/证据链入架构/按失败模式切组件）。
- **对抗结构**：每个发现先由「红队」提出可证伪断言 → 「蓝队」给现有代码/实测读数 → 「裁判」定级（P0 阻断 / P1 重要 / P2 建议 / P3 观察）。只有红蓝都有证据的条目才进入清单。
- **证据口径**：静态读码 = `READ`；实跑 = 附命令与读数；未跑 = `UNEXEC`（不计通过）。

### 0.1 五条历史正例不变式的复验（实跑，2026 轮次）

命令（仓库根，Node `--experimental-strip-types`，一次进程内四项）：

```
node --experimental-strip-types --input-type=module -e "<probe>"
```

读数（原文）：

```json
{"sanitize":{"len":64,"tail":"req","endOk":true},
 "uniq":{"values":[...],"anyDoubleUnderscore":false,"lens":[64,64,64]},
 "repair":{"ok":true,"value":{"a":1},"repaired":true},
 "probe":{"writable":false,"dirCreated":false}}
```

进程树单测（独立真实进程，detached）：

```json
{"pid":3388,"alive0":true,"aliveAfter":false,"ms":251}
```

| 历史正例 | 断言 | 读数 | 结论 |
|---|---|---|---|
| tool-name-truncate-trailing-underscore | 截断后末字符为字母/数字；线名不含 `__` | endOk=true，anyDoubleUnderscore=false | **PASS** |
| json-repair-truncated-trailing-comma | `repairJson('{"a": 1,')` → ok=true, {a:1} | ok=true / {a:1} | **PASS** |
| sandbox-probe-creates-missing-root | 根不存在必须 false 且不得建目录 | writable=false / dirCreated=false | **PASS** |
| kill-process-tree-async-return | 返回后 `kill(pid,0)` 必须 ESRCH | aliveAfter=false（251ms 内确认死亡） | **PASS** |
| http-invalid-header-kind | 非法头名 → invalid_args、retryable=false | 静态：`validateHeaderName/Value` 前置校验 + 兜底三码白名单（http-request.tool.ts:82-90,135-147） | **PASS（READ）** |

> 结论：本轮不再重复修这五条；审查火力转向「同族但未被闸门覆盖」的相邻面（下面各阶段）。

## 阶段 1 — 网络传输 / SSRF / 进程回收 / 纯工具函数

读取：`utils/tool-name.ts`、`utils/json-repair.ts`、`utils/sandbox-probe.ts`、`utils/ssrf-guard.ts`、`utils/redirect-headers.ts`、`tools/builtin/process-tree.ts`、`http-request.tool.ts`、`http-request.transport.ts`（8 份）。

### 发现清单

| ID | 级别 | 职位 | 断言（红队） | 证据（蓝队） | 建议 |
|---|---|---|---|---|---|
| N8-01 | P2 | 安全 | 响应头掩码表与出站剥离表不同源：`x-api-key`/`x-auth-token` 出站会被剥，响应却明文回给模型 | `http-request.tool.ts:21` `SENSITIVE_HEADER_RE=/^(api-?key|token|secret|password|authorization|cookie)$/i` 不匹配 `x-api-key`；`redirect-headers.ts:19-30` 的列表包含它 | 掩码改用「前缀/子串」规则：`/(^|[-_])(api[-_]?key|token|secret|password|authorization|cookie)/i`，或与剥离表合并为一张 `CREDENTIAL_HEADER_MATCHERS` |
| N8-02 | P2 | 安全 | 白名单按 `url.hostname` 精确匹配，尾点域名可绕过 | `ssrf-guard.ts:234` `list.includes(url.hostname.toLowerCase())`；`https://allowed.com./` 的 hostname 是 `allowed.com.` | 比较前 `stripTrailingDot`；同时把 `IDN` 归一为 ASCII（URL 已做）后再比对 |
| N8-03 | P2 | 运维 | `timeoutMs` 是空闲超时不是墙钟超时：慢滴流上游可让单次调用远超 30s | `transport.ts:111` `req.setTimeout(...)` 仅 socket 空闲；cap 4MB 允许滴流持续 | 增加 wall-clock deadline（`setTimeout(()=>req.destroy(new Error('TIMEOUT')), timeoutMs)`）与空闲超时并存 |
| N8-04 | P2 | 架构 | 未知错误兜底默认 `retryable:true`，方向反了：确定性输入错误会被当网络抖动重试 | `http-request.tool.ts:164-173` | 兜底默认 `retryable:false`/`kind:'internal'`，只有显式网络 errno 集合才 true |
| N8-05 | P2 | 运维 | POSIX 分支 `kill(-pid)` 假定 pid 是进程组组长；调用点若漏 `detached:true` 会向**服务自身进程组**发 SIGKILL | `process-tree.ts:103`；`type-safety.checker.ts:81` 等调用点需逐个核对 `detached` | 函数内先 `process.getpgid(pid)===pid` 才用负 pid，否则退回 `killSelf`；并加一条「非 detached 子进程不得自杀」的用例 |
| N8-06 | P3 | 产品 | `data.body` 截断阈值（截断时 4000 / 否则 1e6）与 `bytes`（真实收到 ≤4MB）语义不一致，模型无法判断「拿到的是不是全部」 | `http-request.tool.ts:228,232` | 增加 `bodyOmittedBytes` 或 `bodyTruncated:true` 字段 |
| N8-07 | P3 | 测试 | `repairJson` 失败路径把 `didRepair` 丢掉，回执 `repaired:false` 与「已改动过」事实矛盾，调用方无法区分「没试」与「试了但失败」 | `json-repair.ts:78` | 失败时返回 `repaired: didRepair` |
| N8-08 | P3 | 安全 | SSRF v4 阻断表缺 192.0.0.0/24、198.51.100.0/24、203.0.113.0/24 等非公网段 | `ssrf-guard.ts:58-69` | 补 `192.0.0.0/24`（IETF）、`198.51.100.0/24`、`203.0.113.0/24`；保留「宁可多拒」口径 |
| N8-09 | P3 | 安全 | 跨源凭据剥离表是静态枚举，云厂商头（`x-goog-api-key`、`x-amz-security-token`）不在表内 | `redirect-headers.ts:19-30` | 改为「敏感词模式」匹配，枚举仅作兜底 |
| N8-10 | P3 | 运维 | Windows `spawnSync(taskkill)` 在请求路径上阻塞主线程最长 5s（+1.5s 死亡确认） | `process-tree.ts:26-30,76-90` | 注释已披露代价；建议把清理移出热路径（tool 层 `finally` 里异步版本） |

> 阶段 1 结论：传输层「五重 SSRF + 跨源剥凭据 + 截断不算错」的主干成立；缺口集中在**表驱动的一致性**（掩码表 vs 剥离表、白名单归一化）与**超时语义**，不涉及主干重写。## 阶段 2 — 文件系统与路径围栏（fs.read / fs.write / fs.glob / path-jail / sandbox-walk）

读取：`path-lexical.ts`、`path-jail.ts`、`fs-read.tool.ts`、`fs-glob.tool.ts`、`glob.ts`、`fs-write.tool.ts`、`fs-replace-scan.ts`、`hardlink-guard.ts`、`sandbox-walk.ts`、`code-search.tool.ts`（节选）、`regex-safety.ts`（11 份）。

### 发现清单

| ID | 级别 | 职位 | 断言（红队） | 证据（蓝队） | 建议 |
|---|---|---|---|---|---|
| N8-11 | **P1** | 测试 | 「不认识 glob 语法就拒绝」的闸只装在一处：`fs.read` 的 `glob` 与 `code.search` 的 `glob` 仍直连裸 `globToRegExp`，`[d-l]*` 静默 0 命中 = 假阴性 | `checkGlobPatternSupport` 全仓只有 `fs-glob.tool.ts:88` 一个调用点；`fs-read.tool.ts:126`、`code-search.tool.ts:126` 均直接编译；`glob.ts:41-52` 的文件头明确说这是 F-10 要堵的洞 | 把校验下沉到共享编译入口（`compileGlob(pattern)` 返回 verdict），或在两处调用点补闸；单测钉「三条入口对同一非法模式给同一回执」 |
| N8-12 | P2 | 架构 | 模块级可变位 `depthTruncated` 与 per-call `depthState` 双写，并发遍历会互相踩 | `sandbox-walk.ts:21` 全局 `let`；`:174-176` 每次 walk 先重置全局；`:191-192` 两处同时置位。fs.glob/code.search 已改用 per-call `depthState`，全局 API 只剩误导 | 删除全局位与 `wasDepthTruncated/resetDepthTruncation`，或改 `AsyncLocalStorage`；保留 per-call 状态为唯一事实源 |
| N8-13 | P2 | 产品/测试 | `replace` 目标不存在时抛 ENOENT，回执退化为内部错误，`replaceMissing` 建议文案从未被用到 | `NEXT_ACTION.replaceMissing` 全仓命中 1 处（仅在 19 行的对象里定义）；`fs-write.tool.ts:205` `await stat(jail.absolutePath)` 无 try/catch，`targetExists` 已算好却没用于 replace 分支 | 在 replace 分支先 `if (!targetExists) return TOOL_NOT_FOUND + NEXT_ACTION.replaceMissing`，与 rename/delete 对齐 |
| N8-14 | P2 | 运维 | replace 命中扫描无上限：命中对象与错误消息随命中数线性膨胀 | `fs-replace-scan.ts:52-66` 每次命中 push 一个 `{line,col}` 并继续扫完；`fs-write.tool.ts:227-231` 把**全部**位置拼进 message | 歧义判定只需「≥2」，扫描到第 2 个命中即可停；消息只带前 5 个位置 + `…` |
| N8-15 | P3 | 安全 | `create` 的 `existsSync` → `writeFile` 是 TOCTOU，并发两次 create 可双写覆盖 | `fs-write.tool.ts:109`（existsSync）→ `:154`（writeFile 无 `flag:'wx'`） | 用 `writeFile(..., {flag:'wx'})`，把 EEXIST 映射成 `create 不覆盖` 回执 |
| N8-16 | P3 | 架构 | `rename` 无目标存在保护：POSIX 静默覆盖、Windows 报 EPERM，同一调用跨平台语义不同 | `fs-write.tool.ts:279-280` | 先判 `newJail.absolutePath` 是否存在，存在则要求显式 `overwrite:true` 或返回冲突 |
| N8-17 | P3 | 测试 | 同一遍历对符号链接文件与普通文件用两套跳过规则：前者无条件查 binary/large，后者只在 `skipBinaryAndLarge` 时查 | `sandbox-walk.ts:239-244` vs `:262-269` | 统一走同一 `shouldSkip` 入口，用 `skipBinaryAndLarge` 统一控制 |
| N8-18 | P3 | 产品 | utf8 字节截断可能把多字节字符切成 U+FFFD，回读位置与原文不一致 | `fs-read.tool.ts:230-231` `subarray(0,maxBytes).toString('utf8')` | 截断点回退到 UTF-8 字符边界（最多退 3 字节） |
| N8-19 | P3 | 安全 | 词法层对「前导空格」静默 trim（`" a"` → `a`），对「尾随空格」却拒绝，两侧不对称 | `path-lexical.ts:46,65,70` | 要么两侧都拒绝，要么两侧都 trim 并在回执里显式说明归一化结果 |

> 阶段 2 结论：路径围栏的「词法 → realpath → 越界」三段式与硬链接判据成立（fs-write 的 scope lock / git 执行面拦截也在位）。缺陷集中在**闸门的复用粒度**（N8-11 同一语义三处实现，只装一处）与**失败路径的结构化程度**（N8-13/14）。这两类正是「证据链做进架构」的反面样本：判据写在注释里，闸门写在某个调用点里。## 阶段 3 — 工具面：test.run / type.check / agent.verify / 注册表

读取：`test-run.tool.ts`、`type-check.tool.ts`、`agent-verify.tool.ts`、`verify-package-dir.ts`、`full-test-policy.ts`、`registry.service.ts`、`builtin/index.ts`、`server/package.json`、`server/scripts/check-suite-floor.mjs`、`scripts/assert-tool-registry-contract.mjs`（10 份）。

### 发现清单

| ID | 级别 | 职位 | 断言（红队） | 证据（蓝队） | 建议 |
|---|---|---|---|---|---|
| N8-20 | **P1** | 测试 | `test.run` 把「没有证据」报成「全部通过」：空测试文件/全 `skip` → `total=0, passed=0, failed=0` → `ok:true`「全部通过：0/0」 | `test-run.tool.ts:242-247` 只看 `failed === 0`；`skipped` 计入 total 但既不计 passed 也不计 failed（`:230-238`） | `total===0` → `ok:false, code:'NO_TESTS_COLLECTED'`；`passed===0 && failed===0` 同样判无证据；`skipped` 单独计数并在 summary 里显式写 `skipped=n` |
| N8-21 | **P1** | 架构 | 验证面窄于验收面：`agent.verify` 是模型自证的主入口，但 server 的 `verify` 只声明 typecheck+test | `server/package.json:4-7` `"verify":["typecheck","test"]`；`:27` `test:acceptance` 还串了 `check:suite-floor / check:task-metadata / check:tool-contract / check:file-size / check:runtime-view` | 把五道闸并入 `verify`（都是秒级 node 脚本），或让 `agent.verify` 回执带 `gatesNotRun:[...]`，禁止在未跑时输出「验证通过」 |
| N8-22 | P2 | 运维 | `test.run` 丢弃子进程退出码：报告与退出码冲突时以报告为准 | `test-run.tool.ts:185` 形参 `_code` 未被使用；只有 `signal` 参与超时判定 | `code!==0 && failed===0` → 独立回执（`TEST_EXIT_NONZERO`）并附输出末尾，别报通过 |
| N8-23 | P2 | 安全/架构 | 「人所有目录」没有运行时写闸：`tests/ judge/ rsi/ eval/ scripts/ self-upgrade/` 的 attribution=human 只写在 AGENTS.md | `write-guard.ts:164-168` 只认 toolName/operation；`gateWriteCall` 的准入维度是 occupancy / finishReason / 写范围 / 计划条目；全仓 `attribution` 命中均在 RSI 失败归因，不是作者归属 | `writeScopeFor` 增加 `protectedPrefixes`（默认拒绝非 human 归属写）；`check-self-upgrade` 也应进 acceptance 链，否则「改了测试」无人拦 |
| N8-24 | P3 | 测试 | 同一输入在 schema 层与工具层被校验两次，回执文案/code 不一致 | `type-check.tool.ts:158-186`（allowedKeys 自校验）与 `schema-validator` + `security-gateway` 的 `unsupported_keys` 并存 | 统一到执行器一处；工具层只保留业务语义校验（root 必须含 node_modules 等） |
| N8-25 | P3 | 产品 | 未知异常只回 `服务内部错误 (TypeError)`，不写日志、不计数 → 5xx 事后无法回答「为什么」 | `error-handler.ts:50-68`；无 logger 调用 | 在 errorHandler 里 `logger.error({err, reqId})` 并暴露 5xx 计数到 health/observability |
| N8-26 | P3 | 安全 | `trustProxy` 打开但直连时，`X-Forwarded-For` 可伪造 → 限流按 IP 换桶失效 | `app.ts:79` + `rate-limit.ts` 用 `req.ip`；默认 `TRUST_PROXY!=='true'` → false（默认安全） | 文档标注「trustProxy=true 必须前置可信代理」；或在 handler 里对 socket 非代理来源忽略 XFF |

> 阶段 3 结论：注册表/命名/契约（`assert-tool-registry-contract.mjs` 五者一致）与 `verify-package-dir` 的「闸门自身定位」是本仓库最强的一段。真正的塌陷点在**度量口径**：`test.run` 的 0/0 与 `verify` 的缺闸，正好是「模型可以拿一个绿灯，而系统没有能力反驳」。N8-20+N8-21 应合并成一个修复主题：**无证据 ≠ 通过，验面 = 验收集**。

## 阶段 4 — 进度与写闸 / HTTP 面

读取：`write-guard.ts`、`app.ts`、`error-handler.ts`、`rate-limit.ts`、`management-guard.ts`、`routes/index.ts`、`providers.routes.ts`（7 份）。

- 管理面鉴权覆盖核对（READ）：`checkpoints / mcp / plugins / rsi-apply / sandbox-grants / sandbox-permissions` 六组路由挂了 `managementGuard`（`code.search` 17 处命中，逐条对过）；`providers` 只有三个 GET，无写入口，未发现漏挂。
- 写闸三层（occupancy / finishReason / scope / plan）都在纯函数里，可单测；缺口即 N8-23（人所有目录）。
- 收敛判据（`convergence-detector.ts`）只吃「文件改动增量 + 工具结果 digest」，不采信模型自述，方向正确；`circuit-breaker` 按调用实例持有（per-run），不存在跨会话污染（READ：`agent-loop.service.ts:217` 为 RunState 字段）。## 阶段 5 — 对抗编排（code.review / adversary）

读取：`code-review/adversary.service.ts`、`review.service.ts`、`file-scanner.ts`、`agent/circuit-breaker.ts`、`convergence-detector.ts`、`final-answer-evidence.ts`（6 份）。

### 发现清单

| ID | 级别 | 职位 | 断言（红队） | 证据（蓝队） | 建议 |
|---|---|---|---|---|---|
| N8-27 | **P1** | 架构 | 对抗模式**绕过**六维确定性检查器：非对抗走 `dimension-checkers`（纯静态、可复现），对抗走 LLM 自述 → 「开了对抗反而更没证据」 | `review.service.ts:5-9` 明确两条路径；`adversary.service.ts` 全文无 checker 引用；六维覆盖面由 LLM 报告的 `issues` 反推（`computeCoverage`） | 对抗模式 = 静态发现（seed）+ LLM 质疑；`dimensionCoverage` 只由 checker 结果决定，LLM 只能补充不能替代 |
| N8-28 | **P1** | 架构 | 失败路径 fail-open：主审/对抗任一侧超时或输出不可解析 → 争议按「撤销 / 无异议」处理 → 收敛 | `adversary.service.ts:130-133` 非「修正|维持」一律 `撤销`，`primaryTimeout` 也只落到 `撤销`；`parseJson(...)?.responses ?? []`、`parseDisputes` 解析失败返回 `[]`（:112-120） | 1) 解析失败 → `UNDECIDABLE` 而不是空数组；2) 超时 → `维持`（未证实不撤销）；3) 记录 `unparsedResponses` 计数 |
| N8-29 | P2 | 运维 | 全栈级对抗无总量预算：所有文件正文拼成一个字符串发给 contextWindow=8192 的调用 | `file-scanner.ts` 仅按单文件过滤；`adversary.service.ts:216-225` `st` = 全部文件内容拼接；`CAPS.contextWindow = 8192`（:14-18） | 增加 `maxTotalChars`（按 contextWindow×0.6 预算），超预算时按文件截断并在报告里写 `contextTruncated:true` |
| N8-30 | P2 | 测试 | 争议焦点超阈值被**静默丢弃**，报告不记录丢了多少 | `adversary.service.ts:122-125` `disputes.slice(0, threshold)` | 记录 `disputesDropped = disputes.length - kept` 并在报告头部展示 |
| N8-31 | P2 | 产品 | `final-answer-evidence` 只看「有没有调过工具」，不看「有没有**成功验过**」——读一个文件后说「测试全部通过」不会被标 | `final-answer-evidence.ts:21` `executedCalls > 0` 即放行 | 按断言类型匹配证据：出现「测试/验证通过」需本轮存在成功的 `test.run|agent.verify|type.check` 调用；否则降级提示 |
| N8-32 | P3 | 测试 | 收敛判据可被「重复同一失败调用」满足（digest 相同），但与 `circuit-breaker` 的 3 次阈值不同源，两套计数 | `convergence-detector.ts:5-6` 阈值 2；`circuit-breaker.ts:9` 阈值 3 | 文档化两套判据的关系，或统一由 RunState 计数派生 |

## 阶段 6 — 前端运行态（client stores）

读取：`stores/runStore.ts`、`stores/toolCallStore.ts`（2 份）。

| ID | 级别 | 职位 | 断言 | 证据 | 建议 |
|---|---|---|---|---|---|
| N8-33 | P2 | 产品 | 孤儿 `tool_result` 被静默丢弃：store 里没有该 callId 时直接 `return state`，工具实际执行了、界面却停在 running | `toolCallStore.ts:174-177` `if (!prev) return state` | 用 payload 里的 `name/summary/durationMs` 建占位 VM 并挂到当前消息；或缓存 orphan 队列，hydrate 后回填 |
| N8-34 | P3 | 产品 | `hydrate` 整体替换 `byId`，进行中的流式调用被抹掉（刷新后正在跑的工具卡消失） | `toolCallStore.ts:35-40` 注释「整体替换（不是合并）」+ 实现 | 合并策略：以服务端为基线，保留本地 `status==='running'` 且 `startedAt` 更新的条目 |
| N8-35 | P3 | 产品 | `applyMeta` 整体覆盖 meta：后续 meta 事件若缺 `channel/degraded`（类型是可选的），降级标记会消失，违背「降级透明度」 | `runStore.ts:94-109` 直接 `set({meta:{...}})` | 合并 `prev.meta`，只在字段存在时覆盖；缺字段保留旧值 |## 阶段 7 — 精炼重构（只动 D1：`src/tools/` + `src/utils/`）

契约边界：D2（`services/`、`controllers/`、前端 stores）与 D4（`tests/`）需人批，本轮**只给方案不落盘**；
其余（`package.json`、`scripts/`）不动。所有改动逐文件 `code.check` + 全量 `tsc --noEmit` + 相关用例实跑。

### 7.1 已落盘改动

| # | 文件 | 改动 | 修的问题 |
|---|---|---|---|
| 1 | `tools/builtin/test-run.tool.ts` | 证据门：`total===0` 或 `passed===0` → `NO_TESTS_COLLECTED`；退出码与报告冲突 → `TEST_EXIT_NONZERO`；`skipped` 单独计数；头备注升级（目的/命令/预期） | N8-20 / N8-22 |
| 2 | `tools/builtin/fs-read.tool.ts` | 目录 glob 接 F-10 闸；UTF-8 截断回退字符边界；前缀读用流式计数给出真实 `lines.total` | N8-11 / N8-18 / 既有红线（见 7.2） |
| 3 | `tools/builtin/fs-line-count.ts`（新） | 64KB 窗口流式数换行（不在工具内撑行数） | 同上 |
| 4 | `tools/builtin/code-search.tool.ts` | glob 接 F-10 闸（三条入口同一判据） | N8-11 |
| 5 | `tools/builtin/fs-write.tool.ts` | replace 目标不存在 → `TOOL_NOT_FOUND` + `NEXT_ACTION.replaceMissing`（净增 0 行） | N8-13 |
| 6 | `tools/builtin/fs-replace-scan.ts` | 命中位置只留前 5 个（count 仍全量），防百万级对象与超长回执 | N8-14 |
| 7 | `tools/builtin/http-request.tool.ts` | 响应掩码正则改为「敏感词 + 分隔符前后缀」，`x-api-key`/`x-goog-api-key`/`set-cookie` 一律 `***` | N8-01 |
| 8 | `utils/redirect-headers.ts` | 出站剥离加同族模式匹配（`x-goog-api-key`、`x-amz-security-token` 等），`x-tokenizer` 不误伤 | N8-09 |
| 9 | `tools/builtin/http-request.transport.ts` | 增加墙钟上限定时器，`detachAbort` 统一清理（空闲超时之外的第二道） | N8-03 |
| 10 | `utils/ssrf-guard.ts` | 白名单两侧去 FQDN 尾点；补 `192.0.0.0/24`、`192.0.2.0/24`、`198.51.100.0/24`、`203.0.113.0/24`（净增 0 行） | N8-02 / N8-08 |
| 11 | `utils/json-repair.ts` | 失败回执 `repaired: didRepair`（区分「没试」与「试了但失败」） | N8-07 |

### 7.2 关键证据：一条既有红线被修绿（不是新写用例）

`tests/self-upgrade/fs-read-line-window.test.ts` 断言「同一文件在不同 maxBytes 下 `lines.total` 必须一致（事实字段不随上限漂移）」，
但实现里前缀读 `realTotal = null` —— 与工具头的不变式 #2 矛盾。**修前实跑 1/21 失败**：

```
node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-read-line-window.test.ts
→ exit 1；失败用例：同一文件在不同 maxBytes 下 total 必须一致（expected 470, received null）
```

修后（流式计数，≤16MB 取真实值、更大明示 null）：

```
→ 21/21 通过
```

### 7.3 实跑读数（本轮，逐条命令可复跑）

| 用例 | 命令（cd server） | 读数 |
|---|---|---|
| fs-read 行窗口（含 7.2） | `node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-read-line-window.test.ts` | 21/21 |
| fs-read smoke | `test.run tests/tools/fs-read.smoke.test.ts` | 1/1 |
| code.search 回归 | `test.run tests/self-upgrade/code-search.test.ts` | 29/29 |
| fs.glob F-10 回归 | `test.run tests/self-upgrade/fs-glob.test.ts` | 28/28 |
| http 非法头归类 | `test.run tests/self-upgrade/http-invalid-header-kind.test.ts` | 6/6 |
| http 截断语义 | `test.run tests/http-request-truncate.test.ts` | 1/1 |
| http smoke | `test.run tests/tools/http-request.smoke.test.ts` | 1/1 |
| replace 命中计数 | `test.run tests/self-upgrade/fs-replace-match-count.test.ts` | 6/6 |
| replace 空 oldText | `test.run tests/self-upgrade/fs-replace-empty-oldtext.test.ts` | 3/3 |
| fs.write replace | `test.run tests/self-upgrade/fs-write-replace.test.ts` | 8/8 |
| fs.write next-action | `test.run tests/self-upgrade/fs-write-error-next-action.test.ts` | 7/7 |
| fs.write smoke | `test.run tests/tools/fs-write.smoke.test.ts` | 1/1 |
| json 修复（截断尾逗号） | `test.run tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts` | 4/4 |
| path jail | `test.run tests/path-jail.test.ts` | 12/12 |
| 类型面 | `tsc --noEmit`（type.check, root=server） | 0 error |
| 行数棘轮 | `node ../scripts/check-file-size.mjs` | 956/956，0 越线 |

行为探针（Node 直跑 TS，一次进程三项）：

```json
{"strip":{"X-Tokenizer":"keep","Accept":"text/plain"},
 "repairFail":{"ok":false,"repaired":true,"error":"Repair failed: ..."},
 "globGate":{"ok":false,"reason":"不支持字符类 [...]（第 1 个字符）…","hint":"…"}}
```

> 说明：跨源剥离后 `Authorization` 与 `X-Goog-Api-Key` 均已消失，`X-Tokenizer` 保留（模式未误伤）。

### 7.4 未落盘（需人批，按 AGENTS §2）

| 提案 | 落点 | 依赖 |
|---|---|---|
| verify 面扩到 acceptance 全集（或回执带 `gatesNotRun`） | `server/package.json`（D3）| 人批 |
| 人所有目录的运行时写闸 + `check-self-upgrade` 进 acceptance | `services/agent/write-guard.ts`（D2）| 人批 + 重锚 baseline |
| 对抗模式以确定性 checker 为 seed，解析失败/超时改 fail-closed | `services/code-review/adversary.service.ts`（D2） | 人批 |
| 0/0 地板下沉到 `test.run` 的用例外层（suite-floor 已有同族判据） | `tests/`（D4） | 人工 promote |
| `create` 用 `flag:'wx'`、`rename` 目标存在保护 | `fs-write.tool.ts`（D1，但需 +行数预算） | 下一轮 |
| `sandbox-walk` 删模块级 `depthTruncated` | `tools/builtin/sandbox-walk.ts`（D1，API 面） | 需先改 D4 用例 |

### 7.5 交付给「测试运行备注」的最小集

- **test.run 自身**：头备注已写「目的 / 命令 / 预期 / 常见坑」，含新增两条证据门与 0/0 红线。
- **fs.read**：验证命令 `node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-read-line-window.test.ts`，预期 21/21；重点断言 `lines.total` 与 maxBytes 无关。
- **code.search / fs.glob**：`tests/self-upgrade/code-search.test.ts`（29/29）与 `fs-glob.test.ts`（28/28）；两条入口对 `[d-l]*` 必须给 `ok:false + invalid_args`，不得 0 命中。
- **http.request**：`http-request-truncate.test.ts`(1/1) + `http-invalid-header-kind.test.ts`(6/6) + smoke(1/1)；掩码断言可用上述 Node 探针复跑。
- **fs.write replace**：`fs-write-replace.test.ts`(8/8) + `fs-replace-match-count.test.ts`(6/6)；新增「目标不存在 → TOOL_NOT_FOUND + replaceMissing」尚无 D4 用例（UNEXEC 到用例层）。