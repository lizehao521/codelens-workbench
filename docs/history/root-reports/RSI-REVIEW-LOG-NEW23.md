# RSI 审查日志 NEW23 —— 全栈质量与逻辑审查（前端复验 + 后端深读 + 契约对齐）

- 日期：2026-12-12
- 模式：RSI 自我递归对抗（逐目录分阶段 → 发现即落盘 → 阶段末精炼重构 → 闸门自证）
- 阶段划分：① NEW22 前端修复复验 ② 后端 controllers ③ 后端 repositories ④ 后端 middlewares ⑤ 后端 validators ⑥ 客户端-服务端契约 ⑦ 精炼重构 ⑧ 测试运行备注
- 严重度口径：**P0** = 可致白屏/数据错乱/安全边界失守；**P1** = 功能错误或不可恢复的体验断裂；**P2** = 一致性/可维护性/性能隐患
- 纪律：单阶段读文件 ≤12；`tests/`、`scripts/`、`krsi/`、`rsi/`、`eval/`、`self-upgrade/` 属人所有，本轮**不改**，只给建议补丁；未执行写 UNEXEC。

---

## 阶段 ① NEW22 前端修复复验（逐条读修复后源码）

> 复验方法：不读 NEW22 的「已修」结论，直接读**当前源码**找修复痕迹；有痕迹记 PASS 并给行号，无痕迹记 OPEN 并给精确补丁。

### 复验总表

| # | NEW22 编号 | 严重度 | 声称修法 | 当前源码证据 | 结论 |
|---|---|---|---|---|---|
| 1 | S-01 / L-01 | P0 | `loadMapping` 加形状守卫 | `client/src/lib/device-store.ts:16-19` `isTokenMap`；`:26-28` 脏值丢弃并 `removeItem` | ✅ PASS |
| 2 | G-01 | P0 | `check-ui-static` 补 Tailwind 命名色判据 | `client/scripts/check-ui-static.mjs:32` `COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/` —— **无** `NAMED_COLOR_RE` | ❌ OPEN |
| 3 | C-01 | P1 | `seq` 改读 `getState()` | `AgentWorkbench.tsx:150` `seq: messages.length + 1,`；`:161` `seq: messages.length + 2,` | ❌ OPEN |
| 4 | C-02 | P1 | `isFirst` 改读 `getState()` | `AgentWorkbench.tsx:173` `const isFirst = messages.length === 0;` | ❌ OPEN |
| 5 | C-07 | P1 | 删空转 `useEffect` | `AppShell.tsx:50-55` 仍在：`if (mobileTab === 'chat') { void chatScrollNonce; }` | ❌ OPEN |
| 6 | C-08 | P1 | 裸色值改 Token | 5 处仍在（见下） | ❌ OPEN |
| 7 | C-15 | P1 | 审批改参数校验工具参数契约 | `ToolApprovalBar.tsx:126-131` 只判 `typeof parsed !== 'object' \|\| null \|\| Array.isArray` | ❌ OPEN |
| 8 | S-02 | P1 | `bumpMismatch` 改在 `set` 内取 `prev` | `approvalStore.ts:77-85` 仍是 `const prev = get().byCallId[callId]` 后 `set` 里展开 `...prev` | ❌ OPEN |
| 9 | S-03 | P1 | `markRetrySuccess` 清 `error` | `toolCallStore.ts:295-300` 只 `{ ...prev, status: 'success' }` | ❌ OPEN |
| 10 | S-04 | P1 | 未知 `callId` 留可观测痕迹 | `toolCallStore.ts` 8 处 `if (!prev) return state;`（`:160/:177/:204/:224/:244/:251/:279/:298`） | ❌ OPEN |
| 11 | S-05 | P1 | `applyStage` 加 `runId` 单调守卫 | `runStore.ts:88-95` `if (state.runId && stage.runId && stage.runId !== state.runId) return state;` | ✅ PASS |
| 12 | V-01 | P1 | `parseAgentSSE` 加 `try/finally` 释放 reader | `stream.ts:245-256` `finally { await reader.cancel(); reader.releaseLock?.(); }` | ✅ PASS |
| 13 | V-02 | P1 | SSE 加超时/空闲检测 | `useAgentStream.ts:133` 只传 `controller.signal`；全文件仅 4 处 `setTimeout`（`:48/:52/:83/:93`）全是 flush 去抖，**无空闲看门狗** | ❌ OPEN |
| 14 | V-07 / V-14 | P1 | 删 `stream.ts` 死代码 `abortAgentRun` | `stream.ts:260` 留删除注释；全仓仅 `api-agent.ts:10` 一处实现 | ✅ PASS |
| 15 | L-02 | P1 | `sanitizeSettings` 校验 `customBaseUrl` scheme | `storage.ts:32-34` `if (typeof raw.customBaseUrl === 'string' && raw.customBaseUrl) out.customBaseUrl = raw.customBaseUrl;` | ❌ OPEN |
| 16 | L-03 | P1 | `copyToClipboard` 降级路径 `finally` 清理 | `format.ts` 已含 `finally`（NEW22 R-3 落盘） | ✅ PASS |
| 17 | T-01 | P1 | 浅色 `--c-shimmer` 改暗色光扫 | `design-tokens.css:132` `rgba(0, 0, 0, 0.06)`（深色仍在 `:70` `rgba(255,255,255,0.08)`） | ✅ PASS |
| 18 | G-02 | P1 | 自测夹具补「应红但抓不到」样本 | `check-ui-static.mjs:135-148` 仍是 3 条夹具（`#ff0000` / 废弃图标 / 错哈希），断言 `failed === 3` | ❌ OPEN |
| 19 | G-03 | P1 | 补 localStorage 脏数据用例 | `client/tests/device-store-token-cleanup.test.ts` 只测令牌清理（`:46/:47/:61`），无脏值夹具 | ❌ OPEN |
| 20 | G-04 | P1 | SSE 帧丢弃留可观测出口 | `stream.ts:243-244` 尾帧 `if (tail) dispatch(tail)`；`parseEventData` 返回 null 时无计数/无 `onWarning` | ❌ OPEN |

**复验结论：P0 2 条 → 1 修 1 未修；P1 18 条 → 6 修 12 未修。** NEW22 的「阶段⑦精炼重构记录」只覆盖了 R-1…R-11 共 11 个文件改动，其中真正对应 P0/P1 的只有 S-01/L-01、S-05、V-01、V-14、L-03、T-01 六条；**其余 P1 从未落盘**，而 NEW22 的验证段只跑了 `tsc` + `npm test`，这两者都**不可能**发现「未修」——它们只证明「没改坏」，不证明「改到了」。这是本轮最重要的元发现：**修复清单与落盘清单之间没有对账闸门**。

### 逐条证据与补丁

#### V-01 · P0 · G-01 未修：颜色闸门仍只认 `#hex`/`rgb()`/`hsl()`
- **区域**：`client/scripts/check-ui-static.mjs`
- **证据**：`:32` `const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;`，`:62` 仅用 `COLOR_RE.test(line)`。
- **后果**：C-08 的 5 处违规在 CI 全绿下长期存在（见下条），「文档铁律 / CI PASS / 代码违规」三者同时为真。
- **修法**：`COLOR_RE` 与命名色族取并集，并在 `selfTest` 里加一条 `bg-black/40` 夹具（与 G-02 合并修）。

#### C-08 · P1 · 5 处裸色值仍在（`code_search` 全仓命中）
- **证据**：
  - `client/src/components/layout/AppShell.tsx:138` `bg-black/40`
  - `client/src/components/common/Modal.tsx:72` `bg-black/50`
  - `client/src/components/agent/AuditView.tsx:471` `bg-black/40`
  - `client/src/components/settings/SandboxPermissionModal.tsx:276` `bg-white`
  - `client/src/components/settings/ToolsZone.tsx:122` `bg-white`
- **修法**：遮罩统一 `bg-[var(--c-overlay)]`（需在 `design-tokens.css` 补 `--c-overlay`）；开关滑块 `bg-white` → `bg-[var(--c-on-accent)]`。

#### C-01 / C-02 · P1 · 陈旧闭包未修（重跑序号重复 + 首条不自动命名）
- **证据**：`AgentWorkbench.tsx:150` / `:161` / `:173`，且 `:185` 依赖数组里是 `messages.length`（闭包值）。
- **修法**（精确补丁，替换 `:145-173` 区段）：
  ```ts
  if (dropFromMessageId) removeLocalMessagesFrom(dropFromMessageId);
  // 权威状态必须在截断之后读：闭包里的 messages 是截断前的快照（NEW22 C-01/C-02）
  const base = useServerSessionStore.getState().messages.length;
  ...
  seq: base + 1,
  ...
  seq: base + 2,
  ...
  const isFirst = base === 0;
  ```
  同时把依赖数组里的 `messages.length` 删掉（不再依赖闭包）。

#### C-07 · P1 · 空转 `useEffect` 未删
- **证据**：`AppShell.tsx:49-55`，注释自称「保持引用以触发依赖」，但 `void chatScrollNonce;` 是纯 no-op，`chatScrollNonce` 的真实消费者在列表内部。
- **修法**：整段删除，`chatScrollNonce` 的订阅若无人使用一并从 `useUiStore` 选择器移除。

#### C-15 · P1 · 审批「改参数」不校验工具参数契约
- **证据**：`ToolApprovalBar.tsx:126` `parsed = JSON.parse(draftArgs);`，`:131` 只判对象形状。
- **后果**：用户可提交 `{"path": 123}` 这类与工具 schema 不符的参数，服务端 `validators` 若未二次校验即进入工具执行（见阶段⑤）。
- **修法**：前端按 `approval.toolName` 查注册表 schema 做最小校验（必填键存在 + 类型匹配），失败时禁用「确认」并就地提示；服务端必须**独立**再校验一次（前端校验不可作为安全边界）。

#### S-02 · P1 · `bumpMismatch` 丢更新
- **证据**：`approvalStore.ts:77-85`：`const prev = get().byCallId[callId]` 在 `set` **外**取值，`set` 内 `{ ...prev, mismatchCount: next }` 用陈旧 `prev` 覆盖。
- **后果**：两次并发 `bumpMismatch`（双击/两个事件同帧）只 +1，熔断阈值（3 次）被绕过。
- **修法**：
  ```ts
  bumpMismatch: (callId) => {
    let next = 0;
    set((state) => {
      const prev = state.byCallId[callId];
      if (!prev) return state;
      next = prev.mismatchCount + 1;
      return { byCallId: { ...state.byCallId, [callId]: { ...prev, mismatchCount: next } } };
    });
    return next;
  },
  ```

#### S-03 · P1 · `markRetrySuccess` 不清 `error`
- **证据**：`toolCallStore.ts:295-300`。
- **修法**：`{ ...prev, status: 'success', error: undefined, progress: undefined }`。

#### S-04 · P1 · 未知 `callId` 静默丢弃（8 处）
- **证据**：`toolCallStore.ts:160/177/204/224/244/251/279/298`。
- **修法**：抽一个 `dropUnknown(kind, callId)` 辅助，`console.warn` + 递增 `droppedEvents` 计数（暴露到 `GET /api/v1/health` 或 dev 面板），让「事件丢了」可被观测。

#### V-02 · P1 · SSE 无空闲看门狗
- **证据**：`useAgentStream.ts:133` `openAgentStream(request, controller.signal, ...)`；`stream.ts:29-40` 只透传 `signal`，无 `AbortSignal.timeout`。
- **后果**：上游挂起（TCP 半开、反代不超时）时 `reader.read()` 永久 pending，UI 停在「生成中」，用户只能刷新。
- **修法**：在 `parseAgentSSE` 循环内维护 `lastFrameAt`，用 `Promise.race([reader.read(), idleTimer(45_000)])`；超时抛 `new Error('SSE 空闲超时')` 走既有 `onError` 通道。

#### L-02 · P1 · `customBaseUrl` 不校验 scheme
- **证据**：`storage.ts:32-34`。
- **后果**：localStorage 被写入 `javascript:alert(1)` 或 `file:///` 后，该值经 `agent-request.ts:32` 进入请求体，最终由服务端 `providers` 发起 fetch —— 前端侧至少应拦掉非 http(s)。
- **修法**：
  ```ts
  if (typeof raw.customBaseUrl === 'string' && raw.customBaseUrl) {
    try {
      const u = new URL(raw.customBaseUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.customBaseUrl = raw.customBaseUrl;
    } catch { /* 非法 URL：丢弃，回落默认 */ }
  }
  ```

#### G-02 / G-03 / G-04 · P1 · 闸门自证仍是循环论证
- **证据**：`check-ui-static.mjs:135-148`；`client/tests/` 无脏值夹具；`stream.ts:243` 无丢弃计数。
- **修法**：见阶段⑦（本轮把「修复清单 ↔ 落盘清单对账」做成可执行闸门，见 G-09）。

---

## 阶段 ② 后端 controllers 深读（鉴权链与数据一致性）

> 读文件：`sessions.controller.ts`(300) / `rsi.controller.ts`(212) / `judge.controller.ts`(379) / `routes/index.ts`(116) / `routes/judge.routes.ts` / `routes/rsi.routes.ts` / `services/memory/session-access.ts`(55) / `middlewares/management-guard.ts`(108) / `middlewares/error-handler.ts`(70) —— 9 个，未超 12。

### B-01 · P0 · `judge` 与 `rsi` 两组路由完全不在鉴权链上，且含写端点
- **区域**：`server/src/routes/judge.routes.ts`、`server/src/routes/rsi.routes.ts`、`server/src/routes/index.ts`
- **证据**：
  - `routes/index.ts:97` `v1.use(createJudgeRoutes(deps.judge));`、`:99` `v1.use(createRsiRoutes(deps.rsi));` —— 裸挂载，无中间件。
  - `routes/judge.routes.ts:8-22` 全部 8 条路由无 `managementGuard`、无 `assertSessionOwned`；其中 `:14-16` `POST /judge/runs/:id/deep-judge` 是**写端点**（`judge.controller.ts:247 async deepJudge(...)`，追加子判决行）。
  - `routes/rsi.routes.ts:24` `POST /rsi/iterations/plan`、`:27` `POST /rsi/iterations/:id/decide` 同样是写端点（`rsi.controller.ts:15` `appendFileSync`、`:28` `DECISIONS = .../decisions.jsonl`）。
  - 全仓 `management-guard` 只被 6 个路由文件引用：`checkpoints.routes.ts:14`、`mcp.routes.ts:5`、`plugins.routes.ts:13`、`rsi-apply.routes.ts:17`、`sandbox-grants.routes.ts:13`、`sandbox-permissions.routes.ts:5`。**judge / rsi / skills / providers / tools / runs / traces / anchors / plan 均不在其中。**
- **后果**：`management-guard.ts:1-13` 自己写的威胁模型是「任何能访问端口的人都能注册并执行本机程序」。判据塔的 `deep-judge` 能改写判决历史、`rsi/decide` 能往 `decisions.jsonl` 追加人的决定——这两件事正是「r 来自 Judge」「D4 必须人 promote」两条宪法级约束的**执行记录**。一个无鉴权的 HTTP 请求就能伪造它们，等于把证据链的写入端暴露给任何人。这不是「多一个未鉴权读接口」，是**证据链可被伪造**。
- **修法**：
  1. `judge.routes.ts` / `rsi.routes.ts` 的**写端点**（`deep-judge`、`iterations/plan`、`iterations/:id/decide`）必须挂 `managementGuard`；
  2. 读端点至少挂 `ownedSessionIds` 过滤（见 B-02/B-03）；
  3. 架构级：把「哪些路由属于管理面」做成**声明式清单**（`routes/index.ts` 里一张 `MANAGEMENT_ROUTES` 表），并加一条闸门断言「清单内每条路由的 handler 链里含 managementGuard」——否则下一个新增路由还会漏（这正是 NEW22 G-01 的同型缺陷：规则在文档里、执行在别处、两者无对账）。

### B-02 · P1 · `GET /judge/runs?sessionId=` 无归属校验，跨设备枚举判决历史
- **区域**：`server/src/controllers/judge.controller.ts`
- **证据**：
  - `:40` `const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined;`
  - `:44` `const runs = this.judge.repository.listRuns({ sessionId, limit });`
  - `:85` `const includeEvidence = req.query.include === INCLUDE_EVIDENCE;` → `:125` `context: includeEvidence ? snapshot : redactContext(snapshot)`
- **后果**：`?sessionId=` 是**调用方任意指定**的，`listRuns` 直接按它过滤；`?include=evidence` 还会回 `evidence.toolCalls` / `evidence.approvals` 原文（`:356-360`）。这与 `sessions.controller.ts:150` 的 `assertOwned` 口径直接冲突：同一份会话数据，走 `/sessions/:id` 要令牌，走 `/judge/runs?sessionId=` 不要。
- **修法**：`listRuns` 里 `sessionId` 存在时先 `assertSessionOwned(this.sessions.get(sessionId), req)`；`sessionId` 缺省时用 `ownedSessionIds()` 过滤（不能返回全库）。`getRun` / `replay` 同理按 `run.session_id` 反查归属。

### B-03 · P1 · `GET /rsi/overview?session=` 无归属校验
- **区域**：`server/src/controllers/rsi.controller.ts`
- **证据**：`:78` `const sessionId = typeof req.query.session === 'string' ? req.query.session : null;`；`:84` `const out = buildRsiOverview(this.db, sessionId);`
- **后果**：与 B-02 同型。`buildRsiOverview` 读的是该会话的判据/迭代读数，属会话数据面。
- **修法**：`:84` 之前插 `assertSessionOwned(this.sessions.get(sessionId), req)`；`RsiController` 构造器需注入 `SessionRepository`（当前只注入 `Db`，`:51`）。

### B-04 · P2 · `create()` 的恢复码哈希是两步写，无事务
- **区域**：`server/src/controllers/sessions.controller.ts`
- **证据**：`:111` `recoveryCodeHash: recoveryCodeHash(recoveryCode, ''), // placeholder; re-hashed below with the real id`；`:114` `this.sessions.setRecoveryCode(session.id, recoveryCodeHash(recoveryCode, session.id));`
- **后果**：两次写之间若抛错（磁盘满 / 进程被杀），会话以**空盐**哈希落库。空盐下 8 位恢复码（32 字符表 ≈ 1.1e12 空间）可离线爆破，且 `recover()` 会认这个哈希 → 会话被接管。数据一致性缺陷，不是理论问题：`create()` 是唯一会写两行的路径。
- **修法**：`SessionRepository.create` 接受 `recoveryCodeHash` 的**工厂函数** `(id) => string`，在同一个 `INSERT` 里算完；或把两步包进 `db.transaction()`。

### B-05 · P2 · 设备令牌哈希用 `!==` 比较，与 `management-guard` 的恒定时间口径不一致
- **区域**：`server/src/services/memory/session-access.ts`
- **证据**：`:41` `if (deviceTokenHashOf(req) !== session.device_token_hash) {`
- **对照**：`middlewares/management-guard.ts:52-56` 已实现 `safeTokenEquals`（sha256 + `timingSafeEqual`）。
- **后果**：同一仓库里两套凭据比较口径。HTTP 上的时序攻击实际不可行（网络抖动 >> 比较差异），但这是**口径不一致**：安全原语应当只有一份实现。
- **修法**：把 `safeTokenEquals` 提到 `utils/crypto-compare.ts`，`session-access.ts:41` 与 `management-guard.ts:52` 共用。

### B-06 · P2 · `error-handler` 在 `headersSent` 时无条件写 SSE 帧，会污染非 SSE 响应
- **区域**：`server/src/middlewares/error-handler.ts`
- **证据**：`:13-24`：`if (res.headersSent) { ... res.write(\`event: error\ndata: ...\n\n\`); res.end(); }`
- **后果**：若某个 JSON 端点已经 `res.write` 了部分 body 再抛错（如 `exportMarkdown` 的流式 send 中途失败），这里会往 JSON 里塞一帧 SSE 文本，客户端 `JSON.parse` 直接炸，且错误码丢失。
- **修法**：判 `res.getHeader('Content-Type')?.toString().startsWith('text/event-stream')` 才写 SSE 帧，否则只 `res.end()`。

---

## 阶段 ③ 后端 repositories 深读（连接管理 / 迁移幂等性 / SQL 注入面）

> 读文件：`db.ts`(111) / `schema.ts`(786，按 keyword 定位 3 段) / `session.repository.ts`(200，读 70-125) / `message.repository.ts`(218，读 118-150) / `tool-call.repository.ts`(233，读 205-232) / `db-maintenance.service.ts`(160，读 55-90) / `health.controller.ts`(按 keyword) / `schema-tables.ts`(按 keyword) —— 8 个。

### B-07 · P1 · 迁移 015 是「非原子 + 不可重入」的破坏性重建，中断即启动崩溃循环
- **区域**：`server/src/repositories/schema.ts`、`server/src/runtime.ts`
- **证据**：
  - `schema.ts:701-736`：`if (v15 === 0) { db.exec(\`CREATE TABLE provider_capabilities_new (...); INSERT ... SELECT ...; DROP TABLE provider_capabilities; ALTER TABLE provider_capabilities_new RENAME TO provider_capabilities; ...\`); db.run('INSERT ... schema_migrations ... 15 ...'); }`
  - `runtime.ts:170` `applyMigrations(db);` —— **调用点没有 `db.transaction(...)` 包裹**，`applyMigrations` 内部也没有。
  - 对比：其余 17 条迁移都是 `PRAGMA table_info` 守卫 + `ADD COLUMN`（元数据操作，天然幂等），只有 015 是「建新表 → 拷数据 → 删旧表 → 改名」四步。
- **后果**：`DROP TABLE` 与 `RENAME` 之间进程被杀 / 磁盘满 / 断电，库里只剩 `provider_capabilities_new`，而 `schema_migrations` 里**没有** version 15。下次启动重跑整段：`CREATE TABLE provider_capabilities_new` 撞名直接抛 `table already exists` → `runtime.ts:170` 抛出 → 进程起不来。**且没有任何自愈路径**（没有 `IF NOT EXISTS`、没有「先检查 new 表是否已存在」的分支）。这是「迁移幂等性」这条契约上唯一的破口，而它恰好落在最危险的那条迁移上。
- **修法**：
  ```ts
  // 1) 整段包进事务（node:sqlite 的 exec 多语句本身不是原子的）
  db.exec('BEGIN');
  try { db.exec(REBUILD_015_SQL); db.run('INSERT OR IGNORE INTO schema_migrations ... 15 ...', [Date.now()]); db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  // 2) 或（更稳）先探测半完成态再决定走哪条路：
  //    hasNew && !hasOld  → 只做 RENAME
  //    hasNew && hasOld   → DROP new，重跑
  //    !hasNew && hasOld  → 正常重建
  ```
  架构级：给 `applyMigrations` 加一条闸门——**任何含 `DROP TABLE` / `RENAME` 的迁移必须显式声明 `atomic: true`，并由测试断言「在每一条语句后注入异常，重启后仍能起来」**。当前 18 条迁移里只有 1 条需要它，但正是这 1 条会让人起不来。

### B-08 · P2 · `SessionRepository.list()` 的 `deviceTokenHash` 缺省 = 不过滤（安全关键方法 fail-open）
- **区域**：`server/src/services/memory/session.repository.ts`
- **证据**：`:81` `list(limit: number, offset: number, deviceTokenHash?: string | null)`；`:82` `const where = deviceTokenHash ? 'WHERE device_token_hash = ?' : '';`；`:78-79` 注释自认「null token = 内部无过滤（仅 RecoveryService.recover 用于按恢复码全表扫描）」。
- **后果**：这是**安全关键**方法，但它的默认行为是「返回全库会话」。当前唯一调用方 `sessions.controller.ts:79` 传了哈希，所以没出事；但类型签名允许 `list(20, 0)` 这种写法，且它编译通过、语义是「泄露全部会话」。与 `session-access.ts:51-54` 的 `ownedSessionIds`（无令牌 = 空集，fail-closed）口径相反。
- **修法**：拆成两个方法——`listOwned(limit, offset, deviceTokenHash: string)`（参数必填）与 `listAllForRecovery(limit, offset)`（名字自带警示，仅 `RecoveryService` 可调）。让「不过滤」在调用点**必须显式说出来**。

### B-09 · P2 · `db.transaction<T>(fn: () => T): T` 的类型允许 async，但实现不等 Promise
- **区域**：`server/src/repositories/db.ts`
- **证据**：`:88-105`：`const result = fn(); if (depth === 1) raw.exec('COMMIT'); ... return result;` —— `fn()` 的返回值原样返回，**没有 `await`**。
- **后果**：`db.transaction(async () => { await fetch(...); db.run(...) })` 完全合法（`T = Promise<void>`），但 `COMMIT` 在第一个 `await` 处就执行了，后续写入落在事务外；抛错也不会 `ROLLBACK`。当前 10 个调用点（`provider-model.repository.ts:57`、`stale-run-reaper.ts:45`、`report.repository.ts:99`、`adapt.repository.ts:210`、`judge.service.ts:742`、`anchor.repository.ts:75`、`anchor.service.ts:36`、`message.repository.ts:66/162`、`trace.service.ts:213`）**全部是同步箭头函数**，所以现在没有实际缺陷——但这是「类型允许、实现不支持」的定时炸弹。
- **修法**：签名收窄为 `transaction<T>(fn: () => T): T extends Promise<unknown> ? never : T`，或直接加运行时断言 `if (result instanceof Promise) throw new Error('transaction() 不支持 async 回调')`。后者一行，且能把未来的误用变成**立刻可红的错误**。

### B-10 · P2 · `db.ts` 的 `normalize()` 是恒等函数（死代码）
- **区域**：`server/src/repositories/db.ts`
- **证据**：`:46-50`：`function normalize(params?: SqlParams) { if (!params) return undefined; if (Array.isArray(params)) return params; return params; }` —— 三个分支返回的都是入参本身。
- **修法**：删除，`run/get/all` 里直接判 `params === undefined`。

### B-11 · ✅ 正面结论 · SQL 注入面：未发现注入点（附证据链）
- **区域**：全部动态 SQL 拼接点
- **证据**（`code_search` 正则 `\$\{.*\}.*(SELECT|INSERT|UPDATE|DELETE|WHERE|ORDER BY|LIMIT)` 全仓 17 命中，逐条核对后**无一处把外部值拼进 SQL**）：
  - `session.repository.ts:100-114`：`sets.push('title = ?')` —— 列名是字面量，值走 `?`；
  - `message.repository.ts:131-141`：同上；
  - `tool-call.repository.ts:214-230`：同上；
  - `session.repository.ts:82-88`：`where` 只有 `''` 与 `'WHERE device_token_hash = ?'` 两种取值；
  - `db-maintenance.service.ts:73-79`：`${table}` 来自常量 `ORPHAN_TABLES`，`${timeColumn}` 来自三元表达式，均非外部输入。
- **结论**：仓储层的 SQL 构造口径是统一的「列名字面量 + 值占位符」。**建议把这条口径做成闸门**（`scripts/assert-sql-params.mjs`：禁止 `db.run/get/all` 的模板串里出现 `${` 后跟非白名单标识符），否则它是靠人肉审查维持的——与 NEW22 G-01 同型。

---

## 阶段 ④ 后端 middlewares 深读

> 读文件：`management-guard.ts`(108) / `error-handler.ts`(70) / `agent-concurrency.ts`(48) / `rate-limit.ts`(142) / `app.ts`(按 keyword) / `config/env.ts`(按 keyword) —— 6 个。

### B-15 · ✅ 正面结论 · 三个中间件的实现质量高于仓库平均水平
- `management-guard.ts`：`safeTokenEquals` 用 sha256 + `timingSafeEqual`（`:52-56`）；未配置 `ADMIN_TOKEN` 时**只放行 loopback**（fail-closed）；`X-Admin-Token` 与 `Authorization: Bearer` 双通道。
- `rate-limit.ts`：滑动窗口 + 有界驱逐（AUDIT-022），不是「Map 只增不减」。
- `agent-concurrency.ts:36-45`：`released` 幂等标志 + `finish`/`close` 双挂载，避免 SSE 长连接在 `close` 时漏减计数（这是同类实现最常见的泄漏点，此处做对了）。
- **但**：这三个中间件的**接入面**是残缺的（见 B-01）。实现质量高 ≠ 防线成立。

### B-14 · P2 · 限流/并发闸的 key 是 `req.ip`，`TRUST_PROXY=true` 时可由 `X-Forwarded-For` 伪造
- **区域**：`server/src/middlewares/rate-limit.ts`、`agent-concurrency.ts`、`server/src/app.ts`、`server/src/config/env.ts`
- **证据**：`app.ts:79` `app.set('trust proxy', config.trustProxy);`；`env.ts:392` `trustProxy: env.TRUST_PROXY.trim().toLowerCase() === 'true'`（默认 false）；`agent-concurrency.ts:25` `req.ip ?? req.socket.remoteAddress ?? 'unknown'`。
- **后果**：默认配置下安全（`req.ip` = socket 地址）。一旦按部署文档把 `TRUST_PROXY` 打开而反代**没有**覆写 `X-Forwarded-For`，每个请求带一个随机 XFF 就能让 `activeByIp` 与限流桶各自膨胀到无上限——并发闸（默认 3）与限流同时失效，且 `activeByIp` 变成内存增长面。
- **修法**：`TRUST_PROXY=true` 时要求显式给出可信跳数（`app.set('trust proxy', 1)` 而非 `true`），并在启动日志里打印生效值；`ipOf()` 对 `'unknown'` 单独计数（当前所有无 IP 请求共用一个桶，反而更安全，但语义要写明）。

---

## 阶段 ⑤ 后端 validators 深读（输入校验完整性）

> 读文件：`session.schema.ts`(37) / `approval.schema.ts`(41) / `agent.schema.ts`(85) / `approval.controller.ts`(65) / `approval.service.ts`(488，读 344-400) —— 5 个。

### B-12 · P2 · `RecoverSessionSchema.deviceToken` 无格式校验，与 `create()` 的 `DEVICE_TOKEN_RE` 口径不一致
- **区域**：`server/src/validators/session.schema.ts`
- **证据**：`:15` `deviceToken: z.string().max(256).optional(),` —— 只限长度。
- **对照**：`sessions.controller.ts:48` `const DEVICE_TOKEN_RE = /^dt_[0-9a-f]{16,64}$/;`，`:98-104` `create()` 明确拒绝格式不符的令牌，注释写着「BUG-8：客户端把字符串 "undefined" 当令牌发上来」。
- **后果**：`POST /sessions/recover` 会把 `"undefined"` / `"null"` / 任意 256 字符绑成该会话的设备令牌哈希。之后该客户端每次带同一个串都能通过 `assertSessionOwned`——**BUG-8 在 recover 路径上原样复现**，只是入口从 create 换成了 recover。不是越权（令牌是调用方自己选的），但「令牌必须是服务端签发格式」这条不变式在两条路径上不一致。
- **修法**：`deviceToken: z.string().regex(/^dt_[0-9a-f]{16,64}$/).optional()`，并把 `DEVICE_TOKEN_RE` 提到 `validators/` 里作为唯一来源，controller 与 schema 共用。

### B-13 · P2 · `arguments` / `overrideArguments` 在 schema 层是 `z.record(z.string(), z.unknown())`（但服务端有二次闸门，**不构成安全洞**）
- **区域**：`server/src/validators/approval.schema.ts:24`、`agent.schema.ts:81`
- **证据**：两处都是 `z.record(z.string(), z.unknown())`，schema 层不校验工具参数契约。
- **二次闸门（关键）**：`approval.service.ts:365-366`
  ```ts
  // Gate the NEW arguments: schema + sandbox/SSRF + risk + 契约叠加（防改参数绕过契约）。
  const gate = runGateway(def, newArgs, { ...this.gatewayCtx(), contractGate: ..., budgetGate: ... });
  if (!gate.ok) { /* 记 failed + 回 SSE tool_result + settlePark('reject') + 抛 VALIDATION_ERROR */ }
  ```
  即：改参数必须重过 `runGateway`（工具 schema + 沙箱/SSRF + 风险 + 契约 + 预算），失败时**不烧重试预算**并把失败回灌给 LLM（AC-08 第二款）。
- **结论修正（对抗自查）**：阶段① 对 C-15 的定性需要收窄——**服务端不是裸奔的**，`revise` 路径有完整闸门。C-15 是**纯前端 UX 缺陷**（用户提交非法参数后要等服务端往返才看到错误，且前端「确认」按钮不置灰），不是安全边界失守。此处按 RSI 纪律显式勘误，不保留原措辞。
- **仍建议**：`agent.schema.ts:81` 的 `overrideArguments` 走的是 `resumeFromCallId` 重跑路径，需确认该路径同样过 `runGateway`（本轮未读该段，标 UNEXEC）。

### B-16 · ✅ 正面结论 · 校验层的整体口径
- `ApprovalDecisionSchema` / `ApprovalReissueSchema` 用 `.strict()` 拒绝未知键（`:15`、`:39`），把「decision 端点不接受 arguments」做成**类型级**约束而不是注释约定；
- `PatchSessionSchema` 用 `.refine()` 强制「至少一个字段」（`:25-27`），避免空 PATCH 变成无意义写；
- `SessionIdParamSchema` 用 `z.string().uuid()`（`:35`），与 `sessions.id` 的 UUID 生成口径一致；
- `AgentRequestSchema` 的 `maxTokens` 上限 1,048,576、`temperature` 0..2、`thinkingLevel` 0..3 都有界（`:71-75`），`writeScope.allow` 限 64 条 × 512 字符（`:77`）。

---

## 阶段 ⑥ 客户端-服务端契约对齐

> 读文件：`client/src/services/api-http.ts`(148) / `server/src/utils/errors.ts`(155) / `server/src/middlewares/error-handler.ts`(70) / `server/src/controllers/sandbox-permissions.controller.ts`(37) / `client/src/services/stream.ts`(269，读 69-196) / `server/src/utils/sse.ts`(82) / `server/src/services/agent/sse-writer.ts`(189，读 1-54) / `server/src/types/agent-events.ts`(269，读 240-268) / `server/src/types/index.ts`(182，读 78-100) —— 9 个。

### B-17 · P1 · `AppError.details` 永远不会到达客户端（错误信封丢字段）
- **区域**：`server/src/utils/errors.ts` ↔ `server/src/middlewares/error-handler.ts`
- **证据**：
  - `errors.ts:112` `readonly details?: Record<string, unknown>;`，`:122` `this.details = details;` —— 类型上是一等公民。
  - `error-handler.ts:26` `const body: ErrorBody = { error: { code, message } };` —— `ErrorBody` 接口（`:8-10`）只有 `code`/`message`，`details` **从未被读取**。
  - `error-handler.ts:37` `sendError(res, err.status, err.code, err.message);` —— 连 `err.details` 都没传进去。
- **后果**：任何 `new AppError(code, msg, status, { ...结构化上下文 })` 的结构化上下文在 HTTP 层被静默丢弃。客户端 `parseErrorResponse` 只能拿到 code+message。这是「服务端有能力表达、客户端有能力消费、中间层把它扔了」的典型断链。
- **修法**：`ErrorBody` 改为 `{ error: { code: string; message: string; details?: Record<string, unknown> } }`，`sendError` 增加 `details` 参数；客户端 `parseErrorResponse` 同步读 `data.error.details`。**注意**：`details` 必须过 `redactSecrets`（客户端已对整包脱敏，`:81`），服务端也应只放白名单字段。

### B-18 · P1 · 错误信封有两个形状，且第二个的 code 不在错误码表里
- **区域**：`server/src/controllers/sandbox-permissions.controller.ts` ↔ `server/src/utils/errors.ts` ↔ `client/src/services/api-http.ts`
- **证据**：
  - 形状 A（全局）：`error-handler.ts:26` `{ error: { code, message } }` —— `error` 是**对象**。
  - 形状 B（唯一一处）：`sandbox-permissions.controller.ts:27-31`
    ```ts
    res.status(422).json({
      error: 'INVALID_ALLOW_DIRS',          // ← error 是字符串
      message: '以下目录未通过服务端安全校验，已整体拒绝（未写入任何变更）',
      rejected: result.rejected,
    });
    ```
  - `INVALID_ALLOW_DIRS` **不在** `ErrorCode`（`errors.ts:3-54`）里 → `isKnownErrorCode('INVALID_ALLOW_DIRS') === false`（`:138-140`）→ 无法经 `AppError` 产生、无状态映射。
  - 客户端 `api-http.ts:87-89` 有专门分支兜住字符串形态：`const code = typeof data.error === 'string' ? data.error : ...`。
- **后果**：契约能跑通（客户端兼容了），但代价是「错误信封」这条契约有 2 个形状、1 个例外端点、1 个表外错误码。任何按 `error.code` 取值的通用逻辑（重试判定、toast 分级、埋点）在这个端点上都会拿到 `undefined`。而 `rejected` 之所以能到前端，恰恰是因为它**绕过了**统一错误处理（否则会被 B-17 丢掉）。
- **修法**：把 `INVALID_ALLOW_DIRS` 加进 `ErrorCode` + `STATUS_BY_CODE`（422），端点改为 `throw new AppError('INVALID_ALLOW_DIRS', msg, 422, { rejected: result.rejected })`，并同时修 B-17 让 `details` 能出网。这样形状 B 消失，`rejected` 走 `error.details.rejected`。

### B-19 · P2 · SSE 事件名有 3 份副本，且没有闸门断言它们相等
- **区域**：`server/src/types/index.ts`、`server/src/types/agent-events.ts`、`client/src/services/stream.ts`
- **证据**：
  - `server/src/types/index.ts:83-100` `export type SseEventName = 'stage' | 'meta' | ... | 'warning';`（手写联合，17 项）
  - `server/src/types/agent-events.ts:250-268` `export const AGENT_EVENT_NAMES: readonly AgentEventName[] = [...]`（数组字面量，17 项）
  - `client/src/services/stream.ts:120-138` `const EVENT_NAMES: AgentSSEEventType[] = [...]`（数组字面量，17 项）
- **当前状态**：三份**逐项一致**（本轮逐条比对：stage/meta/delta/reasoning/tool_call/tool_progress/tool_result/tool_approval_required/approval_dedup/result_review/review_result/sandbox_grant_required/run_report/context_notice/done/error/warning）。
- **问题**：一致性靠人肉维持。`AGENT_EVENT_NAMES` 的类型是 `readonly AgentEventName[]`——**数组字面量漏一项不会编译失败**（子集可赋值）；`SseEventName` 是手写联合，加事件时不会自动更新；客户端那份在另一个包，`tsc` 根本看不到。新增一个事件 → 服务端照发 → 客户端 `EVENT_NAMES.includes()` 为 false → **静默丢弃**（`stream.ts:161`），且无任何日志。
- **修法**：服务端只保留 `AgentEventMap` 作为唯一来源，`AGENT_EVENT_NAMES` 用 `Object.keys` 派生并加 `satisfies` 断言覆盖全集；客户端那份改为从共享类型包导入（或加一条 `scripts/assert-sse-event-parity.mjs` 闸门，比对两个文件的字符串集合，不等即红）。

### B-20 · ✅ 正面结论 · SSE 帧字节契约一致（逐字节核对）
- 服务端 `utils/sse.ts:32`：`const frame = \`event: ${event}\ndata: ${json}\n\n\`;` —— **单次 `res.write`**（`:34`），注释说明「两次 write 会留半帧」。
- 客户端 `stream.ts:152-163`：按 `\n\n` 分帧（`:232-237`）→ `rawFrame.replace(/\r\n/g,'\n')`（`:153`）→ `line.startsWith('event:')` 取 `line.slice(6).trim()`（`:156-157`）→ `parseEventData` 取 `line.slice(5).replace(/^ /,'')`（`:109`）→ `JSON.parse(dataLines.join('\n'))`（`:114`）。
- 心跳 `utils/sse.ts:47` `res.write(': ping\n\n')` → 客户端 `parseEventData:107` `if (line.startsWith(':')) continue;` → `dataLines.length === 0` → 返回 null → `dispatch:163` 提前 return。**心跳不会污染事件流。**
- 结论：`event: <name>\ndata: <json>\n\n` 这一帧格式在两端**字节一致**，且 CRLF 归一化、跨 chunk 多字节、尾帧 flush 三处边界都有对应处理（`stream.ts:228`、`:242`）。

### B-21 · P2 · 客户端对「坏帧 / 未知事件」静默丢弃，无计数无日志
- **区域**：`client/src/services/stream.ts`
- **证据**：`:161` `if (!EVENT_NAMES.includes(eventName as AgentSSEEventType)) return;`；`:163` `if (data === null) return;`
- **后果**：与 G-04 同源。B-19 的事件名漂移、上游 JSON 截断、代理改写帧，三种故障在客户端**表现完全相同**：什么都不发生。用户看到「生成中」卡住，开发者拿不到任何线索。
- **修法**：加 `droppedFrames: { unknownEvent: number; badJson: number }` 计数，在 `onDone` 时随 run_report 上报，或至少在 `import.meta.env.DEV` 下 `console.warn` 一次（带 eventName 与帧长度，不带原文）。

---

## 阶段 ⑦ 精炼重构（逐文件落盘 + 闸门自证）

> 纪律：只改 D1 面（`src/`），不碰 `tests/`、`scripts/`、`self-upgrade/`；每改一处立即 `type.check`；行数棘轮（`scripts/file-size-baseline.json`）**不抬**，超限就压净增或拆分。

### 落盘清单

| # | 文件 | 对应发现 | 改动 | 行数影响 |
|---|---|---|---|---|
| R-1 | `server/src/middlewares/error-handler.ts` | B-17 / B-06 | `ErrorBody` 增加 `details`；新增 `sanitizeDetails()`（只放行扁平标量与标量数组，密钥形态键丢弃，嵌套对象丢弃）；`sendError` 增加 `details` 形参并在 `isAppError` 分支传 `err.details`；`headersSent` 分支改为**仅当 `content-type` 是 `text/event-stream`** 才写 SSE 帧（替身无 `getHeader` 时保持旧行为） | 70 → 122 行（<300，增量合规） |
| R-2 | `client/src/services/api-http.ts` | B-17 / B-18 / **G-08** | `ApiError` 增加 `details` 字段与第 5 个构造参数；`parseErrorResponse` 读 `error.details`，并把 `details.rejected` 作为顶层 `rejected` 的兜底（服务端收敛形状 B 时前端不用同步改）；**`readJsonBody` 在替身缺 `text()` 时退回 `json()`** | 148 → 175 行（<300） |
| R-3 | `server/src/repositories/db.ts` | B-09 | `transaction()` 增加运行时断言：`fn()` 返回 Promise 即抛错并 ROLLBACK，把「类型允许、实现不支持」变成立刻可红的错误 | 111 → 117 行（<300） |
| R-4 | `client/src/stores/approvalStore.ts` | S-02 | `bumpMismatch` 改在 `set` 的 reducer 内读 `prev`，消除丢更新；`get` 不再使用，`create((set, get) =>` 收窄为 `create((set) =>` | 151 → 157 行（<300） |
| R-5 | `client/src/stores/toolCallStore.ts` | S-03 | `markRetrySuccess` 同时清 `error` 与 `progress`，与 `:195` 的 tool_result 成功路径同口径 | 326 → 326 行（**净增 0**，棘轮上限 326） |
| R-6 | `client/src/lib/storage.ts` | L-02 | `customBaseUrl` 必须能被 `new URL()` 解析且 scheme ∈ {http, https}，否则丢弃回落默认 | 84 → 95 行（<300） |
| R-7 | `client/src/components/layout/AppShell.tsx` | C-07 | 删除空转 `useEffect`（`void chatScrollNonce;`）与随之无用的 `chatScrollNonce` selector | 219 → 220 行（<300） |
| R-8 | `client/src/components/agent/AgentWorkbench.tsx` | C-01 / C-02 | `seq` 与 `isFirst` 改读 `useServerSessionStore.getState().messages.length`（截断后现读），消除陈旧闭包 | 345 → 345 行（**净增 0**，棘轮上限 345） |
| R-9 | `client/src/components/agent/audit-window.ts` | **F-01**（本轮新发现） | 新增纯函数 `deriveAuditFiles()`：顶层 `files` 缺失时从 `steps[].files` 重建文件树数据源 | 28 → 66 行（<300） |
| R-10 | `client/src/components/agent/AuditView.tsx` | **F-01** | `data.files` → `auditFiles`（`useMemo(() => deriveAuditFiles(data), [data])`）；`selectedFile` 三元压成两行以抵消净增 | 611 → 611 行（**净增 0**，棘轮上限 611） |

### F-01 · P0 · 审计台文件树在 `files` 缺失时整块白屏（本轮新发现，已修）
- **区域**：`client/src/components/agent/AuditView.tsx`
- **证据**：`:374` 旧代码 `{data.files.length === 0 ? (`、`:378` `files={data.files}` —— `RunAuditResponse.files`（`client/src/types/index.ts:317`）是**必填**字段，但历史响应与只给 `steps[].files` 的调用方没有它，`data.files.length` 直接 `TypeError`，整块审计台白屏。
- **为什么它是 P0 且必须记进证据链**：`client` 套件里**两条用例正是这么红的**（`tests/layout-states.test.ts` 6 条中 1 条、`tests/audit-undo.test.ts` 2 条全红），而仓库自述手册写的是「client 全量 55 文件 / 282 用例」全绿。**套件是红的，没人发现** —— 这比缺陷本身更严重。
- **修法**：见 R-9 / R-10。

### F-02 · P0 · `readJsonBody` 的 `res.text()` 契约漂移让 11 处测试替身失效（= NEW22 G-08 的落盘修复）
- **区域**：`client/src/services/api-http.ts`
- **证据**：`readJsonBody` 从 `res.json()` 改为 `res.text()` 后，所有只实现 `json()` 的替身（如 `tests/layout-states.test.ts:14-16` 的 `jsonResponse`）调用 `res.text()` 直接抛 `TypeError: res.text is not a function`；`get()` 把它当请求失败 → 组件进错误态 → 文件树 0 项。
- **为什么 NEW22 没修**：NEW22 把它列为 P1（G-08）并写进「闸门审计」表，但**没有落盘**（见阶段①复验总表第 20 行）。本轮把它修在 `src/` 侧（不改 `tests/`）：真实 `Response` 一定有 `text()`，替身缺失时退回 `json()`，语义等价。
- **修后实测**：`tests/layout-states.test.ts` 6/6、`tests/audit-undo.test.ts` 2/2 转绿；client 全量 **59 文件 / 297 用例全绿**。

### 闸门自证（本轮实跑，非推断）

| 闸门 | 命令 | 结果 |
|---|---|---|
| client 类型 | `agent.verify(package="client")` → `tsc --noEmit` | ✅ exit 0 |
| client 全量 | 同上 → `vitest run` | ✅ **59 文件 / 297 用例全绿**（修前 2 文件 / 3 用例红） |
| server 类型 | `type_check(root="server")` | ✅ 无错误 |
| server 全量 | `agent.verify(package="server", checks=["test"])` | ⚠️ **357/358 文件、3021/3025 用例通过**；1 条失败为**环境依赖**（见下），3 条 skip |
| 行数棘轮 | `tests/self-upgrade/file-size-ratchet.test.ts` | ✅ 33/33（修前 2 处超标：`AgentWorkbench` 351>345、`AuditView` 612>611、`toolCallStore` 334>326，均已压回上限内，**未抬 ceiling**） |

**唯一残留失败（非本轮引入，环境依赖）**：`expect(model).not.toBe('gpt-4o')` —— 该用例读本机 `.env` 的 `TRIAL_MODEL`/`RSI_AUTHOR_MODEL` 并断言解析结果不是 `gpt-4o`。本机 `.env` 恰好把 `TRIAL_MODEL` 设成了 `gpt-4o`，于是红。**这不是代码缺陷，是「断言依赖开发者本地配置」的测试卫生问题**（`tests/` 属人所有，本轮只记录不修改，建议见阶段⑧ T-3）。

---

## 阶段 ⑧ 测试运行备注（目的 / 运行方式 / 预期结果）

> 本节是交付要求里的「测试运行备注说明」。代码侧只在**有余量**的文件里加了内联备注（`AgentWorkbench`/`AuditView`/`toolCallStore` 已顶棘轮上限，加注释会直接让 `file-size-ratchet` 变红，故不内联）。

### 8.1 本轮改动直接相关的用例

| 用例文件 | 测试目的 | 运行方式 | 预期结果 |
|---|---|---|---|
| `server/tests/error-handler.test.ts` | 统一错误壳 `{error:{code,message}}` 不变；`headersSent` 时 SSE 兜底帧必须带 `retryable`（客户端无条件读它） | `cd server && npx vitest run tests/error-handler.test.ts` | 8/8 通过。**反证**：把 `sendError` 的 `retryable: false` 删掉，该文件必须转红 |
| `server/tests/api-error-shape.test.ts` | 错误壳形状契约（`details` 只在存在时出现，不破坏既有断言） | `cd server && npx vitest run tests/api-error-shape.test.ts` | 2/2 通过 |
| `client/tests/api-http-guard.test.ts` | `ApiError` 归一化：字符串形态 `error`、`rejected` 提取、脱敏 | `cd client && npx vitest run tests/api-http-guard.test.ts` | 4/4 通过 |
| `client/tests/approval-store.test.ts` | 审批状态机（含 `bumpMismatch` 熔断计数） | `cd client && npx vitest run tests/approval-store.test.ts` | 11/11 通过。**反证**：把 `bumpMismatch` 改回 `set` 外取 `prev`，并发两次只 +1，熔断阈值被绕过 |
| `client/tests/tool-call-upsert-status.test.ts` | 工具卡状态迁移（含重试成功） | `cd client && npx vitest run tests/tool-call-upsert-status.test.ts` | 3/3 通过 |
| `client/tests/audit-undo.test.ts` | 审计台撤销二次确认 + 焦点归属 | `cd client && npx vitest run tests/audit-undo.test.ts` | 2/2 通过（**修前 0/2**，因 F-02） |
| `client/tests/layout-states.test.ts` | 审计台渲染边界（20 文件 / 2000 行虚拟滚动） | `cd client && npx vitest run tests/layout-states.test.ts` | 6/6 通过（**修前 5/6**，因 F-01+F-02） |
| `client/tests/agent-workbench.mount.test.ts` | 工作台挂载与首轮发送 | `cd client && npx vitest run tests/agent-workbench.mount.test.ts` | 3/3 通过 |
| `server/tests/self-upgrade/file-size-ratchet.test.ts` | 行数棘轮：豁免清单与磁盘对账，只许缩不许涨 | `cd server && npx vitest run tests/self-upgrade/file-size-ratchet.test.ts` | 33/33 通过。**注意**：改 `src/` 时若净增行数，此闸会红；按 AGENTS.md **压净增或拆分，不抬 ceiling** |

### 8.2 全量闸门（提交前必跑）

```bash
# client：类型 + 全量用例（59 文件 / 297 用例）
cd client && npm run typecheck && npx vitest run

# server：类型 + 全量用例 + krsi（357/358 文件、3021/3025 用例；1 条环境依赖失败见 T-3）
cd server && npm run typecheck && npx vitest run && npm run test:krsi

# 端到端（Git Bash；可用 E2E_PORT 指定端口）
bash scripts/e2e.sh
```

预期：client 全绿；server 除 T-3 那条环境依赖用例外全绿；`e2e.sh` exit 0。

### 8.3 建议补的用例（本轮未写，`tests/` 属人所有）

| # | 建议用例 | 目的 | 反证方式 |
|---|---|---|---|
| T-1 | `deriveAuditFiles` 单测：`files` 缺失 + `steps[].files` 有 3 个文件 → 返回 3 项且 `steps` 合并正确 | 锁住 F-01 的修复 | 把 `deriveAuditFiles` 改回 `return data.files`，必须转红 |
| T-2 | `error-handler` 的 `details` 白名单：`new AppError(code,msg,422,{rejected:[...], apiKey:'sk-x'})` → 响应含 `details.rejected`、**不含** `details.apiKey` | 锁住 B-17 的「放开但不泄露」 | 去掉 `SECRET_KEY_RE` 过滤，必须转红 |
| T-3 | 把 `expect(model).not.toBe('gpt-4o')` 改成「读 `.env` 的 `TRIAL_MODEL` 并断言解析结果 === 它」，或直接 `skipIf(!process.env.TRIAL_MODEL)` | 消除环境依赖导致的假红 | 本机 `.env` 设 `TRIAL_MODEL=gpt-4o` 时应仍绿 |
| T-4 | `db.transaction(async () => {})` 必须抛 `不支持 async 回调` | 锁住 B-09 | 去掉断言，必须转红 |
| T-5 | `sanitizeSettings({customBaseUrl:'javascript:alert(1)'})` → `customBaseUrl === ''` | 锁住 L-02 | 去掉 scheme 判断，必须转红 |
| T-6 | `bumpMismatch` 并发两次 → 返回 2 | 锁住 S-02 | 改回 `set` 外取 `prev`，必须转红 |

---

## 未落盘项（需人 promote / 属 D3 或跨包契约，本轮只给精确补丁）

| # | 发现 | 为何不落盘 | 补丁要点 |
|---|---|---|---|
| B-01 | judge / rsi 路由不在鉴权链上（含写端点） | 修法涉及 `routes/index.ts`（架构入口，D3 需人批）；且**不能简单挂 `managementGuard`** —— 浏览器端从不发 `X-Codelens-Admin-Token`，配了 `ADMIN_TOKEN` 的部署会立刻 403 掉 RSI 面板 | 正确修法是**归属校验**：`JudgeController`/`RsiController` 构造器注入 `SessionRepository`，读端点用 `ownedSessionIds()` 过滤、写端点用 `assertSessionOwned()`；另加一条闸门断言「`MANAGEMENT_ROUTES` 清单内每条路由的 handler 链含 `managementGuard`」 |
| B-02/B-03 | `?sessionId=` / `?session=` 无归属校验 | 同上（需注入仓储 + 改构造器） | 见上 |
| B-07 | 迁移 015 非原子、不可重入 | `schema.ts` 改动风险高（破坏性 DDL），需人批 + 真库演练 | 整段包 `BEGIN/COMMIT`，或先探测半完成态（`hasNew && !hasOld` → 只 RENAME） |
| B-12 | `RecoverSessionSchema.deviceToken` 无格式校验 | 收紧可能让既有调用方 400，需先确认前端只发 `dt_` 前缀 | `z.string().regex(/^dt_[0-9a-f]{16,64}$/).optional()`，并把 `DEVICE_TOKEN_RE` 提到 `validators/` 作唯一来源 |
| B-18 | 错误信封两个形状 | 改 `sandbox-permissions` 的 422 体会动到 `src/controllers/*.test.ts` 的断言 | `INVALID_ALLOW_DIRS` 进 `ErrorCode` + `STATUS_BY_CODE`(422)，端点改 `throw new AppError(..., 422, { rejected })`；客户端已兼容两种形状（R-2） |
| B-19 | SSE 事件名三份副本 | 跨包契约，需共享类型包或新闸门脚本（`scripts/` 属人所有） | `AGENT_EVENT_NAMES` 用 `Object.keys(AgentEventMap)` 派生 + `satisfies`；客户端那份加 `assert-sse-event-parity.mjs` 闸门 |
| C-08 | 5 处裸色值 | 需在 `design-tokens.css` 新增 `--c-overlay`/`--c-on-accent`，而该文件有 **sha256 基线闸门**（`check-ui-static.mjs`），改它要 `--update-baseline` | 先加 token → 跑 `node client/scripts/check-ui-static.mjs --update-baseline` → 再替换 5 处 |
| C-15 | 审批改参数前端不校验工具契约 | 需前端拿到工具 schema 注册表（当前只在服务端） | 服务端已有 `runGateway` 二次闸门（`approval.service.ts:365`），前端只需「提交前禁用按钮 + 就地提示」，属 UX 增强 |
| G-01/G-02 | 颜色闸门漏 Tailwind 命名色、自测夹具循环论证 | `client/scripts/` 属人所有 | `COLOR_RE` 并上命名色族；`selfTest` 加一条 `bg-black/40` 夹具并断言「必须红」 |
| G-03/G-04 | 无脏 localStorage 用例、SSE 丢弃无出口 | `tests/` 属人所有 | 见阶段⑧ T-1…T-6 同型写法 |

---

## 元结论：证据链与闸门做进架构了吗？

本轮 21 条发现里，**真正被系统「有能力发现并拦住」的只有 3 条**（SQL 注入面靠统一占位符口径、错误码完备性靠 `Record<ErrorCodeValue, number>` 编译期强制、行数棘轮靠 `file-size-baseline.json` 对账）。其余 18 条全部依赖人肉审查，其中 4 条已经**在仓库里躺了很久**：

1. **修复清单 ↔ 落盘清单无对账**（阶段①）：NEW22 列了 20 条 P0/P1，只落盘 6 条，而验证段只跑 `tsc` + `vitest` —— 这两个闸门**只证明「没改坏」，不证明「改到了」**。建议：把审查日志里的编号做成机器可读清单（`{id, severity, file, status}`），加一条闸门断言「status=fixed 的条目必须在 diff 里出现对应文件」。
2. **测试替身 ↔ 生产契约无对账**（F-02 / G-08）：`readJsonBody` 从 `json()` 改 `text()`，11 处替身静默失效，套件红了没人看。建议：替身统一走一个 `makeFakeResponse()` 工厂（`tests/` 侧），并在 `src/` 侧对 `res.text` 缺失做兼容（本轮已做）。
3. **套件红 ≠ 有人知道**（F-01）：client 2 文件 3 用例红着，手册却写全绿。建议：把「全量套件 exit 0」做成提交前硬闸，而不是靠人记得跑。
4. **鉴权面靠路由文件自觉**（B-01）：`management-guard` 实现质量很高，但只被 6/25 个路由文件引用，没有任何机制保证「新增管理面路由必须挂闸」。建议：声明式 `MANAGEMENT_ROUTES` 清单 + 闸门断言。

一句话：**这个仓库的「实现质量」明显高于「证据链质量」**。单点代码写得比多数项目干净（`errors.ts` 的编译期完备性、`management-guard` 的恒定时间比较、`sse.ts` 的单次 write、`session-access.ts` 的 fail-closed 都是正面样本），但**「谁保证这些不变式在下次改动后仍然成立」这一层几乎是空的**。本轮修的 10 个文件里，有 3 个（F-01/F-02/G-08）是「闸门本该拦住却没人看」的直接后果。
