# 轮 34 完整闭环记录 · token + 治理主题：治理预算面收口（账本空闲淘汰 + 执行前原子预扣 + 策略拒绝归类）（v4 第 14 轮）

> 轮次：34（2026-12-23）· 协议 v4 第 14 轮 · 混合模式（诊断 → 2a 修复 / 精炼 / 增强）· 四拍完整闭环。
> 用户指示：32-36 五轮以 **token、治理** 为主题方向（每期授权自动推进 + 守护记录 + D4 新增判据重锚）。
> 主题落点：轮 33 剩余风险 #2（预算账本 `ledgers` 无淘汰 → 内存只增不减）与 #3（gate 快照预检后结算 → 并发超发窗口）→ 本轮结算；另抓 gateway 策略拒绝假归因（`BUDGET_DENIED` / `CONTRACT_DENIED` → `invalid_args`）。
> 落盘：`docs/review/round34-token-governance.md`（本文件）、`docs/review/round34-vitest.json`（全量）、`CAPABILITY-LEDGER.md`（轮 34 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 34 节）。临时辅助脚本已全部自删｜未写 `.self-upgrade/`｜`check-protected` **0/9**。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 33 版）✓ ② 基线 typecheck exit 0 / 全量 **497 文件 / 3957 用例全绿**（既有红 0）③ 轮次 34（用户点名 token、治理）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1166 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（并入 R34-C5）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **742 / 现扫 742**，drift 0 / missing 0 / added 0。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R34-Q1 | 中 | `services/governance/budget-authority.ts` `ledgers`（轮 33 剩余风险 #2） | `issueBudget` 后 `ledgers.delete` 0 命中、无 TTL / 上限 → 开关开启的长驻进程随会话数线性增长；`touchedAt` / `pruneIdle` 不存在 | 内存泄漏（治理启用后可达） | C1：`touchedAt` 七活动续期 + `pruneIdle(ttl)` + `ensureSessionBudget` 生产调用点（TTL 24h） |
| R34-Q2 | 中 | `services/tools/executor.service.ts` `executeBatch`（轮 33 剩余风险 #3） | 结算是「执行后」：gateway `applyBudgetGate` 只是 usage 快照预检，4 并发 chunk 内多条调用各自通过同一快照，然后才 `reserve`（返回 null 被静默丢弃）→ 预算 toolCalls=2 时 4 条并发可以全跑 | 预算闸被并发绕过的超发窗口（假绿：看似有闸） | C2：执行前原子预扣 `reserveForTool` → 被拒则不执行（`TOOL_BUDGET_DENIED`）；移除执行后 reserve |
| R34-Q3 | 中 | `services/agent/call-resolver.ts:237` + `approval.service.ts:354,368` | gateway 策略拒绝 `BUDGET_DENIED` / `CONTRACT_DENIED` 被映射为 `invalid_args`（`TOOL_INVALID_ARGS`）→ 模型收到「参数不合法…请修正参数后重试」的假归因观察；`GatewayVerdict` false 分支类型缺 `CONTRACT_DENIED`（`as GatewayVerdict` 强转掩盖） | 假归因 / 误导重试（治理启用后可达） | C3：策略拒绝统一归 `security` + 专属 code + 按来源分写观察语；类型补 `CONTRACT_DENIED` |
| R34-Q4 | 低 | `governance/budget-authority.ts:13-16` | 3 个未用导入（`isExhausted` / `usageRatio` / `DEGRADE_RATIO`）只出现在 import 行（0 代码引用） | 噪声 / 误导读代码者 | C4：精炼删 3 个未用导入（零行为变化） |
| R34-Q5 | — | 剩余风险入册项（熔断 / 委托休眠 · D-03 红线 · 3 protected 死导出 · 行数棘轮零余量 · plan 多 done · plan 分支默认关闭 · 人格注入 · apiConsumers 105·36 近似 · Q5 口径 · Q6 语义边界） | 复核**无新证据**（读数与轮 33 一致） | — | C5 登记维持 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| R34-B1 | `budget-authority.ts` | 无 `touchedAt` / `pruneIdle`：淘汰缺口无任何判据 | 修复后无回归保护 | C1 判据（TTL / 只清空闲 / fail-closed / 六活动续期 / ensureSessionBudget） |
| R34-B2 | `executor.service.ts` `executeBatch` | 并发窗口无判据（预算 toolCalls=2、4 条并发 → 旧实现 4 条全跑但 usage 只记 2） | 超发无法被发现 | C2 判据（4 并发只放行 2 / 执行时已扣费 / 兼容路径） |
| R34-B3 | `call-resolver.ts` / `approval.service.ts` revise | 无 BUDGET/CONTRACT 拒绝的 errorKind / code / 观察语判据 | 假归因回归 | C3 判据（BUDGET + CONTRACT + INVALID_ARGS 回归） |
| R34-B4 | `budget-authority.ts` | 无 `reserveForTool`：执行侧缺「有账本才预扣、无账本放行」的单一原子口 | — | C2 落码 |

**咬合闭环**：Q1↔B1、Q2↔B2/B4、Q3↔B3、Q4↔精炼、Q5↔巡检入册。
**闸三问**：R34-C1 判据=`tests/governance-budget-ledger-eviction.test.ts`（5 例）；闸门=全量回归 + `check-file-size`；账本=CAPABILITY-LEDGER §1 治理行 + §5 轮 34 段 + §6 治理预算维护。R34-C2 判据=`tests/governance-budget-prereserve.test.ts`（4 例）；闸门=全量回归 + `check-file-size`（executor 754→743）；账本=同上。R34-C3 判据=`tests/governance-denial-mapping.test.ts`（3 例）；闸门=全量回归 + `check-file-size`（call-resolver 450→445）；账本=§5 轮 34 段。R34-C4 不适用 · 理由：纯未用导入清理（零行为变化，无新闸）。R34-C5 不适用 · 理由：只做复核登记（无代码）。

---

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R34-C1 | 增强 | 空转 Q1 / 裸奔 B1 | `governance/budget-authority.ts`、`governance/session-governance.ts` | `ledgers` 只增不删 → `touchedAt`（签发 / reserve / probe / recordVelocity / trip / clearWindow / delegateBudget 七处续期）+ `pruneIdle(maxIdleMs)` + `BUDGET_LEDGER_IDLE_TTL_MS=24h` + `ensureSessionBudget` 开启时先 prune（生产调用点 = prepareRun 每次 run 装配） | `tests/governance-budget-ledger-eviction.test.ts` 5 例 | 写前备份 `codelens-run/backups/20261223-160635…bak` | 验收绿 |
| R34-C2 | 修复 | 空转 Q2 / 裸奔 B2/B4 | `governance/budget-authority.ts`（`reserveForTool`）、`tools/executor.service.ts`（`executeBatch` + `budgetDeniedOutcome`） | gateway 快照预检后执行、执行后 reserve（并发超发窗口）→ 执行前原子预扣；被拒 → 不执行 + failed/security/`TOOL_BUDGET_DENIED` 落账；移除执行后 reserve | `tests/governance-budget-prereserve.test.ts` 4 例 | 写前备份（executor `…160703…bak`） | 验收绿 |
| R34-C3 | 修复 | 空转 Q3 / 裸奔 B3 | `agent/call-resolver.ts`、`agent/approval.service.ts`、`tools/security-gateway.ts`（类型） | BUDGET/CONTRACT 拒绝落 invalid_args → policy `security` + `TOOL_${gate.code}` + 观察语按来源分写；`GatewayVerdict` 补 `CONTRACT_DENIED` | `tests/governance-denial-mapping.test.ts` 3 例 | 写前备份（call-resolver `…160745…bak`） | 验收绿 |
| R34-C4 | 精炼 | 空转 Q4 | `governance/budget-authority.ts` | 3 个未用导入（`isExhausted` / `usageRatio` / `DEGRADE_RATIO`）→ 删（零行为变化） | 全量回归 + typecheck | 同上 | 验收绿 |
| R34-C5 | 复核/登记 | 剩余风险 | — | 复核维持 + D4 added 3 只提案 | 扫描器 `--selfcheck` 10/10；`reanchor --check` drift 0 | 不适用 | 已登记 |

> **行为变化声明（R34-C1）**：仅在 `GOVERNANCE_BUDGET_ENABLED` 开启时经 `ensureSessionBudget` 触发 `pruneIdle(24h)`；空闲 >24h 的账本被清（下次 run 重签，用量从 0 起 = 与契约 24h 过期同口径）；开关默认关 → 行为逐字不变。
> **行为变化声明（R34-C2）**：开关开启且有账本时，结算点在执行前（预扣）；预扣被拒的调用不执行（旧实现是执行后 reserve 静默 null）。开关默认关 / 未签发会话 / 未注入权威 → 行为逐字不变（`reserveForTool` 未签发返回 true 不建账本）。
> **行为变化声明（R34-C3）**：仅 gateway 策略拒绝（BUDGET / CONTRACT）的 errorKind / code / 观察语变化（此前误归 invalid_args）；SECURITY / INVALID_ARGS 路径逐字不变。

---

## ③ 执行（逐张单红 → 绿）

### R34-C1 · 预算账本空闲淘汰（增强）

- **红（判据先行）**：`tests/governance-budget-ledger-eviction.test.ts` 首跑 **5 failed**（`BUDGET_LEDGER_IDLE_TTL_MS` undefined / `ba.pruneIdle is not a function` ×3 / ensureSessionBudget 后 `hasBudget('old')` 仍 true）。
- **落码**：
  - `budget-authority.ts`：`Ledger` 加 `touchedAt`；`issueBudget` 初始化；`reserve` / `probe` / `recordVelocity` / `clearWindow` / `trip` / `delegateBudget` 六处活动续期（+ 签发 = 七处）；新增 `pruneIdle(maxIdleMs)`（`!Number.isFinite || < 0 → 0` fail-closed；`now - touchedAt > maxIdleMs` 才删；返回清理条数）。
  - `session-governance.ts`：`BUDGET_LEDGER_IDLE_TTL_MS = 24 * 60 * 60 * 1000`；`ensureSessionBudget` 开启分支先 `pruneIdle(BUDGET_LEDGER_IDLE_TTL_MS)` 再 hasBudget/issue。
- **绿**：**5/5**。

### R34-C2 · 执行前原子预扣（修复）

- **红**：`tests/governance-budget-prereserve.test.ts` 首跑 **3 failed**（`ba.reserveForTool is not a function` / 4 并发 4 条全跑、usage 仅 2 / handler 内 usage 0≠1）；兼容用例首跑即绿。
- **落码**：
  - `budget-authority.ts`：`reserveForTool(sessionId, toolName, args)` —— 未签发 → true（不建账本）；已签发 → 串行 `reserve(sessionId, budgetToSpend(toolName,args))` 是否非 null。
  - `executor.service.ts`：`executeBatch` chunk 内 `Promise.all(chunk.map(async (item) => (await this.deps.budgetAuthority?.reserveForTool(...)) === false ? this.budgetDeniedOutcome(item) : this.executeOne(item, signal)))`；新增 `budgetDeniedOutcome`（`markFinished failed/security` + SSE `tool_result` / `TOOL_BUDGET_DENIED` / 观察语「未执行…请勿重试同一工具」）；删执行后 `reserve`；import 改回 `type { BudgetAuthority }`。
  - 行数：763 → **743**（≤754）：紧凑 `runAndRecord` / `runHandler` / `recordSuccess` 三个签名行。
- **绿**：**4/4**。

### R34-C3 · 策略拒绝归类（修复）

- **红**：`tests/governance-denial-mapping.test.ts` 首跑 **2 failed**（BUDGET/CONTRACT 的 errorKind invalid_args + 观察语「参数不合法」）；INVALID_ARGS 回归用例首跑即绿。中途一次 **tsc 红**：`TS2367`（`'INVALID_ARGS'` 与 `'CONTRACT_DENIED'` 无交集）→ `security-gateway.ts` `GatewayVerdict` false 分支补 `'CONTRACT_DENIED'` → tsc exit 0。
- **落码**：
  - `call-resolver.ts`：`const kind = gate.code === 'INVALID_ARGS' ? 'invalid_args' : 'security'; const code = gate.code === 'INVALID_ARGS' ? 'TOOL_INVALID_ARGS' : \`TOOL_${gate.code}\`;` 观察语按 `SECURITY_DENIED` / `BUDGET_DENIED` / `CONTRACT_DENIED` / 其余四分支；`insertSynthetic` 调用紧凑为 1 行（450 → **445** 行 ≤450）。
  - `approval.service.ts`：`revise` 同款 `deniedKind` / `deniedCode`（478/488 行）。
  - `security-gateway.ts`：`GatewayVerdict` false 分支 `'INVALID_ARGS' | 'SECURITY_DENIED' | 'BUDGET_DENIED' | 'CONTRACT_DENIED'`。
- **绿**：**3/3**。

### R34-C4 · 未用导入精炼（精炼）

- `budget-authority.ts` import 删 `isExhausted` / `usageRatio` / `DEGRADE_RATIO`（0 代码引用；零行为变化）。typecheck exit 0；全量绿。

### R34-C5 · 复核 / 登记

- `scan-capabilities --selfcheck` **10/10**（exports **1167**（+1 `BUDGET_LEDGER_IDLE_TTL_MS`）/ dead **3** 全 protected）；`reanchor --check` 基线 742 / 现扫 745，drift 0 / missing 0 / added **3**（= 本轮 3 个新判据文件，只提案）；`check-protected` 9 路径 **0/9**。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/governance-budget-ledger-eviction.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-ledger-eviction.test.ts` | 钉住账本空闲淘汰（TTL 24h / 只清空闲 / fail-closed / 六活动续期 / ensureSessionBudget 生产调用点） | 5/5 绿；首跑 5 failed → 绿 |
| `server/tests/governance-budget-prereserve.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-budget-prereserve.test.ts` | 钉住执行前原子预扣（reserveForTool / 4 并发只放行预算内 2 条 / 执行时已扣费 / 拒绝形态 / 兼容） | 4/4 绿；首跑 3 failed → 绿 |
| `server/tests/governance-denial-mapping.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/governance-denial-mapping.test.ts` | 钉住策略拒绝归类（BUDGET / CONTRACT → security + 专属 code；INVALID_ARGS 回归） | 3/3 绿；首跑 2 failed → 绿 |
| 既有治理 / 计量判据 | 全量 `vitest run` | 无回归（含 protected 的 `governance-budget-enablement`（5 例）/ `governance-budget` / `token-accounting-rewind`） | 全绿 |

- 新增判据 3 文件 / +12 用例；全量 **497 文件 3957 用例 → 500 文件 3969 用例**（failed 0 / pending 0）。
- 辅助脚本（`r34-find` / `r34-slice` / `r34-tail` / `r34-copy` / `r34-clean` / `r34-saved/` / `r34-pairs.json` / `r34-apply.mjs`）已全部自删；账本改写走「配对 JSON + 唯一命中断言 + 写前备份（`codelens-run/backups/2026-12-23T08-19-18-408Z__CAPABILITY-LEDGER.md.bak`、`…__RSI-REVIEW-LOG-NEW.md.bak`）」。

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R34-C1 | 34 | 增强 | 空转 Q1 · 裸奔 B1 | `touchedAt` + `pruneIdle` + TTL 24h + `ensureSessionBudget` 生产调用点 | 自用中（验用）：判据 5 例 | 验收绿（红 5 → 绿 5） |
| R34-C2 | 34 | 修复 | 空转 Q2 · 裸奔 B2/B4 | `reserveForTool` 执行前原子预扣 + `budgetDeniedOutcome` + 删执行后 reserve | 自用中（验用）：判据 4 例 | 验收绿（红 3 → 绿 4） |
| R34-C3 | 34 | 修复 | 空转 Q3 · 裸奔 B3 | BUDGET/CONTRACT → policy security + 专属 code + 观察语；类型补 `CONTRACT_DENIED` | 自用中（验用）：判据 3 例 | 验收绿（红 2 → 绿 3） |
| R34-C4 | 34 | 精炼 | 空转 Q4 | 删 3 个未用导入（零行为变化） | — | 验收绿（全量回归） |
| R34-C5 | 34 | 复核/登记 | 剩余风险 | 维持 + D4 added 3 只提案 | — | 已登记 |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `tsc` + `node ../scripts/build-hash.mjs`（cwd=server，等价 `npm run build --prefix server`） | 0 错；buildHash `unknown-1798013815309`（08:16:55Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round34-vitest.json` | **500 文件 / 1530 suites / 3969 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | **85=85**，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1232/1232 达标 / 0 越线（豁免 91；executor 743/754、call-resolver 445/450、approval.service 478/488） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1167; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（9 路径） | **0/9 命中 protected**（baseline 742） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 742 / 现扫 745；drift 0 / missing 0 / added **3** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 34：新增 3 判据纳入 protected（governance-budget-ledger-eviction / governance-budget-prereserve / governance-denial-mapping）"
```

> 前置 `--check`：drift 0 / missing 0 / added 3（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 34：导出 **1167**（+1：`BUDGET_LEDGER_IDLE_TTL_MS`）→ 死导出 3（全 protected）；全量 500 文件 / 3969 用例。
- §1 治理层行：生产调用点改为「`executor.executeBatch` 执行前 `reserveForTool` 原子预扣（R34-C2；被拒 → 不执行 + `TOOL_BUDGET_DENIED`）+ `ensureSessionBudget` 开启时 `pruneIdle(24h)`（R34-C1）」；自用证据补 3 个 R34 判据（5 + 4 + 3 例）；状态改「契约面 + 预算面（执行前原子预扣）已启用（默认关）；账本空闲 TTL 24h 淘汰；策略拒绝统一 security；熔断 / 委托面仍休眠」。
- §4 扫描器 / 死导出 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 34（check-protected 0/9；reanchor 742/745 added 3；1229→1232 达标）。
- §5 新增「轮 34 · 治理预算面收口（R34-C1..C5）」段；裁决登记改「轮 22/23/24/25/26/30/31/32/33/34 复核 → 维持」并补 `docs/review/round34-token-governance.md` 索引。
- §6 治理预算启用维护行改写：`reserveForTool` 是唯一结算点（不得回退到执行后 reserve）；`ensureSessionBudget` 顺带 `pruneIdle`；策略拒绝一律 `security` + 专属 code。

## 收口总结

轮 34（token + 治理主题）四拍闭环：**预算账本空闲淘汰**（`touchedAt` 七处续期 + `pruneIdle` + TTL 24h + `ensureSessionBudget` 生产调用点，R34-C1）；**执行前原子预扣**（`reserveForTool` + `executeBatch` 预扣被拒不执行 + `TOOL_BUDGET_DENIED`，关闭 4 并发超发窗口，R34-C2）；**策略拒绝归类修复**（BUDGET/CONTRACT 从 invalid_args 改归 policy security + 专属 code + 按来源分写观察语；`GatewayVerdict` 类型补 `CONTRACT_DENIED`，R34-C3）；**未用导入精炼**（R34-C4）。全量 **500 文件 / 3969 用例全绿**（+3 文件 / +12 用例）；9 项门禁全绿 exit 0；D4 drift 0 / added 3（只提案）；`check-protected` 0/9；账本已同步。

## 剩余风险（入册）

1. **熔断 / 委托仍休眠**：`probe` / `recordVelocity` / `delegateBudget` 生产 0 调用（本轮不动熔断语义——接线需同时设计 probe 闭合路径，另立单）。
2. **预扣后无退款**：执行前预扣是保守扣费——被审批拒绝 / 执行失败的调用仍计费；未加 refund API（如需「失败退款」另立单）。
3. **预扣被拒即停批次**：`budgetDeniedOutcome` 为 failed → `executeBatch` 的失败即停语义让后续 chunk 不执行（与既有失败即停一致；登记知悉）。
4. **D-03 adapt-merge 非 .json 契约红线**：维持（protected 钉住）。
5. **3 protected 死导出**：维持（不可改）。
6. **行数棘轮**：`executor.service.ts` 743/754（本轮腾 11 行）、`call-resolver.ts` 445/450（腾 5 行）、`approval.service.ts` 478/488；`agent-loop.service.ts` 1543/1543、`runtime.ts` 534/534 仍零余量。
7. **plan 多 done 事件 / plan 分支默认关闭**：维持登记。
8. **人格提示词无运行时自动注入**：维持登记。
9. **apiConsumers 静态近似**（105 / 36 未引用）：维持登记。
10. **Q5 `tokenBudget` 观测新口径**（`meta.tokenBudget`=首档 / `done.tokenBudget`=自适应终值）：维持登记。
11. **Q6 治理启用语义边界**：维持登记。
12. **D4 added 3**（本轮新判据）：待 guardian `--apply`（每期授权已覆盖）。
