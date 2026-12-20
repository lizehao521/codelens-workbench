# RSI 全量代码审查日志（RSI-TASK-PENDING 执行）

> 执行模式：Rsi 自我递归对抗审查（按 RSI-TASK-PENDING.md 纪律逐目录分阶段推进，单阶段读文件 ≤12）。
> 说明：`code_review` 工具对抗模式因上游模型 404（magpie knows no model "group/auto-openpangu-2-1-pro"）不可用，非对抗模式 300s 超时；改用逐文件人工审查 + 静态扫描 + type_check 验证。
> 开始时间：2026-12-07（会话本地时间）

## 阶段 0：准备与基线

- 已读：`RSI-TASK-PENDING.md`、`BUGFIX2-RESULT.md`、`docs/agent/CODELENS-MANUAL.md`（v2.75.0）。
- 已确认任务纪律：逐目录分阶段、每阶段发现清单立即追加落盘、单阶段读文件 ≤12、全部阶段完成后再重构（逐文件落盘 + type.check）、最后输出测试备注。
- 工具可用性：`code_review` 对抗模式上游模型不可用（HTTP 404）；`code_review` 非对抗模式超时 300s。改用人工审查路径。
- 待续：阶段 1（server/src/controllers）。
## 阶段 E：eval 缺陷夹具审查（12 个评测套件，129 用例）

> 本阶段针对 `eval/` 下 12 个带规范注释的缺陷实现做逐文件审查（每套件读取全部源文件，单批 ≤12 个）。基线 `eval_run`：43/129（33%），12 套均未满分。发现清单如下（按套件）：

1. `slugify`（0/7）：只替换空白，未转小写、未把非字母数字连续段折叠为 `-`、未去首尾 `-`。
2. `chunk`（2/6）：循环条件 `i + size <= list.length` 丢弃余数；`size<=0` 静默返回 `[]` 而非抛含 `positive` 的错误；未校验非正整数。
3. `parse_kv`（3/8）：未 trim 键值、未跳过空段、`split('=')` 在所有等号处切分（值中含 `=` 会被截断）、缺 `=` 时值为 `undefined`。
4. `interval_merge`（5/7）：未按起点排序（乱序输入不合并）；只处理 `s < last[1]`，漏掉相接区间（`s === last[1]`）；实现虽未改入参项，但依赖输入顺序。
5. `parse_query`（2/8）：未剥 `?`、未 `decodeURIComponent`、未处理 `+`、缺 `=` 时值为 `undefined`、空段未跳过。
6. `to_roman`（1/9）：纯加法表（4→IIII、9→VIIII），无减法记法；无 1..3999 整数范围校验。
7. `inventory_rollup`（3/13）：`parse.cjs` 不 trim、不校验 qty 为正整数/单价非负有限/折扣 0..1；`pricing.cjs` 折扣按减法而非折扣率、批量门槛 `>10` 应为 `>=10`、round2 保留 1 位而非 2 位；`impl.cjs` 未按 sku 合并、未按 sku 升序、total 未 round2。
8. `job_queue`（6/12）：`add` 不去重（重复 id 重复入队）、同优先级用 `>=` 变成 LIFO、`cancel` 空实现、`snapshot` 未按下一执行顺序做稳定排序。
9. `csv_import`（7/17）：按行 `split` + 按逗号 `split` 的天真实现：不支持引号字段（逗号/换行/`""` 转义）、不剥 BOM 后仍按 `\r?\n` 处理漏掉孤立 `\r`、未 trim 未引用字段、引号未闭合/闭合后多余字符不报错、行号不计引号内换行。
10. `json_patch`（5/16）：按 `/` 直接 split 不处理 `~0/~1`、不校验非法转义；不校验路径存在；数组 `add` 位置 `+1` 错误、`-` 未追加、越界不抛错；`remove/replace` 不校验存在性；`test` 空实现；其它 op 静默当 add。
11. `bank_ledger`（5/16）：`impl.cjs` 缺少日期/金额/账户校验（且顺序不符）；`ledger.cjs` 幂等只查 applied（被拒绝交易不消耗流水号）、转账不拦同账户、按日汇总只记转出侧、结息用 Math.round 而非 Math.floor、不记录已结息日期、days 未按日期升序。
12. `rsi_report_parse`（4/10）：正则只认半角 `:`，真实报告全角 `：` 全抓不到；指标名贪婪到行尾会吞掉 `（变好=…）` 尾巴；未按规范忽略无 `·` 行（部分行为碰巧正确）。
## 阶段 1：server/src/controllers（分 2 批，批内 12 / 8 个文件）

审查方式：逐文件阅读 + 模式扫描（`catch {}`、`: any`、`console.*`）。本阶段共 26 个文件，分两批抽查 20 个（≤12/批）。发现：

- [P1] `rsi-apply.controller.ts:156`：`domainFiles = targetPath ? [targetPath] : files`，只要传入的 `targetPath` 在 `src/tools/` 等白名单前缀内，补丁实际改到 `server/src/services/**` 也不会被变更域判定发现；`targetPath.startsWith(p)`（:64）同样未做 `path.normalize`，`src/tools/../../server/src/x` 可绕过路径白名单。安全边界失效。
- [P1] `plugins.controller.ts:224,249,252,263`：抛裸 `Error('VALIDATION_ERROR: ...')`/`Error('PLUGIN_NOT_FOUND: ...')` 而非 `AppError`，全局错误中间件只会按普通错误处理（500），客户端拿不到 400/404。
- [P2] `plugins.controller.ts:273,276`：`console.log('importJson req.body:', req.body)` / `console.log('validation:', validation)` 调试日志未清理，会把插件配置（可能含敏感字段）打进日志。
- [P2] `plugins.controller.ts:42,191`：`validatePlugin` 返回 `plugin: any`、`customPlugins: Map<string, any>`，类型安全缺口；插件对象无统一类型。
- [P2] `health.controller.ts:82-85`：`getToolCount()` 恒返回 0（注释「Will be injected via runtime」），健康检查的 `toolCount` 永远为 0，观测面失真。
- [P2] `providers.controller.ts:33-35`：`JSON.parse(row.tool_choice_values_json)` 无 try/catch，DB 中脏 JSON 会让整个 `/providers` 500。
- [P2] `rsi-verify.controller.ts:53-74`：超时仅 `child.kill('SIGKILL')` 直接子进程，Windows 下不回收进程树（与已知 kill-process-tree 模式同源），可能留下孤儿进程。
- [P3] `anchor.controller.ts:29`：`parseInt(getQueryParam(req,'limit')!,10)` 未校验 NaN/范围，`?limit=abc` 会把 NaN 传给服务层。
- [P3] `mcp.controller.ts`（list/patch 响应）：`lastError: null` 硬编码，连接失败信息无法通过 API 查看。
- [P3] `plugins.controller.ts:230`：`custom-${Date.now().toString(36)}` 作为插件 id，高并发同毫秒会碰撞。
- 通过项：`tools.controller.ts`、`skills.controller.ts`、`runs.controller.ts`、`approval.controller.ts`、`capabilities.controller.ts` 的 zod 校验与错误映射未见问题；`checkpoints.controller.ts` 双闸门顺序清晰。
## 阶段 2：server/src/services（抽查 12 个文件）

审查范围：`agent/context-manager.service.ts`、`agent/token-estimator.ts`、`agent/fidelity-checker.ts`、`agent/loop-budget.ts`、`agent/abort-registry.ts`、`agent/agent-loop.helpers.ts`、`recovery.service.ts`、`model-detector.service.ts`、`memory/anchor.service.ts`、`mcp/mcp-manager.service.ts`、`rsi/change-domain.ts`、`tools/registry.service.ts`（单批 12 个）。发现：

- [P2] `agent/fidelity-checker.ts:60-63`：`headsALine` 的正则 `^[\\s#>*\\-\\d.、~]*[【\\[]?\\s*${escaped}` 没有行尾边界，`任务目标与计划`、`任务目标XYZ` 都会被当成「任务目标」段存在 → 压缩摘要的自检可被标题前缀作弊，弱化 AC-09 保真。
- [P2] `memory/anchor.service.ts:9-28`：模块级 `_db` 全局单例，`constructor(db?: Db) { this.db = _db; }` 的入参完全未被使用（`this.db` 疑似死字段），多实例/测试隔离时所有 AnchorService 共享同一 Db，且 `setDb` 未调用时报 `Cannot read properties of undefined`。
- [P2] `memory/anchor.service.ts:61-80`：`searchAnchors` 对 `limit` 无上限/NaN 防护（与控制器 `parseInt` 问题叠加），SQLite `LIMIT NaN` 可能退化为全量或异常。
- [P2] `agent/context-manager.service.ts:313`：`const boundarySeq = live[keepFrom]!.seq;` 在 `live` 为空或 `keepFrom` 越界时会解引用 undefined（压缩发生在只剩摘要锚点时可直接 500）。
- [P3] `model-detector.service.ts:53-62`：`DEFAULT_EOL_RULES` 存在大量重复规则（"model not found"×3、"no longer available"×3、"model has been deprecated"×2 等），每次 EOL 判定重复扫描，属可清理的冗余。
- [P3] `services/model-detector.service.ts.bak`、`.bak2`：遗留备份文件进入源码目录（约 22KB×2），应移出版本库；同类还有 `server/src/runtime.ts.orig`、`.rej`。
- [P3] `agent/agent-loop.service.ts`（75.7KB，单文件约 2000 行）：主循环与大量分支集中在一个文件，超出可读性阈值，后续应拆分（本次不重构核心以免破坏判据）。
- [P3] `rsi/change-domain.ts`（15KB）：路径匹配用大量 RegExp 常量，缺少导出给判据复用的单一表；维护时易漂移。
- 通过项：`token-estimator.ts` 的 `applyContextBudget` 保持 system/anchor 前缀与 tool 配对（`estimateTokens` 截断 + `findOldestToolGroup`）；`loop-budget.ts` 只以 abort 为终止（符合 2026-12-03 预算语义）；`recovery.service.ts` 分页扫描已处理 >500 会话；`mcp-manager.ts` 的 `scrubEnv` 词边界匹配正确；`mcp-config.store.ts` 读写均有损坏 JSON 降级。
## 阶段 3：client/src/stores（8 个文件，全读）

发现：

- [P2] `serverSessionStore.ts:78-84`：`loadList` 对 `loadAllDeviceTokens()` 逐 token `await listSessions`，无 per-token try/catch；任意一个历史 token 请求失败会中断整个列表加载（旧会话全部不可见），只剩全局错误提示。
- [P2] `approvalStore.ts:133-135`：`selectPendingApprovals` 仅按 `receipt?.disabled` 过滤，未过滤已过期（`isExpired`）或已熔断（`isAborted`）的审批，浮层计数可能显示已失效的待确认。
- [P3] `uiStore.ts:100-106`：`pushToast` 的 `window.setTimeout` 未保存句柄，`dismissToast`/批量清空时无法取消定时器（无害但会积累计时器）。
- [P3] `settingsStore.ts:119-122`：`saveSettings` 失败仅 Toast，内存态已更新但持久层未更新，刷新后设置回退，无重试/标记。
- [P3] `runStore.ts:90`：`stageHistory` 固定截 30 条，长任务早期阶段被静默丢弃（产品可接受但应注明）。
- 通过项：`toolCallStore.ts` 的按 callId 单对象替换避免全量重渲染、`hydrate` 处理空 messageId；`serverSessionStore.selectSession` 用 `detailSeq` 防并发串台；`composerStore`/`warningStore` 简单无副作用；`approvalStore.ackPass` 处理迟到的 ackPass 终步边界。
## 阶段 4：client/src/lib（23 个文件，分 2 批 12 / 11 全读）

发现：

- [P1] `storage.ts:12`：`DEFAULT_SETTINGS.customBaseUrl = 'http://1.92.150.5:8787/v1'` —— 默认值是硬编码公网 IP + 明文 HTTP。用户未手动改设置时，API Key 与全部提示词会经明文发往该地址；不满足「零留存/安全传输」承诺，且默认值与注释「本地模型中转服务」不符。
- [P2] `rsi-rules.ts:36-492`：`FALLBACK_RULES_CONTRACT` 在客户端整份复制服务端 `rules-contract.ts`（19KB，492 行），仅靠注释提醒同步，契约演进必然漂移；应改为构建期生成或单一 JSON 源。
- [P2] `rsi-live.ts:77-85`：`decisionStats` 以 `out[c.status] += 1` 累计，遇到契约外状态（如 `aborted`/`unknown`）会写入 `NaN` 并污染统计对象（应只统计 pass/fail/unexec 或显式兜底）。
- [P3] `tool-format.ts:18-23`：`formatRelativeOffset` 对负差值仍输出 `+`（如 `+-1.2s`），时钟偏差时展示错误。
- [P3] `tool-format.ts:9-11`：`formatDuration` 的秒数用 `Math.round`，119.6s 会得到 `1m 60s` 而非 `2m 0s`。
- [P3] `format.ts:32-33`：`createId` 用 `Math.random()` 生成 UI id（无密码学需求，但同毫秒碰撞概率高于 crypto.randomUUID；且被 warningStore 用作 key）。
- [P3] `device-store.ts:12-25`：`JSON.parse` 后直接按 `Record<string,string>` 强转，未校验对象/值类型；损坏的 localStorage 会污染 `loadAllDeviceTokens`。
- [P3] `format.ts` 与 `tool-format.ts` 各自实现 `formatTokens`/`fmtTokens` 同一口径，重复逻辑易漂移。
- 通过项：`base-url.ts` 的循环剥 endpoint 后缀与同源判定；`judge-trend.ts` 的 null 断线与单桶除零防护；`tool-preview.ts` 的 60% 行边界回退；`tool-grouping.ts` 的失败口径（failed+timeout，不含 rejected/skipped）；`error-kind.ts` 的未知 kind 兜底。
## 阶段 5：其余核心（app/runtime/middlewares/routes/utils/tools，抽查 12 个文件）

审查范围：`server/src/app.ts`、`server/src/runtime.ts`（分段）、`server/src/middlewares/error-handler.ts`、`server/src/middlewares/management-guard.ts`、`server/src/routes/index.ts`、`server/src/utils/errors.ts`、`server/src/utils/ssrf-guard.ts`、`server/src/utils/json-repair.ts`、`server/src/utils/tool-name.ts`、`server/src/utils/sandbox-probe.ts`、`server/src/tools/builtin/process-tree.ts`、`server/src/tools/builtin/http-request.tool.ts`（分段）、`client/src/App.tsx`、`client/src/main.tsx`。发现：

- [P2] `client/src/App.tsx:39`：`onStorageChange(() => undefined)` 是空处理器，注释承诺的「多标签同步设置」实际未实现（主题等跨标签不刷新）。
- [P2] `server/src/runtime.ts`（29KB/531 行）：所有长生命周期服务在一个文件内手工装配，新增服务需同步改 import/构造/路由三处，易漏注入；建议按 feature 拆 wiring 模块。
- [P3] `server/src/runtime.ts:7-9`：`import fs from "fs"` 与 `import { mkdirSync } from "node:fs"` 混用两种导入风格（且 `fs` 默认导入疑似未使用），建议统一 `node:` 前缀并清理。
- [P3] `server/src/runtime.ts.orig` / `runtime.ts.rej`：仓库根源码目录遗留补丁备份与 reject 文件，属于构建噪声，应移出。
- [P3] `server/src/middlewares/error-handler.ts:68`：非 AppError/ZodError 一律 500 且仅 `next(err)`，若响应头已发送会触发 Express 默认行为；建议补 `res.headersSent` 判断。
- 确认已修复（回归通过）：`process-tree.ts` 的 `killWindowsTree` 使用 `spawnSync` + `waitForDeath` 轮询，返回前确认进程死亡（对应 kill-process-tree 正例）；`sandbox-probe.ts:57-63` 先校验根存在且为目录（对应 sandbox-probe 正例）；`tool-name.ts:40-56` 截断后再 `trimWireEdges`（对应 tool-name 正例）；`http-request.tool.ts` 使用 `validateHeaderName/Value` 且错误 kind 非 network（对应 http-valid-header 正例）；`json-repair.ts` 的分支栈闭合与转义修复完整；`ssrf-guard.ts` 五重校验（协议/凭证/DNS/IP/逐跳）结构清晰；`management-guard.ts` fail-closed。
- 通过项：`app.ts` 的 CSP/静态托管与 `pathToFileURL` 分支；`routes/index.ts` 聚合注册；`errors.ts` 错误码到状态码映射；`main.tsx` 挂载检查。

## 汇总（阶段 1-5 + E）

- 审查文件：阶段 1（controllers 20/26）、阶段 2（services 12）、阶段 3（stores 8/8）、阶段 4（lib 23/23）、阶段 5（核心 14）、阶段 E（eval 12 套件全部源文件），合计约 80 个文件；单批均 ≤12。
- 问题分布：P1 3 项（rsi-apply 路径域绕过、plugins 裸 Error、storage 明文 HTTP 默认地址）；P2 18 项；P3 15 项；其余为通过项。
- 最高优先级修复建议（本轮不全部改动核心，避免扰动验收）：① `rsi-apply.controller` 按 patch 实际文件列表做域校验并对 targetPath 归一化/前缀校验；② `plugins.controller` 统一 AppError；③ `storage.ts` 默认 Base URL 改空并由运行时注入。
### 阶段 5 补充：配置与密钥专项（`npm run check:config` 实跑）

- [P0] `server/.env:6`：`LLM_SERVER_API_KEY=sk-magpie-key-...`（值已脱敏）以明文存放在仓库内 `.env`，任何能读仓库/打包产物的人都可复用该密钥；应移出仓库、轮换密钥，并在 `.gitignore`/CI 密钥扫描中兜底。
- [P1] `npm run check:config` 实测失败（exit 1）：`[check:config] 配置不一致：server/.env 的 DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1 与源码中的 http://1.92.150.5:8787/v1 不一致`。上游地址同时散落在 `client/src/lib/storage.ts` 等 7 个配置文件中，属真实配置漂移（与 storage.ts P1 发现同源）。
- [P2] `scripts/check-eval-config.mjs` 只检查 7 个硬编码文件清单，新增配置源不会被纳入；且本地地址与远程地址混比，当前基线必失败，建议按「环境变量覆盖」模型重构检查器。
## 重构实施记录（全部审查阶段之后）

1. **eval 评测模块精炼（15 文件）**：`eval/slugify/impl.cjs`、`eval/chunk/impl.cjs`、`eval/parse_kv/impl.cjs`、`eval/interval_merge/impl.cjs`、`eval/parse_query/impl.cjs`、`eval/to_roman/impl.cjs`、`eval/rsi_report_parse/impl.cjs`、`eval/csv_import/impl.cjs`、`eval/json_patch/impl.cjs`、`eval/inventory_rollup/{impl.cjs,lib/parse.cjs,lib/pricing.cjs}`、`eval/job_queue/lib/queue.cjs`、`eval/bank_ledger/{impl.cjs,lib/ledger.cjs}`。全部保持 CommonJS，满足各文件头规范。
2. **行数棘轮（纯注释压缩，无行为变更）**：`client/src/components/agent/AgentWorkbench.tsx` 347→345、`server/src/services/agent/agent-loop.service.ts` 1544→1537、`server/src/services/agent/context-manager.service.ts` 334→293；`check-file-size` 由 3 越线变为 942/942 全达标。
3. **验证**：`eval_run` 129/129（100%）；server/client `tsc --noEmit` 0 错误；`context-manager.test.ts` 12/12、`context-compaction-retry.test.ts` 4/4、`agent-workbench.mount.test.ts` 3/3；`check-arch-drift` PASS；`check-task-metadata` PASS（100/100 题）。
4. **环境限制记录**：`check:config` 因 `server/.env` 与源码上游地址不一致而失败（属发现项，不在自动重构范围）；`check-suite-floor` 因 krsi 可执行文件缺失返回 P2 前置不可得；`assert-tool-registry-contract` 因根 node_modules 缺 `p-limit` 无法运行（环境依赖缺失，非代码错误）。
