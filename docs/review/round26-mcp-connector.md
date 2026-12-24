# 轮 26 · MCP 连接器契约面收口（视图诚实化 + enabled 语义落地）· 混合模式（诊断 → 2a 修复/增强）

> 轮次：26（2026-12-22）· 协议：v4 第 6 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md`（轮 25 版）② 基线：typecheck ✓、全量 **479 文件 / 1472 suites / 3855 用例全绿**（既有红 0）③ 轮次/靶区自主确定 ④ 模式 混合 ⑤ 四拍 ⑥ 收尾更新账本 + 对账。
> 靶区（自主确定）：**MCP 连接器（`services/mcp/*` + `controllers/mcp.controller.ts` + `routes/mcp.routes.ts`）契约面** ——
> 　视图三字段恒假（`lastError` 恒 null / `connectedAt` 恒「此刻」/ `status` 两态且 `connecting`·`failed` 不可达）、
> 　`connect` 在视图里伪造 `enabled: true` 而 store 仍 false、`PATCH enabled=false` 与 openapi 契约「会断开并摘工具」不符。
> 选靶依据：轮 1-25 靶区已覆盖 rsi / judge / 网关 / 审批链 / agent / post-sync-verify / scripts / proactive / utils /
> 　governance / memory / artifacts / middlewares / 持久化 / fullstack-adapt / code-review / 死导出 / 配置消费面；
> 　**MCP 连接器（5 个 `services/mcp/*` 模块 + controller + routes + 6 端点）从未作为靶区**（全日志只在轮 25 被
> 　「心跳配置接线」擦到一行 `runtime.ts:386`）。全量核对：`--refs`/日志检索 `mcp-manager` `mcp-tool-adapter` `mcp-autoconnect` = 0 命中；
> 　`mcp-connector.test.ts` 等 4 份判据（protected）均覆盖 manager/adapter/schema，**controller 的视图与 enabled 语义 0 判据**。
> D 节复核（D-01..D-05）：轮 21 裁决、轮 22-25 复核维持；本轮巡检仍无新证据（`apiConsumers.unreferenced` 仍含 artifacts 2 端点 / 治理层无新签发入口 / adapt-merge 无新内容源）→ **维持**（R26-C5）。
> 未改任何 protected 文件（8 个改动/新增路径逐一对 `.self-upgrade/baseline.json` 核对 = **0 命中**）；未写 `.self-upgrade/`。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问 + 变更单表）

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R26-Q1 | **高** | `controllers/mcp.controller.ts:41-42`（`view`）+ `services/mcp/mcp-manager.service.ts:95-97`（`statusOf`） | 视图三字段是**假的**：① `lastError: null` 硬编码恒 null（manager 从不记录连接错误，`#markFailed(serverId, _error)` 连入参都丢）；② `connectedAt: status === 'connected' ? Date.now() : null` 每次请求取「此刻」——不是连接时刻；③ `statusOf` 只回 `'connected' \| 'disconnected'`，`McpStatus` 的 `'connecting'` / `'failed'` **无任何生产者**。客户端 `McpZone.tsx` 仍在渲染 `server.lastError`（第 335 行）与 `STATUS_META` 四态（含「连接中 / 失败」） | 观测面空转 / 假数据：UI 的「失败原因」永不显示、「连接时间」每次刷新都变、失败态无法与未连接区分（reconnectAttempts 之外无痕） | C3：manager 记 `lastErrors` + `LiveServer.connectedAt`，`statusOf` 四态（connected > connecting > failed > disconnected）+ `connectedAtOf` / `lastErrorOf`；controller 视图读真值 |
| R26-Q2 | **中** | `controllers/mcp.controller.ts:106`（`connect`） | `connect` 成功后 `res.json({ server: this.view({ ...config, enabled: true }) })` —— **视图伪造成 `enabled: true`，store 仍 `false`**。后果链：重启后 `connectEnabledServers` 只连 `enabled` 的 server → 不连；心跳失败 → `#connectOnce` catch 的 `if (config.enabled) #scheduleReconnect(...)` 直接 return → **断线后永不重连**。客户端 `McpZone` **没有 enabled 开关**（只有 连接 / 断开 / 删除），用户无法把 store 的 `enabled` 置真 | 「点了连接、重启就没了」；断线后 silently 掉工具（AC-12 面收缩）无人知 | C2：`connect` 成功 → `store.patch(id, { enabled: true })` 持久化；失败不持久化（仍 502）；视图不再伪造 |
| R26-Q3 | **中** | `controllers/mcp.controller.ts:66-75`（`patch`）+ `docs/agent/openapi.yaml:655` | openapi 明写 `PATCH /api/v1/mcp/servers/{id}`：「改配置 / 启禁用（**enabled=false 会断开并把其工具从注册表摘除**）」；实测 `controller.patch` **只调 `store.patch`**，不调 `manager.disconnect` → 已连接 server 被禁用后仍 `live` 在表、工具仍在注册表 → **对模型可见可调用** | 契约漂移 + 安全面：禁用不生效（AC-12「未连接不可见」失效）；UI 无 enabled 控件属次要（server 侧先对齐契约） | C1：`patch` 在 `enabled === false` 时调 `manager.disconnect`（摘表 + 注销工具的同步段；不阻塞响应） |
| R26-Q4 | 低 | `controllers/mcp.controller.ts:92-100`（`disconnect`） | `disconnect` 不写 `enabled`：用户点「断开」后重启又会被 `connectEnabled()` 连回来（与「断开」直觉相反） | 语义不自洽：「断开」≠「停用」 | C2：`disconnect` → `store.patch(id, { enabled: false })` |
| R26-Q5 | — | D-01..D-05 | 轮 21 已裁决（D-01 接受现状 / D-02 默认休眠 / D-03 契约红线 / D-04 账本闭环 / D-05 巡检）；轮 22-25 复核维持。本轮巡检：`apiConsumers.unreferenced` 仍含 artifacts 2 端点；治理层无新签发入口；adapt-merge 未出现 `AdaptChange.content` | 重开旧案 = 空转 | **维持**（C5 登记） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R26-L1 | **中** | `tests/mcp-connector.test.ts`（protected）等 4 份 MCP 判据 | 判据只覆盖 manager / adapter / schema / env 拒密 / 首次人审；**controller 的 `view` 三字段、`connect`/`disconnect`/`patch` 的 enabled 语义 0 判据**（全仓 `connectedAt` 只出现在 controller 一行 + client 类型；`new McpController` 在 protected 测试里只测 `create`） | 三处假数据 / 契约漂移可无声回潮 | C4：新判据文件 `tests/mcp-connector-view.test.ts`（8 例，红→绿） |
| R26-L2 | 中 | `statusOf` 返回值域 | `McpStatus` 四值只产出两值（死枚举分支） | 类型承诺 > 实现 | C3（四态 + 判据） |
| R26-L3 | 低 | `#markFailed(serverId, _error)` | 入参 `_error` 被丢弃（重连超限的失败原因不可见） | 失败归因丢失 | C3：`lastErrors.set(serverId, error)` |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1/L2 | 三字段恒假 + 两态枚举（空转）↔ controller 视图 0 判据（裸奔）→ C3（真值）+ C4（判据） |
| Q2 ↔ L1 | connect 伪造 `enabled: true`（空转/假）↔ enabled 语义 0 判据（裸奔）→ C2 + C4 |
| Q3/Q4 ↔ L1 | PATCH 禁用不断开 / 断开不停用（契约漂移）↔ 0 判据（裸奔）→ C1 + C2 + C4 |
| Q5 | 无新证据 → C5 登记（维持 D-01..D-05） |

### 闸三问

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R26-C1 | `tests/mcp-connector-view.test.ts` 第 1/8 例（PATCH enabled=false → disconnect 被调；真实 manager 例断言 live 摘除 + 工具注销） | 全量 vitest；`management-surface-wiring.test.ts`（protected，mcp 属管理面）不变 | CAPABILITY-LEDGER §3 MCP manager 行 + §5 |
| R26-C2 | 同文件 第 3/4/5 例（connect 成功持久化 true；失败 502 不持久化；disconnect 持久化 false） | 全量 vitest | 同上 |
| R26-C3 | 同文件 第 6/7/8 例（视图真值；statusOf 四态；connectedAt 稳定 + 断开归 null） | 全量 vitest + 行数棘轮（manager 358/358 ceiling） | 同上 |
| R26-C4 | 自证（首跑 6 failed / 2 passed → 8/8 绿） | 全量 vitest | §4 判据行 |
| R26-C5 | 不适用 · 理由：只做复核登记 | 不适用 · 理由：只做复核登记 | §5 复核登记 |

### 变更单表（一张单只做一件事）

| 单号 | 类型 | 来源 | 位置 | 自用回路 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R26-C1 | **修复** | 契约 Q3 | `server/src/controllers/mcp.controller.ts`（`patch`） | 不适用 · 理由：非新功能 / 非接线（修契约漂移） | PATCH `enabled=false` → `manager.disconnect(id)` 被调（fake manager 断言 + 真实 manager：live 摘除、注册表 mcp 工具归零、`enabled=false`） | 写前 `.bak` | 待办 |
| R26-C2 | **修复** | 空转 Q2 / Q4 | `server/src/controllers/mcp.controller.ts`（`connect` / `disconnect`） | 环节：MCP 工具面（工作台设置 → MCP）→ 触发：用户点「连接」→ 调用链：`POST /mcp/servers/:id/connect` → `manager.connect` → 成功 → `store.patch(enabled:true)` → 产出：重启 `connectEnabled()` 自动连 / 断线 `#scheduleReconnect` 生效 → 自用痕迹：判据 3 例 + 账本 §3 | connect 成功 → store `enabled=true` 且视图 `enabled=true`；connect 失败 → 502 且 `enabled` 仍 false；disconnect → `enabled=false` | 写前 `.bak` | 待办 |
| R26-C3 | **修复（+增强：四态/真值）** | 空转 Q1 / 裸奔 L2/L3 | `server/src/services/mcp/mcp-manager.service.ts` + `controllers/mcp.controller.ts`（`view`） | 环节：MCP 状态观测（设置页 / API）→ 触发：任意 `GET /mcp/servers` → 调用链：`view()` → `manager.statusOf/connectedAtOf/lastErrorOf` → 产出：真四态 + 真失败原因 + 稳定连接时刻 → 自用痕迹：判据 3 例 | `statusOf`：disconnected → connecting（in-flight）→ failed（失败后有 lastError）→ disconnected（显式断开清空）；`connectedAtOf` 连接后为稳定时间戳、断开归 null；`lastError` 从 manager 透传 | 写前 `.bak` | 待办 |
| R26-C4 | **增强（判据/闸）** | 裸奔 L1 | `server/tests/mcp-connector-view.test.ts`（新，8 例） | 不适用 · 理由：判据（闸），非用户能力 | 首跑 6 failed / 2 passed → 改后 8/8；受保护 MCP 判据 5 文件 60 例不回归 | 新增文件 | 待办 |
| R26-C5 | 登记 / 复核（无代码） | Q5 | `docs/review/round26-mcp-connector.md` + 账本 §5 | 不适用 · 理由：只做复核登记 | D-01..D-05 维持（无新证据） | — | 待办 |

---

## ② 执行（2a 修复 · 精炼 · 增强；无 2b 重构 / 无 2c 新功能）

> 判据先行（红）→ 实现 → 绿。新判据文件首跑：**6 failed / 2 passed**（8 例）。

### R26-C1 · 修复：`PATCH enabled=false` 断开 + 摘工具（openapi 契约落地）

- **红**：`tests/mcp-connector-view.test.ts` 第 1 例 `expected [] to deeply equal [ 'srv' ]`（controller.patch 从不调 manager.disconnect）。
- **改动**（`mcp.controller.ts` `patch`）：
  ```ts
  const config = this.store.patch(params.data.id, parsed.data);
  if (!config) throw new AppError('MCP_SERVER_NOT_FOUND', 'MCP Server 配置不存在', 404);
  if (parsed.data.enabled === false) {
    // 契约（openapi）：enabled=false 必须断开并把其工具从注册表摘除。旧实现只改 store，
    // 已连接 server 被禁用后仍对模型可见可调用。disconnect 的「摘表 + 注销」是同步段，
    // 这里不阻塞响应（路由是同步 handler，asyncHandler 计数闸钉死 13）。
    void this.manager.disconnect(config.id);
  }
  res.json({ server: this.view(config) });
  ```
- **绿**：第 1 例 8/8 中的该例转绿；真实 manager 例（第 8 例）同时验证 `isConnected=false` / `statusOf='disconnected'` / `registry.list({source:'mcp'})` 归零 / `connectedAtOf=null` / store `enabled=false`。
- 理由（修复）：openapi:655 明写「enabled=false 会断开并把其工具从注册表摘除」；`manager.disconnect()` 在首个 `await` 之前已完成 `#dropLive` 的「删 live + `unregisterByMcpServer`」同步段，因此同步 handler 里 `void` 调用即可让视图与注册表在响应前一致（不新增 asyncHandler → 不破 protected `async-handler-wiring.test.ts` 的「计数钉死 13」）。

### R26-C2 · 修复：`connect` / `disconnect` 的 `enabled` 持久化（视图不再伪造）

- **红**：第 3 例 `expected false to be true`（connect 后 store `enabled` 仍 false）；第 5 例 `expected true to be false`（disconnect 后 `enabled` 仍 true）。
- **改动**（`mcp.controller.ts`）：
  ```ts
  // connect 成功后
  const config = this.store.patch(params.data.id, { enabled: true }) ?? this.store.get(params.data.id)!;
  res.json({ server: this.view(config) });
  // disconnect 后
  const config = this.store.patch(params.data.id, { enabled: false }) ?? this.store.get(params.data.id)!;
  res.json({ server: { ...this.view(config), status: result.status, tools: result.tools } });
  ```
- **绿**：第 3/4/5 例转绿（第 4 例 connect 失败 → 502 `MCP_CONNECT_FAILED` 且 `enabled` 仍 false，改前即绿，作为回归护栏）。
- 理由（修复）：`enabled` 是「启动自动连（`connectEnabledServers`）+ 断线重连（`#scheduleReconnect` 读 `config.enabled`）」的唯一开关，而 client `McpZone` 只有 连接/断开/删除 三按钮（无 enabled 控件）→ 把 connect/disconnect 映射到 enabled 持久化，是让 UI 与 store / 重启 / 重连语义自洽的最小解；connect 失败不写 enabled（人工连接失败不触发后台 5 次退避重试）。

### R26-C3 · 修复（+增强）：视图三字段真值 + `statusOf` 四态 + `connectedAt` 稳定时刻

- **红**：第 6 例 `expected null to be 'spawn ENOENT'`（视图 lastError 恒 null）；第 7/8 例 `manager.lastErrorOf is not a function` / `manager.connectedAtOf is not a function`。
- **改动**（`mcp-manager.service.ts`）：
  - `LiveServer` 增 `connectedAt`（与 `lastHeartbeat` 同行）；`liveErrors = new Map<string, string>()`（`lastErrors`）。
  - `statusOf`：`connected > connecting（connecting map 在飞）> failed（lastErrors 有值）> disconnected`。
  - 新 `connectedAtOf(serverId)` / `lastErrorOf(serverId)`；成功连接清 `lastErrors`、写 `connectedAt: Date.now()`；catch 写 `lastErrors.set(serverId, message.slice(0,300))`；`#markFailed(serverId, error)` 保留 `_error` → 写入 lastErrors；`disconnect` / `closeAll` 清 `lastErrors`。
  - `view()`：`lastError: this.manager.lastErrorOf(config.id)`、`connectedAt: this.manager.connectedAtOf(config.id)`。
- **绿**：第 6/7/8 例转绿；`connectedAtOf` 两次调用返回同一值（不是每次请求的「此刻」）。
- 理由（修复）：`McpStatus` 声明四值却只产两值（死分支）；`lastError` 有 UI 消费者却恒 null；`connectedAt` 语义为「连接完成时刻」却每次取 now —— 三处都是「有字段/有消费者/无真值」的空转观测面。

### R26-C4 · 增强（判据/闸）：`tests/mcp-connector-view.test.ts`（8 例）

- 4 例 controller 契约（fake manager + 真 `McpConfigStore`）＋3 例视图/真值＋1 例真实 manager 四态（断连→connecting→failed→disconnected）。
- 1 例真实 stdio 握手（`tests/fixtures/fake-mcp-server.mjs`）：connectedAt 稳定 + 经 controller `PATCH enabled=false` 真断开并摘工具。
- **绿**：8/8；受保护 MCP 判据 5 文件（`mcp-connector` / `mcp-command` / `mcp-env-key-safety` / `mcp-first-use-approval` / `mcp-heartbeat-config`）60 例 + 新 8 例 = **68/68 绿**。

### R26-C5 · 登记 / 复核（无代码）

- D-01..D-05：轮 21 裁决 + 轮 22-25 复核维持；本轮机器巡检无新证据 → **维持**（接受现状 / 默认休眠 / 契约红线 / 账本闭环 / 巡检）。
- 文档：`docs/agent/openapi.yaml` 三处口径补齐（connect「成功后持久化 enabled=true」/ disconnect「持久化 enabled=false，重启后不再自动连接」/ `lastError`·`connectedAt` 字段说明）。

### 文件 / 备份 / 清理

- 源码（2）：`server/src/services/mcp/mcp-manager.service.ts`（353 → 358 行，ceiling 358）、`server/src/controllers/mcp.controller.ts`（134 → 155 行）。
- 判据（1 新）：`server/tests/mcp-connector-view.test.ts`（8 例）。
- 文档（2）：`docs/agent/openapi.yaml`（3 处口径）、`docs/review/round26-mcp-connector.md`（本文件）。
- 读数（1）：`docs/review/round26-vitest.json`（全量 JSON）。
- 备份：全部改动自动落 `codelens-run/backups/20261222-2330*__*.bak`。

---

## ③ 测试备注

| 文件 | 测试目的 | 运行方式 | 预期结果 |
|---|---|---|---|
| `server/tests/mcp-connector-view.test.ts`（8 例） | 钉住 MCP 连接器契约面：PATCH 禁用=断开；connect 成功持久化 enabled / 失败 502 不持久化；disconnect 停用；视图 lastError/connectedAt 真值；statusOf 四态；connectedAt 稳定 | `node node_modules/vitest/vitest.mjs run tests/mcp-connector-view.test.ts`（cwd=server） | 首跑 6 failed / 2 passed；改后 8/8 绿 |
| MCP 受保护判据 5 文件（60 例） | 回归：manager/adapter/schema/env 拒密/首次人审/心跳配置 | `… run tests/mcp-connector.test.ts tests/mcp-command.test.ts tests/mcp-env-key-safety.test.ts tests/mcp-first-use-approval.test.ts tests/mcp-heartbeat-config.test.ts` | 60/60 绿（未改 protected） |
| 全量回归 | 无回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round26-vitest.json`（cwd=server） | **480 文件 / 1475 suites / 3863 用例全绿**（基线 479/1472/3855 → +1 / +3 / +8；failed=0，pending=0） |

> 备注：新判据用 FakeManager（10 方法面）解耦 controller 契约与真实子进程；manager 侧 1 例真实 stdio 握手（复既有 fixture，未改 protected）。文件级 `vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 })` 与 `mcp-connector.test.ts` 同口径（防满负载假超时）。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R26-C1 | 26 | 修复 | 契约 Q3 | `patch` enabled=false → `manager.disconnect`（同步段摘表 + 注销工具） | — | **验收绿** |
| R26-C2 | 26 | 修复 | 空转 Q2 / Q4 | connect 成功持久化 `enabled=true`（失败不写）；disconnect 持久化 `enabled=false`；视图不再伪造 | 自用中（验用） | **验收绿** |
| R26-C3 | 26 | 修复（+增强） | 空转 Q1 / 裸奔 L2/L3 | manager `lastErrors` + `connectedAt` + `statusOf` 四态 + `connectedAtOf`/`lastErrorOf`；view 读真值 | — | **验收绿** |
| R26-C4 | 26 | 增强（判据/闸） | 裸奔 L1 | `tests/mcp-connector-view.test.ts` 8 例（红 6 → 绿 8） | 自用中（验用） | **验收绿** |
| R26-C5 | 26 | 登记 / 复核 | Q5 | D-01..D-05 维持；openapi 3 处口径补齐 | — | 已登记 |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797953506788`（15:31:46Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round26-vitest.json`（cwd=server） | **480 文件 / 1475 suites / 3863 用例全绿**（基线 479/1472/3855 → +1/+3/+8；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1211/1211 达标 / 0 越线（豁免 91；manager 358/358） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | baseline 712 / 现扫 725；**drift 0** / missing 0 / added 13 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（8 路径） | **0/8 命中 protected** | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（exports=1160; dead=3） | 0 |

### 收口结论

轮 26 以从未作为靶区的 **MCP 连接器**为靶，把「视图 / 契约 / enable 语义」三处漂移一次结清：

1. **`PATCH enabled=false` 契约落地**（openapi 明写「会断开并把其工具从注册表摘除」，旧实现只改 store）→ 已连接 server 被禁用后仍对模型可见可调用的口子关闭。
2. **`connect` 不再伪造 `enabled: true`**：成功即持久化 `enabled=true`、失败 502 不持久化、`disconnect` 持久化 `enabled=false` —— 重启自动连 / 心跳断线重连 / 「断开 = 停用」三处语义终于自洽（此前「点连接 → 重启就没了 / 断线不重连」）。
3. **视图三字段真值化**：`lastError`（此前恒 null，UI 还在渲染它）、`connectedAt`（此前每次请求取 now）、`statusOf` 四态（`connecting` / `failed` 此前不可达）→ manager 记 `lastErrors` / `connectedAt`，新增 `lastErrorOf` / `connectedAtOf`。
4. **新判据 8 例**（`tests/mcp-connector-view.test.ts`）：首跑 6 failed / 2 passed → 8/8 绿；受保护 MCP 判据 60 例不回归。

全量 480 文件 / 1475 suites / 3863 用例绿；9 项门禁全绿 exit 0；D4 0 漂移（added 13 提案给 guardian）。

### 剩余风险（入册）

1. **`connect` 持久化 enabled 是行为变化**：此前 `connect` 不改 store；现在成功即写 `enabled=true`。若外部脚本依赖「connect 不改配置」，需改用 `PATCH` 显式开关（openapi 已注明）。
2. **`PATCH enabled=false` 的 disconnect 是 fire-and-forget**（路由同步 handler + protected `async-handler-wiring.test.ts` 钉死 `asyncHandler(` 计数 13）：`#dropLive` 的「摘表 + 注销工具」是同步段（响应前已生效），`client.close()` 在后台完成 —— 关子进程失败不回传（best-effort，与 `disconnect()` 端点一致）。
3. **`statusOf` 的 `failed` 会一直保留**直到成功连接或显式 `disconnect`；`#markFailed` 之后状态也是 `failed`（重试超限），UI 用 `reconnectAttempts` 区分「重试中 / 已放弃」。
4. 行数棘轮：`mcp-manager.service.ts` **358/358 零余量**（本轮压缩注释 / 合并行保住 ceiling，未抬尺子）。
5. `connecting` 态只在 `connect()` 在飞期间可见（同一 tick 同步置位）；SSE 不推送状态变化（仍靠轮询 `GET /mcp/servers`）。
6. 既有剩余风险未变：3 protected 死导出；`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only；`config-prop-wiring` 文本引用近似；D4 added 13 未入 protected；轮 23/24 遗留（MergeService.checkpoints 仅内存 / JSON5 结构级容忍 / apiConsumers 60 未引用近似 / typeSafetyCache 失效边界）。
7. `McpZone`（client）无 enabled 控件 —— 服务端把 connect/disconnect 映射到 enabled 后 UI 已自洽，无需改 client（本轮写范围也不含 client）。

### D4 提案（模型只提案；guardian 执行）

`node scripts/reanchor-baseline.mjs --apply --reason="轮 21-26：新增判据与接线模块（scan-capabilities / code-review 三份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config / mcp-heartbeat-config / env-shadow-config / checkpoint-prune-explicit-limits / config-prop-wiring / mcp-connector-view）纳入 protected"`（added 13；写前备份 + 审计行）。
