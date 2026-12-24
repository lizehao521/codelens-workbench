# 轮 27 · UI 插件子系统收口（后端插件 API 可信化 + 0 判据补闸）· 混合模式（诊断 → 2a 修复/精炼/增强）

> 轮次：27（2026-12-22）· 协议：v4 第 7 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 26 版）② 基线：typecheck ✓、全量 **480 文件 / 1475 suites / 3863 用例全绿**（既有红 0）③ 轮次/靶区自主确定 ④ 模式混合 ⑤ 四拍 ⑥ 收尾更新账本 + 对账
> 靶区（自主确定）：**UI 插件子系统** —— `server/src/controllers/plugins.controller.ts`（289 行）+ `routes/plugins.routes.ts` + `server/config/plugins.json` + client 对照面（`client/src/plugins/store.ts`）。
> 选靶依据：轮 1-26 靶区已覆盖 rsi / judge / 网关 / 审批链 / agent / post-sync-verify / scripts / proactive / utils / governance / memory / artifacts / middlewares / 持久化 / fullstack-adapt / code-review / 死导出 / 配置消费面 / MCP 连接器；**日志检索 `plugin` = 0 命中**（从未作为靶区）；5 端点全在 `apiConsumers.unreferenced`（client 0 引用）；行为判据 0（只有 protected `management-surface-wiring` 静态断言挂闸）；openapi 0 收录。
> D 节复核（D-01..D-05）：轮 21 裁决、轮 22-26 维持；本轮机器巡检无新证据（`apiConsumers.unreferenced` 仍含 artifacts 2 端点 / 治理层无新签发入口 / adapt-merge 无 `AdaptChange.content`）→ **维持**（R27-C7）。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问 + 变更单表）

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R27-Q1 | **高** | `plugins.controller.ts:236-246`（`toggle`） | `toggle` **不校验插件存在**：`PATCH /plugins/<未知 id>/toggle` → `enabledPlugins.get(id) ?? true` → `enabledPlugins.set(id, false)` + `persist()` → **200 `{id, enabled:false}`**。盘上 `server/config/plugins.json` 的 `enabled` 多出永久未知键（`list` 只遍历 `customPlugins`，永远看不到它） | 假成功 + 配置污染：调用方以为「已停用」，实际对象不存在；残留键永远留在磁盘 | 未知 id → `PLUGIN_NOT_FOUND` 404（与 `remove` 同口径，fail-closed） |
| R27-Q2 | **中** | `plugins.controller.ts`（289 行 / 5 端点） | **0 行为判据**：全仓 tests 只有 `management-surface-wiring.test.ts`（protected，静态断言 `managementGuard(` 挂闸）与 `management-guard.test.ts`（路由归类字符串）；把 `create` 校验 / `persist` / `importJson` 任一改坏，3863 用例照绿 | 裸奔：整组 HTTP 契约无闸 | 新增 `server/tests/plugins-controller.test.ts` |
| R27-Q3 | **中** | `plugins.controller.ts:108-110`（`PLUGINS_CONFIG_PATH` 由 `import.meta.url` 推导） | 路径**不可注入**：任何测试碰 controller 都会写仓库里真实的 `server/config/plugins.json`（该文件现在就有手工测试残留 `test-plugin` / `custom-mwxke6j4`） | 不可验证性 —— 这正是 Q2「0 判据」的根因；也是盘上脏数据来源 | 构造器注入 `configPath`（缺省不变）→ 用临时目录写判据 |
| R27-Q4 | **中** | `plugins.*`（5 端点）vs `client/src/plugins/store.ts` | **已写未接线**：client 插件是 localStorage 平行实现（自带一份 `validatePlugin`），从不调 `/api/v1/plugins`（5/5 在 `apiConsumers.unreferenced`）；openapi 0 收录；日志 0 命中 → 该类 5 端点从未被审视 | 两套同形规则在分叉：`create` 路径 panel id 只查长度（`z.string().min(1).max(40)`），`import` 路径查 `PLUGIN_ID_RE` 字符集 → 同一 manifest 经两条入口两种结论 | 账本登记「已写未接线」+ 本轮只做服务端可信化（client 接线超出写范围） |
| R27-Q5 | 低 | `plugins.controller.ts:4` / `plugins.routes.ts:4` | 注释写「列表（内置 + 自定义）」，实现只返回 `customPlugins`（内置插件在 client `BUILTIN_PLUGINS`） | 文档漂移（照注释期待内置插件的人会以为丢数据） | 注释改为「自定义插件（内置在 client）」+ 注明 client 当前 0 调用 |
| R27-Q6 | 低 | `plugins.controller.ts:121-137`（persist） | `persistPlugins` 的 `catch { /* Ignore persistence errors */ }`：写盘失败被静默吞掉 → 201 之后重启即丢 | 观测盲区 | 登记（本轮不改行为，避免扩面） |

### 方向二（内循环：以代码质量审查代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R27-B1 | 中 | `plugins.controller.ts:17-29` 与 `110-122` | `interface UiPlugin` **同形声明两份**（TS 声明合并掩盖） | 维护者只改一处 → 两处分叉；读者误以为有两个类型 | 精炼：删第二份（零行为变化） |
| R27-B2 | 中 | `plugins.controller.ts:41,56,72,122,138,190` | `{ok:true; plugin:any}` / `Map<string, any>` / `panels: any[]` / `items: any[]` / `loadPluginsConfig(): {custom:any[]…}` 共 **6 处 `any`** | 类型裸奔：返回形状无契约，`any` 抵消了 interface 的全部作用 | 精炼：以 `UiPlugin` 收敛（零行为变化） |
| R27-B3 | 低 | `plugins.controller.ts:249-277`（`importJson`） | 同一路由组三种错误形状：`create`/`remove`/`toggle` 抛 `AppError`（→ `{error:{code,message}}`），`importJson` 直接 `res.status(400).json({ok:false,error:<string 或 {code,message}>})` | 调用方无法统一处理（契约不齐） | 登记（外部 0 消费方；改形状属契约变更） |
| R27-B4 | 低 | `plugins.controller.ts:216` | `custom-${Date.now().toString(36)}` 同毫秒双请求撞 id → 后者覆盖前者 | 低概率丢插件 | 登记 |
| R27-B5 | 低 | `plugins.controller.ts:154-169` | `PanelItemSchema` / `PanelSchema` 两个 zod schema 声明后**从未被引用**（`CreatePluginSchema` 内联重写了一遍） | 死代码 + 假口径（读者以为生效的是它们） | 精炼：删除未用常量（零行为变化） |

### 咬合对账（空转 ↔ 裸奔 互喂）

- Q1（toggle 假成功）→ B 侧补判据：C4 的「toggle 未知 → 404」用例 + C1 修复。
- Q2（0 判据）↔ Q3（路径不可注入）：Q3 是 Q2 的根因 → 先 C3（注入）再 C4（判据）。
- Q4（未接线）↔ B3（错误形状不一致）：0 消费方的前提下不扩面改形状 → 登记。
- Q5（注释漂移）→ C5 修文档口径。
- B1/B2/B5（重复声明 / any / 死 schema）→ C2 精炼（零行为变化，typecheck + 全量作证）。
- Q4 的「两条入口同 manifest 两种结论」→ C6 增强（create 与 import 同口径）。

### 闸三问

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R27-C1 | `tests/plugins-controller.test.ts`「toggle 未知 id → PLUGIN_NOT_FOUND 404 且不写盘」红 → 绿 | 全量 vitest（该文件随 run） | §5 轮 27 收口 + 账本 plugins 行 |
| R27-C2 | typecheck + 全量测试（等价证据） | 既有门禁 | 不适用 · 理由：纯精炼无新能力 |
| R27-C3 | 判据用临时 `configPath` 跑通、不触碰 `server/config/plugins.json` | vitest | §5 |
| R27-C4 | 文件自身 11 例 | vitest 全量 | §5 + 能力账本「UI 插件后端 API」行 |
| R27-C5 | 文档口径 diff | — | 不适用 · 理由：注释/文档修正 |
| R27-C6 | 判据「create panel id 非法字符 → VALIDATION_ERROR 400」红 → 绿 | vitest | §5 |
| R27-C7 | 账本/D 复核记录 | — | 不适用 · 理由：登记/复核（无代码） |

### 变更单表（一张单只做一件事）

| 单 | 类型 | 来源 | 位置 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R27-C1 | 修复 | 空转 Q1 | `plugins.controller.ts` `toggle` | toggle 未知 id → 404 PLUGIN_NOT_FOUND；不写盘 | 写前 `.bak` | **验收绿** |
| R27-C2 | 精炼 | 裸奔 B1/B2/B5 | `plugins.controller.ts` | 删重复 `interface UiPlugin`、6 处 `any`、2 个未用 schema；typecheck + 全量绿（等价） | `.bak` | **验收绿** |
| R27-C3 | 增强 | 空转 Q3 | `plugins.controller.ts` 构造器 | `new PluginsController({ configPath })` 可注入；缺省路径不变 | `.bak` | **验收绿** |
| R27-C4 | 增强（判据） | 空转 Q2 | `server/tests/plugins-controller.test.ts` | 新增判据 11 例；首跑红（2 failed）→ 全绿 | 新文件 | **验收绿** |
| R27-C5 | 修复（文档） | 空转 Q5 | `plugins.routes.ts` + `plugins.controller.ts` 头注 | 口径「自定义插件」+ 未接线说明 | `.bak` | **验收绿** |
| R27-C6 | 增强 | 空转 Q4 | `plugins.controller.ts` `CreatePluginSchema` | create 与 import 同口径：panel id 走 `PLUGIN_ID_RE`；判据 1 例 | `.bak` | **验收绿** |
| R27-C7 | 登记 | Q4 + D 复核 | `CAPABILITY-LEDGER.md` + 本文件 | 账本新增「UI 插件后端 API（已写未接线）」行；D-01..D-05 维持 | 文档 | 已登记 |

---

## ② 执行（2a 修复 · 精炼 · 增强；无 2b 重构 / 无 2c 新功能）

### R27-C3 · 增强：构造器注入 `configPath`（先做，拔掉 Q3 不可验证性根因）

- `plugins.controller.ts`：新增 `export interface PluginsControllerOptions { configPath?: string }`；`constructor(opts: PluginsControllerOptions = {})` → `this.configPath = opts.configPath ?? PLUGINS_CONFIG_PATH`；`loadPluginsConfig(configPath)` / `persistPlugins(custom, enabled, configPath)` 改为接参数（原来是模块级常量闭包）。
- 生产缺省路径不变（`server/config/plugins.json`）；`runtime.ts:383` 的 `new PluginsController()` 无需改（opts 缺省 `{}`）。
- 行为等价：唯一差别是「路径来自构造器参数」。typecheck ✓。

### R27-C2 · 精炼：去重复声明 / 去 `any` / 删未用 schema（零行为变化）

- 删第二份同形 `interface UiPlugin`（TS 声明合并掩盖，两处逐字段一致）；`validatePlugin` 返回 `UiPlugin`；`panels`/`items` 用 `UiPlugin['panels']` 内联类型；`Map<string, any>` → `Map<string, UiPlugin>`；`loadPluginsConfig(): { custom: UiPlugin[]; … }`。
- 删 `PanelItemSchema` / `PanelSchema`（各仅出现 1 次、未导出、从未被引用 —— `CreatePluginSchema` 内联重写）。
- 度量：**289 → 276 行**（棘轮 300 上限）；`any` 6 → 0；`interface UiPlugin` 2 → 1；`PanelSchema` 1 → 0。

### R27-C4 · 增强（判据）：`server/tests/plugins-controller.test.ts`（11 例）

- **首跑红**：`2 failed / 9 passed`（`create panel id 非法字符`、`toggle 未知 id` → `expected undefined to be an instance of AppError`）。
- 用例：空库 list；create 201+list+落盘；create 缺 panels 400；create panel id 非法 400（C6）；toggle 已有翻转落盘；**toggle 未知 404 且不写盘（C1）**；remove 已有/未知 404；importJson 合法 201 / 重复 409 / 非法 400；落盘 round-trip（重建 controller 读回）；注入隔离（`server/config/plugins.json` 前后逐字节一致）。
- 全程 `mkdtempSync(tmpdir())` 临时目录 + `afterEach` 清理，**不碰仓库文件**。

### R27-C1 · 修复：`toggle` 未知 id → 404 `PLUGIN_NOT_FOUND`（fail-closed）

- `toggle` 在翻转前加 `if (!this.customPlugins.has(id)) throw new AppError('PLUGIN_NOT_FOUND', \`插件不存在：${id}\`, 404)`；与 `remove` 同口径。
- 不再把未知 id 写进 `enabledPlugins` 并 `persist()`（消除「200 假成功 + 配置污染」）。
- 判据 → **11/11 绿**。

### R27-C6 · 增强：`create` 与 `import` 同 manifest 口径

- `CreatePluginSchema.panels[].id`：`z.string().min(1).max(40)` → `.regex(PLUGIN_ID_RE, 'panel id 必须是 3–40 位 kebab-case')`（与 `validatePlugin` 同一正则常量）。
- 判据「create panel id 非法 → VALIDATION_ERROR 400」红 → 绿。

### R27-C5 · 修复（文档）：注释口径

- `plugins.controller.ts` / `plugins.routes.ts` 头注：`列表（内置 + 自定义）` → `列表（**仅自定义插件**；内置插件在 client BUILTIN_PLUGINS）`；补 `/plugins/import` 端点与「client localStorage 平行实现 → 5/5 未引用（已写未接线）」。
- `list()` 加一行注释：enabled 缺省 true（与 client store 同口径）。

### R27-C7 · 登记 / 复核（无代码）

- `CAPABILITY-LEDGER.md`：§1 新增「UI 插件后端 API」行（**已写未接线**）；§5 轮 27 收口；§6 维护口径；文首读数更新（481 文件 / 3874 用例 / 轮 27 扫描）。
- D-01..D-05 复核：无新证据 → **维持**（R21 裁决：接受现状 / 默认休眠 / 契约红线 / 账本闭环 / 巡检）。
- openapi：`docs/agent/openapi.yaml` 0 提及 plugins → 登记（未收录，非本轮扩面）。

### 文件 / 备份 / 清理

- 改：`server/src/controllers/plugins.controller.ts`（8 次 edit，逐次 `.bak`）、`server/src/routes/plugins.routes.ts`（1 次）、`CAPABILITY-LEDGER.md`、`RSI-REVIEW-LOG-NEW.md`（追加轮 27 节）。
- 新：`server/tests/plugins-controller.test.ts`、`docs/review/round27-plugins.md`、`docs/review/round27-vitest.json`。
- 写前备份：`codelens-run/backups/`（时间戳 `.bak`，本轮 9 个 controller/routes 备份）。
- 临时探针：`docs/review/.round27-*`（24 个）全部自删。
- **未写 `.self-upgrade/`**；未改 protected（6 路径核对 0 命中）；未写 client（写范围不含）。

---

## ③ 测试备注

- **新判据文件**：`server/tests/plugins-controller.test.ts`（11 例）
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/plugins-controller.test.ts`
  - 预期：11/11 通过（首跑 2 failed / 9 passed → 修复后 11/11）。
  - 测试目的：给从未有行为判据的 plugins controller 补闸；红→绿对照见 ② R27-C4 / C1 / C6。
- **全量**（最终依据）：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round27-vitest.json`（cwd=server）→ **481 文件 / 1477 suites / 3874 用例**（基线 480/1475/3863 → +1 文件 +2 suites +11 用例；failed=0，pending=0）。
- **不碰仓库文件**：判据全程临时目录；最后一个用例断言 `server/config/plugins.json` 内容前后逐字节一致。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R27-C1 | 27 | 修复 | 空转 Q1 | `toggle` 未知 id → `PLUGIN_NOT_FOUND` 404（fail-closed，不写盘） | — | **验收绿** |
| R27-C2 | 27 | 精炼 | 裸奔 B1/B2/B5 | 删重复 `interface UiPlugin` + 6 处 `any` + 2 个未用 schema（289→276 行） | — | **验收绿** |
| R27-C3 | 27 | 增强 | 空转 Q3 | 构造器注入 `configPath`（缺省 `server/config/plugins.json` 不变）→ 可测 | — | **验收绿** |
| R27-C4 | 27 | 增强（判据） | 空转 Q2 | `tests/plugins-controller.test.ts` 11 例（首跑 2F/9P → 11/11） | 自用中（验用） | **验收绿** |
| R27-C5 | 27 | 修复（文档） | 空转 Q5 | 注释口径「仅自定义插件」+ 未接线说明 | — | **验收绿** |
| R27-C6 | 27 | 增强 | 空转 Q4 | `create` panel id 过 `PLUGIN_ID_RE`（与 import 同口径） | — | **验收绿** |
| R27-C7 | 27 | 登记 / 复核 | Q4 + D 节 | 账本新增 plugins 行（已写未接线）；D-01..D-05 维持；openapi 未收录登记 | — | 已登记 |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797955755120`（16:09:15Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round27-vitest.json`（server） | **481 文件 / 1477 suites / 3874 用例全绿**（基线 480/1475/3863 → +1/+2/+11；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1212/1212 达标 / 0 越线（豁免 91；`plugins.controller.ts` 276/300） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | baseline 712 / 现扫 726；**drift 0** / missing 0 / added 14（+`tests/plugins-controller.test.ts`） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（6 路径） | **0/6 命中 protected** | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（exports=1160; dead=3; endpoints=105; unreferenced=60） | 0 |

### 收口结论

轮 27 以从未被审的 **UI 插件子系统**为靶（日志 `plugin` 0 命中、5 端点全未引用、行为判据 0）：

1. **toggle 假成功修掉**：`PATCH /plugins/<未知 id>/toggle` 旧实现回 200 并把未知键永久写进 `plugins.json` 的 `enabled`（`list` 永远看不到）→ 现在 `PLUGIN_NOT_FOUND` 404（与 `remove` 同口径，fail-closed）。
2. **0 判据补闸**：新增 `tests/plugins-controller.test.ts` 11 例（首跑 2 failed → 11/11），覆盖 create/list/toggle/remove/importJson + 落盘 round-trip + 注入隔离。
3. **可验证性**：构造器注入 `configPath`（缺省不变）拔掉「测试必写仓库文件」的根因（也是此前 0 判据的原因）。
4. **同 manifest 同口径**：`create` 的 panel id 也过 `PLUGIN_ID_RE`（此前只查长度，与 `import` 两条入口两种结论）。
5. **精炼**：删重复 `interface UiPlugin`、6 处 `any`、2 个未用 schema（289→276 行）。
6. **登记**：能力账本新增「UI 插件后端 API（已写未接线）」行（client 是 localStorage 平行实现，5 端点 0 引用）；D-01..D-05 维持。

全量 481 文件 / 1477 suites / 3874 用例绿；9 项门禁全绿 exit 0；D4 0 漂移（added 14 含本轮新判据）。

### 剩余风险（入册）

1. **UI 插件后端 API 仍「已写未接线」**：client 插件是 localStorage 平行实现（`client/src/plugins/store.ts`，自带一份 `validatePlugin`），5 端点 0 消费方；接线需 client 写范围（本轮不含）。
2. `importJson` 的错误形状与 `create/remove/toggle`（AppError）不统一（`{ok:false,error:<string|{code,message}>}`）—— 外部 0 消费方，改形状属契约变更 → 登记。
3. `persistPlugins` 写盘失败被 `catch {}` 静默吞掉（201 之后重启可能丢）→ 观测盲区，登记。
4. `create` 的 `custom-${Date.now().toString(36)}` 同毫秒可撞 id → 低概率覆盖，登记。
5. `server/config/plugins.json` 仍有历史手工测试残留（`test-plugin` / `custom-mwxke6j4`）—— 盘上数据，未改。
6. openapi（`docs/agent/openapi.yaml`）仍未收录 plugins 5 端点（0 提及）。
7. 既有剩余风险未变：3 protected 死导出；`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only；config-prop-wiring 文本引用近似；D4 added 14 未入 protected；轮 23/24 遗留（MergeService.checkpoints 仅内存 / JSON5 结构级容忍 / apiConsumers 60 未引用近似 / typeSafetyCache 失效边界）。

### D4 提案（模型只提案；guardian 执行）

`node scripts/reanchor-baseline.mjs --apply --reason="轮 21-27：新增判据与接线模块（scan-capabilities / code-review 三份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config / mcp-heartbeat-config / env-shadow-config / checkpoint-prune-explicit-limits / config-prop-wiring / mcp-connector-view / plugins-controller）纳入 protected"`（added 14；写前备份 + 审计行）
