# 轮 31 完整闭环记录 · token 主题：自适应预算接通 + token 计量修复（v4 第 11 轮）

> 轮次：31（2026-12-23）· 协议 v4 第 11 轮 · 混合模式（诊断 → 2a 修复 / 增强）· 四拍完整闭环。
> 用户指示：「把剩下的交给 codelens 进行，提示词内容再推进一轮，以 token 为主题方向，你还是负责记录」+ 已授权自动审批。
> 主题方向：**token**（token 预算 / 计量 / 上限 / 自适应扩展 / `AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only（E-02）/ `tokenBudgetMax/Step` 无读取方 / usage 统计面）+ 承接剩余风险入册项复核。
> 落盘：`docs/review/round31-token.md`（本文件）、`docs/review/round31-vitest.json`（全量报告 493 文件 / 3938 用例）、`CAPABILITY-LEDGER.md`（轮 31 更新）。
> 临时辅助（搜索 / 切片 / 行数 / 拷贝 / 账本补丁）全部自删；未写 `.self-upgrade/`；`check-protected` **0/7**。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md` ✓（轮 30 版）② 基线：typecheck ✓ / build ✓ / 全量 **490 文件 / 3925 用例全绿**（既有红 0）③ 轮次：31（用户点名 token 主题）④ 模式：混合（诊断 → 2a 修复 / 增强）⑤ 四拍 ⑥ 收尾。
**能力账本巡检**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线巡检 463 目标；端点 105 / 未引用 36；导出 1162 → 死导出 **3**（全 protected））→ 无新「已写未接线 / 零引用」可立接线单（结论并入 R31-C4）。
**D4 体检**：`reanchor-baseline.mjs --check` → **基线 735 / 现扫 735，drift 0 / missing 0 / added 0**（guardian 已把轮 29-30 的 8 个新增判据重锚入 protected —— 本轮开工状态已收敛）。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R31-Q1 | 中 | `services/agent/loop-budget.ts`（`tokenBudgetMax` / `tokenBudgetStep`）+ `agent-loop.service.ts:598-606` + `config/env.ts:84` | **E-02 印证**：`AGENT_TOKEN_BUDGET_MAX_FACTOR` → `budget.tokenBudgetMax / tokenBudgetStep` **写入后 0 读取方**（`--refs`：仅 config 与赋值两处）；README 第 85 行却写「自适应硬顶系数（上下文窗口 × N）」→ 配置是假配置 | 文档承诺 > 实现：用户配了 max factor 无任何效果；「自适应扩展」永远不发生 | C1：`extendTokenBudget` 纯函数 + 主循环调用 + 判据 |
| R31-Q2 | 中 | `agent-loop.service.ts:493` · `runPlanBranch` host `insertMessage` | plan 模式逐交付物 user 消息只 `messages.insert`，**漏 `sessions.bumpCounters`**（主入口 464 行有）→ `sessions.message_count` / `total_tokens` 少记每条交付物（实测 2 交付物：message_count=3，messages 真实 5 行）；连带 `maybeUpdateSummary` 水位偏低 | token 计量面撒谎：会话统计 / 摘要水位失真 | C2：同款 bumpCounters（同行内补，零增行） |
| R31-Q3 | 低 | `services/agent/token-estimator.ts:17-29` | `estimateTextTokens` 的 CJK 区段只覆盖 BMP；**CJK 扩展 B–G（U+20000 起）被算作 Latin**（4 码元÷4 = 1 token 换 2 个汉字 → 低估 4×）；`latin = text.length - cjk` 在扩展区还把代理对另一半当 Latin | 占用率（压缩触发）与裁剪预算被低估；context 溢出风险 | C3：补 SIP/CIP 区段 + `cjkUnits` 按码元扣 |
| R31-Q4 | 低 | `services/tools/observation-render.ts` · `clipToTokenBudget` | 二分按 UTF-16 码元切，**切点可落在代理对中间** → 返回串以孤立高代理收尾（实测 `'a𠀀a'` 预算 1 在 C3 estimator 下返回 `'a'` + U+D800） | 无效 UTF-16 串进 observation / JSON（替换符 / 上游报错） | C3：切点遇高代理后退一码元 |
| R31-Q5 | — | 剩余风险入册项（D-02 治理层休眠 / D-03 adapt-merge 契约红线 / 3 protected 死导出 / 行数棘轮零余量 / plan 多 done / plan 默认关闭 / 人格提示词无运行时注入 / apiConsumers 近似） | 复核**无新证据**；`tokenBudgetMax/Step`（E-02）本轮结算 | — | C4 登记 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R31-B1 | `loop-budget.ts` | `tokenBudgetMax` / `tokenBudgetStep` 字段**零判据**（`loop-budget.test.ts` 只测常量 / retry / checkTermination / abort / 硬闸） | 自适应扩展行为无任何网 | C1 判据（纯函数 5 + e2e 2） |
| R31-B2 | `agent-loop.service.ts` 主循环 | 预算扩展接线点无端到端判据：`done.tokenBudget` 是否随用量上调从未被断言 | 接线假活无法发现 | C1 e2e（FakeLlm 用量越档 → done.tokenBudget） |
| R31-B3 | plan 分支 | plan 模式 token / 消息计数（`sessions` 计数器）无判据 | 计量缺口可长期潜伏 | C2 判据（sessions vs messages 对账） |
| R31-B4 | `token-estimator.ts` / `observation-render.ts` | 非 BMP 字符计量与裁剪切点无判据（`output-governance` 只测 BMP CJK / Latin） | 低估与孤立代理无人拦 | C3 判据（5 例） |

**咬合闭环**：Q1↔B1/B2（假配置 ↔ 零判据 ↔ 无端到端）、Q2↔B3（计量漏记 ↔ 无对账判据）、Q3/Q4↔B4（非 BMP 计量 ↔ 无判据）、Q5↔巡检（无新接线单 → 登记）。
**闸三问**：R31-C1 判据=`token-budget-adaptive.test.ts`（7 例）；闸门=主循环每轮调用 + 全量回归 + `check-file-size`；账本=CAPABILITY-LEDGER §5 轮 31 段 + §6 `token 预算维护`。R31-C2 判据=`plan-unit-message-accounting.test.ts`（1 例）；闸门=全量回归；账本=§6 `plan 模式计数维护`。R31-C3 判据=`token-metering-nonbmp.test.ts`（5 例）；闸门=全量回归；账本=§6 `token 计量维护`。R31-C4 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R31-C1 | 增强（接线 · E-02） | 空转 Q1 / 裸奔 B1·B2 | `services/agent/loop-budget.ts` + `agent-loop.service.ts`（主循环） | `tokenBudgetMax/Step` 写-only → `extendTokenBudget(budget, used)` 纯函数 + 循环每轮调用：用量 ≥ 软预算且 < 软上限 → 按 step 上调一档（封顶）；**不新增停止条件** | `tests/token-budget-adaptive.test.ts` 7 例（纯函数 5 + e2e 2） | 写前备份 `codelens-run/backups/20261223-132447…loop-budget.ts.bak` / `…132510…agent-loop.service.ts.bak` | 验收绿 |
| R31-C2 | 修复 | 空转 Q2 / 裸奔 B3 | `agent-loop.service.ts:493` plan 分支 host.insertMessage | unit user 消息漏 `bumpCounters` → 补 `this.deps.sessions.bumpCounters(session.id, 1, m.tokens)`（同一行内，零增行） | `tests/plan-unit-message-accounting.test.ts` 1 例（sessions 计数 = messages 真实值） | `…132533…agent-loop.service.ts.bak` | 验收绿 |
| R31-C3 | 增强 | 空转 Q3·Q4 / 裸奔 B4 | `services/agent/token-estimator.ts` + `services/tools/observation-render.ts` | SIP/CIP 汉字按 Latin 低估 4×；裁剪切代理对 → 补区段 + `cjkUnits` 码元扣减 + 切点避高代理 | `tests/token-metering-nonbmp.test.ts` 5 例 | `…132545…token-estimator.ts.bak` / `…132551…observation-render.ts.bak` | 验收绿 |
| R31-C4 | 复核/登记 | 剩余风险 | — | 复核 D-02 治理层休眠 / D-03 adapt-merge 红线 / 3 protected 死导出 / 行数棘轮零余量 / plan 多 done / plan 默认关闭 / 人格提示词无运行时注入 / apiConsumers 静态近似 → 全部维持；D4 已收敛（735 / drift 0 / added 3 只提案） | 扫描器 `--selfcheck` 10/10；`reanchor-baseline --check` drift 0 | 不适用（只读） | 已登记 |

> 行为变化声明（R31-C1）：默认 `AGENT_TOKEN_BUDGET_FACTOR=2` / `MAX_FACTOR=4` → 首档 2×cw，用量触达后按 cw 步长上调至 4×cw 封顶。影响面仅「观测 / 判据分母」：`meta`/`done` 的 `tokenBudget`、预算降档比例（默认关闭）、judge `budget.efficiency` 分母（只会更宽松，不产生新 fail）。**不新增任何停止条件**（历史「预算最大」语义不变：只认 abort 与显式硬闸）。

---

## ③ 执行（逐张单红 → 绿）

- **R31-C1**：`loop-budget.ts` 新增 `extendTokenBudget`（189 行，+23；边界：max 缺省/非有限、`tokenBudget >= max`、`step<=0`、用量未到 → false；到顶封顶）；`agent-loop.service.ts` 同线加 import（`deriveTokenBudget, extendTokenBudget,`）+ 主循环 3 行（`usedNow` / `extendTokenBudget` / `checkTermination(budget, usedNow)`），并移除 2 行纯空白行保持 **1543/1543 零净增**。判据首跑（改前备份回滚）**2 failed（expected 1280 to be 2560）** → 修复后 **7/7 绿**（纯函数 5 + e2e 2：`withTinyBudget` factor 0.01 / max 0.02 → 1280/2560；meta.tokenBudget=1280、done.tokenBudget=2560；超限用量封顶 2560）。
- **R31-C2**：`agent-loop.service.ts:493` 的 `insertMessage` 同行内改为「insert → bumpCounters → return」；判据首跑（回滚至 132533 备份）**1 failed（expected 3 to be 5）** → 修复后 1/1 绿。
- **R31-C3**：`token-estimator.ts` 增加 SIP（0x20000–0x2FA1F）/ CIP（0x30000–0x3134F）区段 + `cjkUnits` 码元扣减；`observation-render.ts` `clipToTokenBudget` 切点遇高代理后退一码元。判据首跑（回滚两文件）**2 failed（1≠2；`a𠀀a`）**；再只回滚 observation-render 验证「新 estimator + 旧 clip」→ **1 failed（'a' + 孤立代理 U+D800）** → 两处都修复后 **5/5 绿**。
- **R31-C4**：D4 体检（735 / drift 0 / missing 0 / added 0 → 本轮新增 3 判据文件后 added 3，只提案）；`check-protected` 7 路径 **0/7**；`reanchor-baseline --check` drift 0 / missing 0 / added 3。
- 新增判据 3 文件 / +13 用例（`token-budget-adaptive` 7、`plan-unit-message-accounting` 1、`token-metering-nonbmp` 5）；全量 490/3925 → **493/3938**。

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R31-C1 | 31 | 增强（接线） | 空转 Q1 / 裸奔 B1·B2 | `extendTokenBudget` + 主循环接线；E-02 结算（写-only → 真消费） | — | 验收绿（7/7） |
| R31-C2 | 31 | 修复 | 空转 Q2 / 裸奔 B3 | plan 分支 unit user 消息补 `bumpCounters` | — | 验收绿（1/1，红 3≠5） |
| R31-C3 | 31 | 增强 | 空转 Q3·Q4 / 裸奔 B4 | 非 BMP 汉字计量 + 裁剪切点避代理对 | — | 验收绿（5/5，红 2→绿 5） |
| R31-C4 | 31 | 复核/登记 | 剩余风险 | D-02/D-03 等维持；D4 提案 added 3 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `tsc` + `node ../scripts/build-hash.mjs`（cwd=server） | 0 错；buildHash `unknown-1798003796771`（05:29:56Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round31-vitest.json` | **493 文件 / 1507 suites / 3938 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1224/1224 达标 / 0 越线（豁免 91；agent-loop 1543/1543 零净增） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（exports=1163; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（7 路径） | **0/7 命中 protected**（baseline 735） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 735 / 现扫 738；drift 0 / missing 0 / added 3 | 0 |

### D4 重锚提案（模型只提案；guardian 执行）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 31：新增 3 判据纳入 protected（token-budget-adaptive / plan-unit-message-accounting / token-metering-nonbmp）"
```

> 前置 `--check`：drift 0 / missing 0 / added 3（全为本轮新增判据文件）。`--apply` 待用户/守护者执行。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」：轮 31（token 主题后）· 导出 1163 → 死导出 3（全 protected）· 全量 493 文件 / 3938 用例。
- §4 扫描器 / 死导出巡检读数更新（1163 → 3；`extendTokenBudget` 已接线）。
- §5 新增「token 主题：自适应预算接通 + 计量修复（轮 31 · R31-C1..C4）」段。
- §6 新增三条维护口径：token 预算（`extendTokenBudget` 是软预算唯一扩展入口，不得变停止条件）、token 计量（SIP/CIP 区段 + 码元扣减 + 裁剪切点避代理对）、plan 模式计数（`host.insertMessage` 必须 `bumpCounters`）。

## 收口总结

轮 31（token 主题）四拍闭环：把 E-02（`AGENT_TOKEN_BUDGET_MAX_FACTOR` 写-only）从「登记」结算为**真消费**——`extendTokenBudget` 纯函数 + 主循环接线，`tokenBudgetMax/Step` 终于有读取方（行为只放宽观测/判据分母，不新增停止条件）；修掉 plan 模式 unit user 消息漏记 `sessions.message_count/total_tokens`（计量面）；补齐非 BMP 汉字的 token 计量（扩展区 4× 低估）与 `clipToTokenBudget` 的代理对切点（孤立代理）。全量 **493 文件 / 3938 用例全绿**（+3 文件 / +13 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 3（只提案）；`check-protected` 0/7；账本已同步。

## 剩余风险（入册）

1. **D-02 治理层默认休眠**（`gateFor()` 未签契约 → undefined）：维持（产品裁决项，无新证据）。
2. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
3. **3 protected 死导出**：维持（不可改）。
4. **行数棘轮零余量**：`agent-loop.service.ts` 1543/1543（本轮零净增）、`runtime.ts` 534/534、`mcp-manager.service.ts` 358/358。
5. **plan 多 done 事件 / plan 分支默认关闭**：维持登记。
6. **人格提示词无运行时自动注入**：维持登记（`PERSONA-CODELENS-V1.md` 为使用面，人工/开工读）。
7. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
8. **D4 added 3**（本轮新判据）：待 guardian `--apply`。
9. **预算观测新口径**：`done.tokenBudget` 现在可能大于首档（自适应上调）；下游若有按首档值做比的消费方需知悉（`budget.efficiency` 分母随之放宽，只会更宽松）。
