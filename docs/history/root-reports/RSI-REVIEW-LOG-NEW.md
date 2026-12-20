## 阶段 1：工具观察链路与执行器（接地 / 压缩失真）

> 读面：`services/tools/observation-render.ts`(全量 217 行)、`services/tools/executor.service.ts`(460-753)、`agent/sse-writer.ts`(全量 122 行)、`agent.controller.ts` 溢出钩子、`fs-read.tool.ts` 空间（schema 节选）。

### 1.1 发现

| 级别 | 位置 | 问题 | 证据（实测） |
|---|---|---|---|
| **P1** | `observation-render.ts:121-139` | **首个超长行被裁断时静默丢数据**：`body.length===0` 分支把首行 clip 到残片后 push，`consumed=1`。若该 payload 只有一行（压缩 JSON、minified bundle），`moreInPayload = 1 < 1 = false`，`moreInFile` 依赖 `file.truncated` 也为 false ⇒ **连「结果已截断」提示都不输出**，模型看到的是半截内容且自以为完整。若有多行，提示的续读行号是 `startLine+1`，**直接跳过该行剩余部分**，且 `fs.read` 无字符偏移参数可补救（schema 只有 lineStart/lineEnd/maxBytes/keyword） | 121-127 push 残片；129 `consumed = body.length`；130 `moreInPayload = consumed < rawLines.length`；137-139 无提示分支；`fs-read.tool.ts:63-65` 参数表 |
| **P1** | `executor.service.ts:637-646`（`recordSuccess`）/ `:707-723`（`recordFailure`） + `sse-writer.ts:76-103` + `agent.controller.ts:73` | **合法的大文件读取会中止整个 run**：SSE `tool_result` 帧携带**完整 `outcome.data`**（未按 `INLINE_PREVIEW_CHARS` 裁），`res.write` 返回 false 时 `pendingBytes += byteLength(frame)`，超过 8 MiB 即 `onOverflow → requestController.abort()`。而 `fs.read` 的 `maxBytes` schema 上限正是 **10485760（10 MiB）**：模型按手册读一个大文件 ⇒ 单帧 ~10 MiB > 8 MiB ⇒ 本次 run 被自己的背压闸门杀掉，表现为「读大文件就把任务打死」 | `executor:642 data: outcome.data ?? null`；`sse:78-89`；`agent.controller.ts:73 onOverflow: () => requestController.abort()`；`fs-read.tool.ts:63 maximum: 10485760` |
| **P2** | `observation-render.ts:211` vs `:101` | **同一系统对「能否读归档」给出相反指令**（上一轮 P2，本轮复核**仍未修复**）：文件类观察写「不要重跑原工具，也不要读 .artifacts 归档」，通用截断提示写「完整内容已存 .artifacts/…json，需要后续部分请用 fs.read 分段读该文件（配 lineStart/lineEnd）」。归档是 `serializeToolData(data)` 的**单行 JSON**，`\n` 被转义为字面两字符，**行号与原始文件完全不对齐**，按 lineStart 续读只会取到 JSON 片段——提示把模型引向一个必然失败的动作。本轮 `fs.read` 与 `code.search` 的截断提示**已在真实会话里原样输出**（实测两条 observation 都带「需要后续部分请用 fs.read 分段读该文件」） | `:101` 与 `:211` 原文；`:47 serializeToolData = JSON.stringify(data)`；本轮 observation 实况 |
| P3 | `observation-render.ts:109-119` | 逐行累积时每行都 `body.join('\n')` 重新拼整段再 `estimateTextTokens`，是 **O(n²) 字符搬运**。上界被 token 预算（1000）兜住故不致命，但每次 fs.read 都在做无谓重算；改为增量累加即可线性 | `:114-116` |
| P3 | `services/agent/channel-router.service.ts:40-41` | `// TODO: 实现 getProbeStatus 方法` + 恒 `return null`：能力探测状态**永远拿不到**，下游据此降级到提示词解析模式（:247），属「协议已声明、实现缺位」的死分支 | `:40-41`、`:247` |

### 1.2 闸门视角

- 上述 P1 两条都是「**闸门打在了错的地方**」：渲染层为模型做了裁剪（1000 token / maxResultChars），**却漏掉了另一条出站通道（SSE）**；两条通道各有各的预算，没有共享一个「出站体积闸」。
- P1-1（静默截断）没有任何断言把它钉住：`observation-render` 的现有用例只覆盖多行常规场景，**没有「单行超长 / 首行超长」用例**（见阶段 8 补测）。## 阶段 2：安全面（路径监狱 / 单一策略决策点 / SSRF）

> 读面：`tools/builtin/path-jail.ts`(全量 354 行)、`services/tools/security-gateway.ts`(全量 290 行)、`utils/ssrf-guard.ts`(1-103、140-200)、`runtime.ts.rej`。

### 2.1 结论先行（这一面是全仓做得最好的部分）

路径层与网络层的**判定都是「数值/结构级」而不是「字符串级」**，这是能挡住绕过的关键：

- 路径：`..` 段词法拒 → `realpath`（含悬空软链专门分支 `path-jail.ts:120-127`）→ `path.relative(root, real)` 结构性判定（:72-85，且注释明确禁止用 `startsWith('..')` 误杀 `..notes.md`）→ 硬链接拒绝（`hardlink-guard`）。
- 网络：协议白名单 → 凭据拒绝 → DNS 解析后**逐 A/AAAA 记录**判定 → 连接已校验 IP（防重绑定 TOCTOU）→ 每跳重校验；IPv6 走 `ipv6ToBytes` 数值判定（`ssrf-guard.ts:93-184`），含 `::ffff:` 映射、6to4、NAT64、ULA、link-local。
- `sys.exec` 风险分级是**常量基线**（`security-gateway.ts:120-137`），注释明确写「参数驱动的升级表极易被反过来读成降级入口」——这是把「不可降级」做进架构的正确写法。

### 2.2 发现

| 级别 | 位置 | 问题 | 证据 |
|---|---|---|---|
| P2 | `server/src/runtime.ts.orig` / `runtime.ts.rej` | `.rej` 内是被拒的补丁片段：`+  console.log("DEBUG: config.trialModeEnabled =", config.trialModeEnabled)`。该 hunk **未被应用**（全仓 `console.log(` 扫描 7 处，均为启动/调度日志，无 DEBUG 残留 —— 已核实），但两份文件留在 `src/` 里：审查者（尤其 Agent）按路径读实现时可能读到**没有该 hunk 的旧版**，从而得出与现状相反的结论 | `runtime.ts.rej:1-11`；`code_search console.log\(` 命中 7 处，无 DEBUG |
| P3 | `security-gateway.ts:152-155` | `outsideSandbox()` 用 `rel.startsWith('..')` 判越界——正是 `path-jail.ts:71` 注释里点名要避免的写法。沙箱内**字面名为** `..notes.md` 的文件会被判成「沙箱外」，进而触发 `isSensitivePath` 兜底：方向是 fail-closed（误拒而非误放），故仅记 P3，但两处判定口径不一致本身是隐患 | `:154 return rel.startsWith('..')`；`path-jail.ts:71` 注释 |
| P3 | `security-gateway.ts:140-146` + `ssrf-guard.ts:264,281` | MCP 的 `baseline` 直接作为裁决（不做再升级），以及 `allowPrivate` 可整段关掉私网判定。两者都有充分理由（审批疲劳 / 局域网模型源），但**没有任何运行时可观测点记录「本次放行是因为 MCP 注解还是因为 allowPrivate 配置」**，事后审计无法区分「策略允许」与「策略被关掉」 | `:145 return baseline`；`config/env.ts:417 modelSourceAllowPrivate` |
| P3 | `security-gateway.ts:182` | 敏感路径只对「沙箱外」生效，沙箱内 `.env`/密钥可读写。当前实例 `SANDBOX_ROOT=仓库根`，`.env.example` 与 `server/.env` 同处其下——**默认实现即「Agent 可读本机密钥」**。手册与代码都把它当设计，但没有一条用例/闸门把「沙箱根是否被配置成仓库根」这一前提钉住，换一个部署形态（沙箱根=仓库根）就静默继承该权限 | `:181-184`；手册 §5「当前实例：SANDBOX_ROOT = 仓库根」 |

### 2.3 闸门视角

安全面**不缺点位，缺的是「口径一致性」**：同一个「是否越界」概念在 `path-jail` 用结构判定、在 `security-gateway` 用字符串前缀判定。这类不一致不会立刻出事，但会让后续维护者在错误的那份上继续加规则。## 阶段 3：数据面鉴权与判据闸

> 读面：`services/memory/session-access.ts`(全量 55 行)、`services/judge/tool-discipline.ts`(1-110)、`services/governance/`、`services/judge/` 目录清单。

### 3.1 发现

| 级别 | 位置 | 问题/结论 | 证据 |
|---|---|---|---|
| ✅ 正面 | `memory/session-access.ts` | 鉴权口径收敛成**纯函数**并显式 fail-closed：会话缺失 403、空哈希 403（D22 起不再匿名放行）、令牌不匹配 403；`ownedSessionIds` 无令牌返回**空集**而非「全部」。注释还写明了「防的是六处复制导致漏改」——这是把「同一策略只有一份实现」做进架构的正面样本 | `:30-45`、`:51-54` |
| ✅ 正面 | `judge/tool-discipline.ts:66-77` | 闸自身被**排除在扫描之外**（`DISCIPLINE_SELF`），注释点明否则「闸的注释里提到工具名就把自己喂饱 → 永真闸」。这是对「判据塔自我满足」的自觉防御 | `:67-71` |
| P2 | `server/package.json:4-7` vs `:27` | **自动化验证面窄于人工验收面**：`verify=["typecheck","test"]`，而 `test:acceptance` = typecheck + test:ci + `check:suite-floor` + `check:task-metadata` + `check:tool-contract` + `check:file-size` + `check:runtime-view`。任何按 `verify` 声明跑的自动化（含本 Agent 的 `agent.verify`）**拿不到 5 道机检的结论**，会给出「绿」的假象；人工 `npm run test:acceptance` 才拦得住行数棘轮/工具契约/套件地板 | 两处 script 原文对照 |
| P2 | 根 `package.json:18` | `check:arch-drift` 有脚本、有 npm 入口，但**根 `verify` 只声明 `check:config`**，server 验收链也没带它 ⇒ 该闸事实上**没有接线**（只能人工记得敲）。仓内同类「存在但未接线」的还有 `check:coverage-floor`、`check:mutation`、`check:rsi-tick`、`check:self-upgrade`、`check:manual-drift`、`assert-env-docs` | 根 `verify:["check:config"]`；`scripts/` 37 项清单 |
| P3 | `memory/retention-policy.ts`、`memory/session-access.ts` | 行尾混用：部分文件为 **CRLF**（搜索命中行尾带 `\r`），其余为 LF。`.gitattributes`(98B) 存在但显然未覆盖全部；`check-file-size` 之类按字节数的闸会对同一份代码给出漂移读数 | `code_search` 命中 `retention-policy.ts:56/116`、`session-access.ts` 行尾 `\r` |
| P4 | `judge/judge.service.ts`(45KB)、`agent/agent-loop.service.ts`(75KB)、`tools/builtin/sys-exec.policy.ts`(26KB) | 单文件体量与圈复杂度是**已知**问题（上一轮静态报告：`executeToolRound` 35、`fs.read` 58、`http.request` 44）。`check-file-size` 用 baseline ceiling 棘轮管住增量，属「不抬尺子」的正确策略，但**存量本身没被治理** | 静态报告（上一轮）+ 文件字节数实测 |

### 3.2 闸门视角（本轮最重要的一条）

把三道机检（`check:tool-contract`、`check:file-size`、`check:suite-floor`）从「验收链」搬到「verify 链」是**零成本的架构升级**：验收链的语义是「人发布前跑」，verify 链的语义是「任何自动化都会跑」。放在后者，闸门才真正「做进架构」而不是「做进流程记忆」。## 阶段 4：前端事件面与「闸门接线」核查

> 读面：`client/src/services/stream.ts`(150-236)、`client/src/stores/toolCallStore.ts`(150-199)、根/服务端 `package.json`、`scripts/check-arch-drift.mjs`、`scripts/check-file-size.mjs` 实跑。

| 级别 | 位置 | 问题/结论 | 证据 |
|---|---|---|---|
| ✅ 正面 | `client/src/services/stream.ts:150-234` | SSE 手读解析把该踩的坑都踩平了：跨 chunk 的 `\r\n` 先在**拼接后**规范化（注释写明理由）、`\n\n` 未到不动 buffer、流尾残帧 `tail` 也派发 | `:153`、`:229-234` |
| P2 | `client/src/services/stream.ts:150` | **buffer 无上限**：服务端一旦发出超大单帧（阶段 1 的 P1-2 正是这条路径），客户端会在 `indexOf('\n\n')` 前把整帧攒进内存，超长帧同时放大解析与 IPC 成本。（配合本轮 SSE 侧裁剪后风险已消解，但客户端自身仍无防御） | `:150`、`:229-232` |
| P2 | `server/vitest.config.ts:36-52` | **配置意图被运行时静默丢弃**：文件里以 `poolOptions.forks.singleFork` 串行化并写了长篇理由，但 Vitest 5 已移除 `poolOptions` —— 实跑告警原文「`test.poolOptions` was removed in Vitest 4. All previous `poolOptions` are now top-level options」，并显示 `Isolate 3 workers spawned`。也就是说**注释承诺的串行化没有生效**，那些「spawn 用例互相抢 CPU 导致超时」的防护实际不在了，只是眼下没红 | 实跑 stderr（本轮 2 次调用均出现）；`vitest.config.ts:47` |
| P2 | 根 `package.json:10` + `scripts/assert-tool-registry-contract.mjs` | **验收链里有一道闸在本机根本跑不起来**：`check:toolContract` 由 `server` 的 npm 脚本调 `tsx ../scripts/assert-tool-registry-contract.mjs`，该文件 `import 'p-limit'`；`p-limit` 只声明在**根** devDependencies，而 `install:all` 只装 `server` 与 `client` ⇒ 本机无 `node_modules`，ESM 从脚本所在目录向上解析失败：`ERR_MODULE_NOT_FOUND: Cannot find package 'p-limit'`（实跑 exit 1） | 实跑输出；根 `install:all` 原文 |
| P3 | `scripts/check-file-size.mjs`（实跑） | 闸本身工作正常（948 文件 / 0 越线），但输出提示 `server/src/utils/ssrf-guard.ts` 已缩到 300 行、可从豁免清单移除 —— **豁免清单没有随之收紧**，棘轮的「只许缩」少执行了一次 | 实跑 stdout 原文 |
| P3 | `server/src/services/agent/agent-loop.service.ts`(1539 行上限) 等 | 存量巨型文件靠 ceiling 冻结，属正确策略；但 `check:file-size` 只度量「行数」，**不度量圈复杂度**，把 35 分支的函数摊平成 3 个 300 行文件即可满分通过 —— 度量缺口 | baseline 条目 + 静态报告 |

## 阶段 5：精炼与重构（逐文件落盘）

原则：只动**能证明缺陷**的点；净增行数受 `check:file-size` 约束（`sys-exec.policy.ts` ceiling=620=当前值，故必须净减）。

| # | 文件 | 改动 | 动机（对应阶段） | 行数变化 |
|---|---|---|---|---|
| R1 | `server/src/services/tools/observation-render.ts` | ①`headClipped` 显式记账并进入「要不要给提示」的判定；②提示分两种：首行被裁时明说「该行未读完 + fs.read 无字符偏移 + 用 code.search 定位」，否则给行号续读；③累积 `bodyText` 替代每行 `join` 重拼；④归档提示改为「JSON 快照，按 keyword 检索，不按行号当原文读」 | 阶段 1 的 P1、P2、P3 | 217 → 258（≤300 ✅） |
| R2 | `server/src/services/agent/sse-writer.ts` | 新增 `fitWirePayload()` + `maxFrameBytes`（默认 1 MiB）：`tool_result` 超帧先递归裁长字符串（保留 payload 形状与 `resultId`/`artifactPath`），仍超则 `data=null` + `dataOmitted`；`emit()` 统一走这道闸 | 阶段 1 的 P1（合法大 payload 顶爆背压闸门 → abort run） | 122 → 188（≤300 ✅） |
| R3 | `server/src/tools/builtin/exec-path.ts`（新增） | `absolutePathSegments()`：PATH 只保留绝对段；`resolveExecutable` 改为基于它解析 | 阶段 2 的白名单形同虚设（cwd 内同名文件可被冒名执行） | 新增 21 |
| R4 | `server/src/tools/builtin/sys-exec.policy.ts` | 接入 R3，删除重复的 `pathValue` 判空与就地 `split` | 同上 | 620 → 619（ceiling 620 ✅，净减） |
| R5 | 三个新用例文件 | `observation-render.test.ts`(5)、`sse-writer-wire.test.ts`(4)、`exec-path.test.ts`(5) | 把阶段 1/2 的 P1 缺陷钉成**回归**（这批缺陷当前**一条用例都没有**） | 新增 |
| — | `runtime.ts.orig`/`.rej`/`model-detector.service.ts.bak`/`.bak2` | **未删除**，只登记。理由：删除不可逆，且无法在本沙箱内确认它们是否已被 git 跟踪（`git` 不在本机白名单，`rsi.exec` 仅 node/git 但 git 二进制不可解析）。建议人工执行 `git rm --cached` 后删除 | 阶段 0 | 0 |

## 阶段 6：验证读数（本轮实跑，非引用）

| 验证 | 命令 | 结果 |
|---|---|---|
| 类型 | `tsc --noEmit`（root=server） | **0 错误** |
| 新增用例 | `vitest run src/services/tools/observation-render.test.ts src/services/agent/sse-writer-wire.test.ts src/tools/builtin/exec-path.test.ts` | **3 文件 / 14 用例全绿**（改前同类断言 1 红：`第 1 行未读完` 措辞不匹配，已修） |
| 相邻回归 | `vitest run tests/observation-untrusted tests/sse-backpressure tests/executor.service tests/cancel-signal` | **4 文件 / 29 用例全绿**（含 e2e 中止链路） |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **948 文件 / 0 越线 PASS** |
| 工具契约闸 | `node scripts/assert-tool-registry-contract.mjs` | **FAIL（环境性）**：`ERR_MODULE_NOT_FOUND p-limit`，见阶段 4 P2 —— 与本次改动无关，属既有接线缺陷 |
| 全量套件 | `agent.verify` (typecheck + test) | 见下节续记 |### 6.1 全量套件的证据边界（不粉饰）

- `agent.verify(package="server")` 在本实例上**不可用**：返回「可用：check:config」——它读到的是**根** `verify` 声明，没有映射到 `server/package.json` 的 `["typecheck","test"]`。这本身是阶段 3 P2 的延伸证据：verify 声明与包不对齐。
- `sys.exec` 侧被策略拒绝：「不允许运行全量 vitest（会撞工具超时）」，与手册 `full-test-policy` 的设计一致。
- `rsi.exec` 硬上限 60 s，跑不完 185 个测试文件。
- ⇒ **全量套件标记 UNEXEC**（本机无法在工具时限内完成），改用「受影响面定向回归」取证：14 新 + 51 既有 = **65 用例全绿**，覆盖 observation 渲染、SSE 帧、执行器、取消链路、阶段事件、输出治理。

## 阶段 7：测试运行备注说明（本次涉及测试运行的代码）

> 这一节是「以后谁来跑、怎么跑、跑绿长什么样」的唯一入口；不写「已通过」这种无锚点结论。

### 7.1 新增的三组用例：目的 / 运行方式 / 预期结果

| 用例文件 | 钉住的不变式（目的） | 运行方式 | 预期结果 |
|---|---|---|---|
| `server/src/services/tools/observation-render.test.ts` | ①单行超大 payload 被裁断**必须**给提示（旧实现静默丢数据）；②首行被裁时提示必须含「该行未读完」且不误导到 `lineStart=2`；③内容放得下时不得凭空加提示；④归档提示只允许 keyword 检索，不许「按行号当原文读」 | `cd server && node node_modules/vitest/vitest.mjs run src/services/tools/observation-render.test.ts` | 5 passed。**红的样子**：断言 `结果已截断`/`该行未读完` 失败 = 有人把提示又删了；断言 `JSON 快照` 失败 = 归档口径被改回误导文案 |
| `server/src/services/agent/sse-writer-wire.test.ts` | ①小载荷原样返回（引用不变，避免给所有事件加语义）；②超大字符串裁到 ≤1 MiB 且 `resultId`/`artifactPath` 保留；③裁完仍超限则 `data=null`+`dataOmitted`；④非 `tool_result` 事件不动 | 同上，`... run src/services/agent/sse-writer-wire.test.ts` | 4 passed。**红的样子**：`Buffer.byteLength(...) <= MAX` 失败 = 帧又可能顶爆 8 MiB 背压阈，run 会被自己 abort |
| `server/src/tools/builtin/exec-path.test.ts` | PATH 只保留绝对段：`.`/空段/相对段/`C:bin` 全部丢弃 | 同上，`... run src/tools/builtin/exec-path.test.ts` | 5 passed。**红的样子**：`expect(...).toEqual([ABS_A, ABS_B])` 失败 = 相对段回流，白名单可被 cwd 内同名文件冒名 |

### 7.2 必须同跑的既有用例（改到这些模块就要跑）

| 命令 | 覆盖 | 预期 |
|---|---|---|
| `node node_modules/vitest/vitest.mjs run tests/observation-untrusted.test.ts tests/sse-backpressure.test.ts tests/executor.service.test.ts tests/cancel-signal.test.ts` | 不可信边界渲染、SSE 背压、执行器、中止链路 | 29 passed（本轮实测，耗时约 30 s，含 spawn） |
| `node node_modules/vitest/vitest.mjs run tests/output-governance.test.ts tests/agent-stage-events.test.ts tests/agent-stream-ownership.test.ts tests/approval-dedup.test.ts` | 输出治理、阶段事件、流归属、审批去重 | 22 passed（本轮实测，约 7 s） |

### 7.3 仓库级验证（人工/CI 口径）

| 命令 | 作用 | 预期 | 本轮实测 |
|---|---|---|---|
| `cd server && npx tsc --noEmit` | 类型闸 | 0 错误 | ✅ 0 错误 |
| `node scripts/check-file-size.mjs` | 行数棘轮（只许缩） | 0 越线 | ✅ 948 文件 0 越线 |
| `node scripts/assert-tool-registry-contract.mjs` | 工具契约闸 | exit 0 | ❌ `ERR_MODULE_NOT_FOUND p-limit`（环境性，见阶段 4 P2；非本次改动引入） |
| `cd server && npm run test:acceptance` | 完整验收链 | 全绿 | **UNEXEC**：本机工具时限（rsi 60 s / sys.exec 拒绝全量）跑不完 185 文件；历史锚点见手册 run #5 |
| `cd client && npm test` | 前端套件 | 全绿 | **UNEXEC**（本轮未触及 client 代码） |

### 7.4 读数的正确解读方式（防「假绿」）

- 本轮绿的是 **65 条受影响用例 + 类型 + 行数棘轮**，**不等于**全量 1500+ 用例绿；
- `check:tool-contract` 的红是**依赖未装**，不是契约破裂——别把它当成本次重构的失败，也别把它当「反正红了不管」；
- 若后续有人把 `vitest.config.ts` 的 `poolOptions` 迁到 top-level，请**重跑 §7.2 两组**再判断：并发设置一变，spawn 类用例的超时行为就会变（本轮已实测到配置意图未生效，只是眼下没红）。