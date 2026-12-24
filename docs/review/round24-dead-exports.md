# 轮 24 · 死导出结算 + 死导出巡检口径 + 检查点保留配置接线（v4 四拍 · 完整闭环）

> 轮次：24（2026-12-22）· 模式：混合（诊断 → 2a 修复 / 精炼 / 增强；无 2b 重构 / 无 2c 新功能）
> 开工 6 步：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 23 版）② 基线：typecheck ✓、全量 **474 文件 / 1461 suites / 3832 用例全绿**（既有红 0）③ 轮次/靶区自主确定 ④ 模式混合 ⑤ 四拍 ⑥ 收尾更新账本 + 对账。
> 靶区（自主确定）：**死导出结算**（轮 23 R23-C4 读数 19 个 + 本轮探针新发现 4 个注释掩盖死导出 = 23 个全仓 0 引用导出）
> ＋ `scripts/review/scan-capabilities.mjs`（死导出巡检自指口径）＋ `services/tx/checkpoint.service.ts` / `runtime.ts`（`CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB` 配置空转）。
> 选靶依据：轮 23 收口明确遗留「19 个死导出未清理 → 待另立废弃/接线单」；本轮按 v4 §8 巡检「已写未接线 / 零使用」把导出级欠账结清，并顺带揪出**配置空转**（env 已解析、README 已文档化、运行时无人消费）。
> D 节（D-01..D-05）复核：轮 21/22/23 已裁决（D-01 接受现状 / D-02 默认休眠 / D-03 契约红线 / D-04 账本闭环 / D-05 巡检），无新证据 → **维持**。
> 落盘：本文件、`docs/review/round24-vitest.json`、`RSI-REVIEW-LOG-NEW.md`（追加轮 24 节）、`CAPABILITY-LEDGER.md`（更新）。未写 `.self-upgrade/`；临时探针 `docs/review/.round24-*` 全部自删。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R24-Q1 | **高** | 全仓导出面 | 轮 23 `deadExports` 读数 **1179 导出 → 19 个 0 引用**；本轮用「注释不计自引用」探针再发现 **4 个注释掩盖死导出**：`code-review/config.mapReviewConfig`、`sandbox-walk.wasDepthTruncated`、`utils/build-info.resetBuildInfoCache`、`utils/hmac.resetEphemeralApprovalSecret` → 合计 **23 个**；其中 3 个在 protected 文件（`baseline-audit.writeAuditLog` / `cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION` / `generation-diff.build.SHELL_WRITE_COMMANDS`，不可改） | 导出级「已写未接线」长期挂账；读者误以为有导出即有消费方 | C1..C14：20 个非 protected 逐个结算（19 删 + 1 接线）；C15：口径修盲点；C17：3 protected 登记 |
| R24-Q2 | **高** | `scripts/review/scan-capabilities.mjs` · `scanDeadExports` | 自引用计数 `(src.match(...)).length - 1` **把注释里的名字也算自引用**：文件头/JSDoc 只要提到自己的导出名就永远判「活着」（`wasDepthTruncated` 仅因文件头注释被提名而假活；`CODE_REVIEW_SCHEMA` 因自类型 `typeof` 引用被计入自引用） | 死导出巡检假绿（漏报） | C15：自引用只数代码行（去整行注释）+ `--selfcheck` 第 10 项合成夹具自证 |
| R24-Q3 | 中 | `services/tx/checkpoint.service.ts` · `prune()` + `runtime.ts` + `config/env.ts` | `CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB` 被 zod 解析、映射到 `config.checkpointMaxRuns/checkpointRetentionMb`（README 已文档化「0 = 不限」），但**全仓 0 消费**：`runtime.ts` 构造 `CheckpointService` 未传；`prune()` 硬编码 `20` / `200 * 1024 * 1024` | 用户改 env 无效（配置空转 / 文档漂移）；保留策略不可调 | C16：`CheckpointService` 增 retention 选项，`runtime.ts` 接 config；0 = 不限；缺省 20/200MB 与旧行为一致 |
| R24-Q4 | 中 | `services/code-review/config.ts` | 头注释 / 函数注释宣称 `CODE_REVIEW_SCHEMA / ReviewAppConfig / mapReviewConfig` 是「env.ts 的唯一定义来源，env.ts 以展开方式合并」；实测 **env.ts 全仓无任何 CODE_REVIEW_* 字段/引用**（0 处），该 4 件套（含 `CodeReviewEnvFields`）0 引用；实际在用的是 `loadReviewConfig(process.env)`（assembly.ts + 16 个测试） | 注释撒谎（照注释找 env.ts 集成必扑空）；死块占导出面 | C12：删死块 + 把注释改成事实 |
| R24-Q5 | 低 | `tools/builtin/sandbox-walk.ts` | 模块级 `depthTruncated` 全局位 + `wasDepthTruncated()/resetDepthTruncation()` 无任何调用方（生产调用方 code-search / fs-glob 都传自己的 `depthState`）；`shouldSkipDir()` 0 引用（遍历用可配置的 `skipDirs.includes`） | 共享全局位误导（并发 walk 互相置位）；3 个死导出 | C7：删全局位 + 3 导出；保留 per-walk `depthState` 契约 |
| R24-Q6 | 低 | `tools/builtin/sys-exec.policy.ts` · `DENIED_COMMANDS` | 注释「保持既有导出面」，但全仓 0 引用（判定一律走 `DENIED_RULES`） | 死导出（导出面冗余） | C8：删（判定源唯一：`DENIED_RULES`） |
| R24-Q7 | 低 | `loop-budget.ts` / `slot-usage.ts` / `resource-memory.ts` / `effect-preview.ts` / `fs-write.tool.ts` / `error-kind.ts` / `agent-events.ts` / `fatal-stats.ts` | 死导出：`DEFAULT_HARD_MAX_ITERATIONS` / `DEFAULT_HARD_WALL_CLOCK_MS` / `extendTokenBudget` / `isAnySlotActive` / `defaultHash`（+本地 `HashPort`） / `requiresPreReview` / `readSandboxFile` / `AGENT_EVENT_NAMES` / `NON_BUDGET_KINDS` / `isToolErrorKind` / `uiRenderableKind`（连带 `UI_TABLE_KINDS`） / `resetFatalStats` / `resetBuildInfoCache` / `resetEphemeralApprovalSecret` | 死导出挂账 | C1..C5、C9..C11、C13、C14：删（零行为变化） |
| R24-Q8 | 低 | `process-death-verdict.ts` · `DEAD_STATES` | 导出表 `DEAD_STATES = {Z,X,x}` 0 引用；`judgeProcessDeath` 内联 `state === 'X' || state === 'x'`（Z 分支在前） | 常量与判定各写一份（漂移风险） | C6：判定改用 `DEAD_STATES.has(state)`（Z 分支先判，行为逐字等价） |
| R24-Q9 | 低 | `agent-loop.service.ts` + `loop-budget.ts` · `tokenBudgetMax/Step` | `AGENT_TOKEN_BUDGET_MAX_FACTOR` → `budget.tokenBudgetMax` 写入后**无读取方**（唯一读者 `extendTokenBudget` 是死函数，本轮删）；README 写「自适应硬顶系数（上下文窗口 × N）」 | 文档承诺 > 实现（配置空转）；启用自适应扩展会改预算/降档行为 | **登记**（C17：需产品裁决「启用自适应扩展 vs 改 README 口径」；README 不在本轮写范围） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R24-L1 | **高** | 死导出结算面 | 无判据钉住「非 protected 死导出 = 0」 | 清理后仍可无声回归 | C15：`scan-capabilities.test.ts` 断言死清单**恰好等于** 3 个 protected 条目 |
| R24-L2 | 中 | 死导出巡检自指口径 | 无判据覆盖「注释自指不算引用」 | 假活可无声回归 | C15：`--selfcheck` 第 10 项（合成夹具：`export` + 注释提到同名 → codeRefs=1 仍判死）+ 测试断言输出含「注释自指」 |
| R24-L3 | 中 | `CheckpointService.prune()` 保留策略 | 无判据证明「env 配置被消费」：protected `checkpoint-evidence.test.ts` 只用显式 `prune({maxRuns:20, maxBytes:…})`，测不到配置接线 | 配置空转可无声回归 | C16：新判据 5 例（配置 maxRuns 生效 / 0=不限 / 缺省 20 / MB 换算 / runtime 传参静态断言） |
| R24-L4 | 低 | 3 个 protected 死导出 | 不可改（protected 红线） | 只能如实登记 | C17：账本登记（维持） |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1/Q2/Q5..Q8 ↔ L1/L2 | 23 个死导出 + 注释假活（空转）↔ 无「0 非 protected 死导出」判据、无注释夹具（裸奔）→ C1..C14 清理 + C15 口径修复与判据 |
| Q3 ↔ L3 | 保留配置空转（空转）↔ 无配置接线判据（裸奔）→ C16 |
| Q4 ↔ C12 | 注释宣称不存在的 env.ts 集成（假文档）↔ 同单修注释 |
| Q9 | 登记（涉行为变更 / README 口径，另立产品裁决） |

### 闸三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| C1..C14（精炼） | 全量回归绿 + 被删符号全仓 0 引用（scanner 读数）+ 既有判据零改动 | typecheck + build + `scan-capabilities` 死清单 3（仅 protected） | 账本 §5：dead 19→3 |
| C15（增强/巡检闸） | `scan-capabilities.test.ts` +2 例（`--selfcheck` 含注释自指项；死清单恰为 3 protected） | `--selfcheck` 10/10 + 全量测试 | 账本 §4 扫描器行（10/10）+ §5 结论 |
| C16（修复/接线） | 新 `tests/checkpoint-retention-config.test.ts` 5 例（红→绿） | env → config → runtime → CheckpointService → prune 默认值；`assert-env-docs` 83=83 | 账本 §1 新增检查点保留策略行 + §5 |
| C17（登记） | — | — | 账本 §5 protected 死导出登记 + Q9 登记 |

### 变更单表（阶段一立项 · 16 张 + 1 登记）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 状态 |
|---|---|---|---|---|---|---|
| R24-C1 | 精炼 | 死导出 Q7 | `agent/loop-budget.ts` | 删 3 个 0 引用导出（`DEFAULT_HARD_*`、`extendTokenBudget`）；注释改事实 | 零行为变化（全量回归） | **验收绿** |
| R24-C2 | 精炼 | 死导出 Q7 | `agent/slot-usage.ts` | 删 `isAnySlotActive`；头注释改事实（R-2 判定在消费侧） | 同上 | **验收绿** |
| R24-C3 | 精炼 | 死导出 Q7 | `governance/resource-memory.ts` | 删 `defaultHash` + 本地 `HashPort`；头注释改事实 | 同上 | **验收绿** |
| R24-C4 | 精炼 | 死导出 Q7 | `tools/effect-preview.ts` | 删 `requiresPreReview` + 未用 `ToolApprovalMode` import | 同上 | **验收绿** |
| R24-C5 | 精炼 | 死导出 Q7 | `builtin/fs-write.tool.ts` | 删 `readSandboxFile` | 同上 | **验收绿** |
| R24-C6 | 精炼 | 死导出 Q8 | `builtin/process-death-verdict.ts` | `judgeProcessDeath` 改用 `DEAD_STATES.has(state)`（Z 分支在前 → 等价） | 既有裁决用例全绿 | **验收绿** |
| R24-C7 | 精炼 | 死导出 Q5 | `builtin/sandbox-walk.ts` | 删 `shouldSkipDir` / `resetDepthTruncation` / `wasDepthTruncated` + 模块级 `depthTruncated` 全局位 | 既有 walk/glob/search 用例全绿 | **验收绿** |
| R24-C8 | 精炼 | 死导出 Q6 | `builtin/sys-exec.policy.ts` | 删 `DENIED_COMMANDS` | 既有 sys-exec 用例全绿 | **验收绿** |
| R24-C9 | 精炼 | 死导出 Q7 | `types/agent-events.ts` | 删 `AGENT_EVENT_NAMES` | 全量回归 | **验收绿** |
| R24-C10 | 精炼 | 死导出 Q7 | `types/error-kind.ts` | 删 `NON_BUDGET_KINDS` / `isToolErrorKind` / `uiRenderableKind` / `UI_TABLE_KINDS` | 全量回归 | **验收绿** |
| R24-C11 | 精炼 | 死导出 Q7 | `utils/fatal-stats.ts` | 删 `resetFatalStats` | 全量回归 | **验收绿** |
| R24-C12 | 精炼 + 修复(doc) | 死导出 Q4 | `code-review/config.ts` | 删死块 `CODE_REVIEW_SCHEMA` / `CodeReviewEnvFields` / `ReviewAppConfig` / `mapReviewConfig` + `z` import；头注释改为事实（env.ts 不引用本文件，`loadReviewConfig` 唯一入口） | 既有 code-review 判据全绿；typecheck | **验收绿** |
| R24-C13 | 精炼 | 死导出 Q1 | `utils/build-info.ts` | 删 `resetBuildInfoCache`；测试备注同步 | 全量回归 | **验收绿** |
| R24-C14 | 精炼 | 死导出 Q1 | `utils/hmac.ts` | 删 `resetEphemeralApprovalSecret`；测试备注同步 | 全量回归 | **验收绿** |
| R24-C15 | 增强（巡检闸） | 空转 Q2 / 裸奔 L1-L2 | `scripts/review/scan-capabilities.mjs` + `server/tests/scripts/scan-capabilities.test.ts` | 自引用只数代码行（去整行注释）；`--selfcheck` 第 10 项；测试 +2 例（自证项 / 死清单恰为 3 protected） | +2 例红→绿；`--selfcheck` 10/10；读数 exports=1161 / dead=3 | **验收绿**（自用中·验用） |
| R24-C16 | 修复（接线） | 配置空转 Q3 / 裸奔 L3 | `tx/checkpoint-retention.ts`（新）、`tx/checkpoint.service.ts`、`runtime.ts`、`config/env.ts` + 新判据 | `CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB` 解析后无人消费 → `prune()` 默认值来自 config（0=不限，缺省 20/200MB 不变） | 新判据 5 例红→绿；全量回归；行数棘轮 ≤1437 | **验收绿** |
| R24-C17 | 登记 | protected 死导出 Q1 + Q9 | 3 protected 文件 + `AGENT_TOKEN_BUDGET_MAX_FACTOR` | 不可改 / 需产品裁决 → 登记理由与读数 | 账本 §5 | **已登记** |

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 红（实跑） | 实现（关键改动） | 绿 |
|---|---|---|---|
| R24-C1..C14（纯死导出 / 等价精炼） | 无单测红（0 引用符号删除）— 以**清零读数 + 全量回归**验收：删前 dead=19（+4 注释掩盖）；删后 `--json` 读数 **dead=3（全为 protected）** | 逐文件删除见上表；`C6` 以 `DEAD_STATES.has` 替换内联字面量（等价）；`C12` 同步修注释事实 | 全量 **475 文件 / 1464 suites / 3839 用例全绿**；typecheck 0 错 |
| R24-C15 | 首跑 `tests/scripts/scan-capabilities.test.ts` **1 failed**：`expected '…[PASS]…' to contain '注释自指'`（selfcheck 输出无该自证项；当时读数 exports=1158 / dead=3） | `scan-capabilities.mjs`：+`stripCommentLines` / `selfCodeRefCount`（自引用只数代码行），`scanDeadExports` 改用它；`--selfcheck` 第 10 项（合成夹具 `ghostExportProbe` + 注释提及 → codeRefs=1 仍判死）；测试 +2 例（含死清单恰为 3 protected，名字运行时拼接防自引用） | **14/14 绿**；`--selfcheck` **10/10 PASS**（exports=1161; dead=3） |
| R24-C16 | 首跑 `tests/checkpoint-retention-config.test.ts` **3 failed / 5**：① `retentionMaxRuns=1` → `evictedRuns` 期望 `['run_00','run_01']` 实得 `[]`（prune 硬编码 20）；② `retentionMaxMb=0.000001` 期望淘汰 2 实得 0（未换算/未传）；⑤ runtime.ts 不含 `retentionMaxRuns: config.checkpointMaxRuns` | 新 `tx/checkpoint-retention.ts`（`resolveRetentionLimits`：0→Infinity、缺省/非法→20/200MB、MB→字节）；`CheckpointServiceOptions` +`retentionMaxRuns?/retentionMaxMb?`，构造存 `retention`，`prune()` 默认取它；`runtime.ts` 传 `config.checkpointMaxRuns/checkpointRetentionMb`；`env.ts` 注释注明消费方 | **5/5 绿** |
| R24-C16 途中棘轮红（实跑） | 首轮全量 **1 failed**：`tests/self-upgrade/file-size-ratchet.test.ts`（protected）→ `checkpoint.service.ts 实测 1461 行 > 上限 1437` | 按棘轮压缩：把 retention 解析拆到新 `checkpoint-retention.ts`、压 `node:fs/promises` import 块（13→3 行）、精简接口注释与构造行 | `checkpoint.service.ts` **1434 ≤ 1437**；棘轮用例 33/33 绿；全量再跑全绿 |
| R24-C17（登记，无代码） | — | 3 protected 死导出如实留在 `deadExports.dead`（测试钉住恰为这 3 项）；Q9 写入剩余风险/账本 | 已登记 |

### 文件 / 备份 / 事件

- 修改（19）：`server/src/services/agent/loop-budget.ts`、`agent/slot-usage.ts`、`governance/resource-memory.ts`、`services/tools/effect-preview.ts`、`tools/builtin/fs-write.tool.ts`、`tools/builtin/process-death-verdict.ts`、`tools/builtin/sandbox-walk.ts`、`tools/builtin/sys-exec.policy.ts`、`types/agent-events.ts`、`types/error-kind.ts`、`utils/fatal-stats.ts`、`services/code-review/config.ts`、`utils/build-info.ts`、`utils/hmac.ts`、`scripts/review/scan-capabilities.mjs`、`server/tests/scripts/scan-capabilities.test.ts`、`services/tx/checkpoint.service.ts`、`runtime.ts`、`config/env.ts`。
- 新增（2 代码）：`server/src/services/tx/checkpoint-retention.ts`、`server/tests/checkpoint-retention-config.test.ts`；新增（2 文档）：本文件、`docs/review/round24-vitest.json`。
- 更新（2）：`RSI-REVIEW-LOG-NEW.md`（追加轮 24 节）、`CAPABILITY-LEDGER.md`。
- **0 protected 命中**：`check-protected.mjs` 对 21 个改动/新增代码路径实跑 → `0/21 命中 protected（baseline 712）`；`reanchor --check` → baseline 712 / 现扫 720，**drift 0** / missing 0 / added 8。未写 `.self-upgrade/`。
- 所有写前自动备份在 `codelens-run/backups/`（时间戳 `.bak`）。

---

## 阶段三 · 测试备注

| 判据 / 套件 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R24-C15 判据（+2 = 14） | `tests/scripts/scan-capabilities.test.ts` | ① `--selfcheck` 含「注释自指不算引用」口径自证（合成夹具）② 清理后死导出清单恰为 3 个 protected（防回潮，名字运行时拼接防被测试文本引用活） | `node node_modules/vitest/vitest.mjs run tests/scripts/scan-capabilities.test.ts` | 14/14 |
| R24-C16 判据（新 5） | `tests/checkpoint-retention-config.test.ts` | ① `retentionMaxRuns=1` → prune() 只留最新 run ② 0 = 不限 ③ 缺省 20 run 旧行为 ④ `retentionMaxMb` MB 换算 ⑤ runtime.ts 真传 `config.checkpointMaxRuns/checkpointRetentionMb` | `node node_modules/vitest/vitest.mjs run tests/checkpoint-retention-config.test.ts` | 5/5 |
| 行数棘轮回归（protected，未改） | `tests/self-upgrade/file-size-ratchet.test.ts` | 豁免清单与磁盘对账（ceiling 只许缩） | `… run tests/self-upgrade/file-size-ratchet.test.ts` | 33/33 |
| 全量回归 | 全仓 475 文件 | 死导出删除零回归 + 新判据纳入 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round24-vitest.json` | **475 文件 / 1464 suites / 3839 用例全绿**（基线 474/1461/3832 → +1 文件 / +3 suites / +7 用例） |

---

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R24-C1 | 24 | 精炼 | 空转 Q7（死导出） | 删 `DEFAULT_HARD_MAX_ITERATIONS` / `DEFAULT_HARD_WALL_CLOCK_MS` / `extendTokenBudget`（loop-budget.ts），注释留推荐值口径 | — | **验收绿** |
| R24-C2 | 24 | 精炼 | 空转 Q7 | 删 `isAnySlotActive` | — | **验收绿** |
| R24-C3 | 24 | 精炼 | 空转 Q7 | 删 `defaultHash` + 本地 `HashPort` | — | **验收绿** |
| R24-C4 | 24 | 精炼 | 空转 Q7 | 删 `requiresPreReview`（连带未用 import） | — | **验收绿** |
| R24-C5 | 24 | 精炼 | 空转 Q7 | 删 `readSandboxFile` | — | **验收绿** |
| R24-C6 | 24 | 精炼 | 空转 Q8 | `DEAD_STATES` 接入 `judgeProcessDeath`（等价） | — | **验收绿** |
| R24-C7 | 24 | 精炼 | 空转 Q5 | 删 `shouldSkipDir` / `resetDepthTruncation` / `wasDepthTruncated` + 模块全局位 | — | **验收绿** |
| R24-C8 | 24 | 精炼 | 空转 Q6 | 删 `DENIED_COMMANDS` | — | **验收绿** |
| R24-C9 | 24 | 精炼 | 空转 Q7 | 删 `AGENT_EVENT_NAMES` | — | **验收绿** |
| R24-C10 | 24 | 精炼 | 空转 Q7 | 删 `NON_BUDGET_KINDS` / `isToolErrorKind` / `uiRenderableKind` / `UI_TABLE_KINDS` | — | **验收绿** |
| R24-C11 | 24 | 精炼 | 空转 Q7 | 删 `resetFatalStats` | — | **验收绿** |
| R24-C12 | 24 | 精炼 + 修复(doc) | 空转 Q4 / Q7 | 删 code-review config 死块 + `z` import；头注释改事实 | — | **验收绿** |
| R24-C13 | 24 | 精炼 | 空转 Q1（注释掩盖） | 删 `resetBuildInfoCache` | — | **验收绿** |
| R24-C14 | 24 | 精炼 | 空转 Q1（注释掩盖） | 删 `resetEphemeralApprovalSecret` | — | **验收绿** |
| R24-C15 | 24 | 增强（巡检闸） | 空转 Q2 / 裸奔 L1-L2 | 死导出巡检去注释自引用 + selfcheck 第 10 项 + 判据 2 例 | **自用中（验用）**：`--selfcheck` 10/10 + `--json` dead=3 实跑 | **验收绿** |
| R24-C16 | 24 | 修复（接线） | 配置空转 Q3 / 裸奔 L3 | `CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB` → CheckpointService.prune 默认值（0=不限） | **自用中（验用）**：判据 5/5 + 全量回归 | **验收绿** |
| R24-C17 | 24 | 登记 | protected 死导出 + 空转 Q9 | 3 protected 死导出维持（不可改）；`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only → 待产品裁决 | — | **已登记** |
| D 节复核 | 24 | 复核（无代码） | D-01..D-05 | 轮 21/22/23 已裁决，无新证据 → 维持（接受现状 / 默认休眠 / 契约红线 / 账本闭环） | — | 已登记 |

### 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797949359325`（14:22:39Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round24-vitest.json`（cwd=server） | **475 文件 / 1464 suites / 3839 用例全绿**（failed=0，pending=0；基线 474/1461/3832） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1206 文件 / 1206 达标 / 0 越线（上限 300；豁免 91） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | baseline 712 / 现扫 720；**drift 0** / missing 0 / added 8 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <21 路径>` | **0/21 命中 protected**；`.self-upgrade/` 未写 | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **10/10 PASS**（新增第 10 项：注释自指不算引用；exports=1161; dead=3） | 0 |

### D4 提案（模型只提案；guardian 执行）

- added 8（均非 drift）：`server/src/services/rsi/patch-false-green.ts`（R22）、`server/tests/rsi-apply-patch-false-green.test.ts`（R22）、`server/tests/rsi-product-generation-diff.test.ts`（R22）、`server/tests/scripts/scan-capabilities.test.ts`（R21）、`server/tests/code-review/{json5-syntax,review-empty-scope,review-type-safety-freshness}.test.ts`（R23）、`server/tests/checkpoint-retention-config.test.ts`（R24 新）。
- 提议：`node scripts/reanchor-baseline.mjs --apply --reason="轮 21-24：新增判据与接线模块（scan-capabilities / code-review 三份 / rsi-apply 两份 / patch-false-green / checkpoint-retention-config）纳入 protected"`。
- 注：`server/src/services/tx/checkpoint-retention.ts` 不在 protected 前缀内（`src/services/tx/` 非 D4 判据层），不产生 added。

---

## 剩余风险

1. **3 个 protected 死导出维持**（不可改）：`baseline-audit.writeAuditLog`（reanchor 脚本自带 JSONL 写入，函数是未被消费的重复写入口）、`cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION`（风险分级文案表未挂输出）、`generation-diff.build.SHELL_WRITE_COMMANDS`（shell 写命令集合未被 diff 重建消费）→ 如实登记；清理需解除 protected 或人工裁决。
2. **`AGENT_TOKEN_BUDGET_MAX_FACTOR` 仍是写-only 配置**：映射到 `budget.tokenBudgetMax/Step` 后无读取方（唯一读者 `extendTokenBudget` 已随本轮删）；README 仍称「自适应硬顶系数」。启用自适应扩展是行为变更（预算/降档），需产品裁决；改 README 口径不在本轮写范围。**另立产品裁决单**。
3. **死导出巡检仍是静态文本近似**：`export { x } from` / `export *` 不计入；测试文本出现名字即算「被测试引用」；自引用只按整行注释前缀过滤（**行内尾注释**里提到导出名仍会算自引用 → 仍可能假活）。AST/去注释全量是后续升级方向。
4. **`CheckpointService.prune({ maxRuns: 0 })` 显式语义仍为「全淘汰」**（与配置口径 0=不限不同）；配置路径 0 已映射 Infinity，显式调用方当前无传 0 的（protected 用例传 20）。若未来有人传 0 需明确语义。
5. **行数棘轮余量**：`checkpoint.service.ts` 1434/1437（余 3 行）、`runtime.ts` 534/534（已顶格）、`agent-loop.service.ts` 1543/1543（已顶格）→ 后续改动必须拆分或先缩行。
6. **轮 23 遗留（未变）**：`MergeService.checkpoints` 仅内存（跨重启 rollback 404）；JSON5 容忍是结构级；`apiConsumers` 60 未引用为静态近似；`typeSafetyCache` 失效语义挂在 `review()` 边界。
7. **D4 added 8 未入 protected**（模型不写 `.self-upgrade/`，等 guardian `--apply`）；本轮 `0 protected 命中`。
8. **D 节（D-01..D-05）无新证据** → 维持轮 21/22/23 裁决（接受现状 / 默认休眠 / 契约红线 / 账本闭环 / 巡检）。

---

## 收口结论

- 轮 24 把**导出级「已写未接线」欠账结清**：全仓导出 1161 个，死导出 **23 → 3**（3 个全在 protected 文件，不可改 → 登记）；20 个非 protected 逐个结算（19 删 + 1 接线 `DEAD_STATES`），并清理 4 个被注释掩盖的死导出（`mapReviewConfig` / `wasDepthTruncated` / `resetBuildInfoCache` / `resetEphemeralApprovalSecret`）。
- 修掉 **死导出巡检的注释自指盲点**（`--selfcheck` 第 10 项自证 + 判据钉住死清单恰为 3 protected，防回潮）。
- 修掉 **检查点保留策略配置空转**：`CHECKPOINT_MAX_RUNS` / `CHECKPOINT_RETENTION_MB` 现在真的驱动 `prune()` 默认值（0=不限；缺省 20/200MB 旧行为不变），新判据 5 例红→绿；途中被行数棘轮拦下 1 次（1461 > 1437），拆 `checkpoint-retention.ts` + 压 import 后 1434/1437 达标。
- 门禁全绿：typecheck / build / 全量 **475 文件 1464 suites 3839 用例** / env 83=83 / arch PASS / 棘轮 1206 / 重锚 drift 0 / check-protected 0/21 / selfcheck 10/10 → 全 exit 0。
- D4：**0 protected 漂移**；added 8 提案给 guardian。未写 `.self-upgrade/`；临时探针已自删。
