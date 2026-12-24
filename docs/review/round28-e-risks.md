# 轮 28 · E 节剩余风险择优适配（E-01..E-18 + D 节复核）· 混合模式（诊断 → 2a 修复/精炼/增强）

> 轮次：28（2026-12-22）· 协议：v4 第 8 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 27 版；本轮末回写被沙箱拒绝 → 见「账本提案」）② 基线：typecheck ✓ / build ✓ / 全量 **481 文件 / 1477 suites / 3874 用例全绿**（既有红 0）③ 轮次 / 靶区：**E 节剩余风险（用户点名「剩下风险交给 codelens」）** ④ 模式：混合（诊断 → 2a 修复 / 精炼 / 增强；无 2b 重构 / 无 2c 新功能）⑤ 四拍 ⑥ 收尾
> 落盘：`docs/review/round28-e-risks.md`、`docs/review/round28-vitest.json`、主日志 `RSI-REVIEW-LOG-NEW.md`（追加轮 28 节）；未写 `.self-upgrade/`；临时探针 `docs/review/.round28-*` 全部自删。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问）

> 靶面 = 五轮汇总「剩余风险」+ D 节（v2 遗留）逐项机器复核（不靠转述；每条都在代码里实测）。
> 复审结论先行：E-05 / E-03 / E-07 / E-10 / E-11 / E-12 / E-14 有真问题可修 → 立单；
> E-01 / E-02 / E-04 / E-06 / E-08 / E-09 / E-13 / E-15 / E-16 / E-17 / E-18 复核后维持（理由见下）；
> D-01..D-05 无新证据 → 维持。

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R28-Q1 | **高** | `services/code-review/merge.service.ts:37,110-111` | `MergeService.checkpoints` 是内存 `Map<resultId, checkpointId>`；merge 时 `checkpointService.capture(\`merge-${resultId}\`)` **已把快照落库**，但新实例（=进程重启）映射为空 → `rollback` 抛 `NOT_FOUND: 无回滚快照`（实测复现：`r-vq54q5cjwl`） | 证据链只有内存：持久化快照白拍；重启后 rollback 404 | C1：内存未命中时按 `merge-<resultId>`（capture 写入的 session_id）经 `checkpointService.list` 回查落库快照；无快照仍 404 |
| R28-Q2 | 中 | `controllers/plugins.controller.ts` `importJson` | 同一路由组三种错误形状：`create/remove/toggle` 抛 AppError（→`{error:{code,message}}`），`importJson` 回 `{ok:false,error:<string>}`（400）或 `{ok:false,error:{code,message}}`（409），还有 `INVALID_JSON` 兜底 | 调用方无法统一处理（契约不齐）；外部 0 消费方 → 收敛无迁移成本 | C2：校验失败 → `AppError('VALIDATION_ERROR', …, 400)`；重复 → `AppError('PLUGIN_ID_EXISTS', …, 409)` |
| R28-Q3 | 中 | `controllers/plugins.controller.ts` `persistPlugins` | `catch { /* Ignore persistence errors */ }`：写盘失败静默吞 → 201 之后重启即丢（观测盲区） | 数据丢失不可观测 | C3：`console.error('[plugins] 持久化失败（path）：', msg)` 留痕（行为仍不抛，201 保持） |
| R28-Q4 | 中 | `controllers/plugins.controller.ts` `create` | `custom-${Date.now().toString(36)}`：同毫秒两次 create 生成同一 id → 后者覆盖前者（实测 `Date.now` 固定下两 id 均 `custom-loyw3v28`） | 低概率丢插件 | C4：`custom-<base36>-<hex>` + `customPlugins.has` 唯一循环 |
| R28-Q5 | 中 | `scripts/review/scan-capabilities.mjs`（`scanApiConsumers` / `scanRoutes`） | ① client 把 `BASE='/api/v1'` 与 path 分开写（`get('/mcp/servers')` / `` `${BASE}/runs/...` ``）→ 完整 URL 字面量不在调用处 → **24 条已接线端点被误记「未引用」**（mcp 6 / proactive 10 / judge 2 / runs 2 / sessions 1 / checkpoints 1 / health 2 等）；② health 路由 `app.use(createHealthRoutes)` 挂根但扫描器一律按 `/api/v1` 拼 → 产出 `/api/v1/health`、`/api/v1/api/health` 两个假端点，真 `/api/health` 不在读数里 | 消费方巡检读数失真（45/105；60 未引用） | C8：基址按真实挂载算（v1 / app / 聚合三级）；client 补「去掉 `/api/v1` 后缀 + 引号/`${BASE}` 边界」匹配（仅限 API 调用方文件） |
| R28-Q6 | 中 | `server/tests/config-prop-wiring.test.ts` | 文本引用近似：字段名在**注释 / 字符串**里出现就算「被消费」（写-only 字段可被注释说活）；且扫描面含 `server/src/**/*.test.ts`（测试里提到字段名也算生产消费） | 假绿：把写-only 字段搬进注释即可过闸 | C7：TS AST 取**标识符**（注释/字符串天然不算）+ 排除测试文件 + 口径自证夹具（注释/字符串不算、真实标识符才算） |
| R28-Q7 | 中 | `docs/agent/openapi.yaml`（0 提及 plugins） | plugins 5 端点未收录 openapi（其余 route 组均收录）；`docs/openapi.yaml` 是已退役历史文件（别改） | 契约面缺口 | C6：收录 5 端点 + `UiPluginView`/`CreatePluginRequest`/`ImportPluginRequest` 3 schema + `plugins` tag |
| R28-Q8 | 低 | `server/config/plugins.json` | 历史手工测试残留 `test-plugin` / `custom-mwxke6j4`（无任何代码/测试引用，仅文档提及） | 盘上脏数据 | C5：清理 → **写范围不含 `server/config/`（工具拒绝 write）→ 无法落盘，登记（建议 guardian 清理）** |
| R28-Q9 | 低 | `mcp-manager.service.ts` 358/358、`runtime.ts` 534/534 | 行数棘轮零余量（本轮未触碰这两文件） | 后续改动先要腾行 | 维持登记（本轮不动） |
| R28-Q10 | 低 | E-16 / E-17 / E-18（MCP 复核） | 复核：见方向二 B4 | — | 维持（理由见 B4） |

### 方向二（内循环：以代码质量审查代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R28-B1 | 中 | E-06 `dimension-checkers/syntax.checker.ts` `checkJson5Structure` | 结构级容忍（括号/字符串/注释闭合）——完整 JSON5 文法（数字/标识符细则）不在覆盖面，文件头已声明；`.json5` 合法写法（注释/尾逗号/单引号）不假阻塞 | 语义级坏 JSON5 可漏判 | **维持**（复核：`端到端` 只用于语法维度防假阻塞；完整 JSON5 文法需换 parser，风险 > 收益；已文档化） |
| R28-B2 | 中 | E-08 `dimension-checkers/type-safety.checker.ts` `typeSafetyCache` | 缓存清空挂在 `ReviewService.review()` 边界（唯一生产调用方；`checkTypeSafety` 全仓只经 `CHECKERS` 表调用）。若将来在 review() 之外直接循环调 checkTypeSafety，同根连续两次会陈旧 | 未来语义边界（当前不可达） | **维持**（复核：生产只有 review() 一个入口，每轮 review 边界清空；加 TTL 会破坏「同一次审查多文件共享一次 tsc」的语义；文档已注明） |
| R28-B3 | 低 | E-09 UI 插件 API 已写未接线 | client 仍是 localStorage 平行实现（`client/src/plugins/store.ts`），5 端点 0 消费；**client 不在写范围** | 双实现分叉 | **维持登记**（client 写范围外；本轮已在 openapi 标注） |
| R28-B4 | 低 | E-16 / E-17 / E-18（MCP 连接器） | ① `connect` 成功持久化 `enabled=true`：openapi 已注明（round 26 契约），且是「重启自动连 + 断线重连」读的开关，去掉会让 connect 后的重启失连；② `PATCH enabled=false` 的 disconnect 为 fire-and-forget：同步段已真断开（`#dropLive` 在首个 await 前删 live + 注销工具，判据已钉），仅 `client.close()` 后台；把 handler 改异步会动 asyncHandler 计数闸；③ `statusOf='failed'` 保留至成功连接 / 显式断开：`lastErrors` 是「最近一次失败」的真值，加超时回落 = 无证据改状态（谎报 disconnected） | 三处均已被判据钉住 | **维持**（复核理由如上；E-17 判定 best-effort 可接受） |
| R28-B5 | 低 | E-01 / E-02 / E-04（登记项复核） | ① 3 protected 死导出（不可改，工具核对 0/9 命中本文件）；② `AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only（`budget.tokenBudgetMax/Step` 无读取方）→ 启用自适应扩展属行为变更，需产品裁决；③ D4 added 15 未入 protected（模型不写 `.self-upgrade/`） | — | **维持**（登记见 R28-C9） |
| R28-B6 | 低 | E-13 / E-15（同 Q8 / Q9） | 见方向一 | — | 登记 |

### 咬合对账（空转 ↔ 裸奔 互喂）

- Q1（rollback 跨重启 404）↔ B 侧补判据：C1 的新文件 2 例（重启找回 + 无快照仍 404）。
- Q2/Q3/Q4（plugins 三处分叉）↔ 已有 11 例判据扩展 3 处（改 importJson 断言 + 加写盘留痕 + 同毫秒撞 id）：红 → 绿。
- Q5（扫描器假未引用 / 假端点）↔ B 侧补判据：scan-capabilities.test.ts 新增 R28-C8 3 例（BASE 前缀分离 / health 真实挂载根 / plugins+artifacts 仍诚实未引用）。
- Q6（config-prop 文本近似）↔ B 侧自证夹具：注释/字符串不算、真实标识符才算（证明能红）。
- Q7（openapi 未收录）→ C6 文档精炼（无行为）。
- B1/B2/B4/B5 维持项 → 无新判据缺口（理由已入册）。

### 闸三问

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R28-C1 | `tests/code-review/merge-rollback-restart.test.ts` 2 例（首跑「重启后 rollback」红：`NOT_FOUND: 无回滚快照`）→ 绿 | 全量 vitest（随 run） | §5 轮 28 收口 + code-review 行 |
| R28-C2 | `tests/plugins-controller.test.ts` importJson 用例改 AppError 断言（首跑红：`expected undefined to be an instance of AppError`）→ 绿 | vitest | §5 + plugins 行 |
| R28-C3 | 同文件「写盘失败留痕」用例（首跑红：console.error 0 次）→ 绿 | vitest | §5 |
| R28-C4 | 同文件「同毫秒两次创建」用例（首跑红：两 id 均 `custom-loyw3v28`）→ 绿 | vitest | §5 |
| R28-C5 | 不适用 · 理由：写范围外（`server/config/` 拒绝写入）→ 登记 | — | 不适用 · 理由：数据清理（登记项） |
| R28-C6 | openapi 文本含 5 端点 + 3 schema（文档精炼 · 无行为，人工 diff） | — | 不适用 · 理由：文档收录 |
| R28-C7 | `config-prop-wiring.test.ts` AST 标识符 3 例（含自证夹具；改后即刻绿：73 字段全有标识符消费） | vitest + 全量 | §5 |
| R28-C8 | `scan-capabilities.test.ts` R28-C8 3 例（首跑 2 红）→ 绿 + `--selfcheck` 10/10 | vitest + 扫描器自证 | §4 读数（45/105→69/105） |
| R28-C9 | 账本/D 节复核记录（无代码） | — | 不适用 · 理由：复核/登记（账本写入被沙箱拒绝 → 提案） |

### 变更单表（一张单只做一件事）

| 单 | 类型 | 来源（E） | 位置 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R28-C1 | 修复 | E-05 | `services/code-review/merge.service.ts` | 重启后新 MergeService rollback 成功恢复；无快照仍 NOT_FOUND 404 | 写前 `.bak` | **验收绿** |
| R28-C2 | 修复 | E-10 | `controllers/plugins.controller.ts` `importJson` | 名校验/重复 id 抛 AppError（400/409），与 create/remove/toggle 同形状 | `.bak` | **验收绿** |
| R28-C3 | 增强 | E-11 | `controllers/plugins.controller.ts` `persistPlugins` | 写盘失败 console.error 留痕；201 行为保持 | `.bak` | **验收绿** |
| R28-C4 | 修复 | E-12 | `controllers/plugins.controller.ts` `create` | Date.now 固定下两次 create id 不同、均可见、均落盘 | `.bak` | **验收绿** |
| R28-C5 | 修复（数据） | E-13 | `server/config/plugins.json` | 清理 `test-plugin`/`custom-mwxke6j4` | — | **登记（写范围外，未执行）** |
| R28-C6 | 精炼（文档） | E-14 | `docs/agent/openapi.yaml` | 5 端点 + 3 schema + plugins tag 收录 | `.bak` | **验收绿** |
| R28-C7 | 增强（判据） | E-03 | `server/tests/config-prop-wiring.test.ts` | AST 标识符 + 排除测试文件 + 自证夹具；全 73 字段绿 | `.bak` | **验收绿** |
| R28-C8 | 增强（扫描器+判据） | E-07 | `scripts/review/scan-capabilities.mjs` + `scan-capabilities.test.ts` | 3 新例绿；读数 69/105（未引用 36）；selfcheck 10/10 | `.bak` | **验收绿** |
| R28-C9 | 复核/登记 | E-01/02/04/06/08/09/15/16/17/18 + D-01..D-05 | 本文件 + 主日志 + 账本提案 | 逐项维持理由 | — | **已登记** |

---

## ② 执行（2a 修复 · 精炼 · 增强；无 2b 重构 / 无 2c 新功能）

### R28-C1 · 修复（E-05）：MergeService rollback 跨重启找回落库快照

- `merge.service.ts`：`rollback` 的 `this.checkpoints.get(resultId)` → `?? this.persistedCheckpointId(resultId)`；
  新增私有方法 `persistedCheckpointId()`：`checkpointService.list(\`merge-${resultId}\`)` 取最新一条（capture 的 session_id 就是 `merge-<resultId>`）；`list()` 能力未启用返回空 → null → 仍 404。
- 129 → 139 行（<300）。
- 红：新文件首跑「重启后 rollback」抛 `AppError: NOT_FOUND: 无回滚快照 r-vq54q5cjwl`；**后绿**。

### R28-C2 · 修复（E-10）：importJson 错误统一 AppError

- `importJson` 去掉 try/catch 与 `{ok:false,…}` 手写响应：校验失败 `throw new AppError('VALIDATION_ERROR', validation.error, 400)`；重复 `throw new AppError('PLUGIN_ID_EXISTS', \`插件 id 已存在：${id}\`, 409)`；成功路径不变（201 `{plugin}`）。
- 红：首跑 `expected undefined to be an instance of AppError`；**后绿**。

### R28-C3 · 增强（E-11）：写盘失败留观测痕迹

- `persistPlugins` 的 `catch {}` → `catch (err)` + `console.error(\`[plugins] 持久化失败（${configPath}）：\`, …)`；**行为不抛**（201 保持；内存态已生效）。
- 红：首跑 `console.error` 0 次；**后绿**。

### R28-C4 · 修复（E-12）：create id 同毫秒不撞

- 新增 `nextPluginId()`：`custom-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`，`while (customPlugins.has(id))` 循环保证唯一；`import { randomBytes } from 'node:crypto'`。
- 红：首跑 `expected 'custom-loyw3v28' not to be 'custom-loyw3v28'`；**后绿**。
- 度量：`plugins.controller.ts` 276 → 285 行（棘轮 300）。

### R28-C5 · 修复（数据 · E-13）：`server/config/plugins.json` 残留 —— 登记未执行

- 尝试清理（内容改 `{"custom":[],"enabled":{}}`）→ 工具返回 `write not allowed: server/config/plugins.json`（写范围不含 `server/config/`）。
- 处置：**不绕过**、不改写范围外文件；登记为待 guardian / 用户清理（残留仅 `test-plugin` / `custom-mwxke6j4`，无代码引用）。备份无（未写）。

### R28-C6 · 精炼（文档 · E-14）：openapi 收录 plugins 5 端点

- `docs/agent/openapi.yaml`：`tags` 增 `plugins`；`paths` 增 `/api/v1/plugins`（GET/POST）、`/api/v1/plugins/import`（POST）、`/api/v1/plugins/{id}`（DELETE）、`/api/v1/plugins/{id}/toggle`（PATCH）；`components/schemas` 增 `UiPluginView` / `CreatePluginRequest` / `ImportPluginRequest`；标注「client localStorage 平行实现 · 5/5 unreferenced」与错误语义（400/404/409）。
- 1273 → 1486 行（文档，无行为变化）。

### R28-C7 · 增强（判据 · E-03）：config-prop-wiring 升级为 AST 标识符

- 判据改法：`ts.createSourceFile` + 遍历 `ts.isIdentifier` 收标识符（注释 / 字符串字面量天然不算）；排除 `*.test.ts` / `*.spec.ts` / `tests/` 目录文件；新增「口径自证」用例（`"// port …\nconst label = 'port';\nconst tpl = \`port\`;"` 不含 port；`'export const p = config.port;'` 含 port）。
- 实测：73 个 AppConfig（含 extends 切片）字段全部有真实标识符消费（0 dead）→ 判据改后即刻绿（自证夹具证明旧口径会放行注释提及）。
- 100 → 136 行。

### R28-C8 · 增强（扫描器 + 判据 · E-07）：apiConsumers 口径收窄

- `scanRoutes`：解析 `app.use([prefix,] createXxxRoutes)`（app 直挂）与聚合挂载链（`router.use` 递归），每条路由产出 `base`（v1 直挂 `/api/v1[+prefix]`、app 直挂 app 前缀（可为空）、聚合父基址 + 内层前缀）。
- `scanApiConsumers`：保留完整 URL 字面量匹配；新增后缀匹配（仅 `full.startsWith('/api/v1')` 且未命中时）：`(?:['"\`]|\$\{BASE\})<suffix>(?=['"\`?#]|$)`，且仅限「API 调用方文件」（含 `'/api/v1'` / `api-http` / `${BASE}`）。
- 读数：105 端点，**45/105 → 69/105 已引用**（未引用 60 → **36**）；health 从假端点 `/api/v1/health`、`/api/v1/api/health` 修正为 `/health`、`/api/health`（后者命中 client `api-providers.ts`）。
- 判据：`scan-capabilities.test.ts` 新增 3 例（首跑 2 红：mcp clientFiles 不含 api-mcp.ts / 含假端点 GET /api/v1/health）；**后绿**（14 → 17 例）。

### R28-C9 · 复核 / 登记（无代码）

- E-01（3 protected 死导出）：维持（不可改；本轮 `check-protected` 0/9 命中）。
- E-02（`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only）：维持（产品裁决项；无新读取方）。
- E-04（D4 added）：模型只提案（本轮 added=15，含新文件 `tests/code-review/merge-rollback-restart.test.ts`）。
- E-06（JSON5 结构级）：维持（文件头已声明边界）。
- E-08（typeSafetyCache 边界）：维持（唯一生产入口 = `review()`，每轮清空）。
- E-09（UI 插件 API 已写未接线）：维持（client 写范围外）。
- E-15（行数零余量）：维持（本轮未动 mcp-manager / runtime）。
- E-16 / E-17 / E-18（MCP 复核）：维持（理由见 R28-B4）。
- D-01..D-05：轮 21 裁决、轮 22-27 维持；本轮机器巡检无新证据 → 维持（`apiConsumers.unreferenced` 仍含 artifacts 2 + plugins 5；治理层无新签发入口；adapt-merge 无 `AdaptChange.content`）。

### 文件 / 备份 / 清理

- 改：`server/src/controllers/plugins.controller.ts`（4 次 edit，逐一 `.bak`）、`server/src/services/code-review/merge.service.ts`（2 次）、`scripts/review/scan-capabilities.mjs`（2 次）、`docs/agent/openapi.yaml`（3 次）、`server/tests/plugins-controller.test.ts`（3 次）、`server/tests/config-prop-wiring.test.ts`（重写）、`server/tests/scripts/scan-capabilities.test.ts`（1 次）。
- 新：`server/tests/code-review/merge-rollback-restart.test.ts`、`docs/review/round28-e-risks.md`、`docs/review/round28-vitest.json`、`docs/review/round28-baseline-vitest.json`（基线备份）。
- 写前备份：`codelens-run/backups/`（时间戳 `.bak`）。
- 未写：`.self-upgrade/`、`server/config/plugins.json`（拒绝）、client（写范围外）；未改 protected（0/9 命中）。
- 临时探针 `docs/review/.round28-*` 全部自删。

---

## ③ 测试备注

- **第一拍红（首跑）**：`node node_modules/vitest/vitest.mjs run tests/plugins-controller.test.ts tests/code-review/merge-rollback-restart.test.ts tests/config-prop-wiring.test.ts tests/scripts/scan-capabilities.test.ts`（cwd=server）
  - **3 failed files / 1 passed；6 failed | 29 passed (35)**
  - plugins-controller（3 failed）：importJson AppError（undefined）/ create 同毫秒（两 id 均 `custom-loyw3v28`）/ 写盘失败 console.error（0 次）；
  - merge-rollback-restart（1 failed）：`NOT_FOUND: 无回滚快照`；
  - config-prop-wiring（3 passed）：新 AST 判据即刻绿 + 自证夹具通过；
  - scan-capabilities（2 failed）：mcp clientFiles 不含 `api-mcp.ts` / 含假端点 `GET /api/v1/health`；第 3 例「未引用清单仍诚实」绿。
- **第二拍绿**：同一命令 → **4 passed files / 35 passed (35)**。
- **最终全量**：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round28-vitest.json`（cwd=server）→ **482 文件 / 1480 suites / 3882 用例全绿**（基线 481/1477/3874 → +1 文件 +3 suites +8 用例；failed=0，pending=0，success=true）。
- 判据覆盖新增：`merge-rollback-restart.test.ts` 2 例、`plugins-controller.test.ts` +2 例（13 例，含改写 1 例）、`config-prop-wiring.test.ts` +1（3 例）、`scan-capabilities.test.ts` +3（17 例）。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源（E） | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R28-C1 | 28 | 修复 | E-05 | `rollback` 内存未命中回查落库快照（`merge-<resultId>`）；无快照仍 404 | — | **验收绿** |
| R28-C2 | 28 | 修复 | E-10 | `importJson` 错误统一 AppError（VALIDATION_ERROR 400 / PLUGIN_ID_EXISTS 409） | — | **验收绿** |
| R28-C3 | 28 | 增强 | E-11 | `persistPlugins` 写盘失败 `console.error` 留痕（201 保持） | — | **验收绿** |
| R28-C4 | 28 | 修复 | E-12 | `create` id `custom-<base36>-<hex>` 唯一循环 | — | **验收绿** |
| R28-C5 | 28 | 修复（数据） | E-13 | 清理 plugins.json 残留 → 写范围拒绝 → 登记 | — | **登记（写范围外）** |
| R28-C6 | 28 | 精炼（文档） | E-14 | openapi 收录 plugins 5 端点 + 3 schema + tag | — | **验收绿** |
| R28-C7 | 28 | 增强（判据） | E-03 | config-prop-wiring 升级 AST 标识符 + 排除测试 + 自证夹具 | — | **验收绿** |
| R28-C8 | 28 | 增强（扫描器） | E-07 | apiConsumers 基址修正 + BASE 前缀后缀匹配（69/105，未引用 36）+ 3 判据 | — | **验收绿** |
| R28-C9 | 28 | 复核/登记 | E-01/02/04/06/08/09/15/16/17/18 + D-01..D-05 | 逐项维持（理由入册） | — | **已登记** |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797958312874`（16:51:52Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round28-vitest.json`（server） | **482 文件 / 1480 suites / 3882 用例全绿**（基线 481/1477/3874 → +1/+3/+8；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 1213/1213 达标 / 0 越线（豁免 91；`plugins.controller.ts` 285/300） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check` | baseline 712 / 现扫 727；**drift 0** / missing 0 / added 15 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（9 路径） | **0/9 命中 protected**（全部 free） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（endpoints=105; unreferenced=36; exports=1160; dead=3） | 0 |

### 能力账本更新（提案；回写被沙箱拒绝）

- 尝试 `edit_file` / `write_file` 改 `CAPABILITY-LEDGER.md` → 均返回 `not allowed`（写范围不含该路径）。**不绕过**：以下为提案内容，待 guardian / 用户落盘：
  - 文首读数：轮 28 扫描；端点消费方 **69/105（未引用 36）**；全量 **482 文件 / 3882 用例**。
  - §1 plugins 行：判据 13 例（R27 11 + R28 3 改/增）；openapi 收录（R28-C6）。
  - §1 HTTP API 面行：消费方 69/105（R22-C3 + R28-C8）。
  - §4 扫描器行：`apiConsumers` 69/105；HTTP 端点消费方巡检行改为 69/36；vitest 汇总 482/3882；重锚 `--check` 712/727（added 15）。
  - §5：新增「E 节剩余风险择优适配（轮 28 · R28-C1..C9）」段；HTTP 端点消费方行改 69/36。
  - §6：新增「UI 插件 API 维护」（错误统一 AppError / 写盘留痕 / id 唯一）与「MergeService 回滚维护」（回查落库快照）。

### 收口结论

轮 28 以 **E 节剩余风险（用户点名）** 为靶，逐项机器复核后「能安全修则修，否则给理由维持」：
1. **E-05 修掉**：`MergeService.rollback` 重启后 404（内存映射丢失）→ 按 `merge-<resultId>` 回查落库快照；无快照仍 404。
2. **plugins 三处分叉收口**：`importJson` 错误统一 AppError（与 create/remove/toggle 同形）；`persistPlugins` 写盘失败留痕；`create` id 同毫秒不再撞。
3. **两条判据补强**：`config-prop-wiring` 升级 TS AST 标识符（注释/字符串不再能「说活」写-only 字段）；`apiConsumers` 修正 health 挂载根 + 补 BASE 前缀分离匹配（45/105 → 69/105，未引用 60 → 36）。
4. **openapi 收口**：plugins 5 端点 + 3 schema 收录。
5. **登记维持**：3 protected 死导出 / Q9 写-only / D4 added 15 / JSON5 结构级 / typeSafetyCache 边界 / UI 插件未接线 / plugins.json 残留（写范围外）/ 行数零余量 / MCP 三项复核 / D-01..D-05。

全量 482 文件 / 1480 suites / 3882 用例绿；9 项门禁全绿 exit 0；D4 0 漂移（added 15，提案 pending）。

### 剩余风险（入册）

1. **UI 插件后端 API 仍「已写未接线」**（client localStorage 平行实现；client 写范围外）→ 维持；openapi 已收录（R28-C6）。
2. **`server/config/plugins.json` 历史残留未清**（`test-plugin` / `custom-mwxke6j4`）——`server/config/` 不在写范围，`write` 被工具拒绝 → 登记，建议 guardian / 用户清理。
3. **`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only**（产品裁决项）→ 维持。
4. **D4 added 15 未入 protected**（新增 `tests/code-review/merge-rollback-restart.test.ts`）→ 只提案，不自动重锚。
5. **3 protected 死导出**（不可改）→ 维持。
6. **JSON5 结构级容忍**（完整文法未覆盖，已声明）→ 维持。
7. **typeSafetyCache 失效边界挂 `review()`**（唯一生产入口）→ 维持。
8. **apiConsumers 仍为静态字面量近似**（36 条未引用中可能仍有动态构造/运行时拼接；见 plugins 5 / artifacts 2 / anchors 3 / plans 5 / rsi 若干）→ 维持（已收窄一轮）。
9. **行数棘轮零余量**：`mcp-manager.service.ts` 358/358、`runtime.ts` 534/534 → 维持登记。
10. **MCP 三项复核维持**：`connect` 持久化 enabled（openapi 注明）；`PATCH enabled=false` disconnect fire-and-forget（同步段已生效）；`statusOf='failed'` 无超时回落（真值语义）。
11. **`CAPABILITY-LEDGER.md` 本轮提案未落盘**（沙箱拒绝写该路径）→ 待 guardian / 用户应用上述提案。

### D4 重锚提案（模型只提案；guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 21-28：新增判据与接线模块（scan-capabilities / code-review 四份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config / mcp-heartbeat-config / env-shadow-config / checkpoint-prune-explicit-limits / config-prop-wiring / mcp-connector-view / plugins-controller / merge-rollback-restart）纳入 protected"
```

> 前置：`--check` 已确认 drift 0 / missing 0；added 15 全为新增判据 / 接线模块（含轮 28 新文件 `tests/code-review/merge-rollback-restart.test.ts`）。写前自动备份 + 追加 baseline-audit.jsonl。
