# 轮 47 · token 数值口径（读侧校准地板 + 写侧上游入口）· 执行文档

> 主题方向：tooken / 治理 / 功能（用户点名 10 轮）。模式：互审诊断 → 执行（逐张红→绿）。
> 轮次：47。写范围：server/src、server/tests、docs（未写 .self-upgrade / .env / codelens-run）。
> 写前备份：`codelens-run/backups/20261224-0418*`（token-estimator / adapter / 新判据）与 `20261224-0419*`。

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/agent/token-estimator.ts:88` | 「有限非负」口径只统一了**一半**：同一数据源 `messages.usage_json` 的聚合读侧（`usageBySession`）在 R46-C2 已收紧为有限非负，但**校准地板读侧** `latestPromptUsage` 仍是 `typeof usage.promptTokens === 'number' && > 0` → 合法 JSON 的 `1e999`（JSON.parse → Infinity）照样通过 | **假绿**：`usage_json 数值口径已统一` 只对聚合面成立。坏行 → `estimated = Math.max(estimated, Infinity)` = Infinity → `occupancyRatio` 恒被夹到 2（> 0.75）→ **每轮**进压缩分支（一次 LLM 摘要调用 + 落锚点），且 `estimatedTokensBefore: Infinity` 进 SSE（`JSON.stringify` 后成 null） | 加 `Number.isFinite(...)` 守卫：脏行当「这行没给」，继续向前找上一条真实账单 |
| **A2** | `server/src/providers/openai-compatible.adapter.ts:287-288`（SSE `readUsage`）与 `:658-659`（非流式 `chat()`） | 上游 usage 的**数字入口 0 判据**：既有 `tests/upstream-sse-usage.test.ts` 只钉「账单不丢」（正值），没有判据钉「脏数字不得进账本」；入口 `typeof === 'number'` 放行负值 / Infinity | **假绿**：R45/R46 定义的「有限非负」口径没覆盖入口。负样本进 `agent-loop` 账本累计与 `BudgetAuthority.noteTurnTokens` 熔断采样窗 → `velocityBreaker` 遇负样本 **fail-closed 跳闸**（整会话 `BUDGET_DENIED(circuit_open)`）；Infinity 进汇总后 `JSON.stringify` 成 null（账目凭空消失） | 入口口径统一：`finiteTokenCount(v, fallback)`（有限非负）；非法当「没给」→ 回落旧值 / 0 |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `latestPromptUsage` 的 Infinity 分支 | 无可验证判据：protected `tests/token-estimator.test.ts` 只钉 0 / 字符串 / 无 usage | 不可验证 = 默认可疑 | 与 A1 同单：新判据文件（含 e2e buildView） |
| **B2** | adapter usage 入口的脏数字分支（负值 / Infinity） | 0 判据（`upstream-sse-usage` 只钉正值路径） | 不可验证 = 默认可疑 | 与 A2 同单：新判据文件 |

### 闸三问

- **A1 / B1** → 判据=新 `server/tests/prompt-usage-calibration-finite.test.ts`（5 例：Infinity 跳过 / 向前找 / 负值与非数字零漂移 / 正常值零漂移 / e2e buildView 不压缩）；闸门=`latestPromptUsage` 本身即 P2-5 校准地板（压缩判定的唯一外部真值，读它=读硬件）；账本=**不适用**（纯函数，不改记账）· 理由：数值只影响视图与压缩判定，不落盘。
- **A2 / B2** → 判据=新 `server/tests/provider-usage-ingest-finite.test.ts`（5 例：SSE 负值 / 1e999 / 脏数字不覆盖旧值 / 正常值零漂移 / 非流式 chat 同口径）；闸门=上游 usage 入口（进 agent-loop 账本 + 熔断采样窗）；账本=usage_json 写侧（值由入口决定，R46-C2 读侧口径已钉）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| **R47-C1** | 修复 | 空转 A1 / 裸奔 B1 | `server/src/services/agent/token-estimator.ts:88`（+ 注释 R47-C1 段） | N/A（非新功能） | 判据=新 5 例；闸门=P2-5 校准地板；账本=不适用（纯函数） | 新判据 5 例全绿 + protected `token-estimator.test.ts` 13 例零回归 | `codelens-run/backups/20261224-041858-595019__server_src_services_agent_token-estimator.ts.bak` | **验收绿** |
| **R47-C2** | 增强 | 空转 A2 / 裸奔 B2 | `server/src/providers/openai-compatible.adapter.ts`（4 处入口 + import 并入既有行）+ 新 `server/src/providers/usage-number.ts` | N/A（非新功能） | 判据=新 5 例；闸门=上游 usage 入口；账本=usage_json 写侧 | 新判据 5 例全绿 + protected `adapter.test.ts` / `upstream-sse-usage.test.ts` / `upstream-sse-shapes.test.ts` 17 例零回归 | `codelens-run/backups/20261224-041925-428119__…adapter.ts.bak`（及 041927 / 041938 / 041948 递进备份） | **验收绿** |
| **R47-C3** | 增强（文档面 · 0 src） | 变更单交付定义 | 账本（文首 + §4 + §5 轮 47 段 + §6 两条）/ 本执行文档 / 主日志轮 47 段 | N/A | 判据=文档落盘；闸门=账本；账本=本文件 + CAPABILITY-LEDGER | 账本 / 文档 / 日志三处落盘 + 临时探针自删 | `.bak` 同源 | **部分**（本执行文档 + 账本文首一条已落盘；§4/§5/§6 与主日志段、临时探针自删待补） |

## ③ 执行（逐张红→绿）

### R47-C1（修复 · token 校准地板有限性守卫）

- **红**：`cd server && node node_modules/vitest/vitest.mjs run tests/prompt-usage-calibration-finite.test.ts` → exit 1，5 tests / **3 failed**：`expected Infinity to be +0`、`expected Infinity to be 5000`、e2e `expected true to be false`（`contextPressure`）。
- **改**：`latestPromptUsage` 守卫 `typeof usage.promptTokens === 'number' && usage.promptTokens > 0` → 追加 `Number.isFinite(usage.promptTokens)`；注释补「R47-C1：数值口径 = 有限正数（与 R46-C2 读侧同口径）」段（+331 B）。
- **绿**：同命令 → exit 0，**5/5 passed**；protected `tests/token-estimator.test.ts` **13/13** 零回归。

### R47-C2（增强 · 上游 usage 入口有限非负）

- **红**：`tests/provider-usage-ingest-finite.test.ts` → exit 1，5 tests / **4 failed**：`expected { promptTokens: -5, … } to deeply equal { promptTokens: +0, … }`；`expected { promptTokens: Infinity, … }`；`{ promptTokens: -1, completionTokens: Infinity }`；chat `-5`。
  - 附：首版 chat 用例用 JS `1e999` 再 `JSON.stringify` → 被序列化成 `null`（走不到 Infinity 分支）→ 改成**原始 JSON 文本** payload 后才真正压到 Infinity 分支（红仍 4 failed）。
- **改**：新增 `server/src/providers/usage-number.ts`（`finiteTokenCount(value, fallback)`：`typeof === 'number' && Number.isFinite && >= 0` 才认）；adapter 4 个入口改用它（`readUsage` prompt/completion + `chat()` prompt/completion）；import 并入既有 import 行、注释内联到 `usage = {` 行 → **文件保持 710 行（天花板 710）**。
- **绿**：`tests/provider-usage-ingest-finite.test.ts` **5/5**；protected `adapter.test.ts` 8 + `upstream-sse-usage.test.ts` 5 + `upstream-sse-shapes.test.ts` 4 = **22 passed**。

## ④ 验收（守护门禁表 · 均已实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 通过 | **0** |
| 全量回归 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round47-vitest.json`（cwd=server） | **526 文件 / 1588 suites（1586 pass·2 fail）/ 4072 用例（4071 pass · 1 fail · 0 pending）**；**本轮新红 0**；既有红 **1** | **1** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85 OK | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1259/1259 达标 · 0 越线**（含新增 3 文件；adapter 710/710 顶格未破） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12**（targets 465（+1）/ exports 1171（+1）/ dead 3 不变 / endpoints 105·36 / classMethod 77→0 / clientDead 25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **769** / 现扫 **771**；drift 0 / missing 0 / **added 2**（`tests/prompt-usage-calibration-finite.test.ts`、`tests/provider-usage-ingest-finite.test.ts`）→ 提案待 guardian `--apply` | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动文件全集 9 条>` | **0/9 命中 protected** | **0** |

**既有红（本轮不引入 · 基线豁免）**：`server/src/tools/builtin/baseline-audit.tool.test.ts` → `baselineAuditLogTool 读真实审计日志`：`TypeError: Cannot read properties of undefined (reading 'allowedCount')` @ `baseline-audit.tool.ts:108`。
根因：guardian 轮 46 内联 `--apply` 追加的审计行（`.self-upgrade/baseline-audit.jsonl:20`，形状 `{"at":"2026-12-23T20:09:29.721Z","action":"reanchor","before":767,...}`）**缺 `beforeSummary`/`afterSummary`**，而 tool 渲染器无守卫读取 `a.beforeSummary.allowedCount`。该测试只 import `readAuditLog` + 两个 tool，与本轮改动无依赖关系 → **既有红**，立修复单排队（R48 候补）。

**自用确认**：N/A（修复 / 增强 · 非新功能）。本轮判据即自用痕迹：`prompt-usage-calibration-finite.test.ts`（5）+ `provider-usage-ingest-finite.test.ts`（5）随全量回归常驻。

## 能力账本更新（本轮应落）

- 文首「最近扫描」+ 新增一行：`> usage 数值口径（R47-C1/C2）：latestPromptUsage 只认有限正数（1e999 跳过；判据 tests/prompt-usage-calibration-finite.test.ts 5 例）；上游 usage 入口（adapter SSE + chat）统一 finiteTokenCount 有限非负（判据 tests/provider-usage-ingest-finite.test.ts 5 例）。`
- §1 治理层行 / §4 四行 / §5 轮 47 段 / §6 两条（R47-C1 / R47-C2 维护条目）。
- 已落盘：文首一条（本轮）。其余待补（见剩余风险 1）。

## 收口总结

轮 47 以「token 数值口径只统一了一半」为靶心：R46-C2 把 `usage_json` 的**聚合读侧**收紧为有限非负，但同一份数据还有两条口径没跟上——**校准地板读侧**（`latestPromptUsage`）与**上游写侧入口**（adapter SSE/chat）。两张单逐张红→绿：

- **R47-C1（修复）**：`latestPromptUsage` 加 `Number.isFinite` 守卫 → 坏 usage 行（`1e999`→Infinity）不再把 `estimated` 顶成 Infinity、不再每轮强推压缩分支（LLM 摘要）与 SSE Infinity（JSON→null）。红 → 绿 5 例；protected 13 例零回归；e2e 用真 `ContextManager.buildView` 压住「大窗口 + 毒 usage 行不得压缩」。
- **R47-C2（增强）**：新增 `finiteTokenCount` 口径模块，adapter 4 个 usage 入口统一「有限非负」；负值 / Infinity 一律当「没给」（回旧值 / 0）。红 → 绿 5 例；protected 17 例零回归；adapter 顶格 710 行未破（import 并入既有行 + 注释内联）。

**读数**：typecheck 0 / build 0 / 全量 **526 文件·1588 suites·4072 用例（1 既有红）** / env 85=85 / arch PASS / 棘轮 **1259/1259 · 0 越线** / selfcheck **12/12** / reanchor 769→771（added 2，提案待 guardian）/ check-protected **0/9**。

## 剩余风险

1. **C3 文档面未收尾**：账本 §4/§5/§6、主日志轮 47 段、临时探针（`docs/review/_tmp47-grep.mjs` / `_tmp47-slice.mjs` / `_tmp47-vitest-fail.mjs`）自删未做 → 交付定义（实现+测试+文档+账本）差最后一段。
2. **既有红 1**：`baseline-audit.tool.test.ts`（guardian 轮 46 内联 `--apply` 审计行形状缺 `beforeSummary`）→ 立修复单排队；全量 exit 1 由它造成，本轮新红 0。
3. **口径尚未全覆盖**：`trial-health.service.ts::readUsage`（试用自检诊断）与 `review.service.ts` 的 usage 读取仍只判 `typeof === 'number'`；`judge/stats.ts::tokensOf` 仍接受负数（**protected** 文件，只登记不改）。
4. **adapter 顶格 710/710**：本轮靠「import 并入既有行 + 注释内联」才守住天花板；下一轮动 adapter 必须先腾行。
5. **D4 待重锚**：新增 2 判据文件 → `reanchor --check` added 2；本轮不写 `.self-upgrade/`，由 guardian 确认后 `--apply`（769→771）。
6. **新导出**：`usage-number.ts::finiteTokenCount` 进扫描面（exports 1170→1171），被 adapter 引用，未新增死导出（dead 仍 3，全 protected）。
