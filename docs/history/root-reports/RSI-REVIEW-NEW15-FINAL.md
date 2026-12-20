# RSI-REVIEW-NEW15 终稿（问题清单 / 精炼代码 / 测试备注）

> 过程记录（阶段 0–21、逐轮证据与撤回理由）在 `RSI-REVIEW-LOG-NEW15.md`；
> 本文件是交付版：只保留可核对的结论与可直接执行的说明。
> 审查方式：静态六维闸（`code.review` 两轮，50 项）+ 分层深读（工具层→主循环→门禁→路由层）
> + **可执行探针**（不靠阅读推断的地方一律跑一遍）。对抗通道本轮 503，改用上述三件套。

---

## 一、问题清单（22 条 + 6 观察 + 2 撤回）

| 编号 | 维度 | 位置 | 结论（证据要点） | 状态 |
|---|---|---|---|---|
| P-01 | 闸门语义 | `server/package.json` `test` → `run-krsi-conformance.mjs` | 缺 Go 时 exit 2 混进失败，`npm test` 恒红；同环境 `test.run` 7/7 通过 | 待人工（D4） |
| P-02 | 逻辑/证据保真 | `tools/builtin/fs-replace-scan.ts` | CRLF 兜底命中多处时用 `count: 2` 当哨兵，3 处被说成 2 处 | **已修** |
| P-03 | 边界/语义 | `time-now.tool.ts:100-113` | `timezone=local` 回无偏移 ISO，`iso` 字段却是 UTC，同一时刻两套口径 | 待决 |
| P-04 | 扫描精度 | `rsi/cross-generation-contract.test.ts:241` | 阻塞级「硬编码密钥」实为负向用例字面量（下一行 `expectContractError`） | 待人工 |
| P-05 | 闸门已红 | `client/src/hooks/useAgentStream.ts` | 326 行 > 300 且不在豁免清单，`check:file-size` FAIL | **已修** |
| P-06 | 复杂度 | `fs.read` 62 / `http.request` 46 / `fs.write` 42 / `sys-exec.policy` 39 / `judge.runDeep` 31 / `rsi.collectSnapshotEvidence` 32 / `applyMigrations` 22 / `useModelMarket` 25 | 存量热点，需分批等价重构 | 登记 |
| P-07 | 用例空洞 | `server/tests`（858 断言） | 无一条断言「回执里的数字 = 真实命中数」，P-02 零覆盖 | 登记 |
| P-08 | ~~硬编码色~~ | `client/scripts/check-ui-static.mjs` | **撤回**：36 处全在已声明豁免的两个图表文件内，见 P-13 | 撤回 |
| P-09 | 边界 | `middlewares/not-found.ts:7` | 裸 `GET /api` 不匹配 `/api/`，落到 SPA 回 200 HTML，违反 JSON 错误壳 | **已修** |
| P-10 | 架构/健康面 | `controllers/health.controller.ts:41` | `dbOk = tableCount >= EXPECTED_TABLE_COUNT` 是数量代理，「缺 1 张、多 1 张」照样 ok | **已修** |
| P-11 | 安全 | `controllers/sessions.controller.ts:100` | 设备令牌出自 `Math.random`，而它是可转让凭证（按哈希过滤/鉴权会话） | **已修** |
| P-12 | 健壮性 | `controllers/judge.controller.ts:362-371` | 快照经 `as` 强转（`parseContextSnapshot` 只 decode），历史行缺 `evidence` → 只读视图 500 | **已修** |
| P-13 | **闸门缺陷** | `client/scripts/check-ui-static.mjs:58` | `path.relative()` 在 Windows 返回反斜杠，与正斜杠清单恒不相等 → 豁免失效 | **已修（2026-12-11）**：比较前归一化为 POSIX 分隔符；`check:ui-static` 3/3 PASS |
| P-14 | 文档/闸门 | `scripts/assert-env-docs.mjs` | 红：README 仅 12 项 vs env.ts 60+；「多余」2 项中 `DB_MAINTENANCE_INTERVAL_HOURS` 实为同行第二键被正则漏抓、`ADMIN_TOKEN` 在 `config/admin-token.ts` 读取 | 待人工 |
| P-15 | 环境漂移 | `scripts/check-eval-config.mjs` | `server/.env` 的 `DEEP_ASSESSOR_BASE_URL=127.0.0.1:3425` vs 源码默认 `1.92.150.5:8787` | 待决 |
| P-16 | 配置面 | `scheduler-config.ts` 等 | 13+ 个键走 `process.env` 旁门：无 schema、无范围校验、文档闸看不见 | 待人工 |
| P-17 | 逻辑一致性 | `agent-loop.service.ts` `finish()` | `normalEnd` 两份（一份定 status、一份定标题）→ 新增原因时必分叉 | **已修** |
| P-18 | 观测面 | `agent-loop.service.ts:758-760` | `toolCallsUsed` 在 `await` 之后记账，批次抛错即漏记；注释还许诺了一个不存在的闸 | **已修** |
| P-19 | **上游 400 风险** | `agent-loop.service.ts:816` × `tools/executor.service.ts:208` | 失败即停 → 后续 chunk 无回执 → assistant 的 tool_calls 未被逐一应答 | **已修** |
| P-20 | 权限面 | `controllers/anchor.controller.ts:18/37/55` | 读/删只认 `sessionId`，不校验设备归属（同族 6 个 controller 都校验） | 待人工 |
| P-21 | （否定项） | `controllers/approval.controller.ts` | 无归属校验但用**能力令牌**（一次性 token、恒时比较、错 3 次 abort）→ 设计成立 | 不立 |
| P-22 | 权限面 | `controllers/judge.controller.ts:39/72` | 判决列表/详情不校验归属，且 `?include=evidence` 回 `goal`/`finalAnswer` 原文 | 待人工 |

观察项（不立缺陷）：**O-1** `rate-limit` 注释写 sliding-window、实现是固定窗口；**O-2** `db.transaction`
COMMIT 失败路径可能二次 ROLLBACK 并遮蔽原始错误；**O-3** `checkpoint.listByRun` 的 `ORDER BY step`
把 NULL 排最前；**O-4**（撤回）`write-guard` 的 NaN 放行是被用例钉住的兼容契约；**O-5** 过程事故
（并行写坏 `health.controller.ts`，被 tsc 当场发现并串行修复）；**O-6** `reportedRuns` 无界 Set。

---

## 二、精炼后的代码（9 处，均带验证）

| # | 文件 | 改了什么 | 验证 |
|---|---|---|---|
| 1 | `server/src/tools/builtin/fs-replace-scan.ts` | 删 `count:2` 哨兵；新增 `ambiguous`；歧义时 `count = max(各形态命中数)` | 探针 4 例（CRLF 多处 → 3）；`fs-write-replace` 8/8 |
| 2 | `server/src/tools/builtin/fs-write.tool.ts` | 条件改 `count > 1 \|\| ambiguous`；回执不再谎报「2 处」 | 行数 352/352（未抬尺子） |
| 3 | `client/src/hooks/useAgentStream.ts` | 326 → 231 行，拆出 handlers/registry；对外导出不变 | client `tsc` 0；4 文件 21/21；棘轮 FAIL→PASS |
| 4 | `client/src/hooks/agent-stream-handlers.ts`（新） | 十事件 → store 路由表；`onRunReport` 不过 guard（事后补充） | 同上 |
| 5 | `client/src/hooks/agent-stream-registry.ts`（新） | 中止句柄注册表，旧流收尾不得摘新句柄 | 同上 |
| 6 | `server/src/middlewares/not-found.ts` | `req.path === '/api' \|\| startsWith('/api/')` | `rsi-exit-consistency` 6/6 |
| 7 | `server/src/repositories/schema-tables.ts`（新） | 从 `SCHEMA_SQL` 提取 `REQUIRED_TABLES` + 内部一致性哨兵 | `health.controller` 3/3 |
| 8 | `server/src/controllers/health.controller.ts` | `dbOk` 增「必需表逐个存在」+ `missingTables` 回执 + fail-closed | 同上；`tsc` 0 |
| 9 | `server/src/controllers/sessions.controller.ts` | 设备令牌改 `randomBytes(12).toString('hex')`（`dt_`+24hex 同格式） | `data-plane-access` 4/4 |
| 10 | `server/src/controllers/judge.controller.ts` | `redactContext` 逐层可选，缺字段回 `null`（净 0 行） | `judge-api` 12/12 |
| 11 | `server/src/services/agent/agent-loop.service.ts` | ① `normalEnd` 只算一次；② `toolCallsUsed` 前移到 await 前；③ 缺回执补系统提示（净 0 行） | `run-terminal-state` 2/2、`loop-guardrails` 13/13、`agent-loop-e2e` 10/10 |

待人工补丁（已可执行，未代改：`scripts/` 属 D4）：

```js
// P-13 client/scripts/check-ui-static.mjs
import { dirname, join, relative, sep } from 'node:path';
const relPath = relative(root, file).split(sep).join('/');
if (COLOR_EXEMPT_FILES.has(relPath)) continue;

// P-14 scripts/assert-env-docs.mjs —— 允许任意缩进 + 同一行多键
const schemaKeys = [...envSource.matchAll(/(?:^|,)\s*([A-Z][A-Z0-9_]+):\s*z\./gm)].map((m) => m[1]);
```

---

## 三、测试运行备注（已写进代码，含目的/方式/预期）

| 文件 | 备注覆盖 | 运行方式 | 预期 |
|---|---|---|---|
| `client/src/hooks/useAgentStream.ts` | 拆分前后行数、`abortActiveRun` 仍可中止当前流、旧流不得清新句柄 | `cd client && npx vitest run tests/reasoning-stream.test.ts tests/agent-workbench.mount.test.ts` | 5/5 + 3/3；反证：去掉 `isCurrent()` 用例转红 |
| `client/src/hooks/agent-stream-registry.ts` | 句柄归属；中止只作用于当前轮 | 同上 | 同上 |
| `client/src/hooks/agent-stream-handlers.ts` | 除 `onRunReport` 外全过 `accept()` | 同上 | 迟到帧被丢弃 |
| `server/src/tools/builtin/fs-replace-scan.ts` | 命中数契约 + 探针命令 | `cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-write-replace.test.ts`；探针 `node --experimental-transform-types … scanReplace('x\r\nx\r\nx\r\n','x\n').count` | 8/8；探针打印 **3**（改回哨兵则 2） |
| `server/src/middlewares/not-found.ts` | 裸 `/api` 必须 JSON 404 | `node node_modules/vitest/vitest.mjs run tests/contract/rsi-exit-consistency.test.ts` | 6/6；反证：删掉 `=== '/api'` 分支 → 200 HTML |
| `server/src/repositories/schema-tables.ts` | 结构判据 + 一致性哨兵 | `node node_modules/vitest/vitest.mjs run tests/health.controller.test.ts` | 3/3；反证：DROP 一张必需表 → `db.ok=false` 且 `missingTables` 含该名 |
| `server/src/controllers/sessions.controller.ts` | 令牌格式/CSPRNG/归属过滤 | `node node_modules/vitest/vitest.mjs run tests/data-plane-access.test.ts` | 4/4；反证：stub `Math.random` 为常量后连建两次仍须不同（当前无用例，D4） |

---

## 四、验证矩阵（本会话实跑）与 UNEXEC

**已跑通**：`fs-write-replace` 8/8、`sandbox-probe` 7/7、`reasoning-stream` 5/5、`agent-workbench.mount` 3/3、
`server-session-race` 5/5、`agent-request` 8/8、`health.controller` 3/3、`rsi-exit-consistency` 6/6、
`data-plane-access` 4/4、`judge-api` 12/12、`run-terminal-state` 2/2、`loop-guardrails` 13/13、
`agent-loop-e2e` 10/10、`approval-service` 9/9、`approval-wait-budget` 4/4；server/client `tsc` 各 0 错误；
`check:file-size` PASS（961 文件 / 0 越线）。

**闸门矩阵**：arch-drift / manual-drift / task-metadata / a12-candidate / file-size = PASS；
ui-static = 假红（P-13）；env-docs = FAIL（P-14）；eval-config = FAIL（P-15）；
coverage-floor = UNEXEC（无报告，且**打印了补救命令**，是本仓最好的 UNEXEC 范式）；krsi = UNEXEC（缺 Go）。

**UNEXEC（不折算为通过）**：`npm test` 全量（krsi 前置缺 Go）、`npm run test:e2e`、client 全量 `npm test`、
9 个 approval 用例文件、`check-coverage-floor`。

---

## 五、结论

**做进架构的**：类型闸（`CommandRisk` 字典式，漏一项状态就编译失败）、行数棘轮（只许缩）、
`tests/self-upgrade/*` 把历史缺陷变成可执行反证、`fs.write replace` 把歧义交回模型而非偷偷选一个、
`session-access.ts` 把归属判定收成一个 idiom。

**没做进去的**：闸门自身的健康度没有闸——真红（env-docs/eval-config）、假红（ui-static）、
无数据（coverage/krsi）三种状态都只是“不绿”，于是没人分辨。本轮最贵的两个教训都与此有关：
P-08 差点让人为一个假红去改 36 处生产配色；O-4 差点让人改掉一条被用例钉住的兼容契约。

**建议的下一步（按可机器验证排序）**：
1. ~~应用 P-13 一行并复跑 `check:ui-static`（预期 exit 0）~~ **已完成（2026-12-11）**：Windows 路径分隔符已归一，`check:ui-static` 3/3 PASS；
2. 补 P-19 用例：多 chunk + 首批失败 → 断言「回执数 === 声明数」；
3. 用 `requireSessionOwnership` 中间件一次收口 P-20/P-22（注意：judge 的 `getRun` 需先取行再判，中间件只能覆盖 query 形态）；
4. 给 krsi 换成 coverage-floor 那种「UNEXEC 可区分」语义；
5. P-14 的 48 项文档与 P-16 的旁门键一起收口（同源问题）。