# RSI 全量代码审查日志（NEW3）

> 会话模式：RSI 自我递归对抗（审查 → 反驳 → 实测取证 → 精炼）
> 审查主题：**证据链与闸门做进架构** —— 每个发现都要回答「系统有能力自己发现并拦住它吗」
> 纪律：逐目录分阶段，单阶段读文件 ≤12；发现即落盘；未执行项一律标 UNEXEC。
> 本文件 append-only，不回改历史条目。

## 阶段 P0 — 基线侦察（已执行）

读取：`docs/agent/CODELENS-MANUAL.md`（1-294 行）、根 `package.json`、`server/package.json`、
`client/package.json`（name）、`server/src` / `client/src` / `server/src/services` / `scripts` / `server/src/tools` 目录、
`RSI-REVIEW-LOG-NEW2.md`（前 46 行）。

读数：
- 根 `package.json` v2.75.0，`verify: ["check:config"]`（**仅一条**）。
- `server/package.json` v2.75.0，`verify: ["typecheck","test"]`；`test:acceptance` = typecheck → test:ci →
  suite-floor → task-metadata → tool-contract → file-size → runtime-view。
- `client/package.json` name=`codelens-client`；仓库根 name=`codelens`；server name=`codelens-server`。
- `scripts/` 37 项：有 check-file-size / check-arch-drift / check-manual-drift / coverage-floor /
  suite-floor / tool-contract / mutation-probe / rsi-tick；**没有**产物漂移闸门、没有残骸闸门。

### F0-1【中】根包 verify 声明与 AGENTS.md §3 的验证面不对齐
AGENTS.md 规定 server 用 `npm run test:acceptance`、client 用 `npm test`、端到端 `scripts/e2e.sh`；
根 `package.json` 只声明 `check:config`（第 4-6 行）。任何按「目标包 verify 声明」驱动的自动化
（含本工作台 `agent_verify`）在 root 包上只会跑一条配置校验。
**闸门自评：根包验证面无闸门**——声明少一条不会被任何检查判红。
（NEW2 P0-F1 同一结论，本轮复核仍未修，新增证据：见 F2-1 的连带后果。）

### F0-2【低】版本/产物三线漂移
手册 v2.75.0、server 2.75.0、`server/dist/build-info.json` = `gitCommit: "unknown"`,
`buildHash: "unknown-1796949223300"`, `timestamp: 2026-12-11T00:33:43Z`。
构建指纹为 unknown 意味着**产物不可追溯到某个提交**，出问题时无法回答「这个 dist 是哪版源码」。

## 阶段 P1 — 结构卫生与产物一致性（已执行）

扫描：`server/src`（16 项，含 `runtime.ts.orig` / `runtime.ts.rej`）、
`server/src/services`（含 `.bak` / `.bak2`）、`server/dist`（18 项）；
`code_search`：`server/dist/utils` 的 `WIRE_NAME_RE`、`server/src` 的 `: any`（34 命中）、
`catch {}`（**0 命中**，空 catch 干净）、`console.log`（8 命中）。

### F1-1【高】dist 与 src 漂移，且没有任何闸门看得见
实测证据（三条互相独立）：
1. `server/dist/utils/tool-name.js:8` = `WIRE_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/`（**不含 `-`**），
   而 `server/src/utils/tool-name.ts:16` 已是 `/^[a-zA-Z][a-zA-Z0-9_-]*$/`。
   实测（探针 C）：`sanitizeToolName('my-server.search')` → `my-server_search`，
   再用 dist 口径的 `WIRE_NAME_RE.test()` 判 **false** ——
   src 里已经修好的「sanitize 输出必须能回喂校验」不变式，在**出厂产物里回退成缺陷**。
2. `server/dist/tools/builtin/` 缺 `exec-path.js`（src 有 `exec-path.ts` 与 `exec-path.test.ts`）。
3. `dist/build-info.json` 的 gitCommit = `unknown`（见 F0-2）。
**闸门自评：本项零闸门**。`scripts/` 里没有 dist↔src 一致性检查；`check:file-size` 只看 src 的 `.ts`。
后果：跑 `node dist/app.js` 的实例（手册载运行态 8080）执行的是旧规则，源码里的修复对用户不生效，
而「源码测试全绿」会给出**反向证据**（tests 跑 src，不跑 dist）。

### F1-2【中】补丁残骸仍在源码树（NEW2 P1-F1 未修，本轮复核）
- `server/src/runtime.ts.orig` 28,215 B
- `server/src/runtime.ts.rej` 515 B（内容是被拒绝的补丁：往 runtime 插 `console.log("DEBUG: ...")`）
- `server/src/services/model-detector.service.ts.bak` 22,105 B
- `server/src/services/model-detector.service.ts.bak2` 22,682 B
实测副作用：本轮 `: any` 扫描的 34 条命中里，**12 条来自 `.bak*`**，把真实缺陷密度稀释了一半。
**闸门自评：残骸无闸门**。`check-file-size.mjs` 只收 `/\.tsx?$/` 且排除 `.d.ts`，`.ts.orig/.ts.rej/.ts.bak`
一个都不匹配 → 行数棘轮永久看不见它们。
**递归观察（RSI 要点）**：同一问题在 NEW2 被记录、被落盘、被判「闸门盲区」，本轮仍然原样存在 ——
说明「发现 → 落盘」这条链是通的，但「落盘 → 闸门」这条链是断的。日志不是闸门，只有脚本才是。

## 阶段 P2 — utils 契约实测（已执行）

方法：因 `code_review`（对抗模式）上游 503（`APIG.0602 临时凭据已过期`）不可用，
改为**执行型取证**：对 `server/dist` 写一次性探针 `tmp/probe/rsi-probe.cjs`，
70 条断言覆盖 json-repair / sandbox-probe / tool-name / ssrf-guard / path-jail / digest / hmac /
glob / process-tree / fs-replace-scan。**实测 66 通过 / 4 失败**，4 条失败中 1 条是探针自身口径错误
（`scanReplace` 歧义只在原样 0 命中时触发），3 条为真实缺陷（F2-1/F2-2/F2-3）。

### F2-1【高】`agent.verify` 包目录解析在 DSH 工作区模式下错位 → 验证闸门静默退化
证据链：
1. 真实调用 `agent_verify(package=server, checks=["typecheck"])` → 回执 `工具执行失败: 可用：check:config`。
2. `server/package.json` 的 verify 明明是 `["typecheck","test"]`；`check:config` 属于根 `package.json`。
3. 源码 `server/src/tools/builtin/agent-verify.tool.ts:70-78`：
   `if (kind === 'server') return sandboxRoot;`，而当前实例 `SANDBOX_ROOT` = 仓库根（手册 §5）。
   → server 被解析成**仓库根**，读到的是根 package.json。
4. 同一函数 client 分支用 `path.resolve(sandboxRoot,'..')` + `client`：在仓库根约定下 cwd 会落到
   **仓库的父目录**（沙箱外），只因 `existsSync` 兜底才回到 `sandboxRoot/client`。
**为什么这是高**：AGENTS.md §3 的验收面只能经 `agent.verify` 触发（系统提示词另禁 `sys.exec` 跑全量测试）。
解析错位 = 工具能跑但跑的是**最弱的那份声明**，且回执长得像「你调用错了」而不是「闸门坏了」。
模型据此可能得出「本仓库只需 check:config」的结论 —— 这正是「闸门静默退化」。
**闸门自评：无**。没有任何断言校验「agent.verify(server) 解析到的目录确实是 server 包」。
本轮修复方向（D1）：解析改为**按包名取证**，并把 `packageDir` / `verify` 声明回灌到回执里。

### F2-2【低】`canonicalizeArgs` 无环检测/深度上限
实测：环状入参 → `RangeError: Maximum call stack size exceeded`（同文件注释自称用于审批绑定与循环检测）。
入参通常来自 `JSON.parse`（不可能有环），但 `callSignature` 是导出函数，且工具层可传内部对象。
**闸门自评：无**（只有正常路径用例）。

### F2-3【低】`issueApprovalToken` 缺入参形状校验，错误不可归因
实测：`issueApprovalToken({callId,tool})` → `TypeError: Cannot read properties of undefined (reading 'replace')`。
正确形状是 `{sessionId,toolCallId,toolName,argsDigestValue,expiresAt}`（`ApprovalTokenPayload`）。
类型层能拦（TS 编译期），但运行期（MCP/JSON 反序列化路径）只留一句无字段名的 TypeError。
**闸门自评：仅编译期**；跨进程边界无闸门。

### F2-4【通过】其余不变式实测成立（正面证据，写进用例基线）
- `repairJson('{"a": 1,')` / `'{"a": 1,}'` / `'[1, 2, ]'` 均 ok=true 且值正确（截断+尾随逗号）。
- `probeSandboxWritable(不存在的根, 0)` → false，且**未**凭空建目录；缓存按 root 隔离。
- `sanitizeToolName` 边界/长度/无双下划线：`'_._'→'t'`、70 字符截断后末字符仍为字母数字、`uniquifyWireNames` 不产生 `__`。
- SSRF：20 个目标（含 `[::ffff:127.0.0.1]`、`2130706433`、`0x7f000001`、`127.1`、`metadata.google.internal`、
  `file://`、`user:pw@`、`[fe80::1%25eth0]`）全部 `ok=false`；同时 `https://example.com` 正常放行（证明不是「全阻断假守卫」）。
- `path-jail`：`../`、`..\`、`a/../../`、`C:\Windows\win.ini`、`/etc/passwd`、含 NUL 六类全部未逃逸。
- `killProcessTree`：await 返回后 `process.kill(pid,0)` ESRCH（不是「拉起 taskkill 就返回」）。
- `scanReplace`：CRLF 归一化兜底有效。

## 阶段 P3 — 规范性/可维护性（已执行）

### F3-1【中】controller 层 `any` 泛滥，类型闸门在最外层失效
`server/src/controllers/plugins.controller.ts` 4 处：
- L41 `validatePlugin(input: unknown): { ok: true; plugin: any } | ...`（校验通过后**类型信息全丢**）
- L56 `const panels: any[] = []`
- L72 `const items: any[] = []`
- L122 `loadPluginsConfig(): { custom: any[]; enabled: Record<string, boolean> }`
`server/src/controllers/rsi.controller.ts:92` `catch (e: any)`。
**闸门自评：tsc 对 `any` 不判红**（`noImplicitAny` 只拦隐式）。这类点位上，插件配置的形状错误会一路漂到渲染层。

### F3-2【中】RSI 调度器直写 `console.log`（5 处）
`server/src/services/rsi/scheduler.service.ts` L157/177/186/194/200。
无级别、无结构化字段、无请求/题目 id，日志闸门（`observability/`）采集不到，降噪也降不掉。
**闸门自评：无 lint 规则禁 `console.log`**（本轮实测 `server/src` 8 命中，其中 5 处在此文件）。

### F3-3【低】未实现占位
`server/src/services/agent/channel-router.service.ts:41` `// TODO: 实现 getProbeStatus 方法`。
若无调用者属死代码，若有调用者则静默缺功能。

### F3-4【低】单文件职责过宽
`server/src/services/agent/agent-loop.service.ts` 75,699 B（行数棘轮尚在守，但按「一次只做一件事」应继续拆）。

## 阶段 P4 — client 层（已执行）

扫描 `client/src` 119 个 `.ts/.tsx`：`console.log` **0**、空 `catch {}` **0**、`any` **3**（全部在
`client/src/components/ui/form/MonacoEditor.tsx` L26/L120/L137 —— `onKeyDown` listener 与 `_monacoInstance`）。
### F4-1【低】编辑器适配层类型逃逸
`MonacoEditorInstance` 已是自定义最小接口，但挂载回调仍用 `any`；一旦 monaco 版本漂移，错误会在运行时才暴露。

## 闸门能力总评（本轮最重要的一条）

| 缺陷类别 | 现有闸门 | 本轮实测能否拦住 |
|---|---|---|
| 类型错误 | tsc（typecheck） | 能（`any` 除外） |
| 行数棘轮 | check-file-size（仅 `.ts/.tsx`） | 能（残骸看不见） |
| 工具注册契约 | assert-tool-registry-contract | 能 |
| 假绿（skip/only/断言弱化） | judge-audit + false-green | 能 |
| **产物漂移 dist↔src** | 无 | **不能**（F1-1） |
| **补丁残骸 .orig/.bak/.rej** | 无 | **不能**（F1-2） |
| **验证面自检（解析到哪个包）** | 无 | **不能**（F2-1） |
| **运行期入参形状（跨进程）** | 仅编译期 | **不能**（F2-3） |

结论：本仓库的闸门擅长「**源码文本**」维度，对「**产物/残骸/工具自身行为**」三个维度是盲的。
本轮四个真实缺陷（F1-1、F1-2、F2-1、F2-3）全部落在盲区 —— 这不是巧合，是闸门选材的偏差。## 阶段 P5 — 精炼与重构（已执行，逐文件落盘 + 逐文件验）

只改 D1 域（`src/tools/`、`src/utils/`，可自动采纳）；D2/D3/D4 与残骸清理**一律不改**，只出清单（见 P6）。

### R1 `server/src/tools/builtin/agent-verify.tool.ts`（修 F2-1）
- 解析逻辑抽到新模块 `server/src/tools/builtin/verify-package-dir.ts`（原文件已到 370 行、
  越过行数棘轮 300 —— 选择**拆分而不是抬 ceiling**，符合 AGENTS.md §4）。
- 判据从「server = 沙箱根」改为三级取证：**name 命中 → 沙箱内声明了 verify → 存在性兜底**；
  软判据不允许把 cwd 指到沙箱外（`isInside` 守卫）。
- 回执新增 `packageName` / `verify` 两个字段，让「跑的是哪份声明」自证（原 `directory` 保留）。
- 向后兼容：`resolvePackageDir` / `VerifyPackage` 从原文件 re-export，既有 import 面不变。

实测（`node --experimental-strip-types` 直跑源码，非推断）：
```
server-from-reporoot = server      ← 修前是 (repo-root)
server-from-serverdir = server     ← 旧约定保持
root-from-reporoot   = (repo-root) ← 旧约定保持
client-from-reporoot = client
```

### R2 `server/src/utils/digest.ts`（修 F2-2）
- `canonicalizeArgs` 改为沿**当前路径**判环（祖先 `Set`，DAG 共享不算环）+ 32 层深度上限；
- 环 → `"[circular]"`，超深 → `"[depth-limit]"`，**保持确定性**（不是抛错、也不是静默丢字段）；
- 正常输入的输出逐字节不变（键排序、volatile 剔除、null 原型均保留）。

实测：`{"a":1,"self":"[circular]"}`（修前 `RangeError: Maximum call stack size exceeded`）；
50 层嵌套 → 207 字符有界输出。

### R3 `server/src/utils/hmac.ts`（修 F2-3）
- 新增 `assertApprovalPayload`：4 个绑定字段必须是非空字符串，`expiresAt` 必须是有限数字；
- 抛错改为**点名式**：`TypeError: approval payload 缺少合法字段 sessionId（需非空字符串）`
  （修前：`Cannot read properties of undefined (reading 'replace')`）。

### 验证读数（本轮全部实跑，非 UNEXEC）

| 闸门 | 命令 | 读数 |
|---|---|---|
| 类型 | `type_check(server)` → `tsc --noEmit` | **0 errors** |
| 行数棘轮 | `node ../scripts/check-file-size.mjs` | **949/949 达标，0 越线**（新增 1 文件后仍绿） |
| 单测：verify 定位 | `tests/self-upgrade/agent-verify.test.ts` | **11/11 passed** |
| 单测：令牌 | `tests/approval-secret.test.ts` | **5/5 passed** |
| 单测：审批服务 | `tests/approval-service.test.ts` | **9/9 passed** |
| 工具契约闸 | `node scripts/assert-tool-registry-contract.mjs` | **UNEXEC — 环境缺 `p-limit`**（见 F6-1） |

## 阶段 P6 — 未修项与闸门提案（本轮**不做**，需人）

### F6-1【中】工具契约闸在本 checkout 里跑不起来（新发现）
`node scripts/assert-tool-registry-contract.mjs`（server 与仓库根两种 cwd 都试过）→
`ERR_MODULE_NOT_FOUND: Cannot find package 'p-limit'`。根 `package.json` 把 `p-limit` 列为
devDependency，但根 `node_modules` 未安装。后果：`test:acceptance` 的第 4 步（tool-contract）
在本机必然失败，验收链断在这里。**修法**：`npm install` 或把 `p-limit` 提到 dependencies 并加
`check:gate-env`（启动前校验闸门依赖可解析）。

### F6-2【中】补丁残骸未清（F1-2）——需人确认删除
`server/src/runtime.ts.orig` / `runtime.ts.rej` / `services/model-detector.service.ts.bak{,.bak2}`。
不删的理由：删除属不可逆写，且 `server/src` 在 D2/D3 边界，非本轮可自动采纳范围。
**建议**：加 `check:src-residue`（禁 `**/*.{orig,rej,bak,bak2}` 入库），再按脚本报错逐个删。

### F6-3【高】dist↔src 漂移未修（F1-1）
需要重建产物（`server && npm run build`）才能让 F1-1 的三处偏差消失；本轮未重建，因为
`npm` 不在 `rsi_exec` 白名单、且重建会整体改写 `dist/`（不可逆面）。**建议**：`check:dist-drift`
（对每个 `src/**/*.ts` 断言存在对应 `dist/**/*.js`，且 `WIRE_NAME_RE` 这类**契约常量**逐字一致），
并把 `build-info.json` 的 gitCommit 从 `unknown` 改为真值 —— 否则产物永远不可追溯。

### F6-4【中】根包 verify 只有一条（F0-1，NEW2 起未修）
根 `package.json` 的 `verify` 建议至少包含 `check:arch-drift` + `check:config`；
但 `package.json` 属 D3（需人批），本轮不动。

### F6-5【中】`any` 与 `console.log`（F3-1 / F3-2）
`plugins.controller.ts` 4 处、`rsi.controller.ts:92` 1 处；`rsi/scheduler.service.ts` 5 处 console.log。
前两处在 D2（首次需人），建议一次性改成 `unknown` + zod 校验；后者建议接 `observability` logger。
**闸门建议**：加 lint 规则禁新增 `: any`（存量白名单）与禁 `console.log`（`app.ts`/`request-log.ts` 白名单）。

### F6-6【低】未实现占位与 god-file（F3-3 / F3-4 / F4-1）
`channel-router.service.ts:41` TODO、`agent-loop.service.ts` 75 KB、`MonacoEditor.tsx` 3 处 `any`。
均需人排期，本轮只登记。

## 收敛判断

- **目标是否达成**：审查（P0-P4）+ 精炼（P5 三处）+ 测试运行备注（R1/R2 文件内注释）均已完成，
  且每条结论都有实跑读数；`code_review` 上游 503 已用执行型探针替代（70 条断言，见 P2）。
- **假设被调整**：原计划用 `code_review`（对抗模式）做全量初筛 —— 上游 `APIG.0602` 凭据过期，
  改为**直接对编译产物/源码写断言**取证。副作用是覆盖面从「LLM 静态判断」变成「可复现的边界实测」，
  反而更硬：F2-1 这类「工具自身行为错」只有跑起来才看得见。
- **未完成**：F6-1 ~ F6-6 六项，全部因域边界（D2/D3/D4）或不可逆写停手，已在 P6 列明修法。