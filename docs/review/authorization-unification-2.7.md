# 批次 2.7「授权模型统一」交付说明（F-07 / F-10 · M2 异结构进化团队）

> 交付时点：2026-12-30（批次 2.6 提交 `c4da68e` + 基线重锚 `5188eff` 之后）。
> 开工 HEAD = `5188eff`；本文所有读数均为最终合并树实测。
> 执行模式：M2 异结构进化团队——两名互斥文件所有权的实施代理并行 → resume 原代理交叉只读互审 → 修复轮 → lead 独立端到端复核、全量测试对账、账本同步与精准基线重锚。全程未放宽 D4 判据，未修改任何既有受保护测试。

## 1. F-07 / F-10 落地对照

| 报告项 | 落地内容 | 关键文件 | 验证判据 |
|---|---|---|---|
| F-07 授权模型统一 | 在 `assertSessionOwned` 同源模块导出 `DEVICE_TOKEN_RE`（`dt_` + 16..64 hex，与 `sessions.controller.create` 单一来源）、`deviceTokenHashesOf` 与 `deviceScope`；统一授权面为「**有效设备令牌 ∨ `managementGuard`（ADMIN_TOKEN / channelTokens / 回环）**」，非回环无有效凭据一律 403 `MANAGEMENT_FORBIDDEN`（fail-closed） | `server/src/services/memory/session-access.ts` | `server/tests/device-scope.test.ts`（17 例） |
| F-07 路由挂闸 | `routines` / `proposals` / `skills` 全组与 `tools` PATCH / `policy` rollback 挂 `deviceScope()`；工厂加可选第二参数 `scope: RequestHandler = deviceScope()` 便于注入测试；只读面（tools GET / policy GET）不挂 | `server/src/routes/{routines,proposals,skills,tools,policy}.routes.ts` | `device-scope.test.ts` + 各域既有路由判据 |
| F-07 附带：controller 校验 | `RoutineController` 改 strict zod：`enabled` 兼容布尔与 `'true'`/`'false'` 字符串，`1` / `"yes"` / 未知键 / 空 patch 一律 400 `VALIDATION_ERROR`（与 `approval.controller.ts` 严格度一致） | `server/src/controllers/routine.controller.ts` | `device-scope.test.ts` + `proactive-routines-routes.test.ts` |
| F-10 消除前端 N 次串行扇出 | 服务端 `SessionRepository.list` / `listByDeviceTokenHashes` 与 `session-search.ts` 支持 `device_token_hash IN (...)` 多令牌单次并集查询（空集合 fail-closed 不退化全表）；客户端经 `X-Device-Tokens` 一次请求透传全部已知令牌，>100 会话有界分页补齐（offset<1000，≤100 会话仍恰好 1 次请求） | `session.repository.ts`、`session-search.ts`、`sessions.controller.ts`、`api-http.ts`、`api-sessions.ts`、`serverSessionStore.ts` | `device-scope.test.ts`、`device-scope-client.test.ts`（8 例） |
| F-07 客户端凭据补位 | `device-store.ts` 新增 `currentDeviceToken()`（`loadDeviceToken() ?? loadAllDeviceTokens()[0] ?? null`，覆盖恢复流程仅存每会话令牌场景）；`api-proactive` 10 函数 / `patchTool` / `rollbackPolicy` 该函数在传输层默认补设备令牌（显式入参优先），`api-http` 自动附加 `getAdminToken()`，管理令牌与设备令牌两条凭据链同时可用 | `client/src/lib/device-store.ts`、`api-proactive.ts`、`api-tools.ts`、`api-policy.ts`、`api-http.ts` | `device-scope-client.test.ts` + 既有 `routines-zone` / `work-proposals-section` 判据（原样全绿） |

## 2. 授权矩阵与兼容边界

### 2.1 `deviceScope` 判定顺序（非回环场景）

1. `X-Device-Token` 存在且匹配 `DEVICE_TOKEN_RE`（`^dt_[0-9a-f]{16,64}$`）→ `res.locals.deviceTokenHash = sha256Hex(token)`，放行；
2. 否则解析 `X-Device-Tokens`（JSON 数组或逗号分隔，去重、上限 32），取首个匹配 `DEVICE_TOKEN_RE` 的令牌写 `res.locals.deviceTokenHash` 并放行；
3. 否则委托 `managementGuard(options)`：`ADMIN_TOKEN` / `X-Codelens-Admin-Token` / `Authorization: Bearer` / `channelTokens` 恒定时间比较，或回环放行；无有效凭据 → 403 `MANAGEMENT_FORBIDDEN`（`options` 支持 `adminToken` / `channelTokens` / `isLoopback` 注入）。

### 2.2 有意保留的契约（非漏改）

- **`DEVICE_TOKEN_RE` 不用于 `assertSessionOwned` / `deviceTokenHashesOf`**：既有受保护测试用 `dt_device_a` / `dt_device_b` 这类非 hex 令牌，会话归属哈希比对路径必须继续兼容；格式白名单只用于「设备主体准入」。
- **32 令牌上限前后端对齐**：服务端 `MAX_DEVICE_TOKENS = 32`，客户端 `api-http.ts` 去重后 `.slice(0, 32)`（顺序保留），避免第 33 个会话静默丢失。
- **三行 `v1.use('/rsi', ...)` 与 `scanRoutes` 基址推定未动**：5 个路由工厂仅在工厂内部加可选 `scope` 参数，不改挂载形态（实测 `routeFileCount / mountedCount = 24/24`）。
- **凭据默认值下沉到 API 模块而非 4 个组件调用点**：首轮在 `RoutinesZone` / `WorkProposalsSection` / `ToolsZone` / `PolicyVersionsModal` 调用点补 `loadDeviceToken()` 参数，导致 6 条既有组件判据的 `vi.fn()` 精确参数断言失败；最终恢复 4 个调用方至 HEAD 原签名，在 `api-proactive` / `api-tools` / `api-policy` 函数内部用 `deviceToken ?? currentDeviceToken()` 默认补齐，既保持传输层凭据完整，又零修改既有受保护判据（`drift = 0`）。
- **`runs.routes.ts` / `runs.controller.ts` 与 `api-observability.ts` 属并发产品线**：按文件所有权隔离未触碰；`POST /runs/:runId/resume` 的会话归属仍由 `RunsController.resume` 的 `assertSessionOwned` 负责，其挂闸归并发流处理。
- **管理面 guard 未替换**：`mcp` / `checkpoints` / `sandbox-grants` / `sandbox-permissions` / `rsi-apply` 的 `managementGuard` 语义保持原样；`deviceScope` 只覆盖原先完全无鉴权的全局写面。

## 3. M2 过程与交叉互审闭环

- 实施分工：Agent A 独占服务端 10 个源码 + 1 个新判据；Agent B 独占客户端 10 个源码/组件 + 1 个新判据；全程禁止 git 写操作、禁止触碰并发 18 个已跟踪修改与 23 个未跟踪文件。
- 交叉只读互审：**P0 = 0**；**P1 = 1**（A→B：客户端 `X-Device-Tokens` 未对齐服务端 32 上限，第 33 个令牌会话丢失）；**P2 = 8**（A→B 4 项：>100 会话分页补齐、恢复流程每会话令牌兜底、小写同名头合并、判据补强；B→A 4 项：`channelTokens` 未透传、多令牌头写面准入、过时占位符注释、判据补强）。
- 修复轮：P1 与全部 P2 闭环；A 定向 39/39，B 定向 32/32。
- lead 集成补强：把 `api-sessions.ts` 分页 `get(path)` 内联为 `get(withQuery('/sessions', ...))` 消除 `check-api-contract` 新增的 C0 动态路径盲区 WARN（恢复 4/4，PASS 3 / WARN 1 / FAIL 0）；将 6 条客户端组件参数判据失败按「传输层默认令牌」方案收敛，4 个组件调用方恢复原签名。

## 4. 独立等价性与端到端证据（lead 脚本实测）

- **客户端头格式 ↔ 服务端解析**：客户端 `JSON.stringify([...new Set(tokens)])` 与 `deviceTokenHashesOf` 逐项对齐（3 令牌 → 3 哈希）；单令牌 `X-Device-Token` 回落保持；畸形 `X-Device-Tokens`（同时带合法单令牌）fail-closed 返回空集，不泄漏。
- **F-10 查询等价**：真实内存 SQLite + `SessionRepository` + `SessionsController` 实测，单次多令牌 `GET /sessions` 返回 3 个会话，与 3 次单令牌请求按 id 合并的结果逐条一致、零重复；`/sessions/search` 多令牌跨 2 设备命中 2 条；`project` 过滤 + 多令牌不串项目。
- **`deviceScope` 矩阵**：非回环无凭据 403、非法 `dt_bad` / 超长 65 hex 403、合法 `dt_`+24 hex 放行、正确 `ADMIN_TOKEN` 头与 Bearer 放行、仅 `X-Device-Tokens` 合法设备令牌放行、`channelTokens` 透传放行——6/6 + 补强用例全绿。
- **`RoutineController` zod**：`enabled: 1` / `'yes'` / 未知键 3/3 → 400 `VALIDATION_ERROR`；`enabled: 'true'` → 201 且 `enabled === true`。
- **能力扫描变化**：`apiConsumers` **94 / 75 / 19** 与开工一致；`routes` **24 / 24** 一致；`classMethodWiring` **52 文件 / 18 类 / 129 方法 → zeroRef 0**（`SessionRepository.listByDeviceTokenHashes` 新增 1 方法，较 2.6 的 128 +1）；`deadExports.dead` 精确等于受保护 3 项，无新增。

## 5. 最终验证读数

- **类型检查**：`server` 与 `client` `npx tsc --noEmit` 均 exit **0**。
- **静态闸（全部 exit 0）**：`check-code-shape`（682 文件 / 215 基线 / 违规 0）、`check-file-size`（95 条基线未动、0 越线）、`check-version-ssot`（6/6）、`check-arch-drift`、`check-api-contract`（4/4，PASS 3 / WARN 1 / FAIL 0，零新增盲区）、`check-error-codes`（3/3）、`check-service-writes`（5/5）、`check-doc-figures`（3/3）、`check-ledger`（8/8，账本同步后复核）、`check-doc-refs`（9/9）、`check:value`（6/6）。
- **全量单测 `cd server && npm run test:unit`**：**537 文件 / 3823 用例 = 3813 passed + 2 skipped + 8 failed**（10 个失败 describe 块分布于 5 个文件）。8 条失败与批次 2.6 记录的**预存环境失败逐条完全一致**（CRLF `version-ssot` C′② 3 条 + `playbook-injection` 1 条、浅克隆缺 `v2.78.1^` `check-review-independence` 2 条 + `-crlf` 1 条、日期敏感 `check-defects` 1 条）；**本批 0 新增失败**。`device-scope.test.ts` 17/17、`data-plane-access` 4/4、`sessions-access` 11/11、`proactive-routines-routes` 11/11、`repository-consolidation` 7/7 全过。
- **全量单测 `cd client && npx vitest run`**：**84 文件 / 488 用例 = 487 passed + 1 failed**。唯一失败 `client/tests/layout-states.test.ts:324` 为前序测试泄漏的 `ToolCapabilityMap` `listTools()` 请求落到 D 用例窗口（单跑该用例通过）；**对照实验**：把本批 10 个客户端源码临时换回 HEAD 版（并发流文件不变）后该用例同样确定性失败，证实与本批 2.7 改动无关，属既有/并发测试隔离问题，不修改该受保护判据。本批新判据 `device-scope-client.test.ts` 8/8、`api-http-request` 17/17、`api-http-guard` 4/4、`device-store-token-cleanup` 3/3 全过；`routines-zone` 与 `work-proposals-section` 原样全绿。

## 6. 受保护基线重锚与提交边界说明

- 本批**既有受保护测试零漂移**（`drift = 0 / missing = 0`），仅新增 2 个受保护判据：`server/tests/device-scope.test.ts`、`client/tests/device-scope-client.test.ts`。
- 精准 `attribution=human` 重锚只纳入上述 2 个 `added`，`protected` 由 **1115 → 1117** 条，`magnitude.hashDelta = 2`、`anomaly = false`；备份写系统临时目录（不入库），`baseline-audit.jsonl` 追加 1 条审计记录。
- 并发产品线遗留的 5 个未跟踪受保护测试不纳入，重锚后复扫 `drift = 0 / missing = 0 / added = 5`（全为并发流在途测试）。
- 提交分两笔：工程 commit（源码 + 2 个新判据 + 账本 + 本文档）在前，基线重锚 commit（仅 `.self-upgrade/baseline.json` 与 `.self-upgrade/baseline-audit.jsonl`）在后；精准 `git add` 白名单路径，不触碰并发流 18 个已跟踪修改与其余未跟踪文件。
