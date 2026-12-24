# 轮 13 完整闭环记录（2026-12-22 · 诊断 → 立项 → 执行 → 验收）

- 靶区（自主确定）：**记忆知识面** —— `server/src/services/memory/session-search.ts`（跨会话检索 SQL）、
  `server/src/services/memory/anchor.service.ts` + `anchor.repository.ts`（上下文锚点读写/检索）、
  `server/src/controllers/anchor.controller.ts` + `routes/anchors.routes.ts`（`/api/v1/anchors` HTTP 面）、
  `server/src/runtime.ts`（锚点装配）。
- 选靶依据：轮 1-10 已处理 rsi/cross-generation、judge+网关、审批链、编排槽位、agent 主循环、post-sync-verify、
  scripts 闸门、主动型子系统；轮 11 处理 `server/src/utils/`；轮 12 处理 `server/src/services/governance/`。
  全日志检索 `anchors` 仅 14 次（全部是旧轮 NEW15 的 P-20「登记未改」），`session-search` 0 次、`memory` 4 次（均非互审）。
  本轮扫描：`session-search.ts` 在 `tests/` 直接命中 0；`anchor.controller.ts` 0；`anchors.routes.ts` 0；
  `anchor.service.ts` 仅被 `tests/self-upgrade/anchor.test.ts`（服务层）覆盖，HTTP 归属面 0 判据。
- 模式：混合（诊断 → 修复 / 精炼 / 增强），未新增外部能力。

---

## 阶段一 · 诊断双清单（双循环互审）

### 方向一：以代码逻辑审代码质量（抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R13-Q1 | 高 | `server/src/services/memory/session-search.ts` 全 67 行 | `searchSessions` 在 `tests/` 0 条直接判据（只被 `session.repository.search` 间接带过 3 条弱回归）；它是 `GET /api/v1/sessions/search`（sessions.controller:120）与召回槽位 `runRecallSlot` 的唯一检索内核 | 检索内核的排序/去重/开窗坏掉，现有用例都不会红（L1/L2 实测逃过） | 新增 `tests/memory-knowledge.test.ts`（C5），对两处裸奔先钉红再修 |
| R13-Q2 | 高 | `server/src/controllers/anchor.controller.ts`（64 行）+ `routes/anchors.routes.ts` | `/api/v1/anchors` 三条端点（search / getBySlug / deleteBySession）0 条判据；同族 sessions/artifacts/plan/traces/runs/checkpoints 全走 `assertSessionOwned`，anchors 是旧轮 NEW15 的 P-20「登记未改」 | 任何人知道 sessionId 可**读**锚点上下文、`DELETE` **清空**它（L3 实测） | C3 收口 P-20：注入 `SessionRepository` + `assertSessionOwned`，补 4 条判据 |
| R13-Q3 | 中 | `anchor.service.ts::searchAnchors` / `anchor.repository.ts::search` / `searchBySlugPrefix` | 三条 LIKE 路径直接 `%${query}%`，与 `session-search.ts` 已做的 `[%_\\]` 转义口径不一致（同机关「8 处有转义、3 处没有」） | 查询里的 `_`/`%` 当通配符用：`f_o` 命中 `foo`、`%` 命中全表（L4 实测） | C4 统一 `escapeLike` + `ESCAPE '\'` |
| R13-Q4 | 中 | `anchor.controller.ts::deleteBySession` + `anchor.service.ts::deleteBySession` | 服务方法是 `async`（内部纯同步 DB 调用），controller 却同步 `res.json({ deleted })` → JSON 序列化 `Promise` 得 `{}` | DELETE 响应契约 `{deleted:number}` 实际是 `{deleted:{}}`（L5 实测） | C5 去 async（纯同步返回 number，`await` 调用方兼容） |
| R13-Q5 | 低 | `runtime.ts:182,206` | 装配期残留死变量：`const anchors = new AnchorRepository(db)`、`const anchorExtractor = new DefaultAnchorExtractor()` 全仓 0 引用 | 读者误以为有第二条锚点写路径 / 提取器在跑 | C6 精炼删除（净 -3 行，压回 ceiling 内） |

### 方向二：以代码质量审代码逻辑（抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实跑探针） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R13-L1 | 高 | `session-search.ts:21-45` | **LIMIT 在去重之前**：SQL `ORDER BY rank, updated_at DESC LIMIT ?` 先截原始行，JS 再按 session 去重。探针：s1 有 5 条消息命中、s2 有 1 条、limit=3 → 返回 `[s1]`（3 行全来自 s1 被去重成 1 条），s2 **永不可达** | 检索少给结果且不可解释；「同会话只取最佳片段」把别的会话挤没 | C1：`WITH hits … ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY rank ASC, hit_at DESC, updated_at DESC)` 先会话内取最佳，再 `ORDER BY rank, updated_at DESC LIMIT ?` |
| R13-L2 | 中 | `session-search.ts:31,38` | **LIKE 与 INSTR 大小写口径不一致**：SQLite `LIKE` 对 ASCII 不区分大小写、`INSTR` 区分。探针：summary 正文 `… zzqkey …`、查询 `ZZQKEY` → LIKE 命中，`INSTR(s.summary,'ZZQKEY')=0` → `SUBSTR(summary, 1, 160)` 从开头开窗，snippet 里没有命中词 | 命中片错位；中文长摘要场景用户看不出为什么命中 | C2：`INSTR(LOWER(...), LOWER(?))` 两侧折叠（与 LIKE 的 ASCII 口径对齐） |
| R13-L3 | 高（P-20 收口） | `anchor.controller.ts` | 三条端点无任何归属校验：探针 `controller.search({sessionId})` 无 token → 正常返回 items；`deleteBySession` 无 token → 实际删除成功 | 会话令牌模型（AUDIT-018 / D22）里同族 6 个守、anchors 1 个不守；跨设备读锚点+清空 | C3：构造器 `(anchorService, sessions)`，三角点先 `assertSessionOwned(sessions.get(sessionId), req)`；未知会话/空哈希/错令牌一律 403 `SESSION_ACCESS_DENIED`（fail-closed 不泄露存在性）；runtime 装配注入 `sessions` |
| R13-L4 | 中 | `anchor.service.ts:67-72`、`anchor.repository.ts:118-144,156-160` | LIKE 通配符未转义（同 Q3）：探针 `searchAnchors(query:'f_o')` → `['fn:foo','fn:f_o']`；`repo.search('%')` → 命中全部三条；`searchBySlugPrefix('fn:f_')` → 同时命中 `fn:foo` 与 `fn:f_o` | 查询关键词被当模式串：搜索变成“全表/近似”，窄查询漏判 | C4：`escapeLike`（`[%_\\]` → `\` 前缀）+ 全部 `ESCAPE '\'` |
| R13-L5 | 中 | `anchor.service.ts::deleteBySession`（async）+ `anchor.controller.ts::deleteBySession` | 探针：`DELETE /api/v1/anchors/session/:id` 的响应体中 `deleted` 实为 `Promise{}` → JSON `{}`（`res.json({ deleted })` 收到的是 Promise）；客户端拿不到删除条数 | 契约面 `{deleted:number}` 名存实亡；下游按 `deleted` 做审计会记 0/空 | C5：`deleteBySession` 改同步返回 `number`（调用方 `await` 仍成立，受保护测试 `anchor.test.ts` 46 用例不动照绿） |
| R13-L6 | 低（精炼） | `runtime.ts:182,206` | 死变量（同 Q5） | 同上 | C6 删除 |

### 咬合对账（空转 ↔ 裸奔）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1/L2 | `session-search.ts` 判据 0 命中，让「LIMIT 先于去重」「INSTR 大小写」两处裸奔长期可逃。**C7 判据把两处先钉红（首跑 9 failed / 5 passed，其中 C1 条与 C2 条各 1 failed）→ 修 C1/C2 转绿** |
| Q2 ↔ L3 | anchors 端点 0 判据 ↔ 归属彻底裸奔。C7 的 4 条归属用例先钉红（无 token 不抛 → red）→ C3 修 → 绿 |
| Q3 ↔ L4 | 同因两面：转义口径不一致（Q3 是「同机关 3 处缺转义」）↔ 通配符裸奔（L4）。C7 的 3 条转义用例先钉红 → C4 修 → 绿 |
| Q4 ↔ L5 | DELETE 响应契约无判据 ↔ Promise 裸奔。C7 的 deleteBySession 用例（断言 `deleted===1`）先钉红（得到 `Promise{}`）→ C5 修 → 绿 |
| Q5 ↔ L6 | 死变量（无判据也无消费者）→ C6 精炼，以「tsc 绿 + 全量回归绿」为等价证据 |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R13-C1/L1 | `tests/memory-knowledge.test.ts`「一条会话的多条命中不挤占其它会话」+ 去重回归 3 条 | `searchSessions` 窗口函数（`searchSessions` 唯一入口） | 无新字段（SearchHit 形状不变：sessionId/title/project/updatedAt/source/snippet） |
| R13-C2/L2 | 同文件「查询大写、正文字小写 → snippet 命中原词」1 条 | `INSTR(LOWER(..), LOWER(?))` | 无（snippet 文本即证据） |
| R13-C3/L3 | 同文件 `R13-C3` 4 条（search/getBySlug/deleteBySession 403 + 未知会话/空哈希 403） | `AnchorController.assertOwned → assertSessionOwned`（消费于 3 条路由） | 既有 `SESSION_ACCESS_DENIED`（已登记码） |
| R13-C4/L4 | 同文件 `R13-C4` 3 条（service query / repo term / slugPrefix） | `escapeLike`（anchor.repository 导出）+ 三处 `ESCAPE '\'` | 无 |
| R13-C5/L5 | 同文件 deleteBySession 条（`deleted` 必须 `===1`） | `deleteBySession` 同步返回 number | HTTP 响应 `{deleted:number}` 契约恢复 |
| R13-C6/L6 | tsc + 全量回归（等价证据） | — | — |
| R13-C7/Q1-Q4 | 新判据文件 14 用例（红 9 → 绿 14） | — | — |

---

## 阶段一 · 变更单表（轮 13）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R13-C1 | 修复 | 空转 Q1 / 裸奔 L1 | `services/memory/session-search.ts` | SQL LIMIT 先于 JS 去重 → `WITH hits` + `ROW_NUMBER() OVER (PARTITION BY session_id …)` 会话内取最佳（rank 优先、同 rank 取最新 hit_at）后再 `ORDER BY rank, updated_at DESC LIMIT ?` | 判据「一条会话的多条命中不挤占其它会话」红 1 failed → 绿 14/14；去重/摘要优先/fail-closed 回归 3 条保持绿 | 写前 .bak `20261222-121408-709864__…session-search.ts.bak` |
| R13-C2 | 修复 | 空转 Q1 / 裸奔 L2 | `services/memory/session-search.ts` | `INSTR(summary, ?)` 大小写敏感 → `INSTR(LOWER(..), LOWER(?))`（summary 与 content 两路） | 判据「查询大写、正文字小写」红 1 failed → 绿 | 同上 .bak |
| R13-C3 | 修复 | 空转 Q2 / 裸奔 L3（旧轮 P-20 收口） | `controllers/anchor.controller.ts` + `runtime.ts:432` | 三条端点无归属校验 → 构造器注入 `SessionRepository`，`assertSessionOwned(sessions.get(sessionId), req)` 先行（未知会话/空哈希/错令牌/无令牌 → 403） | 判据 4 条（search/getBySlug/deleteBySession/未知+空哈希）：红 4 failed → 绿 | .bak `20261222-121538-312147__…anchor.controller.ts.bak`、`20261222-121543-209893/223031/250794…runtime.ts.bak` |
| R13-C4 | 修复 | 空转 Q3 / 裸奔 L4 | `services/memory/anchor.repository.ts`（+`anchor.service.ts`） | `%${term}%` 原样进 LIKE → 新增 `escapeLike`（`[%_\\]` 三字符转义）+ `ESCAPE '\'`，覆盖 `search`（打分与 WHERE 两处）、`searchBySlugPrefix`、`AnchorService.searchAnchors` | 判据 3 条：红 3 failed → 绿 | .bak `20261222-121439/121516/121522…anchor.repository.ts.bak`、`121527…anchor.service.ts.bak` |
| R13-C5 | 修复 | 空转 Q4 / 裸奔 L5 | `services/memory/anchor.service.ts::deleteBySession` | `async` → 同步 `number`（controller `res.json({deleted})` 不再序列化 Promise 成 `{}`） | 判据 deleteBySession 条（`deleted===1`）红 1 failed（Promise{}）→ 绿；受保护 `anchor.test.ts` 46 用例照绿 | .bak `20261222-121557-182002…anchor.service.ts.bak` |
| R13-C6 | 精炼 | 空转 Q5 / 裸奔 L6 | `runtime.ts:19,182,206`（+ import） | 删除死变量 `anchors`（AnchorRepository）与 `anchorExtractor`（DefaultAnchorExtractor）及对应 import | tsc 0 错 + 全量回归 444/3672 绿 + 棘轮 1170/1170（runtime 534→531） | .bak `20261222-121543-209893/223031…runtime.ts.bak` |
| R13-C7 | 增强 | 空转 Q1-Q4 | `tests/memory-knowledge.test.ts`（新，272 行，14 用例） | 检索内核 + 锚点 HTTP 面 0 判据 → 14 条：LIMIT 语义 2 / 摘要优先 1 / fail-closed 1 / snippet 大小写 1 / 归属 4 / 转义 3 / 回归锁 2 | 首跑 9 failed \| 5 passed → 修后 14/14；单跑与合跑均绿 | 新文件（删即可） |

---

## 阶段二 · 逐张单红→绿验证（实跑）

| 单 | 红（改动前实跑） | 修 | 绿（改动后实跑） |
|---|---|---|---|
| R13-C1 | `tests/memory-knowledge.test.ts` 首跑 9 failed \| 5 passed；本单条「一条会话的多条命中不挤占其它会话」：`expected [ Array(1) ] to deeply equal [ …(2) ]`（实得仅 s1） | `WITH hits … ROW_NUMBER() OVER (PARTITION BY session_id ORDER BY rank ASC, hit_at DESC, updated_at DESC)` + 外层 `WHERE rn=1 ORDER BY rank, updated_at DESC LIMIT ?` | 修后 **14/14**；`session-search-snapshot` 8 条照绿；`run-recall-slot`/`recall-query` 全量绿 |
| R13-C2 | 同次「查询大写、正文字小写」：`expected '{…前言…' to contain 'zzqkey'`（实得正文开头 160 字） | `INSTR(LOWER(s.summary), LOWER(?))` / `INSTR(LOWER(m.content), LOWER(?))` | **14/14** |
| R13-C3 | 同次 4 条归属用例全红：`expected function to throw an error, but it didn't`（search/getBySlug/deleteBySession/未知会话） | 构造器注入 `sessions`；`assertOwned` 三处前置；runtime:432 注入 `sessions` | 4 条转绿；**14/14** |
| R13-C4 | 同次 3 条转义用例全红：`expected [ 'fn:foo', 'fn:f_o' ] to deeply equal [ 'fn:f_o' ]` 等 | `escapeLike` + `ESCAPE '\'`（4 处 SQL） | 3 条转绿；**14/14** |
| R13-C5 | 修 C3/C4 后复跑 **13 passed / 1 failed**：`expected Promise{…} to be 1`（`res.json({deleted})` 收到 Promise） | `deleteBySession` 去 `async`，返回 `number` | **14/14**；受保护 `tests/self-upgrade/anchor.test.ts` 46/46、`anchor-regex-safety` 1/1、`session-search-snapshot` 8/8（4 文件 69/69） |
| R13-C6 | （精炼，无红） | 删死变量与多余 import（runtime 534→531 行，仍 ≤ ceiling 534） | tsc exit 0；全量 444/3672 绿；棘轮 1170/1170 |
| R13-C7 | 首跑 9 failed \| 5 passed（红全部由 C1-C5 提供，非 bug 的 5 条锁既有正确行为：去重/摘要优先/fail-closed/精确 slug/deleteBySession 隔离） | — | **14/14**（复跑 2 次均 14/14） |

---

## 阶段三 · 测试备注

- 运行方式：`cd server && node node_modules/vitest/vitest.mjs run tests/memory-knowledge.test.ts`；
  关联回归：`tests/self-upgrade/anchor.test.ts tests/self-upgrade/anchor-regex-safety.test.ts tests/session-search-snapshot.test.ts`（合跑 69/69）。
- 设计：真 SQLite（`:memory:` + `SCHEMA_SQL`）+ 真 `SessionRepository` / `MessageRepository` / `AnchorRepository` / `AnchorService` 装配，
  controller 用最小 req/res 桩（与 `sessions-access.test.ts` 同构）；每个修复都是「先红（未修行为断言）→ 后绿」；
  关键契约数值直钉（`deleted===1`、`source==='summary'`、`hits.map(sessionId)` 精确数组）。
- 负例：查询大写/正文小写（C2）、未知 sessionId 与空哈希会话（C3 fail-closed）、`_`/`%` 字面量（C4）、无令牌/错令牌（C3）。

---

## 阶段四 · 验收对账表（轮 13）

| 编号 | 轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R13-C1 | 13 | 修复 | 空转 Q1 / 裸奔 L1 | `searchSessions` 会话内取最佳后再 LIMIT（窗口函数） | 验收绿 |
| R13-C2 | 13 | 修复 | 空转 Q1 / 裸奔 L2 | snippet `INSTR(LOWER,LOWER)` 与 LIKE 同口径 | 验收绿 |
| R13-C3 | 13 | 修复 | 空转 Q2 / 裸奔 L3（P-20） | anchors 三端点归属校验（注入 sessions + assertSessionOwned） | 验收绿 |
| R13-C4 | 13 | 修复 | 空转 Q3 / 裸奔 L4 | `escapeLike` + `ESCAPE '\'` 覆盖 4 处 LIKE | 验收绿 |
| R13-C5 | 13 | 修复 | 空转 Q4 / 裸奔 L5 | `deleteBySession` 同步返回 number（`{deleted:number}` 契约恢复） | 验收绿 |
| R13-C6 | 13 | 精炼 | 空转 Q5 / 裸奔 L6 | runtime 死变量 2 处 + import 清理（534→531） | 验收绿 |
| R13-C7 | 13 | 增强 | 空转 Q1-Q4 | `tests/memory-knowledge.test.ts` 14 用例 | 验收绿 |

---

## 守护门禁（全部实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 输出（无错） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server） | **444 文件 / 3672 用例全绿**（基线 443/3658；+1 文件 +14 用例；耗时 216.35s） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | `env schema 键数=83，README 表项数=83，独立读取键=1` → OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | `[check-arch-drift] PASS：架构文档已标注以代码为准（当前版本 2.78.0）` | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | `扫到 1170 个文件 / 1170 达标 / 0 越线（上限 300 行，存量豁免 93 件）` | 0 |
| D4 漂移核验 | 逐条 sha256 对 `.self-upgrade/baseline.json`（624 protected） | **619 一致 / 5 漂移（全为轮 1-8 既有：post-sync-verify.e2e/unit、judge eval-rate/tool-discipline、rsi iteration-gate）/ 0 缺失 / 0 新增**；新增 `tests/memory-knowledge.test.ts` 属 added（待人工重锚）；未改任何 protected 文件 | — |

---

## 收口总结

轮 13 对「记忆知识面」（跨会话检索内核 + 上下文锚点 HTTP 面）完成首次完整互审：该面此前在 `tests/` 的 HTTP 归属面与检索内核均为 0 直接判据（Q1/Q2），诊断中实测抓到 5 处真实缺陷 ——
`searchSessions` 的 LIMIT 先于去重把其它会话挤没（L1，实测只回 1 条）、snippet 的 INSTR 与 LIKE 大小写口径不一致导致开窗错位（L2）、anchors 三条端点无归属校验可被跨设备读/清空（L3，旧轮 P-20 正式收口）、三处锚点 LIKE 查询把 `_`/`%` 当通配符（L4）、DELETE 响应把 Promise 序列化成 `{}`（L5）。逐张单先钉红（首跑 9 failed / 5 passed）再修复，14 条新判据转绿；另精炼 runtime 两处死变量（C6）。全量 444 文件 / 3672 用例、typecheck、env 文档闸、架构漂移、行数棘轮（1170/1170）全绿，D4 无新增漂移。所有修改可回滚（写前 .bak 至 `codelens-run/backups/`），临时扫描/探针脚本 49 个已全部清理。

## 剩余风险

1. **D4（人工）**：5 条既有 protected 漂移未重锚（轮 1-8 遗留，本轮 0 新增）；新增 `tests/memory-knowledge.test.ts` 属「added」，需人工纳入 `--baseline`（同前序轮次 added 清单）。
2. **行为面收紧（有意）**：`/api/v1/anchors` 三端点现在要求 `X-Device-Token` 且会话归属匹配（AUDIT-018 / D22）。外部脚本若无令牌调用将 403 / fail-closed；该族此前是唯一例外（旧轮 P-20 已判定「口径不一致」）。
3. **检索排序微调（有意）**：`searchSessions` 命中同一会话多条正文时取**最新**一条（`hit_at DESC`）；修复前取 SQL 自然顺序第一条。摘要命中仍恒优先（rank 0），跨会话排序仍是 `rank, updated_at DESC`。
4. **未改、已登记**：`/api/v1/anchors` 的 `sourceType` query 仍无枚举校验（任意字符串进 SQL 参数只是不命中）；`AnchorService.searchAnchors` 的 `limit` 已有 clamp（1..500）但 controller 的 `parseInt` 结果 NaN 会落 50；`AnchorService` 模块级 `_db`（setDb 单例）现只被测试使用，生产全走构造器注入（保留不动）；`anchor.controller.ts` 的旧头注释「历史空哈希放行」已随 C3 改写为真实口径。
5. **EOL**：`write_file`/`edit_file` 可能把改动文件转 CRLF（轮 9 已知）；本轮改动/新增均不在 D4 protected 内，无漂移影响。
6. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在 `docs/review/round13-memory-knowledge.md`，需人工同步回主日志（同轮 10/11/12 约定）。
