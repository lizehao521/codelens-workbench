# CodeLens 全栈代码综合测评报告

> 测评对象：`C:/Users/Admin/Desktop/codelens-workbench`（CodeLens v2.88.7，React 19 + Express 5 + node:sqlite）
> 测评日期：2026-12-29
> 测评视角：代码质量 / 代码逻辑 / 代码重构，覆盖后端、前端、数据库与三者交叉联动
> 证据基线：当前工作树（未提交状态），所有结论均给出文件与行号，关键项经实跑验证

---

## 1. 测评范围、方法与环境

| 项 | 内容 |
|---|---|
| 后端 | `server/src` 496 个非测试 TS 文件 / 77,809 行；`server/tests` 565 个测试文件 + 49 个同目录测试；Express 5.3、zod 4、`node:sqlite`（同步 API） |
| 前端 | `client/src` 139 个文件 / 21,945 行（React 19 + zustand 5 + Vite）；`client/tests` 70 个测试文件 / 361 用例 |
| 数据库 | 单文件 SQLite（WAL），~30 张表；`schema.ts` 800 行 DDL + 005–022 号增量迁移分散在 6 个模块 |
| 测评方法 | ① 逐层通读核心链路（app → routes → controller → service → repository → schema）；② 脚本化的前后端契约扫描（路由/调用路径、SSE 事件枚举、错误码注册表）；③ 实跑类型检查与测试；④ 关键缺陷人工回溯验证 |
| 实跑结果 | `server: npx tsc --noEmit` 通过；抽样 4 个测试文件 28 用例通过；`client: npx vitest run` **70 文件 / 361 用例全部通过**；`client: npx tsc --noEmit` **失败 1 条（TS6133）**；`node scripts/check-file-size.mjs` 通过（但存量豁免 97 件 >300 行） |
| 局限 | 未跑 565 个后端测试全量、未跑 Playwright E2E、未做真实进程级 Docker 部署复现（容器 403 结论基于 `managementGuard` 回环判定与 Dockerfile 配置的静态推导） |

---

## 2. 总体结论

这是一份**工程成熟度明显高于普通业务仓库**的代码：分层清晰、zod 边界校验覆盖率高、`AppError` 错误码注册表用 TS 完备性检查兜底、安全面（SSRF 守卫、路径 jail、硬链接守卫、审批 HMAC、CSP 无外链）做得相当扎实、测试量极大（565 个后端测试文件）。

但当前存在 **1 个构建阻断缺陷 + 7 个高优先级缺陷**，集中在「安全控制与前端调用面不对称」「跨层契约缺少机器校验」「关键写路径缺少事务边界」三类系统性问题；同时「行数棘轮 + 压缩行」已开始反噬可读性，并出现两套并存的功能实现和大量未接线端点。

### 2.1 分维度评分（10 分制）

| 维度 | 评分 | 一句话结论 |
|---|---|---|
| 架构分层与依赖方向 | 6.5 | controller→service→repository 主方向正确，但仓储类散落两处、迁移代码寄居功能模块、controller 混入 IO/映射/业务编排 |
| 业务逻辑正确性 | 7.5 | 主链路状态机（审批、恢复码、CAS 递增 seq）设计严谨；但存在「停止运行」链路 403 失效、多步写入未事务化 |
| 接口契约一致性 | 6.0 | SSE 18 个事件两端完全对齐；但错误码注册表漏 11 个码、`patchSession.channelMode` 为幽灵字段、管理面鉴权客户端无凭据通道 |
| 数据完整性与一致性 | 7.0 | 外键/CHECK/唯一索引/触发器质量高；但迁移与多步写入无事务、`SCHEMA_SQL+applyMigrations` 非原子、列命名两套风格 |
| 异常处理 | 7.0 | 统一错误壳 + 敏感详情白名单是亮点；但错误日志只留 `err.name`、客户端 19 处裸 fetch 各自归一、`catch {}` 吞掉用户可见失败 |
| 边界条件与安全 | 8.0 | 沙箱/SSRF/令牌恒定时间比较/CSP 到位；管理面 guard 在容器/反代部署下会整体 403 |
| 可维护性与重复代码 | 5.5 | `validatePlugin` 双份实现、脱敏规则三处语义漂移、108 行 >200 字符的「压缩行」、97 个超 300 行存量文件 |
| 测试与验证 | 8.0 | 测试密度极高、有反证型用例；但 `test` 脚本不跑 typecheck，导致「361 全绿但构建失败」，且无前后端契约守护测试 |
| 交付工程纪律 | 4.5 | 工作树 836 项未提交变更（776 未跟踪），`.bak` 文件进入根目录，当前 HEAD 不可构建 |

**综合：6.9 / 10** — 「单点质量高、系统一致性弱、交付状态不可信」。

---

## 3. 问题清单（按严重程度排序）

> 严重度定义：**P0** 阻断交付/构建；**P1** 核心功能或部署形态下必然出错、或结构性风险；**P2** 明确的 contract/一致性/维护性缺陷；**P3** 改进项。
> 类别：`BUG`（逻辑错误）、`CONTRACT`（契约）、`DATA`（数据完整性）、`ERR`（异常处理）、`SEC`（安全/授权）、`DUP`（重复）、`ARCH`（结构/可维护性）、`ENG`（工程纪律）。

### P0 — 阻断级

#### F-01 客户端类型检查失败，前端构建被阻断（`TS6133`）
- **类别**：`BUG` / `ENG`
- **涉及文件**：`client/src/stores/approvalStore.ts:6`（未提交改动删除了文件尾部 4 个选择器函数 `selectPendingApprovals/useApproval/isExpired/isAborted`，但顶部 `import { MISMATCH_ABORT_THRESHOLD } from '../lib/approval-receipt'` 未同步删除）
- **证据**：`cd client && npx tsc --noEmit` →
  `src/stores/approvalStore.ts(6,1): error TS6133: 'MISMATCH_ABORT_THRESHOLD' is declared but its value is never read.`
- **影响**：`client` 的 `build` 是 `tsc -b && vite build`，因此 `npm run build` 必然失败，前端不可发布；而 `npm test` 只跑 vitest（不查类型），361 条用例全绿，**缺陷被测试绿灯掩盖**。
- **修复**：删除该 import（并确认被删的 4 个选择器确无引用——当前 `src`/`tests` 均无引用，可安全删除）；在 `client/package.json` 的 `test` 前串联 `npm run typecheck`，或 CI 增加独立的 `client typecheck` 门。
- **验证方法学备注**：`.workbuddy/memory/2026-12-29.md` 记录 19:19 的清理「经复核 client typecheck exit 0」，与本次实跑矛盾——原因大概率是执行了 `npx tsc --noEmit 2>&1 | head/tail …; echo $?`，`$?` 取到的是管道末端 `head/tail` 的退出码而非 `tsc` 的退出码。此类「用管道吞掉退出码」的验证写法会让所有类型门静默失效，建议统一 `set -o pipefail` 或直接判断 `npm run typecheck` 的退出码。

#### F-02 工作树失控：836 项未提交变更，交付基线不可信
- **类别**：`ENG`
- **证据**：`git status --porcelain` 共 836 行——59 个已跟踪文件被修改（`git diff --stat` 合计 +25,514 / −20,808 行，含 `client/src/services/api-sessions.ts`、`approvalStore.ts` 等源码）、776 个未跟踪文件（678 个在 `docs/`，另有 `.self-upgrade/baseline.json.bak*` 多个、根目录 `*.bak`、`RSI-REVIEW-LOG-NEW.md.bak-r72..r76`）；`client/src/components/common/Spinner.tsx` 被删除。
- **影响**：无法判定哪份代码是「可发布版本」；F-01 正是 WIP 改动混入的直接后果；代码评审与回滚成本被放大。
- **修复**：按逻辑拆分为若干可审阅提交（契约修复 / 重构 / 文档与账本分开）；`.bak`、账本快照、生成物加入 `.gitignore` 或移出根目录；建立「主干必须可 `build` + `typecheck`」的 pre-push 钩子。

---

### P1 — 高优先级

#### F-03 `/agent/abort` 服务端鉴权与前端调用不对称，UI 停止运行必然 403
- **类别**：`BUG` / `CONTRACT`
- **涉及文件**：
  - `client/src/services/api-agent.ts:10-12`：`abortAgentRun` 调用 `send('/agent/abort', { sessionId })`，**未传第 4 参数 `deviceToken`**
  - `client/src/components/product/AgentWorkbench.tsx:207-214`：`handleStop` 调用后 `.catch(err => console.debug(...))` 吞掉失败
  - `server/src/controllers/agent.controller.ts:42-50, 74-84`：`abort()` 先 `assertSessionOwnership`，会话绑定有 `device_token_hash` 且请求头无匹配 `X-Device-Token` 时抛 `403 FORBIDDEN`
  - `server/src/controllers/sessions.controller.ts:142-155`：UI 创建的**每一个**会话都会写入 `device_token_hash`
- **影响**：通过 UI 发起的会话，`POST /api/v1/agent/abort` 恒定 403；`跨标签页停止` 完全失效，单标签页只能依赖「断开 fetch → 服务端 `res.close`」的间接路径，且失败被静默吞掉，无任何可观测信号。
- **修复**：`abortAgentRun(sessionId, deviceToken)` 透传 `X-Device-Token`（取自 `useServerSessionStore.getState().deviceToken` 或 `loadDeviceToken(sessionId)`）；把失败降级为 Warning Toast 而非 `console.debug`；补一条「带设备令牌的 abort 返回 `aborted:true`、不带返回 403」的契约测试。

#### F-04 管理面鉴权（D27）没有前端凭据通道，容器/反代部署下整组设置页必然 403
- **类别**：`SEC` / `CONTRACT` / `ARCH`
- **涉及文件**：
  - 服务端挂 `managementGuard()` 的路由：`server/src/routes/mcp.routes.ts:11`（含 GET 列表）、`plugins.routes.ts:22`、`checkpoints.routes.ts:21`、`sandbox-grants.routes.ts:18`、`sandbox-permissions.routes.ts:11`（PUT）
  - `server/src/middlewares/management-guard.ts:78-105`：配置了 `ADMIN_TOKEN` 时要求 `X-Codelens-Admin-Token`/`Bearer`；未配置时**仅回环地址**放行
  - 部署事实：`Dockerfile:34` `ENV HOST=0.0.0.0`；`deploy/docker-compose.bluegreen.yml:26,58` `HOST: '0.0.0.0'`。容器内收到的源地址是网桥网关（非回环）
  - 客户端事实：`grep -rn "X-Codelens-Admin-Token\|ADMIN_TOKEN" client/src` **零命中**——全前端没有任何位置可以配置或携带管理令牌
  - 配置漂移：`ADMIN_TOKEN` 不在 `server/src/config/env.ts` 的 zod schema、不在 `.env.example`，仅 `README.md:161` 一行提及（仓库自带 `npm run check:env-docs` 校验环境变量文档一致性，此处已绕过）
  - 反证：`server/src/routes/routines.routes.ts:11-12` 作者自己写明「不挂 managementGuard —— 否则反代部署下设置页会静默 403」，说明该失效模式已被内部认知，但 MCP/插件/检查点/沙箱权限/沙箱授权仍保留 guard
- **影响**：Docker 或反代部署时，**MCP 设置列表、插件管理、检查点、沙箱权限配置、越界目录授权弹条**全部返回 403；`SandboxGrantBar.tsx:26` 越界授权决定失败后原 Agent 调用按 fail-closed 挂到超时。本机 loopback 开发态不可见，属「开发绿、上线红」。
- **修复（三选一，推荐 B）**：
  - A. 管理面统一改为「用户会话 + 设备令牌」鉴权，与业务面同一信任模型；
  - B. 保留 `ADMIN_TOKEN`，但前端提供一次性输入口（仅存 `sessionStorage`/内存，用后即弃），`api-http` 统一附加；同时把 `ADMIN_TOKEN` 纳入 `env.ts` schema 与文档；并在启动时若 `HOST` 非回环且未设 `ADMIN_TOKEN` 给出显式告警；
  - C. 最小热修：对「页面必需」的读写面（`GET /mcp/servers`、`GET /sandbox-grants`、`GET /sandbox-permissions`、`POST /sandbox-grants/:id/decision`）放行 loopback + 设备归属校验，仅高风险写面（创建 MCP、回滚检查点）保留 guard。
- **附带**：`SandboxGrantBar.tsx:26` 用裸 `fetch` 绕过了统一网络层（见 F-10）。

#### F-05 错误码注册表滞后：11 个码 21 处绕过 `ErrorCode`，另有手写错误体绕过统一壳
- **类别**：`CONTRACT`
- **涉及文件**：`server/src/utils/errors.ts:5-41`（注册表，仅 41 个码；`STATUS_BY_CODE` 用 `Record<ErrorCodeValue, number>` 做完备性检查，但 `AppError` 构造器签名是 `code: string`，所以检查形同虚设）
- **未登记却实际使用**（脚本扫描结果，均靠显式 status 兜底才没变成 500）：
  `FORBIDDEN`（`agent.controller.ts:45`）、`JUDGE_DEEP_BAD_BASEURL`（`judge-guards.ts:38`）、`PLAN_NOT_FOUND`×3 与 `PLAN_INVALID_TRANSITION`（`plan.controller.ts:58,102,119,124`）、`PLUGIN_NOT_FOUND`×2 与 `PLUGIN_ID_EXISTS`（`plugins.controller.ts:244,260,280`）、`SECURITY_DENIED`×6（`code-review/merge.service.ts:59,61`、`fullstack-adapt/adapt-merge.service.ts:117,119`）、`SESSION_ACCESS_DENIED`×3（`memory/session-access.ts:32,35,42`）、`SKILL_LIBRARY_DISABLED`/`SKILL_SECRET_DETECTED`（`skill-library.service.ts:258,275`）、`CHECKPOINT_PRUNED`（`checkpoint.service.ts:436`）
- **手写错误体**（不走 `errorHandler`，自拼 `{error:{code,message}}`）：`checkpoints.controller.ts:97-120,140-150,158-163,165-170,178-181,189-193`（`CAPABILITY_DISABLED`/`CONFIRM_HEADER_REQUIRED`/`CHECKPOINT_NOT_FOUND`）、`sandbox-grants.controller.ts:26-36`（`VALIDATION_ERROR`/`GRANT_NOT_FOUND`）
- **影响**：`SESSION_ACCESS_DENIED` 是客户端自动恢复流程的触发键（`serverSessionStore.ts:101,144` 按字符串比较），却不在服务端注册表里；任何按「已登记错误码」穷举的前端文案映射/重试策略都会漏掉这 11 个码；手写错误体与统一壳的 `details` 白名单机制脱节。
- **修复**：把 `ErrorCode` 补全并让 `AppError` 构造器接受 `ErrorCodeValue | (string & {})` 并以 lint/测试断言「源码中 `new AppError` 的字面量码 ⊆ 注册表」（一个 20 行脚本 + 一条测试即可常驻）；手写错误体改为 `throw new AppError(...)` 或抽出 `checkpointGate` 中间件。

#### F-06 多步写入缺少事务边界；迁移执行非原子
- **类别**：`DATA`
- **证据（写入路径）**：
  1. `sessions.controller.ts:149-159`：`sessions.create(...)` 时 `recoveryCodeHash` 传占位值 `recoveryCodeHash(recoveryCode, '')`，再 `sessions.setRecoveryCode(session.id, 真实盐哈希)`。两次独立写入无事务；第二次失败会留下「恢复码哈希基于空盐」的会话，用户拿到的恢复码永远无法恢复。
  2. `services/recovery.service.ts:110-125`：`consumeRecoveryCode(matched.id)` 与 `rebindDevice(matched.id, hash)` 两次写入无事务；中间失败（或进程被杀）→ 恢复码已消耗（`recovery_code_used_at` 非空）但设备未重绑，会话对用户锁死，只能重生成恢复码（而重生成同样需要设备归属）。
  3. `sessions.controller.ts:301-317`：`patch()` 更新后若 `model` 变更再 `setDegraded(false)`，两次写入无事务。
  4. `server/src/repositories/db.ts:81-104`：`transaction()` 嵌套分支回滚时执行 `ROLLBACK TO sp_n` 但**没有 `RELEASE SAVEPOINT`**；`depth` 递减后下一个同名 savepoint 会在栈上叠加，异常路径的 savepoint 状态不易推理。
- **证据（迁移路径）**：
  5. `server/src/runtime.ts:131-135`：`db.exec(SCHEMA_SQL)` 与 `applyMigrations(db)` 直接顺序执行，**没有任何事务包裹**。`SCHEMA_SQL` 含 30+ 条 DDL；`applyMigrations` 的 015 号迁移（`schema.ts:708-741`）是 `CREATE tmp → INSERT → DROP TABLE provider_capabilities → RENAME`，如果进程在 `DROP` 后崩溃，已有能力缓存整表丢失且启动即报错（SQLite DDL 在显式事务内才原子）。
  6. `applyMigrations` 同时用两套幂等判据（`PRAGMA table_info` 探测列 + `schema_migrations` 版本表），版本号在源码中不连续（002…021 跳跃），新增迁移容易漏记账。
- **修复**：
  - 仓储层提供复合操作：`SessionRepository.createWithRecoveryCode(input, codeHash)` 单条 `INSERT`（哈希用 `randomUUID` 先生成 id 再算，**无需两写**）；`recoverCode` 用 `db.transaction(() => { consume; rebind })`；`patch` 的 degraded 复位并入同一 SQL。
  - `db.transaction` 嵌套回滚补 `RELEASE SAVEPOINT sp_n` 或改用唯一递增值命名（`sp_${depth}_${counter}`）。
  - 迁移器：`db.transaction(() => { applyMigrations(db) })` 整体包裹，或每个版本 `BEGIN IMMEDIATE … COMMIT`；`SCHEMA_SQL` 首次建库也包一层事务；把各功能模块的 `migration.ts` 收敛到 `repositories/migrations/` 并顺序登记。

#### F-07 关键写接口授权模型不统一（用户面缺设备归属、管理面口径分裂）
- **类别**：`SEC` / `CONTRACT`
- **现状矩阵**（`server/src/routes/`）：

| 写接口 | 管理令牌/回环 | 设备归属校验 | 备注 |
|---|---|---|---|
| `PATCH /tools/:name`（切换工具开关） | ✗ | ✗ | 改动全局工具注册表 |
| `POST/PATCH/DELETE /routines*`、`POST /proposals/:id/approve` | ✗（有注释说明为刻意） | ✗ | `approve` 可创建会话并触发 Agent run |
| `POST /policy/rollback`、`POST /runs/:runId/resume` | ✗ | 部分 | 影响全局策略 π |
| `POST/DELETE /skills` | ✗ | ✗ | 技能库全局共享 |
| `PUT /sandbox-permissions`、`/mcp/*`、`/plugins/*`、`/checkpoints/*`、`/sandbox-grants/*` | ✓ | ✗ | 见 F-04 部署失效 |
| `/sessions/*`、`/artifacts`、`/runs`、`/traces` | ✗ | ✓（`assertSessionOwned`/`ownedSessionIds`） | 实现正确 |

- **附带边界问题**：`RoutineController`（`routine.controller.ts:33-46`）不做 zod 校验，全部 `String(body.x ?? '')`；`enabled` 用 `body.enabled === true || body.enabled === 'true'`，传 `1`/`"yes"` 被静默当 `false` 而不是 400。同一仓库里 `approval.controller.ts` 用 `.strict()` schema 拒绝未知键，两处校验严格度天差地别。
- **修复**：抽象一个与 `assertSessionOwned` 同源的 `deviceScope` 中间件，按「资源是否属于某会话/某设备」分类套用（`skills`/`routines`/`proposals` 应加 `device_id` 列或统一归到唯一本机主体）；controller 一律 `safeParse` zod，非法类型回 400；管理面写接口保留 guard 但按 F-04 解决客户端凭据。

---

### P2 — 中优先级

#### F-08 插件功能「双实现并存」：前后端两套校验、两套持久化，且互不联通
- **类别**：`DUP` / `ARCH` / `DATA`
- **证据**：
  - 客户端：`client/src/plugins/types.ts:20-101` 的 `validatePlugin` + `plugins/store.ts`（zustand + `localStorage` 键 `codelens.ui-plugins.v1`），`PluginsZone.tsx`、`PluginDock.tsx` 只读本地 store
  - 服务端：`controllers/plugins.controller.ts:41-105` 注释直白写着 `// Re-define validatePlugin here`，代码与客户端几乎逐行相同；另有独立一套 `CreatePluginSchema`（zod）；持久化在 controller 内用同步 `readFileSync/writeFileSync`（`:108-150`），路径由 `__dirname/../../config/plugins.json` 推导，测试运行时已出现 `EISDIR` 降级日志；写盘失败仅 `console.error` 但请求仍 `201`（内存已生效、落盘未生效）
  - 端点消费情况：`client` 中检索 `/plugins` 零调用，5 个服务端端点全在「已写未接线」状态（源码注释亦承认）
- **影响**：同一份 manifest 两端校验规则已分叉（服务端 create 走 zod、import 走复制来的 `validatePlugin`；客户端 id 查重含内置插件，服务端不含）；用户装到本地的插件不会同步到服务端，换浏览器即丢；非原子写盘可能留下半截 JSON（下次启动降级为空配置，插件全丢）。
- **修复**：只保留一套实现——推荐把插件留在客户端（语义本就是 UI 扩展），删除服务端 `/plugins` 组与 controller；若产品要求跨设备同步，则客户端全部改走 API，服务端校验改 zod 单一来源、`persist` 改 `写入 tmp + rename` 原子替换并放进仓储层，写失败返回 5xx。

#### F-09 前端网络层分裂：19 处裸 `fetch`、错误归一/超时/离线判定各自为政、无 5xx 重试
- **类别**：`DUP` / `ERR`
- **证据**：
  - 统一层 `client/src/services/api-http.ts:141-161` 只提供 `get/send`（60s 超时、`parseErrorResponse`、204 空体处理），**无任何重试逻辑**，网络错误直接透出 `TypeError: Failed to fetch`
  - 绕过统一层的裸 `fetch` 共 19 处：`api-rsi.ts`（5）、`api-sessions.ts:10-19,46-56,61-69`（3）、`api-rsi-product.ts`（2）、`api-observability.ts`（2）、`api-providers.ts`（1）、`stream.ts`（1，合理）、`SandboxGrantBar.tsx:26`（1，组件内直连）、`useModelMarket.ts`（1）、`lib/relay.ts`（1）
  - `api-rsi.ts:343-360` 专门自建了一套 `BACKEND_UNREACHABLE` 识别文案，而其它接口同样场景只会显示 `Failed to fetch`（`EvolutionProductPanel.tsx:259`、`RsiDashboardModal.tsx:130` 靠字符串 `includes('无法连接后端服务')` 判断离线——脆弱的字符串耦合）
  - 错误被静默吞掉的示例：`serverSessionStore.ts:224-234` `renameOnServerAction` 的 `catch { 回滚 }` 无 `lastError`/Toast，重命名失败用户毫无感知；`AgentWorkbench.tsx:213` 的 `console.debug`
  - `useAgentStream.ts:140-150` 又内联了一份 `res.json()` 解析错误体逻辑，与 `parseErrorResponse` 重复
- **修复**：把 `api-http` 升级为唯一 HTTP 客户端：`request(path, init)` 统一超时、错误归一（`ApiError` + `NetworkError`）、`4xx` 不重试 / `5xx` 指数退避重试至多 3 次、离线检测；所有 19 处裸 fetch 迁入该层（SSE 流可保留但仍复用错误解析）；`catch {}` 一律落到 `lastError`/toast（至少 warn 级结构化日志）。

#### F-10 会话列表靠前端串行扇出聚合（N 次请求、单点失败全挂）
- **类别**：`ARCH` / `CONTRACT`
- **证据**：`server/src/controllers/sessions.controller.ts:75-93` 列表仅接受单个 `X-Device-Token` 哈希；`client/src/stores/serverSessionStore.ts:82-86` 为绕过限制在客户端 `for (const t of loadAllDeviceTokens()) await listSessions(t)` 逐个串行请求并按 id 合并；本设备历史令牌越多请求越多、延迟线性累加，且任一请求抛错直接进入外层 `catch`，整个列表加载失败。
- **修复**：数据模型上引入 `devices(id, token_hash)` 表，`sessions.device_id` 外键，一个设备下多会话；`GET /sessions` 按当前 token 解析出的 `device_id` 一次查询。过渡期可让 `GET /sessions` 接受多个令牌哈希或 `loadListAction` 改 `Promise.allSettled` 容错合并。

#### F-11 前后端契约无机器守护：手抄类型 + 幽灵字段 + 21 个无消费者端点
- **类别**：`CONTRACT` / `DUP`
- **证据**：
  - **幽灵字段**：`client/src/services/api-sessions.ts:81-89` `patchSession` 类型声明 `channelMode?: 'auto'|'native'|'react'`，但服务端 `validators/session.schema.ts:15-28` 的 `PatchSessionSchema` 无此字段（非 strict，会被静默剥离），且 `.refine` 要求至少一个合法字段——只发 `{channelMode}` 会 400。服务端 `sessions.channel_mode` 列自建表后从未被更新（恒 `'auto'`）。目前调用方只传 `{title}` 所以未爆雷。
  - **类型手抄**：`client/src/types/index.ts` 800 行手写服务端契约；`types/orchestration.ts:44-64` 用 `declare module './index'` 打补丁补 7 个字段（`thinkingLevel`、`refine*`、`reasoner*`）——因为 `index.ts` 触到行数棘轮上限；服务端 `AgentStreamRequest` 还有 `rsiMeasure/rsiMeasureSamples/writeScope` 客户端类型未声明。
  - **SSE 事件**：服务端 `types/agent-events.ts:246-268` 的 `AgentEventMap`（18 个）与客户端 `types/index.ts:506-520` 的 `AgentSSEEventType`（18 个）以及 `sse-frames.ts:90-109` 的 `EVENT_NAMES`（18 个）三份手写清单当前一致，但新增事件需改 3 处，无编译期约束。
  - **无消费者端点**（脚本扫描 + 人工复核）：107 条路由中 21 条在 `client/src` 无任何引用——`anchors`（3）、`artifacts`（2）、`checkpoints/:id/pin`、`plans`（4）、`plugins` 写面（toggle 等）、`rsi/apply-patch`、`rsi/product/generation-diff`、`rsi/reflection`、`rsi/failed-runs`、`rsi/scheduler/trigger(-async)`、`rsi/contract`、`rsi/decisions`、`sessions/:id/usage`、`sessions/:id/export.md`。其中「会话导出 Markdown」「token 对账」显然是用户价值明确却未接线的功能。
- **修复**：
  1. 抽 `shared/contracts` 包（或 `server/src/types` 作为唯一来源、client 用 `paths` 引用 type-only import），错误码枚举、SSE 事件名、请求/响应 DTO 全部单一来源；
  2. 增加 `scripts/check-api-contract.mjs`（纳入 `check:*` 门）：扫 `client/src/services` 调用路径 ⊆ 服务端路由表、SSE 事件枚举两端相等、错误码双向相等；把本次测评的扫描脚本固化即可；
  3. 每个「无消费者端点」二选一：接线（导出/用量/计划）或删除（anchors/artifacts/pin），把结论写回 `CAPABILITY-LEDGER.md`。

#### F-12 可观测性不足：日志非结构化、无请求 ID、异常只留 `err.name`
- **类别**：`ERR` / `ARCH`
- **证据**：
  - `server/src/middlewares/request-log.ts:31-43` 输出纯文本 `METHOD url status Nms`，无 request-id、无 JSON、无慢请求/5xx 计数；`server/src` 中 `console.log` 共 32 处
  - `server/src/middlewares/error-handler.ts:96-100` 未知错误仅 `服务内部错误 (${err.name})`，**不落日志、不带堆栈、不带请求 ID**，线上拿到「服务内部错误 (TypeError)」无法定位
  - `server/src/middlewares/rate-limit.ts` 是进程内固定窗口，无全局一致的限流读数导出
- **修复**：引入 `requestId`（`crypto.randomUUID()` + `AsyncLocalStorage`），日志统一 `JSON.stringify({ts, level, requestId, method, path, status, durationMs, code})`；`errorHandler` 对 5xx 记录 `message + stack + requestId`（仅日志，不出网）；`/api/health` 暴露 5xx 速率与事件循环延迟。

#### F-13 「行数棘轮」副作用：压缩行与超大文件并存，可读性被系统性牺牲
- **类别**：`DUP` / `ARCH`
- **证据**：
  - 脚本统计：`server/src` 有 **73 行长度 >200 字符（其中 6 行 >400）**，`client/src` 35 行 >200 字符；典型如 `agent-loop.service.ts:422`（一行含 `deleteAfter` + `bumpCounters` + 注释）、`:464`（一行内含 `if` + 对象字面量 + `await`）、`schema.ts:772-778`（三条语句挤一行）、`services/rsi/rsi-overview.service.ts:47`（`verdicts: any[]`）
  - `scripts/check-file-size.mjs` 输出：**97 个文件当前超过 300 行**但被基线豁免；最大文件 `agent-loop.service.ts` 1542 行、`checkpoint.service.ts` 1307 行、`eval/suites.ts` 1039 行、`schema.ts` 800 行；`env.ts` 因触线把配置拆到 `env-agent-slice.ts`，`ADMIN_TOKEN` 干脆另起 `admin-token.ts` 绕过校验
  - 多行 `import` 被压成 `import a from 'x'; import b from 'y';` 单行（`agent-loop.service.ts:5-10`）
- **影响**：断点调试、diff 审阅、异常堆栈列号都会失真；新人无法判断语义边界；「压行数」成为通过门禁的手段后，门禁本身失去意义。
- **修复**：把「行数」棘轮改为「圈复杂度 + 函数长度（≤60 行）+ 单行语句数（≤1）+ max-len 180」的组合门；将 `check-file-size` 的超大豁免文件列入明确的重构清单并按模块拆分（`agent-loop` 抽 turn-executor、persistence、slot-pipeline；`schema.ts` 按领域拆 DDL 常量；`checkpoint.service` 抽 blob-store / manifest / restore）；对新增代码禁止多语句单行（eslint `max-statements-per-line: 1`）。

#### F-14 分层与命名不一致（DB / 仓储 / 迁移）
- **类别**：`ARCH` / `DUP`
- **证据**：
  - **仓储两处**：`server/src/repositories/` 18 个（checkpoint、judge、plan、policy、routine、skill、trace…），`server/src/services/memory/` 下另有 8 个 `*.repository.ts`（session、message、tool-call、tool-result、approval、provider-capability、anchor）——同一个仓储模式被放在两个目录，依赖方向不统一（`repositories/routine.repository.ts` 反向 import `repositories/db.ts` 而 `services/memory` 用相对路径 `../../repositories/db.js`）。
  - **迁移寄居**：DDL/迁移逻辑分布在 `repositories/schema.ts`、`schema-migrations.ts`、`plan-schema.ts`、`proactive-schema.ts` + `services/{code-review,fullstack-adapt,post-sync-verify}/migration.ts`，顺序在 `applyMigrations` 中跳跃（002→003→004→005→006→014→5→7→8→9→10→11→12→13→15→16→17→18→19→20→21→22）。
  - **列命名两套**：`sessions/messages/tool_calls/approvals/anchors/workspace_checkpoints` 用 `snake_case`，`routines/work_proposals` 用 `camelCase`（`createdAt`、`nextRunAt`、`lastSkipReason`），`routine.repository.ts:7` 注释承认「沿用规格书」。同一 DB 两套命名直接污染 repository 行类型与 JSON 映射。
  - **重复定义**：`schema.ts:342` 与 `:344` 重复 `CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_judge`；`schema.ts:338` 一行含两条 `CREATE INDEX`。
  - **builder 缓存**：全局 `rsi-apply.routes.ts:63-69` 把 `/rsi/proposals/:id` 同时注册在 `rsi-apply` 与 `rsi-proposals` 两个路由文件（`routes/index.ts:117-119` 两处 `v1.use('/rsi', ...)`），命中顺序决定语义，属于脆弱设计。
- **修复**：仓储统一放 `repositories/`（或全部收进 `repositories/` 子目录按领域分）；迁移收敛到 `repositories/migrations/00x_*.ts` 顺序数组执行，启动时打印实际应用的版本号；新表列名统一 snake_case（旧表在下次结构迁移时顺带重命名）；合并重复索引；冲突路径合并到一个路由文件。

---

### P3 — 改进项

#### F-15 脱敏规则三处重复且语义已分叉
- **类别**：`DUP` / `ERR`
- **证据**：服务端 `error-handler.ts:20` `SECRET_KEY_RE = /(api[_-]?key|…|token|…)/i` **未锚定**（`test(key)` 子串匹配，`promptTokens/totalTokens` 这类合法指标键会被整键丢弃）；服务端 `request-log.ts:13` 锚定整名；客户端 `api-http.ts:60` 显式加了 `^.*…$` 锚定结尾并注释「避免命中 tokenCount/promptTokens」——两端对同一字段判定相反。
- **修复**：抽一份共享敏感字段清单（正则字符串或数组常量），服务端三处 + 客户端一处共同 import/生成；`details` 白名单改为「允许键名单 + 值必须扁平标量」双条件，不做子串黑名单。

#### F-16 遗留死代码/备份文件与类型逃逸
- **类别**：`ENG` / `ARCH`
- **证据**：根目录 `RSI-REVIEW-LOG-NEW.md.bak`、`.bak-r72`…`.bak-r76`、`CAPABILITY-LEDGER.md.bak`、`.self-upgrade/baseline.json.bak*` 多份；`any` 使用 7 处（`rsi.controller.ts:92` `catch (e: any)`、`services/rsi/ledger-migrate.ts:46`、`rsi-overview.service.ts:47` `verdicts: any[]`）；`api-rsi-product.ts` 绕过 `services/api.ts` 统一出口，组件直接深链 import（`EvolutionProductCoverage.tsx:8`）。
- **修复**：清理 `.bak` 到 `archive/` 或删除（git 历史已有）；`any` 改 `unknown` + 收窄；所有 `api-*` 经 `api.ts` 导出。

#### F-17 控制器职责过重：映射、编排、文件 IO 都落在 controller
- **类别**：`ARCH`
- **证据**：
  - `sessions.controller.ts:19-47,195-251` 手写 3 个 row→DTO 映射函数（`publicSession`、message、toolCall 映射），`create()` 内当场签发设备令牌、算哈希、两段写入，`refreshSummary` 直接编排仓储；
  - `plugins.controller.ts:108-150` 在 controller 里同步读写 JSON 文件；
  - `checkpoints.controller.ts:97-120,140-150` 能力闸与确认头校验的 20 行代码块**重复 4 次**，且自带 3 种手写错误体；
  - `app.ts:145` 用 `createPlanController(runtime.db)` 在装配层现建 controller，而其余 25 个 controller 来自 `runtime.*`——依赖注入风格不统一。
- **修复**：DTO 映射下沉到 `services/<domain>/<domain>.mapper.ts`；会话创建/恢复的业务编排移入 `SessionService`（controller 只校验入参+转响应）；checkpoint 闸门写成 `requireCheckpointEnabled()`、`requireConfirmHeader('rollback')` 中间件；`PlanController` 移入 runtime 装配。

#### F-18 错误码里的 `ErrorCode` 与 `AppError` 强耦合的 `unknown code → 500` 仍可静默降级
- **类别**：`ERR`
- **说明**：`AppError.knownCode` 标记已存在但无人消费；`errorHandler` 对未登记码（且调用方没传第三参 status）会回落 `500`，不会在测试中变红。
- **修复**：`errorHandler` 对 `knownCode === false` 的 `AppError` 落一条 `console.error('[unregistered-error-code]', code)`（或直接 500 外喷 alarm），CI 断言 `knownCode` 全为 true。

---

## 4. 交叉测试与协同验证结果

### 4.1 静态契约扫描（前端调用路径 ↔ 服务端路由表）

| 检查项 | 方法 | 结果 |
|---|---|---|
| 客户端调用路径是否都有服务端路由 | 提取 `client/src/services` 中 `get/send` 调用模板，与服务端 107 条路由规范化比对 | **0 条无对应路由**（无错配路径） |
| 服务端路由是否都有前端消费者 | 反向比对 + 人工复核 | **21 条无消费者**（见 F-11 清单），集中在 anchors / artifacts / plans / usage / export.md / 插件写面 / 部分 rsi 读面 |
| 请求体字段级契约 | 逐端点核对 zod schema 与客户端类型 | 发现 1 处幽灵字段：`patchSession.channelMode`（F-11）；`AgentStreamRequest` 客户端类型缺 `rsiMeasure/rsiMeasureSamples/writeScope`（靠服务端 default 兜底，暂无功能影响） |
| 响应体字段级契约 | 抽检 `sessions` 详情、`providers`、`rsi/overview` | 一致；`usage` 字段双端一致（`usageBySession` 聚合 `usage_json`） |
| 错误码注册表 | 扫 `new AppError('X')` 与 `ErrorCode`/`STATUS_BY_CODE` | **41 个登记码之外，11 个码 21 处被使用**（F-05）；另手写错误体 5 种码未走统一壳 |
| SSE 事件枚举 | `AgentEventMap`(18) vs 客户端 `AgentSSEEventType`(18) vs `EVENT_NAMES`(18) | **完全一致**；但为三份手写清单，无编译期约束 |
| 鉴权覆盖矩阵 | 28 个路由文件逐条检查 `managementGuard` / `assertSessionOwned` | 见 F-07 表；管理面 5 组路由被 guard、业务面按会话归属；两者在客户端均无凭据补位（F-04） |

### 4.2 关键业务流程联动验证（后端 × 前端 × 数据库）

| 业务流程 | 后端 | 前端 | 数据库 | 联动结论 |
|---|---|---|---|---|
| 创建会话 → 列表 → 选会话详情 | `POST /sessions` 返回 `{session, recoveryCode, deviceToken}` | `createOnServer` 存令牌、插本地、切 active；`loadList` 串行扇出 N 个令牌请求 | `sessions` 两写（创建 + setRecoveryCode）非原子；`messages.seq` CAS 递增可靠 | **部分失败**：主线可用；F-06 非原子 + F-10 扇出 |
| 发送消息 → SSE 流式（18 类事件） | `AgentController.stream` 预检 404/403；`SseWriter` 首帧 `connecting` | `openAgentStream` 带 `X-Device-Token`；看门狗 120s；`dispatchSSEFrame` 形状守卫 | run/messages/tool_calls 落库 | **通过**；仅 `AgentStreamRequest` 类型手抄风险（F-11） |
| 停止运行（`POST /agent/abort`） | `abort()` 先 `assertSessionOwnership` 再 `abortRegistry.abort` | `abortAgentRun(sessionId)` **不带** `X-Device-Token`，错误 `.catch(console.debug)` | — | **失败**：UI 会话恒 403（F-03） |
| 审批 decision / revise / reissue | `ApprovalService` HMAC 令牌 + 参数摘要 + 状态机 + 三次错配熔断；`approvals` 表 `BEFORE UPDATE` 触发器防重复决策 | `ToolApprovalBar` 提交 `{token, decision}`；`approvalStore` 不做乐观更新 | 决策写入走 `changes===1` 断言 | **通过**（设计质量高） |
| 越界目录授权（`sandbox_grant_required` → decision） | `POST /sandbox-grants/:id/decision` 在 `managementGuard` 之后 | `SandboxGrantBar` 裸 fetch、无任何令牌头 | 授权落 `sandbox_grants` | **本机回环通过；容器/反代/设 ADMIN_TOKEN 必失败**（F-04） |
| MCP 设置 / 插件 / 检查点 / 沙箱权限页面 | 整组 `managementGuard` | 无 admin token 入口；插件走本地 localStorage 实现 | `plugins` 服务端 JSON 与客户端 localStorage 双份 | **容器/反代失败；插件双实现**（F-04/F-08） |
| 思考档位（thinkingLevel）| `AgentLoop.resolveThinkingLevel`：请求级 > 会话级 > 全局，并在 run 开始时 `sessions.patch({thinkingLevel})` 写回 | 选择器写 `composerStore`，随 Agent 请求 `patch.thinkingLevel` 发送；选会话时回填 | `sessions.thinking_level CHECK 0..3` | **通过**（读-写-回填闭环成立；仅 `patchSession` 类型声明冗余） |
| 会话重命名 | `PATCH /sessions/:id` 校验 `title` | 乐观更新，失败回滚 | `sessions.title` 截断 200 | **功能通过，异常处理缺失**：失败静默回滚无提示（F-09） |
| 删除会话 | `DELETE /sessions/:id` → 204；`CASCADE` 清 messages/tool_calls/approvals | `send<void>` 正确把 204 当 `undefined`（`readJsonBody`） | `ON DELETE CASCADE` + `SET NULL` | **通过**（204 空体处理专门修过） |
| 设备恢复（恢复码） | `RecoveryService.recover` 分页全表扫、恒定时间比较、一次性 `consumeRecoveryCode` | `AutoRecoveryModal` 带本会话 token 调 `/sessions/recover` | 两次写入无事务；`recovery_locked_until` 锁 15 分钟 | **逻辑通过，数据一致性有风险**（F-06） |
| RSI/进化面板（`rsi/overview` 等） | `rsi.controller` 聚合 | `api-rsi.ts` 自建 `BACKEND_UNREACHABLE` 归一 | 读多写少 | **通过**，但网络层重复（F-09） |

### 4.3 实跑验证记录

| 命令 | 结果 |
|---|---|
| `cd server && npx tsc --noEmit` | ✅ 通过（0 error） |
| `cd server && npx vitest run tests/plugins-controller.test.ts tests/not-found-middleware.test.ts tests/api-error-shape.test.ts tests/error-handler.test.ts` | ✅ 4 文件 / 28 用例通过（注：`plugins-controller.test.ts` 运行时打印 `[plugins] 读取插件配置失败，降级为空配置: EISDIR`，印证 F-08 路径推导脆弱） |
| `cd client && npx vitest run` | ✅ **70 文件 / 361 用例全部通过**（16.7s；有大量 `act(...)` 警告，属测试噪声） |
| `cd client && npx tsc --noEmit` | ❌ **1 error**：`src/stores/approvalStore.ts(6,1): TS6133`（F-01，构建阻断） |
| `node scripts/check-file-size.mjs` | ✅ PASS（1,763 文件 0 越线；但存量豁免 97 件实际 >300 行） |
| `git status --porcelain` | ❌ 836 项变更（59 修改 / 776 未跟踪 / 1 删除；根目录与 `.self-upgrade` 多份 `.bak`） |

---

## 5. 重构优先级与执行路线

### 批次 0 — 立即止血（当天，低风险，解锁交付）
| 序 | 动作 | 对应问题 | 验收 |
|---|---|---|---|
| 0.1 | 删除 `approvalStore.ts:6` 未使用 import；`client test` 前置 `typecheck` | F-01 | `cd client && npm run build` 通过 |
| 0.2 | `abortAgentRun` 透传 `deviceToken`，失败改 Toast；补契约测试 | F-03 | 带令牌 abort 返回 `aborted:true`；不带 403 |
| 0.3 | 拆分并提交 WIP：契约修复 / 重构 / 文档账本分 3 类 commit；`.bak` 与账本快照入 `.gitignore` 或移出根目录 | F-02 | 工作树干净，CI 绿 |

### 批次 1 — 一致性与安全（1 个迭代，中风险）
| 序 | 动作 | 对应问题 |
|---|---|---|
| 1.1 | 补全 `ErrorCode` 11 个码；`AppError` 构造器类型收紧；新增脚本+测试断言「字面量码 ⊆ 注册表」；手写错误体改 `AppError` 或中间件 | F-05 / F-18 |
| 1.2 | 管理面鉴权方案定稿（推荐 B）：前端 admin 凭据入口 + `api-http` 统一附加 + `ADMIN_TOKEN` 进 `env.ts` 与 `.env.example` + 非回环且无令牌时启动告警 | F-04 |
| 1.3 | 写路径事务化：`createWithRecoveryCode` 单 INSERT；`recover` 两次写入入 `db.transaction`；`patch` 合并；`db.transaction` 嵌套回滚补 `RELEASE SAVEPOINT`；`SCHEMA_SQL + applyMigrations` 整体入事务 | F-06 |
| 1.4 | 新增 `check:api-contract`（调用路径 ⊆ 路由、SSE 枚举两端相等、错误码两端相等）并接入 `test:acceptance` | F-11 |
| 1.5 | 前端网络层收口：升级 `api-http` 为 `request()`（重试/离线/错误归一），迁移 19 处裸 fetch；消灭吞错 `catch {}` | F-09 |

### 批次 2 — 去重与结构（2–3 个迭代，中高风险，需回归护航）
| 序 | 动作 | 对应问题 |
|---|---|---|
| 2.1 | 插件二选一：删除服务端 `/plugins` 或客户端全量改走 API；`validatePlugin` 只留一份；服务端写盘改原子写并移出 controller | F-08 |
| 2.2 | 契约单一来源：`shared/contracts` 或 client `import type` 自服务端；消灭 `types/orchestration.ts` 的 `declare module` 补丁；移除 `patchSession.channelMode` 幽灵字段或服务端补齐 | F-11 |
| 2.3 | 21 个无消费者端点逐项处置（接线：会话导出、usage 对账、计划面板；删除：anchors / artifacts / pin 或明确归入 CLI 面），账本登记 | F-11 |
| 2.4 | 可观测性：`requestId` + JSON 日志 + 5xx 落栈 + 健康面 5xx 指标 | F-12 |
| 2.5 | 行数门升级：新增 `max-len 180`、`max-statements-per-line: 1`、函数长度门；建「97 个豁免文件」拆分清单（先拆 `agent-loop`、`checkpoint.service`、`schema.ts`） | F-13 |
| 2.6 | 结构归一：仓储收口到 `repositories/`、迁移收口到 `repositories/migrations/` 顺序执行、列命名统一 snake_case、去重索引、`/rsi` 重合路径合并 | F-14 |
| 2.7 | 授权模型统一：`deviceScope` 中间件覆盖 routines/proposals/skills/tools PATCH/policy rollback/runs resume；`RoutineController` 改 zod；`/sessions` 改单设备模型消除前端 N 次扇出 | F-07 / F-10 |

### 批次 3 — 持续治理（长期）
| 序 | 动作 | 对应问题 |
|---|---|---|
| 3.1 | 脱敏字段清单单一来源（服务端三处 + 客户端一处同源） | F-15 |
| 3.2 | controller 减脂：DTO mapper 下沉、编排入 service、闸门中间件化、`PlanController` 入 runtime 装配 | F-17 |
| 3.3 | 清理 `any`、深链 import、`.bak` 存量；`CSP`/`localStorage` 凭证（`dt_` 设备令牌）按威胁模型评估改 `sessionStorage`/HttpOnly Cookie（若要跨标签页仍需 localStorage，则至少配严格 CSP + 缩短有效期） | F-16 |

---

## 6. 值得肯定的设计（不应在重构中丢弃）

1. **错误壳与脱敏**：统一 `{error:{code,message,details?}}`，`details` 出网前白名单化，SSE 场景 headersSent 时降级为 `event: error` 帧——考虑到了流式响应的特殊性（`error-handler.ts:1-116`）。
2. **审批安全模型**：参数永远留在服务端，客户端只提交 `{token, decision}`；HMAC 令牌 + 参数摘要 + `approvals` 表 `BEFORE UPDATE` 触发器 + 三次错配熔断 + 修订上限 3 次——状态机与数据库约束互补。
3. **并发正确性**：`messages.seq` 用 `INSERT … SELECT … WHERE MAX(seq)+1 = expected RETURNING *` 的 CAS 自旋，避免 `SELECT MAX+1` 竞态；`insertAt` 用 `BEGIN IMMEDIATE` 关闭 TOCTOU 窗口。
4. **安全纵深**：`ssrf-guard.ts`（含 IPv4-mapped/compatible IPv6 云元数据地址折叠）、`path-jail` + 硬链接/悬空链接守卫、`sys-exec.policy`、`managementGuard` 哈希后恒定时间比较、CSP `script-src 'self'` 且无外部 CDN。
5. **测试文化**：565 个后端测试文件、大量带「反证」说明的用例注释；客户端 361 用例；本次抽样 28+361 用例均绿。
6. **配置校验**：`env.ts` zod schema 对端口/并发/预算做范围校验；`loadDotEnv` 在 test/vitest 下刻意不加载，避免真实 `.env` 污染断言。

---

## 7. 附：复现与复核命令

```bash
# 构建阻断（F-01）
cd client && npx tsc --noEmit

# 测试实跑
cd client && npx vitest run
cd server && npx tsc --noEmit
cd server && npx vitest run tests/plugins-controller.test.ts tests/not-found-middleware.test.ts tests/api-error-shape.test.ts tests/error-handler.test.ts

# 文件行数棘轮
node scripts/check-file-size.mjs

# 工作树现状（F-02）
git status --porcelain | wc -l && git diff --stat | tail -1

# 管理面令牌在客户端零使用（F-04）
grep -rn "X-Codelens-Admin-Token\|ADMIN_TOKEN" client/src || echo "no hits"

# 错误码注册表扫描（F-05）：对照 server/src/utils/errors.ts 的 ErrorCode 与源码中 new AppError('...') 字面量
grep -rnoE "new AppError\('([A-Z0-9_]+)'" server/src --include=*.ts | grep -v test | sort -u
```

---

*报告完。所有 P0/P1 结论均有文件行号或命令输出支撑；未执行项已在「实跑验证记录」中标注为未跑（不构成本报告的通过结论）。*
