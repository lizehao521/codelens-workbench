# 轮 23 · code-review 子系统（R23-C1 类型安全缓存跨审查陈旧 · R23-C2 空审假绿 · R23-C3 .json5 假阻塞 · R23-C4 死导出巡检）

> 轮次：23（2026-12-22）· 模式：混合（诊断 → 2a 修复/增强 → 无重构 / 无新功能）
> 指令：v4 协议全流程；D 节悬置项（D-01..D-05）已在轮 21 处结、轮 22 复核维持 → 本轮**复核维持**；
> 按 v4 优先「尚未被轮 1-20 深度处理」的区域继续找真实问题 + 巡检能力账本。
> 靶区（自主确定）：`server/src/services/code-review/*`（审查编排 / 六维度检查器 / 类型安全缓存 / 语法检查）
> ＋ `scripts/review/scan-capabilities.mjs`（导出级死导出巡检）。
> 选靶依据：`docs/review/` 检索 `code-review` 只在轮 19 一致性里被**零散提及**，轮 1–22 从未作为靶区；
> 该子系统 19 文件 ~90KB，承载 3 个已注册工具（`code.review` / `code.annotate` / `code.merge`）。
> 落盘：本文件 + `docs/review/round23-vitest.json` + `CAPABILITY-LEDGER.md`（更新）。未写 `.self-upgrade/`。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R23-Q1 | **高** | `services/code-review/dimension-checkers/type-safety.checker.ts` | `typeSafetyCache` 是模块级 `Map<projectRoot, Promise<TypeDiagnostic[]>>`，按项目根**永久缓存**、无 TTL；`clearTypeSafetyCache` 全仓 0 调用（`--refs=clearTypeSafetyCache` 只命中定义处 x1） | 同一 server 进程第二次 `code.review` 复用第一次 tsc 诊断：修复后仍报阻塞（假红）、新错误看不到（假绿） | C1：审查边界（`ReviewService.review()`）清缓存 |
| R23-Q2 | **高** | `services/code-review/review.service.ts` · `review()` | scope 内**没有可审文件**（空目录 / 全是不支持扩展名被 skip）时不抛错 → `allIssues=[]` → `computeCoverage([], dims, {})` 把六个启用维度全标「通过」 | 空审全绿（没审过 ≠ 审过且没问题）；同文件 `annotate` 与 `adversarialReview` 都有「无可用源码 → 400」 | C2：无可审源码 → 抛 `TOOL_INVALID_ARGS` |
| R23-Q3 | 中 | `dimension-checkers/syntax.checker.ts` · `checkJson` | `.json5` 直接走 `JSON.parse`；JSON5 合法写法（注释 / 尾逗号 / 单引号 / 无引号键）被判「语法错误 · 阻塞」；而 `.json5` 在 `SUPPORTED_EXT` 里宣称支持 | 合法 JSON5 文件假阻塞（假红） | C3：JSON5 转结构级容忍检查（括号配对 / 字符串 / 注释闭合），`.json` 仍严格 |
| R23-Q4 | 中 | 全仓导出面（`--refs` + 本轮新扫描） | 1179 个导出里 **19 个全仓 0 引用**（生产 + 测试 + 自身皆 0）：如 `slot-usage.isAnySlotActive`（注释宣称「R-2 裁决依据」）、`error-kind.NON_BUDGET_KINDS/isToolErrorKind/uiRenderableKind`、`fatal-stats.resetFatalStats`（「测试用」但无测试用）、`fs-write.readSandboxFile`（「exported for tests」但无测试用）；其中 3 个在 **protected** 文件（`baseline-audit.writeAuditLog` / `cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION` / `generation-diff.build.SHELL_WRITE_COMMANDS`） | 账本只有**文件级**「仅库内」，看不见「模块被引用但某个导出 0 消费」→ 已写未接线无机器读数 | C4：`scan-capabilities.mjs` 增 `deadExports` 巡检（导出级读数） |
| R23-Q5 | 低 | `services/code-review/merge.service.ts` · `checkpoints: Map<string,string>` | resultId → checkpoint id 只存内存 Map；进程重启后 `rollback` → 404 NOT_FOUND（已合并结果无法回滚） | 跨重启回滚不可用（登记，不本轮改） | 记剩余风险（另立单：落库 checkpoint 关联） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R23-L1 | **高** | 类型安全缓存 | 无判据能证明「修复后再次审查是新鲜的」——protected 的 `type-safety.checker.test.ts` 每例新建 tmp 项目根，恰好绕过缓存（测不到跨调用） | 陈旧缓存可无声回归 | C1：同项目两轮 review 判据（红→绿） |
| R23-L2 | **高** | `review()` 空审路径 | 无判据钉住「0 可审文件 ≠ 六维度全通过」 | 空审假绿可无声回归 | C2：3 例（.md 目录 / 空目录 / 有 .ts 不误伤） |
| R23-L3 | 中 | `.json5` 分支 | `syntax.checker.test.ts` 只覆盖 `.json`，`.json5` 分支从未被执行（测试空白） | 假阻塞可无声存在 | C3：4 例（合法 JSON5 / 纯 JSON / .json 仍严格 / 结构错仍阻塞） |
| R23-L4 | 中 | 能力账本口径 | 接线巡检只按 import 计数（文件级），导出级「已写未接线」不可复跑 | 死导出不可见 | C4：`deadExports` 读数 + 3 例判据 + `--selfcheck` 第 9 项 |
| R23-L5 | 低 | `dimension-checkers/*.checker.ts` | 各 checker 都 `void config;`（不读 `config`）—— 无行为问题 | — | 登记（现状接受） |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 永久缓存（空转）↔ 无跨调用判据（裸奔）→ C1：审查边界清缓存 + 两轮判据 |
| Q2 ↔ L2 | 空审全绿（空转）↔ 无判据（裸奔）→ C2：抛错 + 3 例 |
| Q3 ↔ L3 | .json5 假阻塞（空转）↔ 无判据（裸奔）→ C3：容忍结构检查 + 4 例 |
| Q4 ↔ L4 | 死导出不可见（空转）↔ 无机器读数（裸奔）→ C4：`deadExports` 巡检 + 3 例 |
| Q5 | 登记（不本轮改） |

### 闸三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R23-C1 | `tests/code-review/review-type-safety-freshness.test.ts`（1 例，红→绿） | `ReviewService.review()` 边界 `clearTypeSafetyCache()`；`clearTypeSafetyCache` 由此离开死导出榜 | 账本 §1 新增 code-review 行（自用中） |
| R23-C2 | `tests/code-review/review-empty-scope.test.ts`（3 例，红→绿） | 无可审源码 → `TOOL_INVALID_ARGS`（不产出「全通过」报告） | 同上 |
| R23-C3 | `tests/code-review/json5-syntax.test.ts`（4 例，红→绿） | `.json` 仍严格；`.json5` 结构错仍阻塞 | 同上 |
| R23-C4 | `tests/scripts/scan-capabilities.test.ts`（+3 例，红→绿） | `--selfcheck` 9/9（新增「死导出巡检扫描面非空」）；读数 1179 → 19 | 账本 §4 新增「死导出巡检」行 + 文首读数 + §5 结论 |

### 变更单表（阶段一立项 · 4 张）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R23-C1 | 修复 | 空转 Q1 / 裸奔 L1 | `services/code-review/review.service.ts` | 永久缓存跨审查复用 → 审查边界清空（一次审查内仍共享） | `review-type-safety-freshness.test.ts` 1 例红→绿；全量回归绿 | 备份 `…-212352-414278__…review.service.ts.bak` 等 | **验收绿** |
| R23-C2 | 修复 | 空转 Q2 / 裸奔 L2 | `services/code-review/review.service.ts` | 空审 → 六维度全「通过」（假绿）→ 抛 `TOOL_INVALID_ARGS` | `review-empty-scope.test.ts` 3 例红→绿（.md 目录 / 空目录 / 有 .ts 不误伤） | 同上备份 | **验收绿** |
| R23-C3 | 增强 | 空转 Q3 / 裸奔 L3 | `services/code-review/dimension-checkers/syntax.checker.ts` | `.json5` 走 `JSON.parse` 假阻塞 → JSON5 结构级容忍（括号/字符串/注释） | `json5-syntax.test.ts` 4 例红→绿；`.json` 严格不放松 | 备份 `…-212417-868572__…syntax.checker.ts.bak` | **验收绿** |
| R23-C4 | 增强（巡检闸） | 空转 Q4 / 裸奔 L4 | `scripts/review/scan-capabilities.mjs` + `server/tests/scripts/scan-capabilities.test.ts` | 无导出级死导出读数 → `deadExports`（scannedExports/dead）+ `--selfcheck` 第 9 项 | +3 例红→绿；`--selfcheck` 9/9；读数 1179 → 19 | 备份 `…-212454-078800__…scan-capabilities.mjs.bak` 等 | **验收绿** |

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 红（实跑） | 实现（关键改动） | 绿 |
|---|---|---|---|
| R23-C1 | 首跑 `review-type-safety-freshness.test.ts` **1 failed**：`expected [ {description: "TSTS2322: ...", dimension: '类型安全', severity: '阻塞'} ] to deeply equal []`（修复后仍返回陈旧诊断） | `review.service.ts`：导入 `clearTypeSafetyCache`，`review()` 入口（参数校验后、scanFiles 前）调用 → 一次审查内 N 文件共享 1 次 tsc；跨审查重新编译 | **1/1 绿** |
| R23-C2 | 首跑 `review-empty-scope.test.ts` **2 failed**：`promise resolved "{ report: { dimensionCoverage: { 语法正确性: "通过", ... } } }" instead of rejecting`（两例：.md 目录 / 空目录） | `review.service.ts`：`scanFiles` 后 `if (files.every((f) => f.skipReason)) throw new AppError('VALIDATION_ERROR', 'TOOL_INVALID_ARGS: 审查范围内没有可审查的源码文件（…）', 400)` | **3/3 绿** |
| R23-C3 | 首跑 `json5-syntax.test.ts` **1 failed**：合法 JSON5 返回 `[{ description: "JSON 解析错误：Expected property name or '}' ...", severity: '阻塞' }]`（其余 3 例通过） | `syntax.checker.ts`：+`checkJson5Structure`（扫过注释/字符串后检查 `{}`/`[]` 配对与字符串/注释闭合）；`checkJson(src, json5)` 在 `JSON.parse` 失败时 `.json5` 转结构校验、`.json` 保持严格；头注释同步 | **4/4 绿** |
| R23-C4 | 首跑 `scan-capabilities.test.ts` **3 failed**（`deadExports` undefined）→ 实现后第 3 例再红一次（断言文本里的 `writeAuditLog` 把死导出「引用活」→ 18 项不含它）→ 测试内改为运行时拼接 `['writeAudit','Log'].join('')` | `scan-capabilities.mjs`：+`scanDeadExports()`（生产 7 个 scope / 测试 3 个 scope 文本计数；自身 0 引用才算死）→ `scan()` 挂 `deadExports` → `--selfcheck` 第 9 项 → 人读输出「死导出巡检：扫描导出 1179 个；0 引用死导出 19 个」 | **12/12 绿**（原 9 + 新 3）；`--selfcheck` **9/9 PASS**（exports=1179; dead=19） |

### 文件 / 备份 / 事件

- 新增（4）：`server/tests/code-review/review-type-safety-freshness.test.ts`、`server/tests/code-review/review-empty-scope.test.ts`、`server/tests/code-review/json5-syntax.test.ts`、`docs/review/round23-code-review.md`（本文件）+ `docs/review/round23-vitest.json`（JSON 报告）。
- 修改（4）：`server/src/services/code-review/review.service.ts`、`server/src/services/code-review/dimension-checkers/syntax.checker.ts`、`scripts/review/scan-capabilities.mjs`、`server/tests/scripts/scan-capabilities.test.ts`、`CAPABILITY-LEDGER.md`（根）。
- **0 protected 命中**：`check-protected.mjs` 对 10 个改动/新增路径实跑 → `0/10 命中 protected（baseline 共 712 条）`；`reanchor --check` 体检 **drift 0** / missing 0 / added 7（4 个是轮 22 未 apply 的 added + 3 个新判据文件）。
- 未写 `.self-upgrade/`；临时探针 `docs/review/.round23-*.mjs` 均自删。
- 注意：`server/tests/code-review/{type-safety.checker,review.service,syntax.checker,...}.test.ts` 是 **protected**（不可改）→ 判据一律新建文件，未触碰。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R23-C1 | `tests/code-review/review-type-safety-freshness.test.ts`（1） | 同一项目两轮 `ReviewService.review()`：第一轮类型错 → 阻塞；修好文件后第二轮 → 无类型安全问题（缓存随审查边界失效） | `node node_modules/vitest/vitest.mjs run tests/code-review/review-type-safety-freshness.test.ts` | 1/1（120s 超时：真实 spawn tsc） |
| R23-C2 | `tests/code-review/review-empty-scope.test.ts`（3） | 目录仅 `.md` → 抛 `TOOL_INVALID_ARGS`；空目录 → 抛；有 `.ts` → 正常返回（不误伤） | `… run tests/code-review/review-empty-scope.test.ts` | 3/3 |
| R23-C3 | `tests/code-review/json5-syntax.test.ts`（4） | 合法 JSON5（注释/尾逗号/单引号）→ `[]`；纯 JSON `.json5` → `[]`；`.json` 尾逗号仍阻塞；`.json5` 括号未闭合仍阻塞 | `… run tests/code-review/json5-syntax.test.ts` | 4/4 |
| R23-C4 | `tests/scripts/scan-capabilities.test.ts`（+3 = 12） | `--json` 含 `deadExports`（scannedExports>0 / dead 格式 `path :: name`）；`assessFalseGreen` 不在死清单（反例）；protected 文件里的死导出如实列出（`baseline-audit.ts :: writeAuditLog`，名字运行时拼接避免自指） | `… run tests/scripts/scan-capabilities.test.ts` | 12/12 |
| 回归 | 全量 | 无回归（含 protected 的 code-review 既有判据） | `node node_modules/vitest/vitest.mjs run` → JSON | **474 文件 / 1461 suites / 3832 用例全绿**（基线 471/1454/3821 → +3 文件 / +7 suites / +11 用例 = C1 1 + C2 3 + C3 4 + C4 3） |

---

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R23-C1 | 23 | 修复 | 空转 Q1 · 裸奔 L1 | `review()` 边界 `clearTypeSafetyCache()`（跨审查新鲜；同审查内共享） | — | **验收绿** |
| R23-C2 | 23 | 修复 | 空转 Q2 · 裸奔 L2 | 无可审源码 → `TOOL_INVALID_ARGS`（不再六维度全「通过」） | — | **验收绿** |
| R23-C3 | 23 | 增强 | 空转 Q3 · 裸奔 L3 | `.json5` JSON5 结构级容忍检查（`.json` 严格不变） | — | **验收绿** |
| R23-C4 | 23 | 增强（巡检闸） | 空转 Q4 · 裸奔 L4 | `scan-capabilities.mjs` + `deadExports`（1179 → 19；`--selfcheck` 9/9） | 自用中（验用）：`--selfcheck` 9/9 + `--json` 读数 | **验收绿** |
| 登记 Q5 | 23 | 登记（无代码） | 空转 Q5 | `MergeService.checkpoints` 内存 Map（重启后 rollback 404） | — | 已登记（另立单） |
| 复核 D 节 | 23 | 复核（无代码） | D-01..D-05 | 无新证据 → 维持轮 21/22 裁决（接受现状 / 默认休眠 / 契约红线 / 账本闭环） | — | 已登记 |

### 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1797946348416`（13:32:28Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round23-vitest.json`（cwd=server） | **474 文件 / 1461 suites / 3832 用例全绿**（failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1204 文件 / 1204 达标 / 0 越线（上限 300；豁免 91） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | baseline 712 / 现扫 719；**drift 0** / missing 0 / added 7 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <10 路径>` | **0/10 命中 protected**；`.self-upgrade/` 未写 | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **9/9 PASS**（新增第 9 项：死导出巡检 exports=1179; dead=19） | 0 |

### D4 提案（模型只提案；guardian 执行）

- 本轮 added 7（均非 protected 漂移）：`server/src/services/rsi/patch-false-green.ts`、`server/tests/rsi-apply-patch-false-green.test.ts`、`server/tests/rsi-product-generation-diff.test.ts`、`server/tests/scripts/scan-capabilities.test.ts`（轮 22 遗留 4 项）+ `server/tests/code-review/{json5-syntax,review-empty-scope,review-type-safety-freshness}.test.ts`（本轮 3 项）。
- 提议：`node scripts/reanchor-baseline.mjs --apply --reason="轮 22+23：新增接线模块 patch-false-green.ts 与 7 份判据（rsi-apply-patch-false-green / rsi-product-generation-diff / scripts/scan-capabilities / code-review 三份）纳入 protected"`。

---

## 剩余风险

1. **R23-C3 的 JSON5 容忍是结构级**：不校验数字/标识符细则（如 `0x1F`、`+.5`、`Infinity`），只保证「合法 JSON5 不假阻塞 + 结构坏仍报阻塞」。要完整 JSON5 文法需引 json5 依赖（仓库无此依赖）。
2. **R23-C4 的 `deadExports` 是静态文本近似**：只认 `export function|const|let|class <name>`；re-export（`export { x } from`）与 `export *` 不计入；测试里以字符串拼接/动态引用的名字会误报。读数只作账本证据，不自动删。
3. **19 个死导出未清理**：3 个在 protected 文件（不可改）、`loop-budget` 三个注释声明「保留」、`DENIED_COMMANDS` 注释声明「保持既有导出面」、`slot-usage.isAnySlotActive`（R-2 口径已内联）、其余（`error-kind` 三函数 / `resetFatalStats` / `readSandboxFile` / `requiresPreReview` / `DEAD_STATES` / `sandbox-walk` 二 / `agent-events.AGENT_EVENT_NAMES` / `defaultHash`）→ 待另立废弃/接线单。
4. **`MergeService.checkpoints` 仅内存**：跨进程重启 rollback → 404 NOT_FOUND（登记，另立单）。
5. **`typeSafetyCache` 清空是审查粒度**：若将来有人在 `ReviewService.review()` 之外直接循环调 `checkTypeSafety`（跨项目根共享无害；同一根连续两次会陈旧）→ 语义边界在 `review()` 上，未下沉到 checker 本体。
6. **既有 apiConsumers 口径局限（未变）**：`unreferenced=60` 仍是静态字面量近似（health 的 `/api/v1/health` 误算、动态拼接路径未命中）。
7. **既有 D4 积压**：added 7 仍未入 protected（模型不写 `.self-upgrade/`，等 guardian `--apply`）。

---

## 收口结论

- 轮 23 选定**从未作为靶区**的 `services/code-review` 子系统：双清单 4 条主项全部落地（2 修复 + 1 增强 + 1 增强/巡检闸）**4/4 红→绿验收绿**（20 例新判据：C1 1 / C2 3 / C3 4 / C4 3，全量 3832 用例绿）。
- 关键收益：修掉**类型安全缓存跨审查陈旧**（假红/假绿）、**空审全绿**（空转假绿）、**`.json5` 假阻塞**三处真实质量缺陷；`scan-capabilities.mjs` 新增**导出级死导出巡检**（1179 → 19，含 3 个 protected 如实列出），把 v4 账本的「已写未接线」口径从文件级推进到导出级。
- 门禁：typecheck / build / 全量 **474 文件 1461 suites 3832 用例** / env 闸 / arch-drift / 行数棘轮 1204-1204 / 重锚 drift 0 / check-protected 0/10 / selfcheck 9/9 → 全绿 exit 0。
- D4：**0 protected 漂移**；added 7 提案给 guardian。
- 遗留：19 死导出清理另立单；MergeService 内存 checkpoint 另立单；`deadExports` / `apiConsumers` 均为静态近似；D-01..D-05 维持轮 21/22 裁决（无新证据不重开）。
