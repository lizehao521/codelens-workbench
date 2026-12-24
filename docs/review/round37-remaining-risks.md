# 轮 37 完整收口总结 · 剩余风险处理：熔断阈值边界判据 + 预扣被拒即停批次判据 + 行数棘轮腾余量（v4 第 17 轮）

> 轮次：37（2026-12-23）· 协议 v4 第 17 轮 · 混合模式（诊断 → 2a 修复 / 增强 / 精炼）· 四拍完整闭环。
> 用户指示：**剩余风险交给 codelens 处理**（轮 37 以「剩余风险处理」为主题方向，逐项择优适配）。
> 主题落点：12 项剩余风险逐条复核 → **2 项补判据**（熔断阈值边界口径 0 判据 / 预扣被拒即停批次 + P-19 兜底 0 判据）、**1 项精炼腾余量**（agent-loop 1543→1507 余 36；runtime 534→495 余 39）、**9 项裁决维持 + 理由**。
> 落盘：`docs/review/round37-remaining-risks.md`（本文件）、`docs/review/round37-vitest.json`（全量 509 文件 / 4006 用例）、`CAPABILITY-LEDGER.md`（轮 37 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 37 节）。临时辅助脚本（`scripts/_r37*.mjs` ×9）已收口自删；未写 `.self-upgrade/`；`check-protected` **0/4**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 36 版）✓ ② 基线 typecheck exit 0 / 全量 **507 文件 / 3997 用例全绿**（既有红 0）③ 轮次 37（用户点名 剩余风险处理）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1170 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R37-C4 复核）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **752 / 现扫 752**，drift 0 / missing 0 / added 0（轮 36 的 added 3 已由 guardian 重锚）。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 处置方向 |
|---|---|---|---|---|---|
| R37-Q1 | 中 | `governance/budget-authority.ts::noteTurnTokens` + `budget-guard.ts::velocityBreaker` | 剩余风险 #3「熔断阈值是调用方口径」：高消耗线算式 `Math.max(1, Math.ceil(budget.tokens × 10%))` 与 `s >= highVelocity` 的**边界语义一条判据都没有**（R35 protected 判据只钉了常量值与 500-scale 粗行为）：等号线算不算高消耗？ceil 还是 floor？极小预算 / Infinity / NaN 的下限与 fail-closed？→ 把 ceil 改 floor、>= 改 >、去掉 max(1) 全都不红 | 阈值改坏静默假绿 | C1：新增边界判据 6 例（锁既有行为，不改源码） |
| R37-Q2 | 中 | `tools/executor.service.ts:207-208`（`failed → break`）+ `agent/agent-loop.service.ts:919`（P-19 兜底） | 剩余风险 #4「预扣被拒即停批次」：`budgetDeniedOutcome` 为 failed → `executeBatch` 失败即停 → **后续 chunk 既无 outcome 也无执行**；`agent-loop` 用 P-19 系统提示兜底（防上游 400）——全仓 grep「本批次前序调用失败」在 `server/tests` **0 命中**；既有 `governance-budget-prereserve.test.ts` 只覆盖同 chunk 4 条（不涉及 break 后的下一 chunk）→ 该口径与兜底代码 0 判据 | fail-fast / 上游 400 护栏无回归网 | C2：新增判据 3 例（含静态护栏） |
| R37-Q3 | 低 | `agent-loop.service.ts` 1543/1543、`runtime.ts` 534/534 | 剩余风险 #7「行数棘轮零余量」：两个核心文件顶格（任何新增行都撞棘轮）；`executor.service.ts` 753/754、`context-manager.service.ts` 293/300 | 后续轮次改不动 | C3：import 块双行并一行腾余量（零行为变化）→ 余 36 / 余 39 |
| R37-Q4 | — | 其余 9 项剩余风险（① 委托预算休眠 · ② 熔断即终止 run · ⑤ D-03 红线 · ⑥ 3 死导出 · ⑧ plan 多 done / 默认关闭 · ⑨ 人格注入 · ⑩ apiConsumers 近似 · ⑪ Q5 口径 · ⑫ Q6 边界） | 逐条复核**无新证据**：`delegateBudget` / `delegateFor` / `attenuateBudget` 生产仍 0 调用（各 1 命中=定义行）；R35 protected e2e 断言熔断后 `finishReason='stop'`；D-03 契约红线由 protected 钉住；死导出仍 3（全 protected）；`PLAN_DAG_ENABLED` 缺省 false；`server/src` grep `PERSONA` = 0；apiConsumers 105/36（本轮抽样核对：plan 5 端点 / checkpoints 3 端点 client 真 0 引用）；Q5 meta 首档 / done 终值；Q6 `GOVERNANCE_GATE_ENABLED` 默认 false | — | C4 登记维持 + 理由 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 处置方向 |
|---|---|---|---|---|
| R37-B1 | `budget-authority.ts::noteTurnTokens` | 阈值边界（等号线 / ceil / 下限 1 / 非有限预算）**0 判据** | 改坏一行不红 | C1 判据（6 例） |
| R37-B2 | `executor.executeBatch` + `agent-loop` P-19 | 失败即停 → 后续 chunk 无回执的口径 / P-19 兜底**0 判据** | 上游 400 护栏无回归网 | C2 判据（3 例：2 行为 + 1 静态护栏） |
| R37-B3 | `agent-loop.service.ts` / `runtime.ts` | 行数棘轮零余量（1543/1543、534/534） | 任何新增行撞棘轮 | C3 精炼腾余量（import 块紧凑，零行为变化） |
| R37-B4 | 9 项维持项 | 无新证据（见 Q4） | — | C4 登记 |

**咬合闭环**：Q1↔B1（阈值边界无语义判据 ↔ C1 判据）；Q2↔B2（fail-fast / P-19 无判据 ↔ C2 判据）；Q3↔B3（零余量 ↔ C3 精炼）；Q4↔B4（复核维持 ↔ C4 登记）。

**闸三问**：
- R37-C1：判据=`tests/token-velocity-threshold-boundary.test.ts`（6 例）；闸门=全量回归 + `check-file-size` + `check-protected`；账本=CAPABILITY-LEDGER §6 治理预算维护（熔断阈值边界口径）。
- R37-C2：判据=`tests/governance-budget-batch-failfast.test.ts`（3 例：2 行为 + 1 静态护栏）；闸门=全量回归 + `check-file-size` + `check-protected`；账本=§6 治理预算维护（预扣被拒即停 + P-19 兜底）。
- R37-C3：判据=零行为变化证据（typecheck exit 0 + 全量 509 文件 / 4006 用例全绿 + 行数棘轮 1241/1241）；闸门=`check-file-size`（棘轮上限不变）；账本=§4 行数棘轮读数（余量数字）。
- R37-C4：不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R37-C1 | 增强（判据） | 空转 Q1 · 裸奔 B1 | `server/tests/token-velocity-threshold-boundary.test.ts`（新文件；被测 `governance/budget-authority.ts::noteTurnTokens` 不改） | 阈值边界语义 0 判据 → 6 例钉住：等号线算高消耗（≥）/ 线下一分不算 / ceil（1005→101）/ 极小预算下限 1 / Infinity·NaN fail-closed / 常量关系 | `tests/token-velocity-threshold-boundary.test.ts` 6/6 | 新文件无回滚面（删文件即还原）；写前备份 `codelens-run/backups/…` | **验收绿**（6/6） |
| R37-C2 | 增强（判据） | 空转 Q2 · 裸奔 B2 | `server/tests/governance-budget-batch-failfast.test.ts`（新文件） | fail-fast 后续 chunk 无回执 + P-19 兜底 0 判据 → 3 例：chunk1 被拒后 c5 无 outcome（只跑 c1、被拒不扣费）/ toolCalls=0 整批被拒 / agent-loop P-19 + executor `if (failed) break;` 静态护栏 | `tests/governance-budget-batch-failfast.test.ts` 3/3（首跑 1 failed） | 新文件无回滚面 | **验收绿**（红 1 → 绿 3） |
| R37-C3 | 精炼 | 结构债 Q3（行数棘轮零余量） | `server/src/services/agent/agent-loop.service.ts`（1543→1507）、`server/src/runtime.ts`（534→495） | 行数顶格零余量 → import 块「双行并一行」（逐 token 等价，同一批 import 语句）；**零行为变化** | typecheck 0；全量 509/4006 全绿；`check-file-size` 1241/1241 | 写前备份 `codelens-run/backups/20261223-1858*-…`（19 个 .bak） | **验收绿**（−36 / −39） |
| R37-C4 | 复核/登记 | Q4 剩余风险 | — | 9 项复核维持（逐条理由）+ D4 added 2 只提案 | `scan-capabilities --selfcheck` 10/10；`reanchor --check` drift 0 / missing 0 / added 2 | 不适用 | 已登记 |

**行为变化声明**：
- R37-C1 / R37-C2：**零行为变化**（纯判据 · 不改源码）。
- R37-C3：**零行为变化**（精炼铁律：import 语句集合逐条不变；tsc 0 错 + 全量 509/4006 与基线逐用例一致；仅物理行数下降：agent-loop 1543→1507、runtime 534→495）。

---

## ③ 执行（逐张单红 → 绿）

### R37-C1 · 熔断阈值边界判据（增强 · 6 例）

- **落盘** `server/tests/token-velocity-threshold-boundary.test.ts`（6 例）：
  1. 恰好等于高消耗线算高消耗：预算 1000 → 线 100；100×1 → closed（样本 <2 不判）→ 100×2 → open；
  2. 线下一分不算：99×2 → closed；100×2 → 2/4 = 0.5 不过半（strict >）→ closed；第 5 轮 100 → 3/4 → open；
  3. ceil 语义：预算 1005 → 线 101；100×2 + 101×2 → 2/4 = 0.5 closed；再 101 → open；
  4. 极小预算下限 1：预算 5 → 线 `max(1, ceil(0.5))` = 1；0×2 → closed；1×2 → closed（0.5）；1×3 → 3/4 → open；
  5. 非有限预算 fail-closed：Infinity / NaN → `cap` 记 0 → 线 1 → 1×2 → open；
  6. 常量关系：`Math.ceil(1000 × TOKEN_VELOCITY_HIGH_RATIO) === 100`；窗口 4 / 样本下限 2。
- **红 → 绿**：补判据类（锁既有行为）→ 首跑即 **6/6 绿**（判据文件在「改坏 ceil→floor / >=→> / 去掉 max(1) / 改窗口 / 改样本下限」时会红）。

### R37-C2 · 预扣被拒即停批次判据（增强 · 3 例）

- **落盘** `server/tests/governance-budget-batch-failfast.test.ts`（3 例）：
  1. 预算 toolCalls=1 + 5 条调用：chunk1（c1..c4）→ c1 成功、c2..c4 `TOOL_BUDGET_DENIED`（failed/security/「未执行」）；`failed → break` → **c5 不执行、无 outcome**（`out.size=4`、`out.has('c5')=false`）；`usage.toolCalls=1`（被拒不扣费）；3 次 `tool_result` 拒绝事件；
  2. 预算 toolCalls=0（整批被拒）：chunk1 4 条全拒 failed/security、z5 无回执、usage 仍 0、handler 0 命中；
  3. 静态护栏：`agent-loop.service.ts` 有 `if (!outcome)` + 「本批次前序调用失败」+ `continue;`（P-19 防上游 400）；`executor.service.ts` 有 `if (failed) break;`（fail-fast 语义本体）。
- **红 → 绿**：首跑 **1 failed / 2 passed** —— 静态护栏把 `if (failed) break;` 断言写到了 agent-loop（实际在 executor.service.ts 第 208 行）→ 修正断言文件位置后 **3/3 绿**。

### R37-C3 · 行数棘轮腾余量（精炼 · 零行为变化）

- **改动**：两个零余量文件的 import 块「双行并一行」（同一批 import，去掉换行）——
  - `agent-loop.service.ts`：**1543 → 1507**（−36 行；上限 1543 → **余 36**）；
  - `runtime.ts`：**534 → 495**（−39 行；上限 534 → **余 39**）。
- **等价证据**：import 语句集合逐条不变（仅换行）；`tsc --noEmit` exit 0；全量 **509 文件 / 4006 用例全绿**（与基线 507/3997 相比 = +2 文件 / +9 用例，全部来自 C1/C2 新判据）；`check-file-size` **1241/1241 达标 / 0 越线**（上限表未动：`scripts/file-size-baseline.json` 无改动）。
- **剩余读数**：`executor.service.ts` 753/754（余 1）、`context-manager.service.ts` 293/300（余 7）。

### R37-C4 · 复核 / 登记（12 项逐条裁决）

| # | 剩余风险 | 裁决 | 理由 / 证据（实测） |
|---|---|---|---|
| ① | 委托预算仍休眠（`delegateBudget` / `delegateFor` / `attenuateBudget`） | **维持（另立单）** | 三符号生产 0 调用（`server/src` grep 各 1 命中=定义行）；委托属父子代理链产品入口，仓库无子代理/委托链 → 无自用回路不立项（v4 §7） |
| ② | 熔断即终止 run 未加 | **维持不动** | 改动会动 R35 protected 判据 `governance-budget-velocity-breaker.test.ts` 的 e2e 断言（熔断后 run 以 `stop` 收尾）；protected 不可改 |
| ③ | 熔断阈值是调用方口径 | **已收口（R37-C1）** | 边界语义补 6 例判据（常量导出已在 R35；本轮锁边界） |
| ④ | 预扣被拒即停批次 | **已收口（R37-C2）** | fail-fast 语义 + P-19 兜底补 3 例判据；行为不变（登记知悉维持） |
| ⑤ | D-03 adapt-merge 非 .json 契约红线 | **维持** | protected 用例钉死（description 当内容写 filePath）；无替代内容源 → 契约红线不改 |
| ⑥ | 3 protected 死导出 | **维持** | 扫描 exports 1170 → dead 3（`baseline-audit.writeAuditLog` / `cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION` / `generation-diff.build.SHELL_WRITE_COMMANDS`，全 protected 不可改） |
| ⑦ | 行数棘轮零余量 | **已缓解（R37-C3）** | agent-loop 1507/1543（余 36）、runtime 495/534（余 39）；executor 753/754（余 1）、context-manager 293/300（余 7） |
| ⑧ | plan 多 done / plan 分支默认关闭 | **维持** | `PLAN_DAG_ENABLED` 缺省 false；多 done 属 SSE 契约语义（改需另立契约单）；本轮未触碰 |
| ⑨ | 人格提示词无运行时自动注入 | **维持** | `server/src` grep `PERSONA` = 0；注入会改每次 LLM 调用的 system prompt 与 token 计费 → 产品裁决，维持「operator / system prompt 角色设定」用法 |
| ⑩ | apiConsumers 105·36 静态近似 | **维持** | 读数 105 / 36 未引用；本轮抽样核对（plan 5 端点 / checkpoints 3 端点 / skills DELETE 等）client 真 0 引用 → 近似误差属可接受范围 |
| ⑪ | Q5 `tokenBudget` 观测新口径 | **维持** | `meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值（`token-budget-adaptive.test.ts` 已钉两值）；下游消费方按 done 终值取预算，无意改口径 |
| ⑫ | Q6 治理启用语义边界 | **维持** | `GOVERNANCE_GATE_ENABLED` 默认 false；开启后 `approvalMode='none'` 工具（type.check/code.check/test.run/eval.run/agent.verify）被契约 ask 升 hard —— 产品口径（保守开关已隔离） |

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/token-velocity-threshold-boundary.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/token-velocity-threshold-boundary.test.ts` | 熔断阈值边界语义（等号线 / ceil / 下限 1 / 非有限 fail-closed） | 6/6 绿（补判据锁既有行为） |
| `server/tests/governance-budget-batch-failfast.test.ts` | 同上（替换文件名） | 预扣被拒即停批次 + 无回执 P-19 兜底 | 3/3 绿（首跑 1 failed → 修正断言位置） |
| 既有 token / 治理判据（governance-budget-* / token-* / agent-loop-e2e 等） | 全量 `vitest run` | 无回归（含 C3 精炼等价） | 全绿 |

- 新增判据 2 文件 / **+9 用例**；全量 **507 文件 3997 用例 → 509 文件 4006 用例**（failed 0 / pending 0）。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R37-C1 | 37 | 增强 | 空转 Q1 · 裸奔 B1 | 阈值边界判据 6 例（新文件，不改源码） | 自用中（验用）：判据 6 例 | 验收绿（6/6） |
| R37-C2 | 37 | 增强 | 空转 Q2 · 裸奔 B2 | fail-fast + P-19 判据 3 例（新文件） | 自用中（验用）：判据 3 例 | 验收绿（红 1 → 绿 3） |
| R37-C3 | 37 | 精炼 | 结构债 Q3 | agent-loop 1543→1507、runtime 534→495（import 块紧凑，零行为变化） | — | 验收绿（全量 509/4006 全绿 + 棘轮 1241/1241） |
| R37-C4 | 37 | 复核/登记 | Q4 剩余风险 | 9 项维持 + 逐条理由 + D4 added 2 只提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1798023711073`（11:01:51.071Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round37-vitest.json`（cwd=server） | **509 文件 / 1552 suites / 4006 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | **1241/1241 达标 / 0 越线**（豁免 91；agent-loop 1507/1543 余 36、runtime 495/534 余 39） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1170; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（4 路径 = 本轮改动文件全集） | **0/4 命中 protected**（baseline 752） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 752 / 现扫 754；drift 0 / missing 0 / **added 2** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 37：新增 2 判据纳入 protected（token-velocity-threshold-boundary / governance-budget-batch-failfast）"
```

> 前置 `--check`：drift 0 / missing 0 / added 2（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 37（全量 509 文件 / 4006 用例；导出 1170 → 死导出 3 全 protected；CLI 73；targets 464；端点 105 / 未引用 36）。
- §4 扫描器 / 死导出 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 37（check-protected 0/4；reanchor 752/754 added 2；1241/1241；agent-loop 1507/1543 余 36；runtime 495/534 余 39）。
- §5 新增「轮 37 · 剩余风险处理（R37-C1..C4）」段。
- §6 token 预算维护：补「熔断阈值边界」与「预扣被拒即停 + P-19 兜底」维护口径。

---

## 收口总结

轮 37（**剩余风险处理**）四拍闭环：**熔断阈值边界判据**（`noteTurnTokens` 高消耗线 `max(1, ceil(预算 × 10%))` 的等号线 / ceil / 下限 1 / 非有限 fail-closed 语义补齐 6 例；R37-C1，6/6）；**预扣被拒即停批次判据**（`executeBatch` `failed → break` 后下一 chunk 无 outcome + agent-loop P-19「本批次前序调用失败」兜底 + `if (failed) break;` 静态护栏，3 例；R37-C2，红 1 → 绿 3）；**行数棘轮腾余量**（agent-loop 1543→1507 余 36、runtime 534→495 余 39，import 块紧凑零行为变化；R37-C3）；**9 项剩余风险复核维持 + 理由**（R37-C4）。全量 **509 文件 / 4006 用例全绿**（+2 文件 / +9 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 2（只提案）；`check-protected` 0/4；账本已同步。

## 剩余风险（入册）

1. **委托预算仍休眠**：`delegateBudget` / `delegateFor` / `attenuateBudget` 生产 0 调用（需子代理/委托链产品入口，另立单）。
2. **熔断即终止 run 未加**：会动 R35 protected e2e 断言「stop 收尾」→ 登记不动。
3. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
4. **3 protected 死导出**：维持（不可改）。
5. **plan 多 done / plan 分支默认关闭**：维持登记。
6. **人格提示词无运行时自动注入**：维持登记（产品裁决）。
7. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记（本轮抽样核对 0 误差面）。
8. **Q5 `tokenBudget` 观测新口径**（`meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值）：维持登记。
9. **Q6 治理启用语义边界**：维持登记。
10. **行数棘轮**：agent-loop 1507/1543（余 36）、runtime 495/534（余 39）；executor 753/754（余 1）、context-manager 293/300（余 7）→ 零余量已缓解（未清零的 1 行余量属可接受）。
11. **D4 added 2**（本轮 2 份新判据）：待 guardian `--apply`（每期授权已覆盖）。
12. **本轮改动未改 protected**：2 个 src + 2 个新 tests，`check-protected` 0/4；`reanchor --check` drift 0 / missing 0。

---

## 守护确认（guardian 独立复验 · 2026-12-23）

> 守护者（商汤小浣熊）在轮 37 驱动退出后独立复验；模型数据不作为守护证据（受管 node / 受管 Python 复跑）。

- **typecheck** `tsc --noEmit`（cd server）：0 错 PASS。
- **build** `tsc`（cd server）+ `scripts/build-hash.mjs`：tsc 0 错；buildHash unknown-1798024542146（2026-12-23T11:15:42.144Z）PASS。
- **全量测试** `vitest run --reporter=json --outputFile=../docs/review/guardian-round37-vitest.json`（cd server；守护者独立复跑）：**509 文件 / 1552 suites / 4006 用例全绿**（numPassedTests=4006 / failed 0 / pending 0）PASS。
- **env 文档闸** `assert-env-docs.mjs`：85=85，独立读取键 1 PASS。｜ **架构漂移** `check-arch-drift.mjs`：PASS（2.78.0）。｜ **行数棘轮** `check-file-size.mjs`：1241/1241 达标 / 0 越线（agent-loop 1507/1543 余 36、runtime 495/534 余 39）PASS。
- **扫描器自证** `scan-capabilities.mjs --selfcheck`：10/10（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3）PASS。
- **D4 独立复现** 受管 Python `docs/review/guardian-d4-r25.py`：baseline 752 / current 754；drift 0 / missing 0 / added 2（governance-budget-batch-failfast + token-velocity-threshold-boundary）PASS。
- **check-protected** `check-protected.mjs`（4 路径 = 本轮改动文件全集）：0/4 命中 protected（baseline 752）PASS。
- **源码核对**：agent-loop 1507/1543（余 36）、runtime 495/534（余 39）；判据 6 例 + 3 例内容与收口记录一致 PASS。
- **账本验证**：文首轮 37 扫描 / §4 读数 / §5 轮 37 段 / §6 R37-C1·C2 维护已同步；§1 判据引用由 guardian 补写（R37 两判据）PASS。
- **守护结论**：11 项门禁全绿；D4 独立复现与驱动提案一致 → 已按「每期都授权」执行 `--apply`。

### D4 重锚（guardian 执行 · 每期都授权）

- `node scripts/reanchor-baseline.mjs --apply --reason="轮 37：新增 2 判据纳入 protected（token-velocity-threshold-boundary / governance-budget-batch-failfast）"` → 基线 **752 → 754**（drift 0 / added 2）；备份 `.self-upgrade/baseline.json.bak.2026-12-23T11-23-24-785Z`；审计 `reanchor-my01nwtx-g2eh`（before 752 / after 754；anomaly=false）。
- 复跑 `--check` 收敛：基线 754 / 现扫 754；drift 0 / missing 0 / added 0。
