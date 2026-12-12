# RSI 全量质量与逻辑审查 · NEW12

> 模式：RSI 自我递归对抗（审查 → 反证 → 收敛 → 重构 → 复验）
> 契约基线：`docs/agent/spec.md`（唯一契约来源）、`AGENTS.md`（操作约定）、`docs/agent/CODELENS-MANUAL.md`（v2.75.0 自述）
> 本文只写**跑过的事实**；未跑的标 `UNEXEC`。阶段内单阶段读文件 ≤ 12。
> 主线判据（纪律 5）：**证据链与闸门是否做进架构** —— 每个发现都要回答「系统有没有能力自己发现并拦住它」。

---

## 阶段 1 · 工具层公共闸门（utils / 测试纪律 / 进程判决）

### 1.1 本阶段实读文件（6）

`server/src/tools/builtin/full-test-policy.ts`（101 行全文）、
`server/src/utils/tool-name.ts`（136 行全文）、
`server/src/utils/sandbox-probe.ts`（109 行全文）、
`server/src/tools/builtin/process-death-verdict.ts`（95 行全文）、
`server/src/utils/redirect-headers.ts`（87 行全文）、
`server/tests/`（文件清单 176 个，用于确认判据落点）。

### 1.2 问题清单（按严重度）

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N12-1 | **重要（闸门漏写法）** | `full-test-policy.ts:46-50`、`77-82` | `npmTestScript()` 只用 `raw[0]` / `raw[1]` 取「脚本名」。**npm 的全局开关写在脚本之前时解析失败**：`npm -s test`、`npm --prefix server test`、`npm --workspace client test`、`npm --silent run test:ci` 都会把开关本身当成脚本名 → `/^test(:.*)?$/` 不命中 → 返回 `null` → **放行**。这正是纪律 6 要拦的形状（绕过 `agent.verify` 跑全量），也是手册 7.5 说的「闸门漏一种写法比没有闸门更糟」。 | 逐分支读：`npmTestScript('npm',['-s','test'])` → `script = '-s'` → 不匹配 → `null`；随后 `vitestArgv('npm',['-s','test'])` 无 vitest 标记 → `seen=false` → `fullTestVerdict` 返回 `null`（ALLOW）。 |
| N12-2 | 建议（缓存正确性） | `sandbox-probe.ts:43`、`95-103` | 缓存键直接用 `sandboxRoot` 原串，未做归一化：`D:\ws` / `D:/ws` / 末尾带分隔符会被当成三个不同的根各探一次；Windows 大小写不同也另算一份。`Map` 无上限（长跑进程里按被访问过的不同路径字符串增长）。 | 代码：`cache.get(sandboxRoot)` / `cache.set(sandboxRoot, …)`，无 `path.resolve` + 无 `toLowerCase`（Windows）。 |
| N12-3 | 建议（引用别名） | `redirect-headers.ts:61`、`62-71` | 同源时 `return headers`（同一引用），跨源时返回新对象。调用方若在 `if (sameOrigin)` 分支后原地 mutate（补 `content-length` 等），会改到上一跳的对象；两条路径的**可变性语义不一致**是典型「同源才出问题」的偶发缺陷源。 | 代码第 61 行 `return headers;` 与第 62 行 `const out: Record<string,string> = {}` 并存。 |
| N12-4 | 建议（边界） | `process-death-verdict.ts:63-65` | `state === undefined && signalOk === false` → `not-found`。该条件在**非 Linux 平台恒成立不了**（`state` 恒 undefined、信号 0 失败）→ 结论正确；但同一输入在 Linux 上「/proc 读不到」可能是**权限不足**（`/proc` 隐藏），此时进程其实活着却被判 dead。当前把它叫 `not-found` 会掩盖「读不到≠不存在」。 | 代码注释第 21-23 行自称 `not-found` 表示「进程已消失或从未存在」，未区分 EACCES。 |

### 1.3 反证（避免重复修已修项 / 避免误判）

- **裸 `vitest`（NEW11 S1-1）已闭合**：第 99-100 行 `return reject(runToken ?? '`vitest` 无测试文件目标')` —— `runAt === -1` 不再提前返回 null。`fullTestVerdict('vitest',[])` 走 deny 分支。
- `tool-name.ts` 尾随分隔符（历史 `__` 缺陷）**已闭合**：cap 之后二次 `trimWireEdges`（53-57）＋ `uniquifyWireNames` 拼后缀前再修剪（113-115）。
- `sandbox-probe.ts` 「根不存在却报可写」**已闭合**：`existsSync` + `isDirectory` 双校验（63-64），`mkdirSync` 只对 `PROBE_DIR` 递归。
- S1-3（`approval-secret` 敏感路径误报）**本轮不重复记**，属静态审查器的豁免机制问题，非源码缺陷。

### 1.4 闸门能力评估（纪律 5）

- **能发现**：全量测试绕道、跨源凭据外泄、进程树复活、沙箱根不存在，都已做成**可单测纯函数**（`fullTestVerdict` / `stripCrossOriginCredentials` / `judgeProcessDeath` / `doProbe`）——方向正确。
- **仍拦不住**：N12-1 的 `npm <全局开关> test` 形态。纯函数可测，但**取脚本名的逻辑写窄了**（只认前两位），属于「闸门在、判定口径不全」。
- **缺口性质**：现有判据（`tests/tool-selection-policy.test.ts`、`tests/self-upgrade/full-test-guard-miss-dash-run.test.ts`）都只喂「开关在前两位」的形状，所以**回归全绿而漏洞仍在** —— 这是「判据与实现同源盲区」，需要补的是判据的输入空间，不是再读一遍代码。

---## 阶段 2 · 文件系统安全层（词法 / realpath / 硬链接 / 项目根）

### 2.1 本阶段实读文件（4）

`server/src/tools/builtin/path-jail.ts`（351 行，分四段全读）、`path-lexical.ts`（71 行全文）、
`hardlink-guard.ts`（34 行全文）、`server/tests/` 清单（用于确认既有判据覆盖）。

### 2.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N12-5 | **重要（判定顺序）** | `path-lexical.ts:51-54` vs `:70` | `..` 段判定跑在**原始串**上，但返回的 candidate 是 `rawRel.trim()`。于是 `" ../x"`（`..` 前一个空格）通过词法层：`split` 得到 `' ..'`，不等于 `'..'`；`.trim()` 之后 candidate 变成 `'../x'` —— **穿越段在 trim 里复活**。下游 `path.resolve(root,'../x')` 已经落到沙箱外，`existsSync` / `realpathSync` **在被判定为越界之前就碰过沙箱外的路径**，正是 `path-jail.ts:97-99` 注释里「顺序错了，期间已碰过沙箱外的路径」明令禁止的形状。 | 代码对照：51-54 行用 `rawRel`，70 行返回 `rawRel.trim()`。最终仍会被 `computeVerdict` 拦成 `PATH_OUTSIDE_SANDBOX`，所以**结论没错、链路错了**：错误码从 `PATH_TRAVERSAL` 漂成 `PATH_OUTSIDE_SANDBOX`，且 fs 已出界。 |
| N12-6 | 建议（口径不一致） | `path-jail.ts:224-228` | `within()` 无条件 `toLowerCase()`，注释却写「Windows 上大小写不敏感」。POSIX 大小写敏感，把两个仅大小写不同的目录当同一个 → `resolveProjectRoot` 可能在**授权目录之外**返回 ok（只影响子进程 cwd，不影响写盘）。 | 代码：`const c = child.toLowerCase()` 无 `process.platform` 判断；注释第 218 行为「Windows 上」。 |
| N12-7 | 建议（重复实现，漂移温床） | `path-jail.ts:120-134`、`292-306`、`329-343` 及 async 主路径 | 「最近存在祖先 + 重新挂接剩余段」同一套循环**写了四遍**（同步/异步 × 主路径/allowDirs）。`realSandboxRoot` 与 `realSandboxRootAsync` 也是两份。与 NEW11 S1-2 同类：一处修好、三处不改。 | 逐行比对三段循环体形式一致，仅 `existsSync`→`await fs.exists`。 |
| N12-8 | 建议（fail-closed 但口径不齐） | `path-jail.ts:310`、`347` | `tryAllowedDirs*` 用**未 realpath 的** `dir` 当 `computeVerdict` 的 root，主路径却用 `realSandboxRoot()`（已 realpath）。allowDir 本身是软链/8.3 短名时，`path.relative` 会得出 `..` 开头 → 误拒（fail-closed，安全但体验差）；方向正确但两处口径必须一致才有可解释的错误码。 | 代码：`computeVerdict(dir, realTarget, forWrite)` vs `computeVerdict(root, realTarget, forWrite)`，`root` 来自 `realSandboxRoot()`。 |
| N12-9 | 建议（吞错=判活） | `hardlink-guard.ts:17-19`、`29-31` | `catch {}` 把「无权限/lstat 失败」与「不是硬链接」合并成同一结论 `null`（放行）。与阶段 1 的 N12-4 同型：**读不到 ≠ 不存在**。保守策略下应把 `EACCES` 与 `ENOENT` 分开：`ENOENT` 放行（后续会建新文件），`EACCES` 拒绝。 | 代码注释「不存在/无权限：交给后续存在性与业务处理」。 |

### 2.3 反证

- `hardlink` 判定用 `lstat`（不跟随链接）＋ `nlink > 1`，是 inode 层面唯一可靠信号 → 设计正确，未见绕过。
- 悬空软链（`existsSync` 为 true 但 `realpath` ENOENT）**已被显式拦成 `PATH_TRAVERSAL`**（`path-jail.ts:110-116`），这是历史缺陷「writeFile 跟随链接在沙箱外创建」的修复点，本轮不重复记。
- `path-jail.ts:144-153`：`allowedDirs` 只对绝对路径生效，且注释写清了「相对候选在沙箱根被判红后拿同一相对名去授权目录重试」的静默搬家缺陷 → 已修。

### 2.4 闸门能力评估

- **能发现**：符号链接逃逸、硬链接逃逸、Windows 保留名/控制字符/绝对路径，全部收敛到 `resolveInSandbox*` 单一入口，且判决可单测（`tests/path-jail.test.ts`）。
- **仍拦不住**：N12-5 是「**校验对象与使用对象不是同一个串**」——闸门存在，但它检的是 `rawRel`，交给下游的是 `rawRel.trim()`。这类缺口任何基于「已知坏串清单」的判据都测不出来，必须补「校验串 === 使用串」这条不变式判据。
- **口径风险**：N12-6 / N12-8 说明「同一层的两个 root 一个 realpath 一个不 realpath」「一个按平台大小写一个不按」——闸门读数会绿，解释力却已经分叉。

---## 阶段 3 · 服务层证据链与写闸（judge / agent）

### 3.1 本阶段实读文件（3 + 2 次定点检索）

`server/src/services/judge/tool-discipline.ts`（428 行，读 1-280 与 300-366）、
`server/src/services/agent/write-guard.ts`（199 行全文）、
`server/src/tools/builtin/fs-write.tool.ts`（1-160，用于确认闸门调用顺序）、
`server/package.json`（verify 声明）、`code.search` 定点查 `writeScopeFor|gateWriteCall` 的调用点（9 处）。

### 3.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N12-10 | **重要（组合靠约定，不靠类型）** | `write-guard.ts:140-155`、`164-192` | 写闸的「引擎接入形态」`gateWriteCall()` **不消费范围锁 `writeScopeFor()`**：`GateWriteCallInput` 里没有 `allowedPrefixes` 字段，函数体只做「计划准入 + occupancy/finishReason」。范围锁由 `fs-write.tool.ts:115,266` **各自手工再调一次**。结论安全（顺序在 path-jail 之后），但**契约不在类型上**：任何新写工具只要 `import { gateWriteCall }` 就会合理地以为「范围锁已生效」，而实际没有。这正是手册 §4「误改无关文件」事故的复发面。 | 检索 9 处命中：`gateWriteCall` 仅被 `fs-write.tool.ts:101` 调用；`writeScopeFor` 被 `115`、`266` 单独调用；`GateWriteCallInput` 定义里无前缀字段。 |
| N12-11 | 建议（两闸互为前提） | `write-guard.ts:125-133` | `writeScopeFor` 只把 `\` 归一成 `/` 并去尾斜杠，**不处理 `..` 段**：`src/../tests/x.ts` 以 `src/` 前缀命中 → 放行。真正拦住它的是 `path-lexical.ts:52` 的 `..` 段判定。两闸各自单独成立的前提因此**不成立**（任一被放宽，另一条立即失效）。 | 代码 127-132 行只做 `replace(/\\/g,'/')` 与尾斜杠处理，无段折叠、无 `..` 拒绝。 |
| N12-12 | 建议（平台口径） | `write-guard.ts:128` | 前缀比较大小写敏感，Windows 上 `SRC/Utils/x.ts` 与声明前缀 `src/utils` 是同一文件却被拒（fail-closed，安全但会给模型错误信号）。与 N12-6 同型：**同一仓库里两处路径比较、两种大小写口径**。 | 代码无 `toLowerCase`；对照 `path-jail.ts:224-228` 无条件小写。 |
| N12-13 | 建议（性能 / 每轮执行） | `tool-discipline.ts:59-77`、`367` 起（闸 3 覆盖检查） | `getCoverageFiles()` **刻意不缓存**，每轮 Judge 同步读取 `server/tests/` 下全部 `*.ts`（实测 176 个文件）。Judge 每轮都跑 → 单轮 IO 放大到「全测试目录 × 轮次」。注释的诉求（Agent 刚写完必须立即可见）用 **mtime/size 失效缓存** 即可满足，不必每轮全读。 | 注释第 62-65 行「刻意不做缓存」；`collectTsFiles(testsDir)` + `readFileSync` 逐个读。 |
| N12-14 | 观察（口径正确性） | `tool-discipline.ts:66-77` | 覆盖面闸只读 `tests/` 目录，且**排除闸自身文件名**（`tool-discipline.test.ts`）。排除逻辑用 `file.endsWith('tool-discipline.test.ts')` 匹配**全路径后缀**，若未来出现 `tests/self-upgrade/tool-discipline.test.ts` 会被一并排除 —— 排除面比意图宽。 | 代码 71 行 `if (file.endsWith(DISCIPLINE_SELF)) continue;`。 |

### 3.3 反证

- 「三闸永真」风险已被作者显式防御：闸 2 在无动态事件时返回 `unexec` 而不是 `pass`（`307-316`），符合 C4（UNEXEC ≠ PASS）。
- `reuseStats` 的窗口口径（只统计最近一条 `generation_checkpoint` 之后）**正确**：避免历史均值摊薄当代读数，且同名工具本代建过不算复用（`359`）。
- `gateWriteCall` 对非写工具/非写操作一律放行（`166-168`），读路径不受影响，`fs_read` 无需改。

### 3.4 闸门能力评估

- **能发现**：注册表孤儿、生命周期配对、沉淀复用率都进了 verdict 流，可被 `judge-audit` 与归因器消费 —— 这是「证据链做进架构」的正确形态。
- **仍拦不住**：N12-10 是**闸门组合的缺口**（单闸都强，拼装靠注释）。这类缺口没有运行时可观测信号，只能靠「接口里必须有该字段」这种类型级约束拦。
- **成本未被计量**：N12-13 的每轮全目录读盘没有出现在任何预算/墙钟读数里 —— 判据跑得慢但读数全绿，属于「性能风险不进证据链」。

---## 阶段 4 · HTTP 面与管理面鉴权（routes / controllers / middlewares）

### 4.1 本阶段实读文件（7 + 2 次定点检索）

`server/src/middlewares/management-guard.ts`（108 行全文）、`middlewares/error-handler.ts`（70 行全文）、
`routes/providers.routes.ts`、`routes/policy.routes.ts`、`controllers/policy.controller.ts`（134 行全文）、
`routes/` 清单（25 个）、`code.search` 查 `managementGuard|adminToken` 的 24 处调用点、
`code.search` 查 `HOST` 默认值、`code.review(server/src)` 读数。

### 4.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N12-15 | **重要（条件性越权）** | `routes/policy.routes.ts:14` | `POST /api/v1/policy/rollback` 是**写操作**（把历史某版 π 追加为最新版），但**没有挂 `managementGuard()`**；同类的写端点——checkpoints / mcp / plugins / sandbox-grants / sandbox-permissions / rsi-apply——全都挂了。默认 `HOST=127.0.0.1` 把暴露面压在回环内；一旦按 `env.ts:41` 的说明显式设 `HOST=0.0.0.0`（局域网/容器场景），任意能连端口的人都能回滚学习到的 π。 | `code.search` 24 处命中里，`routes/` 只有 6 个文件出现 `managementGuard`；`policy.routes.ts` 全文 16 行无该 import。 |
| N12-16 | 建议（信息泄露口径不一致） | `controllers/policy.controller.ts:131` | 500 分支把内部错误原文塞进响应体：`回滚失败：${message}`。`error-handler.ts:40-42` 的既定口径是「只回形状、不回原文（可能含上游载荷/密钥）」。同一服务两种泄露口径。 | 代码 131 行 vs `error-handler.ts:41-42`（`UnknownError` 只回 `err.name`）。 |
| N12-17 | 建议（损坏不进证据链） | `controllers/policy.controller.ts:73-76` | 坏 JSON 行 `continue` 丢弃，注释称「由版本号缺口暴露问题」——但**缺口只是缺**，没有任何计数字段/告警，读盘的人看不到「有版本损坏」。同一响应里已有 `heldoutDegraded` 这种降级上报机制，坏行数可复用。 | 代码 73-76 行无计数；`102` 行响应里有 `heldoutDegraded` 但无 `corruptRows`。 |
| N12-18 | 建议（鉴权可用性） | `management-guard.ts:58-64`、`41-49` | ① `extractAdminToken` 优先取 `X-Codelens-Admin-Token`：该头存在但无效时，即使 `Authorization: Bearer <有效令牌>` 也判失败（fail-closed 正确，但制造「明明带对了仍 403」的排查成本）。② `isLoopbackRequest` 只认 `::1` / `::ffff:127.` / `127.` 字面，未覆盖 `::ffff:7f00:1` 这种十六进制 IPv4 映射形态（Node 通常给点分表示，反向代理/容器网络下不保证）。 | 代码逐字比对：58-63 行 `if (header) return header;` 早返回；41-48 行四个字面前缀。 |

### 4.3 反证

- `managementGuard` 的「未配置令牌」分支**没有短路漏洞**：`matchesAnyToken` 里 `adminToken.length > 0 ? … : false`，且调用点要求 `provided.length > 0` → 空令牌不可能匹配空令牌（`management-guard.ts:73`、`88`）。
- 令牌比较**先 sha256 再 `timingSafeEqual`**，长度与前缀差异都不泄露；渠道令牌遍历不复用 `||` 短路（有意为之，注释 69-71 行）→ 设计正确。
- `error-handler` 对 SSE 已 flush 的场景写了**契约合规的 error 帧**（带 `retryable:false`），不是静默丢弃（13-25 行）。
- `providers.routes.ts` 三个端点全是 GET（只读），未挂管理闸不构成越权。

### 4.4 闸门能力评估

- **能发现**：管理面鉴权收敛到一个中间件，覆盖面可用「routes 里有没有 import」机械核对 —— 本轮 N12-15 就是靠这个核对发现的，说明**核对方式是有效的**，缺的是把它做成脚本（`scripts/` 属下人 D4，本轮只记录不改）。
- **仍拦不住**：`policy/rollback` 这条漏挂。建议在架构上加一条「routes 内出现 POST/PUT/PATCH/DELETE 必须 import managementGuard 或显式标注 `public`」的静态断言——现在这条约束只活在人的记忆里。

---

## 阶段 5 · 前端（client/src）

### 5.1 本阶段实读文件（3）

`client/src/stores/runStore.ts`（137 行全文）、`client/src/stores/` 清单（8 个）、
`code.review(client/src)` 读数（42 条，抽样 16 条）。

### 5.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N12-19 | 建议（陈旧错误） | `client/src/stores/runStore.ts:111-112` | `applyDone` 只写 `streaming/run`，**不清 `error`**。一次失败后重新发起并成功，`error` 横幅会与新结果并存，直到下一次 `beginRun` 才清。同类 `applyRunReport`（114）同样不动 `error`。 | `failRun`（120）置 `error`；`beginRun`（74-86）才清；`applyDone` 不清。 |
| N12-20 | 建议（半重置） | `runStore.ts:74-86` 与 `122-135` | `beginRun` 与 `reset` **各写一遍初始态字段清单**（13 个字段两份），新增字段漏改一处就会出现「reset 干净、beginRun 残留」或反之。建议提为 `INITIAL_RUN_STATE` 常量并被两者复用。 | 两份字段列表逐行比对一致但各自字面书写。 |
| N12-21 | 建议（闸门噪声，跨阶段同源） | 全 client/src | `code.review` 报 42 条，**抽样 16 条全部是圈复杂度**（最大 `RsiDashboardModal.tsx:439 SuiteSection` 32、`AuditView.tsx:88` 23、`JudgePanelModal.tsx:187` 22）。服务端同口径：217 条里抽样前 16 条 = 4 条「敏感路径」误报 + 12 条圈复杂度。与 NEW11 S1-3/S1-4 同源：**静态审查器只有「复杂度过高」这一类，误报又不给豁免**，长期会训练出「阻塞也能忽略」。 | 两次 `code.review` 的 `issues[]` 抽样；服务端 reportId `5bf7153f`，客户端 `cd308f5d`。 |

### 5.3 反证

- `runStore` 的 SSE 事件分工（meta → 参数、done → 成本、stage → 进行中）与 `stageHistory` 上限 30（90 行 `.slice(-30)`）都正确，没有无界增长。
- 所有 store 变更都是纯 `set`，无副作用外溢；`applyStage` 的 `runId` 只在 `stage.runId` 存在时覆盖（91 行），不会被 `undefined` 抹掉 —— 这是容易写错的地方，当前写法正确。

### 5.4 闸门能力评估

- **能发现**：类型层（zustand 的 State 接口）能拦「写错字段名」，`tsc --noEmit` 已在 `verify` 里。
- **仍拦不住**：N12-19 属于**状态迁移规则**（done 之后 error 应清），类型系统不表达；N12-20 属于两份字面清单的一致性，也只有重构能解。

---## 阶段 6 · 精炼与重构（D1 范围内，逐文件落盘 + 逐文件复验）

### 6.1 改动清单

| 文件 | 改动 | 对应发现 | 复验 |
|---|---|---|---|
| `src/tools/builtin/full-test-policy.ts` | 新增 `NPM_VALUE_FLAGS` + `npmPositionals()`，从位置参数序列取脚本名（`--flag=value` 自带取值、`-w/--prefix` 连值跳过） | N12-1 | 探针 7 形状：`npm test` / `npm -s test` / `npm --prefix server test` / `npm --workspace client run test:ci` 全 `DENY INVALID_ARGS`；`npm run build` ALLOW；`vitest`（裸）DENY；`vitest run tests/a.test.ts` ALLOW |
| `src/tools/builtin/path-lexical.ts` | `..` 段改判在 `trim` 之后；尾随空格/点仍判在原始串（保住既有拒绝口径）；返回 `candidate` 与校验串同一 | N12-5 | 探针 6 形状：`" ../x"` → `PATH_TRAVERSAL`（改前会被 trim 复活成 `../x` 而放行）；`inside.txt ` → `PATH_RESERVED`；`..notes.md` / `plain.txt` 仍 `OK`（无假阳性）；`tests/path-jail.test.ts` 12/12 |
| `src/tools/builtin/path-jail.ts` | ①`within()` 只在 Windows 折叠大小写；②「最近存在祖先」四份循环收敛为 `nearestExistingAncestorSync/Async`，主路径与 async allowDirs 改调它；③allowDirs 判决根改走 `realSandboxRoot(realpath)` 与主路径同口径 | N12-6 / N12-7 / N12-8 | 354 行（棘轮上限 357）；`path-jail` 12/12、`sandbox-attack` 5/5、`red-team` 4/4、`post-sync-verify.security` 6/6 |
| `src/tools/builtin/hardlink-guard.ts` | 裸 `catch{}` 拆成 `unreadableVerdict()`：`EACCES/EPERM` 拒、`ENOENT` 放行；补测试运行备注 | N12-9 | 类型干净；分支由 `path-jail.test.ts` 硬链接用例间接覆盖（12/12） |
| `src/utils/sandbox-probe.ts` | 缓存键 `path.resolve` + Windows 小写归一；条目上限 32（超限丢最早）；补测试运行备注 | N12-2 | `sandbox-probe` 7/7、`self-upgrade/sandbox-probe-creates-missing-root` 5/5 |
| `src/utils/redirect-headers.ts` | 同源分支也返回**新对象**（两条路径可变性语义一致）；测试备注同步改口径 | N12-3 | 类型干净；无既有用例断言引用同一性（`tests/` 全库检索 `stripCrossOriginCredentials` 0 命中） |

未改（越界或越权）：`src/services/**`（D2/D4）、`client/src/**`（D2）、`tests/**`（D4）、`scripts/**`（D4）。对应发现一律留在 6.3。

### 6.2 复验读数（本机实跑）

- `type_check(server)`：**0 错误**（三次改动后各跑一次，末次通过）。
- `node ../scripts/check-file-size.mjs`：957 文件 / **956 达标** / 1 越线。唯一越线是
  `client/src/hooks/useAgentStream.ts` 326 行（**本轮未触碰 client**，属既有存量/人所有 D2），
  与 `AGENTS.md §4「不再抬尺子」` 的整改对象是同一处，需人来压或拆。
- 定向用例：`path-jail` 12/12、`sandbox-probe` 7/7、`self-upgrade/sandbox-probe-creates-missing-root` 5/5、
  `self-upgrade/full-test-guard-miss-dash-run` 5/5、`tool-selection-policy` 4/4、
  `sandbox-attack` 5/5、`red-team` 4/4、`post-sync-verify.security` 6/6。
- **UNEXEC**：`agent.verify(server)` 的 `test` 脚本（= `vitest run && npm run test:krsi`）**未通过**。
  单独复跑 `node scripts/run-krsi-conformance.mjs` 得 exit 2、stderr
  `[krsi] 找不到 Go：请把 <GOROOT>/bin 加入 PATH，或设置 GO_BIN=...` ——
  失败点是**环境缺 Go**，与本轮改动无关；但按纪律它**不算通过**，`npm run test:acceptance` 本轮保持 UNEXEC。
  全量 1512 例未在本机跑（沙箱 60s 上限跑不完 vitest 全量），只跑了与改动直接相关的 8 个文件。

### 6.3 未收敛项（明写，不含糊）

| 遗留 | 为何不动 | 建议动作 |
|---|---|---|
| N12-10 `gateWriteCall` 不消费 `writeScopeFor` | `services/agent/` 属 D2，首次改动需人批 | 把 `allowedPrefixes` 加进 `GateWriteCallInput`，让「引擎接入 = 范围锁生效」成为类型事实 |
| N12-13 judge 每轮同步读全 `tests/` | `services/judge/` 属 D4（人） | mtime/size 失效缓存；把读盘耗时记进 judge 预算读数 |
| N12-15 `POST /policy/rollback` 无管理闸 | `routes/` 属 D2 | 挂 `managementGuard()`；再加「routes 内写方法必须 import guard 或标 `public`」的静态断言 |
| N12-16/17 rollback 泄露内部错误原文、坏行不计数 | 同上（`controllers/` D2） | 500 只回形状；响应加 `corruptRows` |
| N12-19/20 client store 陈旧 `error`、初始态两份清单 | `client/src/stores/` 属 D2 | `applyDone` 清 `error`；提 `INITIAL_RUN_STATE` 常量 |
| N12-21 静态审查器噪声（敏感路径误报 + 只有复杂度一类） | `scripts/` D4 | 给「敏感路径」加白名单豁免；把「闸门漏写法/校验串≠使用串」做成可机械检测的判据 |
| `path-jail` async 主路径的祖先循环仍独立一份 | 收敛它需再读未读区段，风险大于收益（本轮已把 async allowDirs 与 sync 两处收敛） | 下一轮单独做，配 `nearestExistingAncestorAsync` 直测 |
| `client/src/hooks/useAgentStream.ts` 326 行越线 | client 非本轮范围 | 人压到 ≤300，否则 `check:file-size` 恒红 |

### 6.4 纪律 5 收口：证据链与闸门

**本轮变的（能力增强）**

- 两条「闸门在、口径不全」的缺口被补进**纯函数**：`fullTestVerdict` 现在从位置参数序列取脚本名（`npm -s test` 不能再绕纪律 6）；`validateInput` 现在保证「校验的串 = 交出去的串」，`" ../x"` 在词法层就被拒，不再出现「先 existsSync 沙箱外路径、再报错」。
- 「最近存在祖先」从四份收敛成一份：以前一处修好另外三处不跟着变，现在补丁只能落在唯一实现上。
- 「读不到 ≠ 不存在」在硬链接闸上落地（`EACCES/EPERM` 拒），并写进了测试备注的反向校验步骤（删掉分支判据必须转红）。

**没变的（能力缺口）**

- **闸门组合靠注释不靠类型**（N12-10）：`gateWriteCall` 与 `writeScopeFor` 是两个并排的门，靠 `fs-write` 手工拼。单测各自绿、拼装漏了没人知道。
- **判据与实现同源盲区**（N12-1 的成因）：既有用例只喂「开关在前两位」的形状，所以回归全绿而漏洞在。判据必须覆盖**输入的写法空间**，不是再多读一遍实现。
- **成本不进证据链**（N12-13）：judge 每轮全会话级读盘，预算读数里看不见，读数全绿而墙钟在流血。
- **鉴权覆盖面靠人核**（N12-15）：核对方式是有效的（本轮就是靠它发现的），但它还停留在「人搜 routes」而不是脚本断言。

---