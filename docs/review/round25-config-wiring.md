# 轮 25 · 配置消费面收口（二）· 混合模式（诊断 → 2a 修复/精炼/增强）

> 轮次：25（2026-12-22）· 协议：v4 第 5 轮 · 四拍（①诊断 ②立项 ③执行 ④验收）完整闭环
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md`（轮 24 版）② 基线：typecheck ✓、全量 **475 文件 / 1464 suites / 3839 用例全绿**（既有红 0）③ 轮次/靶区自主确定 ④ 模式 混合 ⑤ 四拍 ⑥ 收尾更新账本 + 对账。
> 靶区（自主确定）：**配置消费面收口（二）—— env → 运行时消费链核对**：
> 　`MCP_HEARTBEAT_INTERVAL_MS`（`config.mcpHeartbeatIntervalMs` 全仓 0 消费）＋ AppConfig 的 8 个写-only 影子配置
> 　（`fullstackAdapt*` ×6、`postSyncVerify*` ×2；且死映射里 `JSON.parse` 可让启动崩）＋ `CheckpointService.prune()` 显式
> 　`0` / 负数上限语义与「0 = 不限」契约相反（负数越界 TypeError）＋ 「AppConfig 字段必须被消费」通用判据。
> 选靶依据：轮 24 以同一口径修掉 `CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB`（R24-C16）并留 Q9 登记；本轮把
> 「env 解析 → config 映射 → 运行时消费」这条链**全量核对一遍**（机器探针：AppConfig 61 个自申字段 + 2 个 extends 切片接口），
> 把剩余断线一次结清，并把口径固化成判据（缺闸即补闸）。
> D 节复核（D-01..D-05）：轮 21/22/23/24 已裁决（接受现状 / 默认休眠 / 契约红线 / 账本闭环 / 巡检），本轮巡检无新证据 → **维持**（登记 C5）。

---

## ① 诊断（双循环互审 → 双清单 + 闸三问 + 变更单表）

### 方向一（外循环：以代码逻辑审代码质量 → 抓未接入 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R25-Q1 | **中** | `config/env.ts:405` + `runtime.ts:386` + `mcp-manager.service.ts:66` | `MCP_HEARTBEAT_INTERVAL_MS` 被 zod 解析、夹取并映射到 `config.mcpHeartbeatIntervalMs`（README 已写「运行时夹在 5000-300000；0 = 默认 30000」）；`McpManagerService` 构造器也已有 `options: { heartbeatIntervalMs?: number }`（缺省 30_000）。但 `runtime.ts:386` `new McpManagerService(mcpStore, registry)` **没有传** → 全仓 `mcpHeartbeatIntervalMs` 仅出现在 env.ts 两行（探针：`propFiles=0`） | 用户改 env 无效（配置空转 / 文档漂移）；MCP 心跳间隔无法按部署调 | C1：runtime 传 `{ heartbeatIntervalMs: config.mcpHeartbeatIntervalMs }`；判据 4 例（默认 / 夹取 / 构造器采用 / runtime 传参静态） |
| R25-Q2 | **中** | `config/env.ts:191,454-463` + `services/fullstack-adapt/config.ts:49-75` + `services/post-sync-verify/config.ts:32-50` | AppConfig 有 **8 个写-only 影子字段**：`fullstackAdaptDimensions/AdversaryRounds/DisputeThreshold/ConfirmTimeoutMs/DesignLanguage/MaxFileBytes` + `postSyncVerifyReportPath/TimeoutMs`。生产实际走 `loadAdaptConfig(process.env)`（runtime.ts:209）与 `loadVerifyConfig(process.env)`（runtime.ts:225）；这 8 个字段全仓 **0 读取**（探针：仅出现在 env.ts 与两份 config 模块内）。**更糟**：`mapFullstackAdaptConfig` 在 buildConfig 内对 `FULLSTACK_ADAPT_DIMENSIONS` 做**无保护 `JSON.parse`** → `FULLSTACK_ADAPT_DIMENSIONS='{bad'` 时 `import config` 直接抛 SyntaxError，进程启动崩（而服务层 `loadAdaptConfig` 对同一键是 try/catch 容错回落默认维度） | 写-only 配置面冗余（「文档 + env 都有、运行时没人读」）；非法 JSON 口径打架：服务层容错、启动期崩 | C2：删 8 个影子字段 + `FullstackAdaptConfig` / `PostSyncVerifyConfig` 两个 extends 接口 + `mapFullstackAdaptConfig` / `mapPostSyncVerifyConfig`（及其入参类型）；**保留** `FULLSTACK_ADAPT_SCHEMA` / `POST_SYNC_VERIFY_SCHEMA` 参与 envSchema 校验；判据钉住非法 JSON 不再崩 |
| R25-Q3 | **中** | `services/tx/checkpoint.service.ts:973-994`（`prune()`） | 注释写「…0 = 不限；显式 opts 优先」，但**显式**路径漏了归一：`prune({ maxRuns: 0 })` → `overflow = runs.length - 0` → **全部 run 被淘汰**（与「0 = 不限」相反）；`prune({ maxRuns: -1 })` → `overflow = runs.length + 1` → 循环读到 `runs[i]` 为 undefined → `runs[i]!.run_id` **TypeError**；`prune({ maxBytes: 0 })` → 字节维全淘汰。配置路径走 `resolveRetentionLimits`（0 → `Infinity`）是对的，只有显式 opts 这条路径漏了 | 显式 0 与文档口径相反（误清空证据链）；传负数直接抛错（500） | C3：`pruneLimit()` 归一（0 / 负数 → `Infinity`；NaN → 缺省；正数向下取整），`maxRuns` / `maxBytes` 同步；判据 4 例 |
| R25-Q4 | 低 | `agent-loop.service.ts:598-606` · `tokenBudgetMax/Step` | `AGENT_TOKEN_BUDGET_MAX_FACTOR` → `budget.tokenBudgetMax / tokenBudgetStep` 写入后仍**无读取方**（轮 24 Q9 已登记，README 仍称「自适应硬顶系数」） | 文档承诺 > 实现；启用自适应扩展是预算/降档行为变更 | **维持登记**（C5）：无新证据；启用属产品裁决，README 不在本轮写范围 |
| R25-Q5 | — | D-01..D-05 | 轮 21/22/23/24 已裁决（D-01 接受现状 / D-02 默认休眠 / D-03 契约红线 / D-04 账本闭环 / D-05 巡检）。本轮巡检无新证据（artifacts 2 端点仍 0 client 消费；治理层仍无生产签发入口；adapt-merge 无新内容源） | 重开旧案 = 空转 | **维持**（C5 登记） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R25-L1 | **中** | 配置消费面（通用） | 没有「AppConfig 每个字段必须被消费」的判据：轮 24 只补了 checkpoint 一组专项判据（`checkpoint-retention-config.test.ts`）；`mcpHeartbeatIntervalMs` 空转没有任何闸能打红 | 写-only 配置可无声回潮（本轮又是靠手工探针才发现） | C4：`config-prop-wiring.test.ts`（AppConfig 本体 + extends 切片全字段 → 必须被 config 目录以外文件引用；死字段即红） |
| R25-L2 | 中 | `mcp-manager.service.ts:59,66-68` | `{ heartbeatIntervalMs }` 选项无判据证明构造器真采用（缺省 30_000 恒等） | 选项空转可无声回归 | C1 判据第 3 例（传 1234 → 采用 1234；缺省 → 30_000） |
| R25-L3 | 中 | `env.ts` 影子配置（`JSON.parse` 死路） | `FULLSTACK_ADAPT_DIMENSIONS` 非法 JSON 的启动崩无判据（无测试覆盖 buildConfig 这条 `JSON.parse` 路） | 崩溃可回潮 | C2 判据第 1 例（`FULLSTACK_ADAPT_DIMENSIONS='{bad'` → 动态 import config 不抛；`loadAdaptConfig` 容错回落） |
| R25-L4 | 低 | `prune()` 显式上限 | 显式 0 / 负数无判据（protected `checkpoint-evidence.test.ts` 只测 `{maxRuns:20,maxBytes:200MB}`；`checkpoint-retention-config.test.ts` 只测配置路径） | 语义回潮 | C3 判据 4 例（0 / 负数 / maxBytes 0 / 正数不变） |

### 咬合对账（空转 ↔ 裸奔 互喂：两轮产出必须互喂，不是两张死清单）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L2 | MCP 心跳配置空转（空转）↔ 选项无判据（裸奔）→ C1（接线 + 判据同时落） |
| Q2 ↔ L3 | 8 个写-only 影子字段 + 启动期 `JSON.parse` 崩点（空转/错）↔ 无判据（裸奔）→ C2 |
| Q3 ↔ L4 | `prune()` 显式 0 / 负数语义反了（空转/错）↔ 无判据（裸奔）→ C3 |
| Q1..Q3 ↔ L1 | 三类空转的共同根因 = 没有「配置必须被消费」通用闸 → C4（通用判据，防下一处） |
| Q4 / Q5 | 无新证据 → C5 登记（维持 Q9 / D-01..D-05） |

### 变更单表（一张单只做一件事）

| 单号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R25-C1 | **修复（接线）** | 未接线 Q1 / 裸奔 L2 | `server/src/runtime.ts:386` + `server/tests/mcp-heartbeat-config.test.ts` | 环节：MCP 工具接入（工作台工具面）→ 触发：`mcpManager.connectEnabled()` 连上 server 后 `#startHeartbeat` 起 `setInterval` → 调用链：`MCP_HEARTBEAT_INTERVAL_MS` → `config.mcpHeartbeatIntervalMs`（zod + 夹取）→ runtime 传参 → `McpManagerService.heartbeatIntervalMs` → 产出：心跳间隔按 env 生效 → 自用痕迹：判据 4 例 + runtime 传参静态断言 + 账本 §3「MCP manager」行 | 判据=`tests/mcp-heartbeat-config.test.ts`；闸门=全量 vitest（`node node_modules/vitest/vitest.mjs run`）；账本=CAPABILITY-LEDGER §3 MCP manager 行 + §5 巡检结论 | 1) envSchema 默认 30000；2) env → config 夹取（0→30000 / 10→5000 / 999999→300000 / 12345→12345）；3) 构造器采用 1234、缺省 30000；4) runtime 含 `heartbeatIntervalMs: config.mcpHeartbeatIntervalMs` | 写前 `.bak`（`codelens-run/backups/`） | 待办 |
| R25-C2 | **修复**（顺带精炼：删写-only 影子配置） | 空转 Q2 / 裸奔 L3 | `server/src/config/env.ts`、`services/fullstack-adapt/config.ts`、`services/post-sync-verify/config.ts` + `server/tests/env-shadow-config.test.ts` | 不适用 · 理由：非新功能、非接线（删写-only 死配置） | 判据=`tests/env-shadow-config.test.ts` + `scan-capabilities --json` 的 `deadExports`；闸门=全量 vitest + 死导出巡检（dead 仍恰为 3 protected）；账本=CAPABILITY-LEDGER §5 | 1) `FULLSTACK_ADAPT_DIMENSIONS='{bad'` → 动态 import config 不抛；2) env.ts 不含 8 个影子字段 / 2 个 map 引用；3) `envSchema.parse({})` 仍给 FULLSTACK_ADAPT_* / POST_SYNC_VERIFY_* 默认值；4) 死导出清单仍恰为 3 protected | 写前 `.bak` | 待办 |
| R25-C3 | **修复** | 空转 Q3 / 裸奔 L4 | `services/tx/checkpoint-retention.ts`（+ `pruneLimit`）+ `services/tx/checkpoint.service.ts:979-980` + `server/tests/checkpoint-prune-explicit-limits.test.ts` | 不适用 · 理由：非新功能、非接线（修显式参数语义） | 判据=`tests/checkpoint-prune-explicit-limits.test.ts`；闸门=全量 vitest；账本=CAPABILITY-LEDGER §5 | 1) `prune({maxRuns:0})` → 不淘汰；2) `prune({maxRuns:-1})` → 不抛且不淘汰；3) `prune({maxBytes:0})` → 不淘汰；4) `prune({maxRuns:1})` → 仍保留最新 1 run | 写前 `.bak` | 待办 |
| R25-C4 | **增强**（判据/闸） | 裸奔 L1 | `server/tests/config-prop-wiring.test.ts` | 不适用 · 理由：判据（闸），非用户能力 | 判据=自证（AppConfig 全字段在 config 目录外被引用）；闸门=全量 vitest；账本=CAPABILITY-LEDGER §5 + §6 维护口径 | 首跑红（改前 `mcpHeartbeatIntervalMs` 1 个死字段）→ C1/C2 后绿；断言 AppConfig 本体 + extends 切片接口全字段被消费 | 写前 `.bak` | 待办 |
| R25-C5 | 登记/复核（无代码） | Q4 / Q5 | `docs/review/round25-config-wiring.md` + 账本 §5 | 不适用 · 理由：只做复核登记 | 不适用 · 理由：只做复核登记 | `AGENT_TOKEN_BUDGET_MAX_FACTOR` 维持登记（产品裁决）；D-01..D-05 维持轮 21-24 裁决 | — | 待办 |

---

## ② 执行（2a 修复 · 精炼 · 增强；无 2b 重构 / 无 2c 新功能）

> 判据先行（红）→ 实现 → 绿。首跑 4 个新判据文件：**7 failed / 9 passed**（16 例）。

### R25-C1 · 修复（接线）：`MCP_HEARTBEAT_INTERVAL_MS` → `McpManagerService`

- **红**：`tests/mcp-heartbeat-config.test.ts` 首跑 **1 failed / 7**（`runtime.ts 未把 config.mcpHeartbeatIntervalMs 传给 McpManagerService`）；其余 6 例（schema 默认 30000、夹取 0→30000 / 10→5000 / 999999→300000 / 12345→12345、构造器采用 1234 与缺省 30000）在改前即绿（证明 env 侧与构造器选项是通的，断的只有 runtime 这一处传参）。
- **改动**（1 行，原地替换，行数不变 534/534）：
  - `server/src/runtime.ts:386`
    ```ts
    // 改前
    const mcpManager = new McpManagerService(mcpStore, registry);
    // 改后
    const mcpManager = new McpManagerService(mcpStore, registry, { heartbeatIntervalMs: config.mcpHeartbeatIntervalMs });
    ```
- **绿**：**7/7 绿**。理由（修复）：`env.ts` 已解析并夹取（5s–300s）→ `config.mcpHeartbeatIntervalMs` → 构造器已接受 `{ heartbeatIntervalMs }`（缺省 30_000）；断的只是 runtime 装配这一跳。补上后：用户改 env 心跳间隔生效，缺省行为不变（`MCP_HEARTBEAT_INTERVAL_MS` 未设 → 30000 → 与旧行为逐字一致）。

### R25-C2 · 修复（+精炼）：删 AppConfig 8 个写-only 影子字段与两个 dead map

- **红**：`tests/env-shadow-config.test.ts` 首跑 **2 failed / 3**：
  1. `FULLSTACK_ADAPT_DIMENSIONS='{bad'` → 动态 import `config/env.js` 抛 `SyntaxError: Expected property name or '}' in JSON at position 1`（`mapFullstackAdaptConfig` 的无保护 `JSON.parse`）；
  2. `env.ts 仍有写-only 影子字段 fullstackAdaptDimensions` 等 8 个 + 2 个 map 引用。
- **改动**（删写-only 配置；schema 保留做启动期校验）：
  - `server/src/config/env.ts`：import 行只留 `FULLSTACK_ADAPT_SCHEMA` / `POST_SYNC_VERIFY_SCHEMA`；`AppConfig extends AgentSliceConfig`（去掉 `FullstackAdaptConfig, PostSyncVerifyConfig`）；`buildConfig` 删 8 行影子字段映射 + 2 行注释（`env.ts` 468 → 448 行）。
  - `server/src/services/fullstack-adapt/config.ts`：删 `FullstackAdaptEnvFields` / `FullstackAdaptConfig` / `mapFullstackAdaptConfig`；头注释改为事实（schema 是 env.ts 的 zod 字段唯一定义来源；运行时消费入口是 `loadAdaptConfig(process.env)`）。
  - `server/src/services/post-sync-verify/config.ts`：删 `PostSyncVerifyEnvFields` / `PostSyncVerifyConfig` / `mapPostSyncVerifyConfig`；头注释同步。
- **绿**：**3/3 绿**；`scan-capabilities --json` 死导出仍恰为 **3 protected**（`scannedExports` 1161 → 1160：删 2 个 map 函数 + 2 interface + 2 type 导出，增 1 `pruneLimit`；扫描器只计 function/const/class 导出 → 净 −1）；`--selfcheck` 10/10。
- 理由（修复）：这 8 个字段全仓 0 读取（生产用 `loadAdaptConfig(process.env)` / `loadVerifyConfig(process.env)`）；删掉既消掉写-only 配置面，也消掉「非法 JSON 让进程起不来」的启动崩点（服务层对同一键本就是 try/catch 容错回落）。`envSchema` 的 `FULLSTACK_ADAPT_*` / `POST_SYNC_VERIFY_*` 校验（范围 / 默认值）原样保留（`assert-env-docs` 83=83 不变）。

### R25-C3 · 修复：`CheckpointService.prune()` 显式 `0` / 负数上限归一

- **红**：`tests/checkpoint-prune-explicit-limits.test.ts` 首跑 **3 failed / 4**：
  - `prune({maxRuns: 0})` → `expected ['run_00','run_01'] to deeply equal []`（0 被当「上限 0」→ 全淘汰）；
  - `prune({maxRuns: -1})` → `TypeError: Cannot read properties of undefined (reading 'run_id')`（`overflow = runs.length + 1` 越界）；
  - `prune({maxBytes: 0})` → 字节维全淘汰；
  - 第 4 例 `prune({maxRuns: 1})` 改前即绿（正数语义不变，作为回归护栏）。
- **改动**：
  - `server/src/services/tx/checkpoint-retention.ts` 新增导出 `pruneLimit(raw, fallback)`：undefined / NaN → 缺省；`<= 0` → `Infinity`（不限）；正数 → `Math.floor`；`Infinity` 原样。
  - `server/src/services/tx/checkpoint.service.ts`：import 行加 `pruneLimit`；`prune()` 两行改为 `const maxRuns = pruneLimit(opts.maxRuns, this.retention.maxRuns);` / `const maxBytes = pruneLimit(opts.maxBytes, this.retention.maxBytes);`；doc 注释补「显式 opts 同样 0 / 负数 = 不限」（行数 1434 → 1434，原地替换）。
- **绿**：**4/4 绿**。理由（修复）：配置路径（`resolveRetentionLimits`，0 → Infinity）本来是对的，只有显式 opts 这条路径漏了归一；`overflow = Math.max(0, runs.length - Infinity)` → 0，`total <= Infinity` → 立即 break，无需改循环。

### R25-C4 · 增强（判据/闸）：AppConfig 字段必须被消费

- **红**：`tests/config-prop-wiring.test.ts` 首跑 **1 failed / 2**：`AppConfig 写-only 字段: mcpHeartbeatIntervalMs, fullstackAdaptDimensions, fullstackAdaptAdversaryRounds, fullstackAdaptDisputeThreshold, fullstackAdaptConfirmTimeoutMs, fullstackAdaptDesignLanguage, fullstackAdaptMaxFileBytes, postSyncVerifyReportPath, postSyncVerifyTimeoutMs`（9 个）。自证例（≥50 字段、含 port）改前即绿。
- **实现**：读 `config/env.ts` 的 `AppConfig` 接口块（`{}` 平衡抠字段）+ `extends` 的切片接口（`AgentSliceConfig`），把字段名在 **config 目录以外**的 `server/src/**/*.ts` 里做词边界引用检查；0 引用 → 红。
- **绿**：**2/2 绿**（C1 让 `mcpHeartbeatIntervalMs` 在 runtime 被引用；C2 删掉 8 个影子字段）。理由（增强）：把「写-only 配置」从靠手工探针发现，变成随全量测试跑的闸；下一处 McpManagerService 式的断线会被立即打红。

### R25-C5 · 登记 / 复核（无代码）

- `AGENT_TOKEN_BUDGET_MAX_FACTOR`（轮 24 Q9）：复核仍**无新证据** → 维持登记（启用自适应扩展属预算 / 降档行为变更，需产品裁决；README 不在本轮写范围）。
- D 节复核：D-01..D-05 轮 21/22/23/24 已裁决 → 本轮巡检无新证据 → **维持**（D-01 接受现状 / D-02 默认休眠 / D-03 契约红线 / D-04 账本闭环 / D-05 巡检 = 本轮「配置消费面」巡检）。

---

## ③ 测试备注

| 文件 | 测试目的 | 运行方式 | 预期结果 |
|---|---|---|---|
| `server/tests/mcp-heartbeat-config.test.ts`（7 例） | 钉住 `MCP_HEARTBEAT_INTERVAL_MS` 全链：schema 默认 → config 夹取 → 构造器采用 → runtime 传参 | `node node_modules/vitest/vitest.mjs run tests/mcp-heartbeat-config.test.ts`（cwd=server） | 7/7 绿；改前 1 失败（runtime 静态断言） |
| `server/tests/env-shadow-config.test.ts`（3 例） | 钉住影子配置清理：非法 JSON 不崩 / env.ts 无 8 字段与 2 map / schema 默认值仍在 | `... run tests/env-shadow-config.test.ts` | 3/3 绿；改前 2 失败（SyntaxError + 影子字段） |
| `server/tests/checkpoint-prune-explicit-limits.test.ts`（4 例） | 钉住 `prune()` 显式上限语义：`0` / 负数 / `maxBytes: 0` = 不限；正数语义不变 | `... run tests/checkpoint-prune-explicit-limits.test.ts` | 4/4 绿；改前 3 失败（全淘汰 / TypeError） |
| `server/tests/config-prop-wiring.test.ts`（2 例） | 通用闸：AppConfig 本体 + extends 切片全字段必须被 config 目录以外文件引用 | `... run tests/config-prop-wiring.test.ts` | 2/2 绿；改前 1 失败（9 个写-only 字段） |
| 全量回归 | 无回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round25-vitest.json`（cwd=server） | 479 文件 / 1472 suites / 3855 用例全绿 |

> 备注：`env-shadow-config.test.ts` 用 `vi.resetModules()` + 临时设 `process.env` + 动态 `import('../src/config/env.js')`（与 `ssrf-guard.test.ts` 同法），`afterEach` 删 env 并 resetModules；`mcp-heartbeat-config.test.ts` 同理做 4 档夹取验证。`config-prop-wiring.test.ts` 是轻量静态分析（无 TS parser），有自证例防正则失效假绿。

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R25-C1 | 25 | 修复（接线） | 未接线 Q1 / 裸奔 L2 | `runtime.ts:386` 传 `{ heartbeatIntervalMs: config.mcpHeartbeatIntervalMs }`；新判据 7 例 | 自用中（验用） | **验收绿** |
| R25-C2 | 25 | 修复（+精炼） | 空转 Q2 / 裸奔 L3 | 删 env.ts 8 个写-only 影子字段 + 2 dead map + 2 extends 接口；schema 保留；新判据 3 例 | — | **验收绿** |
| R25-C3 | 25 | 修复 | 空转 Q3 / 裸奔 L4 | `pruneLimit()` 归一 + `prune()` 两行；新判据 4 例 | — | **验收绿** |
| R25-C4 | 25 | 增强（判据/闸） | 裸奔 L1 | `tests/config-prop-wiring.test.ts`（AppConfig 全字段必须被消费） | 自用中（验用） | **验收绿** |
| R25-C5 | 25 | 登记 / 复核 | Q4 / Q5 | Q9 写-only 维持登记；D-01..D-05 维持（无新证据） | — | 已登记 |

### 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797951350298`（14:55:50Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round25-vitest.json`（cwd=server） | **479 文件 / 1472 suites / 3855 用例全绿**（基线 475/1464/3839 → +4 / +8 / +16；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1210/1210 达标 / 0 越线（豁免 91） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | baseline 712 / 现扫 724；**drift 0** / missing 0 / added 12 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（10 路径） | **0/10 命中 protected** | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（exports=1160; dead=3） | 0 |

### 收口结论

轮 25 以「env 解析 → config 映射 → 运行时消费」全链核对为靶，把轮 24 同口径（`CHECKPOINT_MAX_RUNS`）之后残留的配置断线一次结清：

1. **MCP 心跳配置空转**（`MCP_HEARTBEAT_INTERVAL_MS` → `config.mcpHeartbeatIntervalMs` 0 消费）→ 接线到 `McpManagerService`（缺省不变 30s）。
2. **AppConfig 8 个写-only 影子字段**（`fullstackAdapt*` ×6 + `postSyncVerify*` ×2）与两个 dead map 删除；顺带修掉 `FULLSTACK_ADAPT_DIMENSIONS='{bad'` 让进程起不来的启动崩点（schema 校验保留）。
3. **`CheckpointService.prune()` 显式 `0` / 负数** 与「0 = 不限」契约相反（0 → 全淘汰；−1 → 越界 TypeError）→ `pruneLimit()` 归一。
4. **通用判据** `config-prop-wiring.test.ts`：AppConfig 本体 + extends 切片全字段必须被 config 目录以外文件引用（写-only 即红）→ 防回潮。

全量 479 文件 / 1472 suites / 3855 用例绿；9 项门禁全绿 exit 0；D4 0 漂移（added 12 提案给 guardian）。

### 剩余风险（入册）

1. 3 protected 死导出维持（不可改，登记）。
2. `AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only 维持（`tokenBudgetMax/Step` 无读取方；启用自适应扩展属行为变更 → 产品裁决；README 不在写范围）。
3. `config-prop-wiring.test.ts` 是**文本引用**近似：字段名出现在注释 / 字符串里也算「被消费」；只覆盖 AppConfig（含 extends 切片），不覆盖裸 `process.env.*` 读取面。
4. `prune()` 显式 `Infinity` 与 0 同义（不限）；负数也从「越界 / 全淘汰」变为「不限」——若未来有调用方依赖负数报错语义需重议（当前 0 调用方）。
5. 行数棘轮：`runtime.ts` 534/534 仍 0 余量（本轮原地替换未增行）；`checkpoint.service.ts` 1434 → 1434。
6. 轮 23/24 遗留未变：MergeService.checkpoints 仅内存；JSON5 容忍结构级；apiConsumers 60 未引用近似；typeSafetyCache 失效挂在 review() 边界。
7. D4 added 12 未入 protected（等 guardian `--apply`）。

### D4 提案（模型只提案；guardian 执行）

`node scripts/reanchor-baseline.mjs --apply --reason="轮 21-25：新增判据与接线模块（scan-capabilities / code-review 三份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config / mcp-heartbeat-config / env-shadow-config / checkpoint-prune-explicit-limits / config-prop-wiring）纳入 protected"`（added 12；写前备份 + 审计行）。

