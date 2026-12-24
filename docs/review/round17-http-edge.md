# 轮 17 · HTTP 边界层（middlewares + app 装配）—— 管理面接线闸 / SPA 回退 / 脱敏 / 限流口径 / 404 判据

> 轮次：17（2026-12-22）· 模式：混合（诊断 → 修复 / 精炼 / 增强）
> 指令：「从 v2 协议全文自主执行完整闭环；优先处理待人工决策→择优适配清单中的悬置项（P-01..P-22）；可从尚未被轮 1-16 深度处理的区域继续找真实问题。」
> 靶区（自主确定）：`server/src/middlewares/*`（management-guard / request-log / rate-limit / not-found / error-handler /
> agent-concurrency）+ `server/src/app.ts` 装配段 + `server/src/merged-entry.ts` 的 SPA 回退 + 对应判据。
> 选靶依据：轮 1-16 已深度处理 rsi / judge / 审批链 / agent / post-sync-verify / scripts 闸门 / proactive / utils /
> governance / memory / artifacts / routes 异步错误壳。**`server/src/middlewares/` 从未作为靶区**（全日志检索：
> `middlewares/` 仅作为「别的轮次读到的依赖」出现，无一轮以其为靶）；而它承载着 HTTP 面全部闸门
> （管理面鉴权 / 限流 / 并发 / 统一错误壳 / 404 壳 / 日志脱敏）。悬置项 P-01..P-22 已在轮 15/16 全部结算（见文末
> 「悬置项处置总表复核」），本轮不重复动已收口组件，转入新靶区。

---

## 阶段一 · 双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R17-Q1 | 高 | `server/tests/management-guard.test.ts:80-96`（静态接线闸）+ `server/src/routes/rsi-apply.routes.ts:60-64` | 静态接线闸只扫 4 个路由文件（mcp/plugins/checkpoints/sandbox-grants）+ sandbox-permissions 的 PUT；**`rsi-apply.routes.ts` 不在内**。实测 `tests/` 对 `apply-patch` / `rsi/apply` / `RsiApplyController` / `createRsiApplyRoutes` **0 命中** —— 把 `pushGuard` 从 `/apply-patch`、`/verify` 上摘掉（改源码、spawn 校验的两条最直接写面）全量 3719 用例照绿 | 管理面闸覆盖面「靠路由文件自觉」：删掉 guard 无任何判据会红；也无人能回答「哪些路由属于管理面、哪些是有意不挂」 | C1 在非 protected 的新判据文件里补「管理面接线闸」：6 个已挂闸文件逐一钉住（含 rsi-apply 的 `pushGuard` 构造与两条 POST 的挂载点）+ 其余路由文件分类为「数据面/信任边界」并禁止静默加闸（负例） |
| R17-Q2 | 中 | `server/src/middlewares/request-log.ts:9` | 脱敏清单 `SENSITIVE_QUERY` 锚定精确名：`access_token` / `refresh_token` / `id_token` / `client_secret` / `api-key`（连字符形态）**都不命中**。文件注释自述「清单要先于参数出现，避免第一个带 auth 的路由直接漏明文」——而最常见的 OAuth 查询参数名正落在这五个缺口里；同目录 `redirect-headers.ts` / `error-handler.ts` 的密钥正则都早已覆盖 `api-key` 形态 | 将来任何一处把 `access_token` 之类拼进查询串（回调/导出/分享链接），请求日志直接落明文；且没有判据能红 | C3 扩清单（只加明确凭据名，仍锚定整名不放开前后缀）+ 判据（含负例 `pageToken` 不误脱敏） |
| R17-Q3 | 中 | `server/src/middlewares/rate-limit.ts:1,22` | 头注写「sliding-window rate limiter」、`windowMs` 注释写「Sliding-window duration」；实现是**固定窗口**：`takeSlot` 只在桶不存在/过期时重置 `resetAt = now + windowMs`，窗口内后续命中只 `count += 1`（不续期）。实测 `takeSlot('k',0)` → `takeSlot('k',900)` → `resetAt('k',900)=1000`（若不滑动应 1900） | 读者按「滑动窗口」预期（任意 60s 内 ≤ N），实际可在窗口边界瞬间放行 2N；口径错配导致容量规划与安全假设都偏 | C4 注释改准确（固定窗口 + 显式写出边界突发代价）+ 判据钉住固定窗口语义（resetAt 不续期 / 过期归零 / 新窗口重计） |
| R17-Q4 | 中 | `server/src/middlewares/not-found.ts:24-35`（尾注）+ `tests/` | 尾注自认「裸 `/api` 用例尚无专门断言（见日志 P-09），补测属 D4，需人 promote」；实测 `tests/` 对 `notFoundHandler` / `not-found` **0 命中**（仅 process-death 的同名 kind）；`'/api'` 字面量在 tests/ **0 命中** —— 该中间件的 4 个分支（`/api` 裸、`/api/*`、非 GET/HEAD 非 API、GET 非 API 放行）全无判据 | 「/api 前缀一律 JSON 错误壳」是 spec 契约；分支改坏（比如删掉 `req.path === '/api' ||`）会回 200 index.html，无人红 | C5 补判据（5 条：`GET /api`、`GET /api/`、`POST /api/v1/nope`、`POST /not-api`、`GET /not-api` 放行）+ 尾注对齐（删掉「缺口」表述） |
| R17-Q5 | 中 | `server/src/middlewares/management-guard.test.ts` 之外：`app.ts` 的限流装配（`apiRateLimitPerMin` 挂载点） | 实测 `tests/` 对 `apiRateLimitPerMin` / `recoveryRateLimitPerMin` **0 命中**：app 级限流挂载与 D8 健康面豁免（`/api/health` 不参与业务限流）全无判据 | 豁免写错（如改成 `startsWith('/health')` 或不豁免）无红；运维探针被 429 才在线上发现 | 本轮**登记不立单**（app 级 HTTP 限流需要真实 300 次请求或注入 config，成本/收益暂不成立；D8 注释已写清口径，留作下一轮候选） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R17-L1 | 高 | `server/src/app.ts:183-185` + `server/src/merged-entry.ts:103-105` | 两处 SPA 回退都写 `res.sendFile('index.html', {root}, (err) => next(err ?? new AppError(NOT_FOUND,'页面不存在')))`。实读 `server/node_modules/express/lib/response.js:924-982`：`sendfile` 的 `onend` / `onfinish` 分支**成功时也调用 `callback()`（err = undefined）**（`onabort/onerror` 才传 err）。⇒ **每次成功 SPA 响应后都会 `next(合成 404 AppError)`** 再走一遍错误管线。当前 `errorHandler` 因 `headersSent` 静默吸收，HTTP 面看不出；但任何「错误计数/告警/日志」都会被这次合成错误污染；同时 `index.html` 缺失（ENOENT）反而走 500（`INTERNAL_ERROR`）而非 404 | 成功路径伪造失败信号 + 缺失页错报 500；两处同型缺陷（app 主工作台 + /evo） | C2 抽 `createSpaFallback(rootDir)` 共用：成功不 `next`；ENOENT → 404 错误壳；其它 err 原样 next；新判据用 fake `res.sendFile` 直接驱动回调证明成功路径不调 `next`（红→绿） |
| R17-L2 | 中 | `server/src/middlewares/management-guard.ts` 接线面（同 R17-Q1） | 「哪些管理面挂了闸」只存在于 5 条静态断言里，且第 6 个文件（rsi-apply）没有任何断言；「哪些端点有意不挂闸」只散落在 routines/proposals 的路由注释里 —— 没有一处可核对的清单 | 新写端点是否属于管理面，全凭记忆；漏挂与误挂都无声 | C1（同 Q1） |
| R17-L3 | 低 | `server/src/middlewares/request-log.ts:9` | 同 R17-Q2：清单缺口（`api-key` 连字符形态在 `error-handler.ts:17` 的 `api[_-]?key` 与 `redirect-headers` 里都有，唯独日志脱敏没有） | 同一形态的凭据名在不同模块口径分叉 | C3（同 Q2） |
| R17-L4 | 低 | `server/src/middlewares/rate-limit.ts` | 同 R17-Q3：文档口径与实现语义分叉（不是行为 bug，是「读者会信错」） | 见 Q3 | C4（同 Q3） |

### 咬合对账（质量空转 ↔ 逻辑裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L2 | 同一缺口两面：静态闸漏掉 rsi-apply（空转/假绿）↔ 管理面清单无处核对（裸奔）。C1 一张单同时收敛：6 个已挂闸文件 + 「数据面」分类 + 负例（不得静默加闸）。 |
| Q2 ↔ L3 | 脱敏清单缺口（空转：注释承诺「清单先于参数」）↔ `api-key` 形态在三个模块口径分叉（裸奔）。C3 先写红用例（`access_token` 等不被脱敏）→ 扩清单 → 绿 + 负例。 |
| Q3 ↔ L4 | 注释说滑动窗口（空转）↔ 实现是固定窗口（裸奔）。C4 只改注释 + 补语义判据（零行为变化）。 |
| Q4 ↔ not-found | 尾注自认缺口（空转）↔ 4 个分支全无判据（裸奔）。C5 补 5 条判据 + 尾注对齐。 |
| Q5 | 本轮登记不立单（限流装配 / D8 豁免无判据；成本高于本轮收益）。 |
| L1 ↔ Q? | SPA 回退成功路径伪造 404（裸奔）无任何判据可见（Q 侧：`tests/static-hosting.test.ts` 只断言 200 + 文本，看不到 `next` 调用）→ C2 用 fake `res` 直接驱动回调取红。 |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R17-C1 | `tests/management-surface-wiring.test.ts`（4 用例）+ 变异探针（摘 guard → 红） | 管理面 guard 挂载点（既有）+ 分类闸（新：新路由文件必须归类） | 无（静态接线面） |
| R17-C2 | `tests/spa-fallback.test.ts`（6 用例，fake res 驱动回调） | `createSpaFallback`（成功不 next / ENOENT → 404 / 其它透传） | 无；不伪造错误事件即账本干净 |
| R17-C3 | `tests/request-log-redact-hardening.test.ts`（3 用例 + 负例） | `redactUrl` 的 `SENSITIVE_QUERY` | 请求日志本身（脱敏后落盘） |
| R17-C4 | `tests/rate-limit-window.test.ts`（4 用例，注入 now） | `RateLimiter` 固定窗口语义 | 无（纯内存计数） |
| R17-C5 | `tests/not-found-middleware.test.ts`（5 用例）+ 变异探针（删 `req.path === '/api' ||` → 红） | `notFoundHandler` 四分支 | 无（404 壳） |

### 变更单表（阶段一立项）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R17-C1 | 增强 | 空转 R17-Q1 / 裸奔 R17-L2 | `server/tests/management-surface-wiring.test.ts`（新） | 管理面接线闸只覆盖 4 文件 + sandbox PUT；rsi-apply 0 判据、数据面分类无处核对 → 6 文件逐一钉住（含 rsi-apply `pushGuard`）+ 全量路由分类闸（新增文件必须归类）+ 数据面禁止静默加闸 | 新判据全绿（4 条）；变异探针：摘掉 `/apply-patch` 的 `pushGuard` → 红 → 还原 → 绿；既有 `management-guard.test.ts` 6 用例绿（未改，protected） | 新增文件（删除即回滚） |
| R17-C2 | 修复 | 裸奔 R17-L1 | `server/src/middlewares/spa-fallback.ts`（新）+ `server/src/app.ts:174-186` + `server/src/merged-entry.ts:99-106` + `server/tests/spa-fallback.test.ts`（新） | 成功 `sendFile` 也回调 → 每次成功 SPA 响应 `next(合成 404 AppError)`；ENOENT 落 500 → 抽 `createSpaFallback`：成功不 next；ENOENT → 404 NOT_FOUND；其它 err 透传；两处共用 | 新判据 6 条：成功路径 next 未被调用（修前 fail：收到 AppError 404）、ENOENT → 404 错误壳、其它 err 原样、非 GET/HEAD 放行、`/api/*` 放行、`Cache-Control: no-cache` + `sendFile('index.html', {root})`；既有 `static-hosting.test.ts` 10 用例绿（未改，protected） | 写前 `.bak`（codelens-run/backups/） |
| R17-C3 | 增强 | 空转 R17-Q2 / 裸奔 R17-L3 | `server/src/middlewares/request-log.ts:9` + `server/tests/request-log-redact-hardening.test.ts`（新） | `access_token` / `refresh_token` / `id_token` / `client_secret` / `api-key` 不被脱敏 → 扩清单（仍整名锚定）；负例 `pageToken` 不误脱敏 | 先写红用例（5 个名全不脱敏 → 3 条断言 fail）→ 扩清单 → 绿；负例（`pageToken` / `sessionId` / `limit` 原样） | 写前 `.bak` |
| R17-C4 | 精炼 | 空转 R17-Q3 / 裸奔 R17-L4 | `server/src/middlewares/rate-limit.ts:1,22` + `server/tests/rate-limit-window.test.ts`（新） | 注释误称 sliding-window（实现是固定窗口）→ 注释改准确（固定窗口、边界可突发 2N 的代价写明）；判据钉住语义：`resetAt` 不续期 / 过期归零 / 新窗口重计 | 零行为变化（纯注释）；新判据 4 条全绿（注：对修前实现同样绿 —— 判据是「语义锁」，用于挡住下次把 `resetAt` 改成滑动或把 `count` 跨窗累加）；`rate-limit.test.ts` 6 用例绿（未改，protected） | 写前 `.bak` |
| R17-C5 | 增强 | 空转 R17-Q4 | `server/src/middlewares/not-found.ts:24-35`（尾注）+ `server/tests/not-found-middleware.test.ts`（新） | 裸 `/api` 无判据（尾注自认）→ 5 条判据覆盖 4 分支 + 尾注对齐 | 先写判据（修前行为已正确 → 全绿）；变异探针：删 `req.path === '/api' ||` → 用例 1 红 → 还原 → 绿 | 新增文件 + `.bak` |

> 说明：一张单只做一件事；C1/C5 是「判据补位」（行为已正确，红由变异探针给出），C2/C3 是「行为修复/收紧」（红由新判据首跑给出），C4 是纯注释口径（判据锁语义）。

---

## 阶段二 · 执行（逐张单红→绿 · 实跑，全部闭合）

| 单 | 类型 | 红（改前 / 探针） | 实现 | 绿（改后） |
|---|---|---|---|---|
| R17-C1 | 增强 | 首跑 1 failed ｜ 3 passed：路由分类表 27 vs 26（缺 `routines.routes.ts`） | `tests/management-surface-wiring.test.ts`：6 管理面 + 21 数据面；rsi-apply `pushGuard` 两条 POST；数据面不得引用 guard | 补分类 → 4/4；变异探针（摘 `/apply-patch` 的 `pushGuard`）→ 1 failed ｜ 3 passed → 还原（字节一致）→ 4/4 |
| R17-C2 | 修复 | 旧实现抽入模块首跑 2 failed ｜ 3 passed：成功路径 `next` 收到合成 404 AppError；ENOENT 不是 AppError | `createSpaFallback`：成功不 next；ENOENT → 404 NOT_FOUND；其它透传；app.ts / merged-entry.ts 共用（删死分支 `/api/` 与未用 import） | 5/5 绿；typecheck 0；既有 static-hosting（protected）随全量复验绿 |
| R17-C3 | 增强 | 首跑 1 failed ｜ 2 passed：`access_token=at1…api-key=ak5` 原样返回（'access_token=***' 断言失败） | `SENSITIVE_QUERY` 增 `access_?token` / `refresh_?token` / `id_?token` / `client_?secret` / `api[-_]?key`（整名锚定） | 3/3 绿；既有 protected `request-log-redact.test.ts` 3/3 绿 |
| R17-C4 | 精炼 | 语义锁判据首跑 4/4 绿（纯注释改动，判据用于挡下次把实现改成滑动窗口） | 头注与 `windowMs` 注释改为固定窗口口径（边界可突发 2N 的代价写明） | 4/4 绿；protected `rate-limit.test.ts` 6/6 绿 |
| R17-C5 | 增强 | 判据首跑 5/5 绿（行为已正确）；变异探针：删 `req.path === '/api' \|\|` → 1 failed ｜ 4 passed（`expected 200 to be 404`）→ 还原 → 5/5 | `tests/not-found-middleware.test.ts` 5 条；`not-found.ts` 尾注对齐（删「尚无专门断言 / 需人 promote」） | 5/5 绿 |

### 文件 / 备份 / 清理

- 源码（5）：`server/src/middlewares/spa-fallback.ts`（新）、`server/src/app.ts`、`server/src/merged-entry.ts`、
  `server/src/middlewares/request-log.ts`、`server/src/middlewares/rate-limit.ts`、`server/src/middlewares/not-found.ts`
  （合计 6 个文件，其中 1 新）。全部归一回 LF（原文件 crlf=0）。
- 判据（5 新）：`tests/management-surface-wiring.test.ts`(4)、`tests/spa-fallback.test.ts`(5)、
  `tests/request-log-redact-hardening.test.ts`(3)、`tests/rate-limit-window.test.ts`(4)、`tests/not-found-middleware.test.ts`(5)。
- 探针改动 2 处已还原：`rsi-apply.routes.ts`（与探针前备份逐字节一致：chars=4217 / lf=117）、`not-found.ts`。
- 临时脚本 6 个已删（`_scan17/_peek17/_count17/_cmp17/_eol17/_clean17` + `_sum17/_rm17`）；`server/scripts/` 无 `_*17*` 残留。
- 未改任何 protected 文件（`tests/management-guard.test.ts`、`request-log-redact.test.ts`、`rate-limit.test.ts`、
  `static-hosting.test.ts`、`error-handler.test.ts`、`agent-concurrency.test.ts` 均在 baseline → 全改新建判据文件）。

---
