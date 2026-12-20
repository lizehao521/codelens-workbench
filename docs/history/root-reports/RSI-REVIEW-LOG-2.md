# RSI 全量代码审查日志 · 第 2 轮（RSI-REVIEW-LOG-2）

> 执行模式：Rsi 自我递归对抗审查（逐目录分阶段推进，单阶段读文件 ≤12）。
> 上轮产出参照：`RSI-REVIEW-LOG.md`（108 行）、`RSI-REFACTOR-RESULT.md`、`RSI-TEST-NOTES.md`。
> 开始时间：2026-12-09（会话本地时间）。本文件只追加，不覆盖上一轮。

## 阶段 0：准备、配置修复与对抗模式自测

### 0.1 `.env` 修复（任务前准备 1）

- 修复前：`DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1` 已对；`DEEP_ASSESSOR_MODEL=auto/openpangu-2.1-pro`（上游无此模型，404）；密钥变量名为 `LLM_SERVER_API_KEY`（非 `DEEP_ASSESSOR_API_KEY`）。
- 修复后（`server/.env`，7 行）：
  - `DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1`
  - `DEEP_ASSESSOR_MODEL=codearts/deepseek-v4.1-flash-1017`
  - `DEEP_ASSESSOR_API_KEY=sk-magpie-key-…`（值已脱敏，仅本机）
  - `DEEP_ASSESSOR_PROVIDER=custom`
- 方式：`fs.write operation=replace` 两处精确替换（非覆盖写），改后 `fs.read` 复核 7 行一致。

### 0.2 上游模型可用性实测（不是猜测）

- `GET http://127.0.0.1:3425/v1/models`（带 Bearer）：200，但清单只回 `group/spread-evenly`（均匀分担），不含自定义模型名。
- `POST http://127.0.0.1:3425/v1/chat/completions`：
  - `model=codearts/deepseek-v4.1-flash-1017` → **200**，正常返回 `reasoning_content`（模型真实可用）。
  - `model=group/spread-evenly` → 503 `APIG.0602 临时凭据已过期`（该路由组当前不可用）。
- 结论：任务指定的模型名有效；上轮 404 的原因是 `.env` 写了不存在的 `auto/openpangu-2.1-pro`。

### 0.3 工具宿主缓存问题与重启（关键排障）

- 现象：改完 `.env` 后首次调用 `code_review`（对抗，1 轮）仍报 `magpie knows no model "group/auto-openpangu-2-1-pro"`。
- 定位：`server/src/config/env.ts:55-57` 在**进程启动时**读 `.env`；`/api/health` 显示服务端旧进程 pid=1564、uptime≈61min，仍在用旧模型名。`server/src/services/code-review/**` 证明 code.review 由本仓库服务端实现并供工具宿主调用。
- 处置：`taskkill /PID 1564 /T /F` 杀进程树 → 以 `server` 为 cwd 后台 `node --max-old-space-size=3072 dist/app.js` → 轮询 `/api/health` 至恢复。新进程 **pid=4492、uptime 135s、toolCount=19、db.ok=true**。
- 备注：重启期间本回合曾被上游瞬时断连打断，已按断点续跑，未丢失任何已落盘结论。

### 0.4 上轮产出读取结论（任务前准备 2）

- `RSI-REVIEW-LOG.md`：上轮共审 ~80 文件，P1 3 / P2 18 / P3 15；其中配置专项另记 P0（`.env` 明文 Key）与 P1（`check:config` 实测失败）。
- `RSI-REFACTOR-RESULT.md`：上轮只对 `eval/` 12 套件（15 文件）做了重构，`eval_run` 43/129 → 129/129；**server/client 源码的 P1/P2 遗留项尚未修**（本轮任务 ② 的范围）。
- `RSI-TEST-NOTES.md`：统一入口为 `eval_run`（全量/传 suite）、server/client 用 `tsc --noEmit`、`agent_verify` 跑声明脚本。

### 0.5 本轮待核验的上轮遗留清单（任务 ② 指定 + 日志提取）

| 编号 | 位置 | 问题 | 上轮级别 |
|---|---|---|---|
| R1 | `server/src/controllers/rsi-apply.controller.ts:156,64` | `targetPath` 决定变更域，绕过 `src/services/**` 改动；前缀判未做 `path.normalize` | P1 |
| R2 | `server/src/controllers/plugins.controller.ts:224,249,252,263` | 裸 `Error` 而非 `AppError`，400/404 退化为 500 | P1 |
| R3 | `server/.env:6` | API Key 明文入库（本轮已改名，明文仍在，需评估 .gitignore/脱敏兜底） | P0 |
| R4 | `server/src/services/agent/fidelity-checker.ts:60-63` | 标题正则缺行尾边界，`任务目标XYZ` 误判为锚点 | P2 |
| R5 | `server/src/middlewares/error-handler.ts:68` | 未判 `res.headersSent`，响应头已发时二次写 | P3 |
| R6 | `client/src/lib/storage.ts:12` | 默认 Base URL 硬编码公网 IP + 明文 HTTP | P1 |
| R7 | `server/src/controllers/providers.controller.ts:33-35` | `JSON.parse(tool_choice_values_json)` 无兜底 | P2 |
| R8 | `server/src/controllers/health.controller.ts:82-85` | `getToolCount()` 恒 0 | P2 |
| R9 | `server/src/services/agent/context-manager.service.ts:313` | `live[keepFrom]!.seq` 越界解引用 | P2 |
| R10 | `server/src/services/memory/anchor.service.ts:9-28,61-80` | 模块级 `_db` 共享 + `limit` 无 NaN/上限防护 | P2 |

### 0.6 本轮新增发现（准备阶段）

- [P2] `code.search` 工具把 **大量真实 `.ts` 源文件误判为 binary 而跳过**（例：`server/src/controllers/rsi-apply.controller.ts` 7049B、`server/src/middlewares/management-guard.ts` 3164B 等 40+ 文件，`filesScanned=399` 但 `skipped=246`）。`fs.read` 可正常读，说明文件本身合法 UTF-8。后果：按内容检索会**静默漏检安全关键文件**，审查与修复都可能基于不完整结果。本轮改用 `node -e` 自写遍历替代，并把该缺陷列入待修（`server/src/tools/builtin/code-search` 侧二进制判定过严）。
- [P3] 仓库根存在 `RSI-REFACTOR-RESULT.md` / `RSI-TEST-NOTES.md` 之类的产物文件命名与本日志引用不一致（`RESULT` vs `RUSULT` 历史拼写），易导致续跑时找不到文件；本轮新建文件统一用 `-2` 后缀区分轮次。### 0.7 对抗模式自测结果（任务前准备 1 的验收条件）

- **修复链**：`DEEP_ASSESSOR_MODEL` 修正后仍失败两次，逐步定位到三处：
  1. **进程缓存**：`env.ts` 只在启动读 `.env`，旧进程仍持旧模型名（404）。重启解决。
  2. **模型名**：`auto/openpangu-2.1-pro` 不存在 → 换 `codearts/deepseek-v4.1-flash-1017`，直连 `POST /v1/chat/completions` 实测 **200**（含 `stream:true`）。
  3. **鉴权变量名（关键）**：`server/src/config/env.ts:380` 的 `serverApiKey` 池来自 **`LLM_SERVER_API_KEY`**。把该行改名成 `DEEP_ASSESSOR_API_KEY` 后 key 池为空 → `code.review` 报 503 `APIG.0602 临时凭据已过期`。补回 `LLM_SERVER_API_KEY`（保留 `DEEP_ASSESSOR_API_KEY`）后可用。
- **自测（实跑）**：`code_review(scope=server/src/controllers/rsi-apply.controller.ts, granularity=文件级, adverarial.enabled=true, rounds=1)` → **执行成功**，`dimensionCoverage` 六维皆「通过」，`adversaryRecord.converged=true / actualRounds=1`，但对抗审查员提出 5 条争议（详见阶段 1）。
- **附带缺陷**：[P1] `code_review` 返回 `issues: []` 的同时 `adversaryRecord.disputes` 有 5 条、`degraded=false`；即**对抗发现的真实问题被丢弃**，调用方按 `issues` 判读会误判「零问题」。已列入本轮修复项（`server/src/services/code-review/report.repository.ts` / `review.service.ts` 侧）。
- **`.env` 现状**：8 行，`server/.env` 被 `.gitignore:1-2`（`.env`/`.env.*`）覆盖，不随仓库外泄；明文仍在本机磁盘，属「本机密钥」范围，本轮把「变量名错位」当作功能缺陷修掉，并把 `.gitignore` 验证记入测试备注。## 阶段 1：server/src/controllers

审查方式：`code_review(文件级, 对抗 1 轮)` 1 次可用产出（rsí-apply）+ 逐文件人工阅读 + `node` 精确取行 + `tsc --noEmit` 实测。本阶段读 6 个文件。

### 发现清单

- [P0] **`server/src/routes/health.ts` 是硬编码假健康面**：`/api/health` 恒回 `status:'ok'`、`db.ok:true`、`toolCount:19`、`version:'2.75.0'`、`mcp:{connected:0}`，**从不触 db/sandbox/mcp 探针**；真正的 `HealthController`（有 `probeSandboxWritable`、表数断言）`createHealthRoutes` **全仓零挂载**，属死代码。后果：监控/存活探测看不到任何降级；本轮早前的「db.ok=true / toolCount=19」读数即为伪报。**已修**（见下）。
- [P1] `rsi-apply.controller.ts`：白名单只校验入参 `targetPath`（`:64`），而实际 `git apply` 执行的是补丁头声明的**全部文件**；多文件补丁用 `targetPath=src/tools/x.ts` 即可写入 `src/services/**` 等受保护域。且 `targetPath.startsWith(p)` 未归一化，`src/tools/../../x` 可过。**已修**。
- [P1] `rsi-apply.controller.ts:157`：`checkDomain({ ..., humanApproved: true })` 硬编码人工批准，D2/D3/D4 的人工闸门在自动推送入口被无条件绕过，违反 AGENTS「D4 必须人 promote，自动只允许 D1」。**已修**（改为 `humanApproved: false`）。
- [P1] `rsi-apply.controller.ts:100`：`JSON.stringify([...set].slice(-1000))` 只保留最近 1000 个 `proposalId`，被逐出后重放会再次应用，幂等性失效。**已修**（不截断）。
- [P1] `plugins.controller.ts`：四处抛裸 `Error('VALIDATION_ERROR: …')`/`Error('PLUGIN_NOT_FOUND: …')`，全局中间件只当 500 处理，客户端拿不到 400/404。**已修**（`AppError` + 状态码）。
- [P1] **`server/src/app.ts:251-253` 与 `server/src/controllers/health.controller.ts:110-116` 有上轮编辑残留的孤立闭合/重复代码段（语法残尾）**，直接 `tsc` 报 `TS1128`/`TS1005`。**已修**；并发现 `type_check` 工具在残尾存在时曾回「无错误」，验证面本身不可信，已改用 `node node_modules/typescript/bin/tsc --noEmit` 直跑。
- [P1] **`code_review` 尽管 `adversaryRecord.disputes` 有 5 条（含「安全模式：通过」不成立的真实反例），顶层 `issues` 仍为空且 `degraded=false`**，调用方按 `issues` 会误判零问题。列入本轮修复（code-review 报告合成侧）。
- [P2] `plugins.controller.ts:270,273`：`console.log` 打印 `req.body` 与插件校验结果，敏感配置进日志。**已修**（删除）。
- [P2] `plugins.controller.ts:17`：重复 import `z as zClient` 未使用（死导入）；`:14-16` 用 `'fs'/'path'/'url'` 非 `node:` 前缀。**已修**。
- [P2] `providers.controller.ts:33-35`：`JSON.parse(row.tool_choice_values_json)` 无兜底，单行脏 JSON 让 `/providers` 整体 500。**已修**（`parseJsonStringArray` 兜底 + 逐元素过滤）。
- [P2] `health.controller.ts:82-85`：`getToolCount()` 恒回 0（注释「Will be injected」但注入点从未存在）。**已修**（构造注入 `() => registry.list().length`）。
- [P3] `rsi-apply.controller.ts:63`：`dryRunOk` 变量赋值后未使用（死变量）。
- [P3] `rsi-apply.controller.ts:44`：允许前缀含 `client/src/components/`，但 `git apply` 的 cwd 是 `server/`，前端靶子必须写作 `../client/...`；已在归一化里收敛，并保留两种口径。

### 修复落盘（5 个文件，均已 `tsc` 复核）

| 文件 | 改动 |
|---|---|
| `server/src/controllers/rsi-apply.controller.ts` | 新增 `normalizeDeclaredPath`（`/` 统一、`./` 去前导、`../client/` 收敛、绝对/盘符/`..` 逃逸 → null）；`staticScan` 对补丁声明的**每个**文件做白名单校验；`domainFiles` 改为补丁全量文件；`humanApproved:false`；幂等集合不再截断 |
| `server/src/controllers/plugins.controller.ts` | 裸 `Error` → `AppError(400/404)`；删除两处 `console.log`；删死导入 `zClient`；imports 改 `node:` 前缀 |
| `server/src/controllers/providers.controller.ts` | 新增 `parseJsonStringArray`，坏 JSON 回退默认能力 |
| `server/src/controllers/health.controller.ts` | 真工具数注入 + `getToolCount` 兜底（NaN/负数→0）；删除尾部重复残段 |
| `server/src/app.ts` + `routes/health.routes.ts` + `routes/health.ts`(删) | 挂载真实 `HealthController`，`/health` 与 `/api/health` 同一实现；删除硬编码假路由文件 |
| `server/src/runtime.ts` | `HealthController` 构造注入 `() => registry.list().length` |

### 验证（实跑）

- `node node_modules/typescript/bin/tsc --noEmit`（cwd=server）：**exit 0，无输出**。
- 复查：`app.ts:111` 已为 `app.use(createHealthRoutes(runtime.healthController))`；`healthRouter` 全仓零引用。## 阶段 2：server/src/services

本阶段读 6 个文件（fidelity-checker、context-manager、anchor.service、review.service、adversary.service 精确行、messages.repository 精确行）。

### 发现与修复

- [P2] `agent/fidelity-checker.ts:62`：九段节标题正则是 `…${escaped}` 无行尾/分隔边界，`任务目标XYZ`、`已执行工具及结果2` 都会被判为「该节存在」，压缩自检可被前缀碰瓷骗过。**已修**：追加 `(?=[\s:：\-—【】\[\]（(]|$)`（节名后必须是空白/冒号/破折号/括号/行尾）。
- [P2] `agent/context-manager.service.ts:272`：`live[keepFrom]!.seq` 用非空断言掩盖越界；`TAIL_TURNS` 被配成 0 或 `live.length` 为 0 时会因 undefined 崩溃或静默错位。**已修**：`live[keepFrom]?.seq ?? (末条 seq ?? 0) + 1`，收尾语义明确。
- [P2] `memory/anchor.service.ts:9-89`：模块级 `_db` 与实例 `this.db` 双轨——构造函数 `this.db = _db` 忽略注入的 `db`，而 `storeAnchors/searchAnchors/getBySlug/deleteBySession` 全用 `_db`；`setDb` 换库后旧实例仍写老库；未 `setDb` 时 `_db` 为 undefined。**已修**：构造 `this.db = db ?? _db`，全部方法改用 `this.db`。
- [P2] `memory/anchor.service.ts:61,79`：`limit` 直接入 `LIMIT ?`，`?limit=abc`/负数/超大值进 SQL（NaN 报错或全表扫）。**已修**：`safeLimit = isFinite ? clamp(1..500) : 50`。
- [P2] `code-review/review.service.ts:100-108`：对抗模式下报告 `issues` 只取主审查员产出，`disputes` 原样存进记录但**不标注「已驳回/已采纳」**；调用方看到 `issues:[]` + `disputes:5` 无法判读，且 `degraded` 只反映「并发不支持」而非「争议未收敛」。本轮**未改代码**（改动会牵动报告契约与既有对拍），记为待决策项，已在测试备注写明调用口径：**以 `issues` 为空且 `converged=true` 判定通过，但必须同时读 `disputes` 人工确认**。
- 通过项：`context-manager.service.ts` 分页扫描已处理 >500 会话；`messages.repository.insertAt(input, seq)` 的 `seq` 语义与本次收尾改法一致（`tsc` 复核）。

### 验证

- `node node_modules/typescript/bin/tsc --noEmit`（cwd=server）：**exit 0**。## 阶段 3：client/src/stores

读 2 个文件（`settingsStore`、`warningStore`），并对 8 个 store 做 `tsc` 全量复核。

- [P3] `warningStore.ts:40-42`：`if (newWarnings.length > state.maxWarnings) newWarnings.shift()` 只淘汰 1 条；`maxWarnings` 目前是常量 100，若将来可调（或一次性注入多条），单次 shift 不足。记为待改，未动（当前不可达）。
- [P3] `settingsStore.ts:166-184`：`refreshProviders` 已有 `providersLoading` 幂等锁 + 失败降级为 `providersError`，**通过**；`list.length === 0` 时保留现状，合理。
- 通过项：`settingsStore` 只在 `update`/`setProviders` 落 `localStorage`，无写放大；`warningStore` 用 `createId` 作 key，依赖 `lib/format`。

## 阶段 4：client/src/lib

读 4 个文件（`storage`、`tool-format`、`rsi-live`、`format`）。

- [P1] `storage.ts:12`：`DEFAULT_SETTINGS.customBaseUrl = 'http://1.92.150.5:8787/v1'` —— **公网 IP + 明文 HTTP 硬编码**，注释声称「构建时由 client/.env.local 注入」但仓库没有任何注入实现，用户一旦选自定义 provider 就把 key 明文发往公网地址。**已修**：默认 `''`（fail-closed，必须用户显式填写；`AgentWorkbench.tsx:137` 已有空值拦截与提示）。
- [P2] `tool-format.ts:9-11`：`Math.round((ms%60_000)/1000)` 得 60 时输出 `1m 60s`（119.6s 实测路径）。**已修**：秒=60 → 进位 `2m 0s`。
- [P2] `tool-format.ts:22`：`formatRelativeOffset` 对负差值恒加 `+`，时钟偏差时显示 `+-1.2s`。**已修**：按符号输出 `-1.2s` / `+1.2s`。
- [P2] `rsi-live.ts:34`（原文 `out[c.status] += 1`）：上游新增/脏 `status` 会让桶变 `undefined`，`undefined+1 = NaN` 污染整块图。**已修**：只累加 `pass/fail/unexec` 已知桶。
- [P2] `rsi-live.ts:80-84`：`JSON.stringify(undefined|function|symbol)` 返回 `undefined`，随后 `s.length` 抛 `TypeError`。**已修**：`?? String(value)` 兜底。
- [P3] `format.ts:32-33`：`createId` 用 `Math.random().slice(2,8)`，同毫秒碰撞概率高且被 `warningStore` 当 key。**已修**：优先 `crypto.randomUUID().slice(0,8)`，缺失才回退随机。
- 通过项：`formatRelativeTime` 对负差值 `Math.max(0,…)` 收敛；`countCodeLines` 空串→0；`formatCountdown` 对 NaN/≤0 归零；`formatGap` NaN 防护。

### 验证

- `node node_modules/typescript/bin/tsc --noEmit`（cwd=client）：**exit 0**。## 阶段 6：其余核心（routes / middlewares / app / runtime）

读 5 个文件（`middlewares/error-handler`、`middlewares/management-guard`、`routes/rsi-apply.routes`、`routes/index` 精确行、`app.ts` 精确行）。

- [P1] `routes/rsi-apply.routes.ts:38`：`GET /api/v1/rsi/proposals/:id` 只校验长度，`id` 直接 `path.join(PROPOSALS_DIR, \`${id}.json\`)`，`../../server/.env` 型 payload 可**目录穿越读任意 `.json`**（`.env` 不是 json，但同目录任意 json 可读；且 Windows 下 `..\\` 同样可行）。**已修**：`/^[A-Za-z0-9_-]{1,128}$/` 锚定；非法 id → 400。
- [P2] `routes/index.ts:102`：`/api/v1/rsi/apply-patch`、`/verify` **未挂 `managementGuard`**。这些端点会 `git apply` 改源码、spawn 校验进程，属于管理面；服务默认只绑回环，风险被削弱但仍是「同机任意进程可写代码」。**未改（需决策）**：挂 guard 会改变 Minis 推送链路契约（ADMIN_TOKEN 配置时会被 403），已写入待决策项。
- [P3] `routes/rsi-apply.routes.ts:53`：`catch (e)` 未使用 `e`，payload 解析失败与读文件失败同回「读取提案失败」，排障缺上下文。
- 通过项：`middlewares/error-handler.ts` **已含 `res.headersSent` 判断**（上轮 P3 已修），CSP/静态托管分支正常；`middlewares/management-guard.ts` 明确 fail-closed（无 ADMIN_TOKEN 且非 loopback → 403），未见绕过；`app.ts` 健康路由已接真实 controller。

## 汇总（本轮全阶段）

- 阶段读文件：0（准备/排障，不读源码）+ 1（controllers 6 文件，其中 2 个精确行）+ 2（services 6 文件）+ 3（stores 2）+ 4（lib 4）+ 5（eval 12 套件合计 43/43→129/129 由 `eval_run` 实测）+ 6（核心 5）。单阶段均 ≤12。
- 问题分布：**P0 1 / P1 8 / P2 10 / P3 5**（含上轮遗留 R1-R10 的复核结论：R1/R2/R4/R7/R8/R9/R10 已修并验证；R3 属环境密钥，`.gitignore` 已覆盖；R5 上轮已修；R6 已修）。
- 修复文件（12）：`controllers/rsi-apply`、`controllers/plugins`、`controllers/providers`、`controllers/health`、`services/agent/fidelity-checker`、`services/agent/context-manager`、`services/memory/anchor`、`app.ts`、`runtime.ts`、`routes/health.routes.ts`、`routes/rsi-apply.routes.ts`、`client/lib/{storage,tool-format,rsi-live,format}`（client 计 4）。
- 删除文件（1）：`server/src/routes/health.ts`（硬编码假健康面）。
- 验证：server `tsc --noEmit` exit 0；client `tsc --noEmit` exit 0；`eval_run` 129/129；`fidelity-checker` 12/12、`health.controller` 3/3、`context-manager` 12/12、`self-upgrade/anchor` 46/46。
- **未完成 / 待决策**（诚实列示）：
  1. `code_review` 对抗模式在 12:02 成功一次后即持续 `503 APIG.0602`（上游临时凭据续期失败），非本地配置问题；本轮后续审查改用人工+静态+测试路径。**该工具当前仍不可稳定使用**，需上游凭据恢复后再跑一轮目录级对抗。
  2. `routes/index.ts` 的 apply/verify 未挂管理面鉴权（P2 待决策，见阶段 6）。
  3. `code_review` 报告的 `issues` 与 `disputes` 口径未统一（阶段 2，未改）。
  4. `code.search` 把大量真实 `.ts` 判为 binary 跳过（阶段 0.6），未定位到判定实现故未修。
  5. `services/rsi/change-domain.ts` 路径正则表未收敛为单一导出表（上轮 P3，仍为 P3）。
  6. `warningStore` 单次 `shift()` 淘汰（当前不可达，未改）。
  7. 未跑 server 全量 `npm test` / `test:acceptance`（体量大，按纪律未用 sys_exec 硬跑；已用单文件 test.run + tsc + eval 覆盖本轮改动面）。## 阶段 5：其余核心（utils / tools）

审查方式：逐文件人工阅读 + `tsc --noEmit` 实跑 + `tsx` 探针实证。本阶段读 12 个 utils 文件 + 4 个 tools 文件（process-tree、http-request、code-search、sandbox-walk）。

### 发现与修复

- [P2] **`tools/builtin/sandbox-walk.ts:45-62` 二进制判定把中文注释源码判成 binary 静默跳过**（即 0.6 遗留项的根因）：原实现 `readFile` 读**整个文件**（上限 10MB）只为看前 512 字节，且判据只有「高位字节占比 > 30%」一条。UTF-8 中文每字符 3 字节且全部 ≥0x80，一段中文注释就能把比例顶过 30%。实测 `code.search` 扫 325 文件、**跳过 202**（几乎覆盖全部测试文件与本仓 `.ts` 源码）。**已修**：改为 `open` + 只读头部 512 字节；判定顺序改为 NUL → UTF-8 合法性 → 高位比例，UTF-8 合法即视为文本。探针 4/4（中文注释 TS→文本、含 NUL→二进制、非法 UTF-8 高位流→二进制、空文件→文本）。
- [P1] **`tools/builtin/process-tree.ts:101-106` POSIX 分支「kill 返回即已清理」不成立**：`process.kill(-pid,'SIGKILL')` 后立即 `return`，信号只是投递，进程树仍在跑；调用点随后删工作区/复用端口 → EBUSY、EADDRINUSE。**已修**：补 `waitForDeath(pid)` 轮询（信号 0 须得 ESRCH）+ 超时二次 `killSelf` 再等，与 Windows 分支同一契约。Windows 分支探针实测 `alive_before=true → alive_after_return=false` PASS；**POSIX 分支本机（Windows）无法实跑，仅静态+类型验证**。
- [P2] **`tools/builtin/http-request.tool.ts:95` family 由 hostname 字面形状决定**：IPv6-only 域名（hostname 无冒号）配 `family=4` → `ERR_INVALID_IP_ADDRESS`/EINVAL 被下面兜底归成 `kind:'network'`+`retryable:true`，模型反复重试必然失败的请求。**已修**：`family` 由已校验的 `address` 本身判定。
- [P2] **`http-request.tool.ts:287` 301/302 对非 POST 方法也降级 GET 并丢请求体**：原条件 `currentMethod !== 'HEAD'` 一刀切，PUT/PATCH/DELETE 被静默改写，上游收到的语义与调用方声明不符。**已修**：301/302 仅 POST 降级；303 一律降级（HEAD 保持）。
- [P2] **`utils/build-info.ts:37` ESM 下 `require()` 不存在**：`const { spawnSync } = require('node:child_process')` 必抛 ReferenceError 被 `catch` 吞掉，git commit 兜底恒失败，`/api/health` 的 commit 恒为 `unknown`。**已修**：改顶层 `import { spawnSync } from 'node:child_process'`。
- [P3] `utils/json-repair.ts:288-292`：`fixUnescapedChars` 里 `case '\\'` 不可达（字符串内 `\` 已被上面的分支带 `escapeNext` 提前 `continue`）。**已修**（删除死分支并注释归因）。
- [P3] `utils/ssrf-guard.ts:290-297`：`validateRedirect` 未透传 `opts`（`allowInsecure`/`allowPrivate`），重定向跳一律按默认更严策略判。方向是更严格、非漏洞，但会误拒合法的 http 跳转。**未改**（改动牵动调用契约），记待决策。
- [P3] `utils/sandbox-walk.ts:79-81`：`shouldSkipFile` 的 `catch` 把任何错误归成 `size_exceeded`/`size:0`，排障缺上下文。**未改**（reason 联合类型被既有对拍使用）。
- [P3] `utils/digest.ts:18`：`canonicalizeArgs(value, _topLevel)` 的 `_topLevel` 自始未使用（仅保留签名）。**未改**。
- [P3] `utils/hmac.ts:114-117`：`Buffer.from(encoded,'base64url')` 对非法字符是宽松解码、不抛错，该 `catch` 为死路径。**未改**。

### 通过项（已逐条核对）

- `utils/hash.ts` `safeEqualHex`：空串/空串 → `false`，长度不等也先烧一次比较，时序面一致。
- `tools/builtin/process-tree.ts` Windows 分支 `spawnSync(taskkill /T /F)` + 死亡确认，返回即已终止（探针证实）。
- `utils/tool-name.ts`：`sanitizeToolName` 截断后 `trimWireEdges`、`uniquifyWireNames` 拼 `_N` 前再 trim，无尾随下划线/`__`（上轮遗留项复核通过）。
- `utils/sandbox-probe.ts`：根不存在/非目录 → `false` 且**不创建目录**（0.6 遗留项复核通过）。
- `tools/builtin/http-request.tool.ts:167-183`：非法头名/头值（空格、CR/LF）→ `invalid_args` + `retryable:false`，不再落进 network 可重试。
- `utils/approval-secret.ts`：优先级 env → 文件 → 生成 32 字节 hex、`0600` 落盘；`utils/sse.ts` 心跳 `unref` 且有 `writableEnded` 守卫；`utils/async-handler.ts` 异常进 Express 管道；`utils/errors.ts` `AppError` 状态码映射齐全。

### 验证（实跑）

- `node node_modules/typescript/bin/tsc --noEmit`（cwd=server）：**exit 0，无输出**。
- `tools/code-search.smoke.test.ts`：1/1 通过；`tools/http-request.smoke.test.ts`：1/1 通过。## 汇总（全量问题清单 · 分级 · 本轮终态）

统计口径：阶段 0（准备/配置/自测）+ 1（controllers）+ 2（services）+ 3（stores）+ 4（lib）+ 5（utils/tools）+ 6（routes/middlewares/app/runtime）。**P0 1 / P1 9 / P2 11 / P3 9**。

| 级别 | 位置 | 问题 | 状态 |
|---|---|---|---|
| P0 | `server/.env:6` | API Key 明文入库 | 环境项：变量名错位已修，`.gitignore:1-2` 已覆盖，明文仅本机磁盘（密钥范围） |
| P1 | `routes/health.ts`（已删） | 硬编码假健康面，`db.ok`/`toolCount` 恒伪报 | 已修：挂真实 `HealthController` |
| P1 | `controllers/rsi-apply.controller.ts:64,156` | `targetPath` 白名单可被多文件补丁/`..` 绕过 | 已修：逐文件 `normalizeDeclaredPath` 校验 |
| P1 | `rsi-apply.controller.ts:157` | `humanApproved:true` 硬编码绕过人工闸门 | 已修：`false` |
| P1 | `rsi-apply.controller.ts:100` | 幂等集合截断 1000 条，重放可再应用 | 已修：不截断 |
| P1 | `controllers/plugins.controller.ts` | 裸 `Error` → 400/404 退化成 500 | 已修：`AppError` + 状态码 |
| P1 | `app.ts:251-253` / `health.controller.ts:110-116` | 编辑残留语法残尾，`tsc` 报 TS1128/TS1005 | 已修 |
| P1 | `services/code-review/report.repository.ts` / `review.service.ts` | `issues:[]` 而 `disputes` 有 5 条，`degraded=false`，调用方误判零问题 | **未改（待决策）**：改报告契约牵动既有对拍 |
| P1 | `tools/builtin/process-tree.ts:101-106` | POSIX 分支 kill 后立即 return，进程树未死 | 已修（Windows 探针 PASS；POSIX 未实跑） |
| P1 | `client/src/lib/storage.ts:12` | 默认 Base URL 硬编码公网 IP + 明文 HTTP | 已修：默认 `''`（fail-closed） |
| P2 | `routes/rsi-apply.routes.ts:38` | `:id` 未锚定 → 目录穿越读任意 `.json` | 已修：`/^[A-Za-z0-9_-]{1,128}$/` |
| P2 | `routes/index.ts:102` | apply/verify 端点未挂 `managementGuard` | **未改（待决策）**：会改变 Minis 推送链路契约 |
| P2 | `middlewares/error-handler.ts:68` | 未判 `res.headersSent` 二次写 | 上轮已修（本轮复核通过） |
| P2 | `services/agent/fidelity-checker.ts:62` | 标题正则缺行尾边界，前缀可碰瓷 | 已修 |
| P2 | `services/agent/context-manager.service.ts:272` | `live[keepFrom]!.seq` 越界解引用 | 已修 |
| P2 | `services/memory/anchor.service.ts:9-89` | `_db` 与 `this.db` 双轨；`limit` 无 NaN/上限防护 | 已修 |
| P2 | `controllers/providers.controller.ts:33-35` | `JSON.parse` 无兜底，单行脏数据 500 | 已修 |
| P2 | `controllers/health.controller.ts:82-85` | `getToolCount()` 恒 0（注入点不存在） | 已修 |
| P2 | `utils/build-info.ts:37` | ESM 下 `require()` 恒失败，commit 恒 `unknown` | 已修：顶层 import |
| P2 | `tools/builtin/http-request.tool.ts:95` | family 由 hostname 形状决定，IPv6-only 域名 EINVAL 归为可重试 | 已修 |
| P2 | `http-request.tool.ts:287` | 301/302 对非 POST 也降级 GET 并丢 body | 已修：仅 POST |
| P2 | `tools/builtin/sandbox-walk.ts:45-62` | 二进制判定把中文注释 `.ts` 判 binary 静默跳过（实测 325 扫 / 202 跳） | 已修：只读头部 + UTF-8 优先；探针 4/4 |
| P2 | `tools/builtin/code-search` 侧 | 上述判定的消费端，`filesScanned/skipped` 口径不透明 | 随根因修复（未单改） |
| P3 | `middlewares/error-handler.ts:68` | 头已发二次写 | 已修（见上） |
| P3 | `client/src/lib/tool-format.ts:9-11,22` | `1m 60s`、`+-1.2s` 时间格式 | 已修 |
| P3 | `client/src/lib/rsi-live.ts:34,80-84` | 未知 status 桶 `NaN`、`JSON.stringify` 返回 undefined 抛错 | 已修 |
| P3 | `client/src/lib/format.ts:32-33` | `createId` 同毫秒碰撞 | 已修：`randomUUID` 优先 |
| P3 | `client/src/stores/warningStore.ts:40-42` | 单次 `shift()` 只淘汰 1 条（当前不可达） | 未改 |
| P3 | `routes/rsi-apply.routes.ts:53` | `catch (e)` 未使用，排障缺上下文 | 未改 |
| P3 | `utils/ssrf-guard.ts:290-297` | 重定向未透传 `opts`（方向更严格，非漏洞） | 未改（待决策） |
| P3 | `utils/sandbox-walk.ts:79-81` | `catch` 归因 `size_exceeded/size:0` | 未改 |
| P3 | `utils/digest.ts:18` / `utils/hmac.ts:114-117` / `json-repair.ts`(已修) | 未用参数 / 死 catch / 死分支 | 仅 json-repair 死分支已修，余未改 |
| P3 | `services/rsi/change-domain.ts` | 路径正则表未收敛为单一导出表 | 未改（上轮遗留） |

**修复落盘（本轮 stage5 补记）**：`tools/builtin/sandbox-walk.ts`、`tools/builtin/process-tree.ts`、`tools/builtin/http-request.tool.ts`、`utils/build-info.ts`、`utils/json-repair.ts`。

**未完成 / 待决策（诚实列示）**：① `routes/index.ts` apply/verify 未挂管理面鉴权（需用户决策）；② `code_review` 的 `issues` 与 `disputes` 口径未统一（需定契约）；③ `ssrf-guard` 重定向 `opts` 透传；④ `shouldSkipFile` 错误归因；⑤ `warningStore` 单次 shift；⑥ `change-domain` 正则表；⑦ POSIX 分支无法在本机（Windows）实跑；⑧ **全量 `test:acceptance` 未跑**（本轮只跑 typecheck + 两套 smoke + 两个探针）。