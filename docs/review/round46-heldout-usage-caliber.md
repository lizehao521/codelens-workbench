# 轮 46 · 治理细判 token 口径（heldout 探针 usage fallback 严格越线）+ usage 聚合数值边界（v4 第 26 轮 · 10 轮推进第 4 轮）


> 状态声明（先讲实话）：本轮 **C1 / C2 两张代码单已逐张红→绿并全量门禁绿**；**C3（账本与执行文档）只落盘了阶段一诊断段**，文首/§1/§4/§5/§6 补丁、`docs/review/round46-heldout-usage-caliber.md`、收口段追加、`check-protected` 实跑、临时探针自删 **均未完成**（见文末「待执行清单」）。以下各表按实际读数为准，未跑的项一律标「未执行」，不冒充绿。

---

## 开工 6 步（基线，实跑）

| 项 | 读数 | exit |
|---|---|---|
| ① 读账本 `CAPABILITY-LEDGER.md`（轮 45 版 + 轮 45 段） | ✓ | — |
| ② 基线 typecheck `tsc --noEmit`（cwd=server） | 0 错 | **0** |
| ② `scan-capabilities.mjs --selfcheck` | **12/12**（registered=30 / routes 27/27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3；classMethodWiring 18/12/77→0；clientDeadExports 140/320→25） | 0 |
| ② `reanchor-baseline.mjs --check` | 基线 **767** / 现扫 **767**；drift 0 / missing 0 / added 0 | 0 |
| ② `check-file-size.mjs` | **1254/1254 达标 / 0 越线**（上限 300，存量豁免 91） | 0 |
| ② 全量基线（沿用轮 45 收口 `round45-vitest.json`） | **522 文件 / 1578 suites / 4055 用例全绿**；既有红 0 | 0 |
| ③ 轮次 | 46 | — |
| ④ 模式 | 互审诊断 → 执行（逐张红→绿） | — |

---

## ① 诊断（双循环互审 · 双清单 + 闸三问）

### 方向一（以代码逻辑审代码质量 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `server/src/services/governance/heldout-executor.ts:80` | usage 缺失 fallback = `(prompt ?? 0) + (completion ?? 0) \|\| task.maxTokens`，恰好落在判据的**通过边界**：`heldout-service.ts:119` 是 `tokensUsed <= (maxTokens ?? ∞) ? 1 : 0`，`tokensUsed === maxTokens` 仍得 **1**。注释自述「预算闸不得因缺 usage 永不触发」，实际结果正是**永不触发**（缺 usage 恒满效率分） | **假绿**：`budget.efficiency` 是 `probe-budget` 探针的 `criticalCriteria`（`heldout-probe-tasks.ts:29`）→ 缺 usage 探针永远满分；base 有 usage(1) vs candidate 缺 usage(1) → 该 reject 却 accept，细判在这条判据上等于关闭 | fallback **严格越线** `task.maxTokens + 1` + 有限性守卫（非有限 usage 走同一缺失分支） |
| **A2** | `server/tests/` 判据挂位 | `createPinnedProbeExecutor` 的**全部**打分输入（toolSuccessRate / terminal / semanticScore / tokensUsed）在常设回归 **0 判据**；唯一覆盖在 `server/candidates/heldout-p2-intercept.guard.candidate.ts`，而 `vitest.config.ts` 明确 `exclude: ['candidates/**']` → 草案不跑 | 护栏挂位空转：A1 这种「fallback 落边界」的错改了没人知道（本轮即靠人眼抓出） | 新常设判据文件钉住四输入 + usage 缺失分支 + 静态防回退 |

### 方向二（以代码质量审代码逻辑 · 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `heldout-executor.ts::run` | usage 分支（缺失 / 存在 / 非有限）**不可验证**：无判据能证明「缺 usage ⇒ 不得算满效率」 | 不可验证 = 默认可疑 | 与 A1 同单：新判据（含 e2e base 有 usage / candidate 缺 → `CRITICAL_REGRESSION:budget.efficiency` → reject） |
| **B2** | `server/src/services/memory/message.repository.ts:266-267` | `usageBySession` 只做 `typeof parsed.X === 'number'`，**不查有限性 / 非负**：`{"promptTokens":-5}`（合法 JSON）、`{"promptTokens":1e999}`（JSON 合法 → JS `Infinity`）都被当真值累加 | 「损坏 JSON 按 0 计」的既有口径漏了「合法 JSON 里的非法数值」→ `GET /api/v1/sessions/:id/usage` 返回负 token 账 / 合计 `Infinity`（`JSON.stringify` 成 **null**） | 只接受 `Number.isFinite && >= 0`，其余按 0（同「损坏 JSON 按 0 计」口径） |
| **B3** | `server/src/services/agent/run-recall-slot.ts:84,96` | `recallRecord.tokens = snippet.length + title.length`（字符数）+ `recallBudget({ maxTokens: maxChars })`（字符预算装进 tokens 字段）—— 与 R45 立的全库 token 口径形似不同源 | 口径混装：后人改 record 侧为 `estimateTextTokens` 时预算侧仍是字符数（≈4× 偏差） | **维持登记，不改**：两侧同源自洽（都是字符数）；`tests/run-recall-slot.test.ts` 是 protected（改则红）；注入长度另受 `maxChars` 字符穷举兜底（:154-160） |

### 闸三问（逐张前置）

| 单 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| **R46-C1**（修复 · 治理细判 token 口径） | 新判据 `server/tests/heldout-probe-usage-fallback.test.ts`（落盘 4 例：缺失 → `maxTokens+1` → 效率 0 / 有 usage 精确 15→1 且超限→0、非有限走缺失 / e2e critical 回归 reject / 静态防回退） | 全量回归（变红停轮 + 回滚）+ check-file-size + check-protected | §1 治理层行 + §4 + §5 轮 46 段 + §6 一条（**待落盘**） |
| **R46-C2**（增强 · token 账边界） | 新判据 `server/tests/sessions-usage-aggregation-guard.test.ts` 3 例（负 → 0 / `1e999`=Infinity → 0 / 正常行照旧 + 损坏 JSON 仍 0） | 全量回归 + check-file-size + check-protected | §4 + §5 轮 46 段 + §6 一条（**待落盘**） |
| **R46-C3**（增强 · 文档面 · 0 src） | 账本读回（文首 + §1 + §4 + §5 轮 46 段 + §6 两条）· 0 src 改动 | check-protected + 账本自洽 | 主日志轮 46 节 + `docs/review/round46-heldout-usage-caliber.md`（**待落盘**） |

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R46-C1** | 修复 | 空转 A1 / 裸奔 B1 | `server/src/services/governance/heldout-executor.ts`（tokensUsed 行 + 注释；134 → **140** 行） | 不适用（非新功能） | 新判据 4 例红→绿；protected 3 文件 23 例零回归；全量 4062 例绿 | 写前 `.bak`：`codelens-run/backups/20261224-035044-745568__server_src_services_governance_heldout-executor.ts.bak` | **验收绿** |
| **R46-C2** | 增强 | 裸奔 B2 | `server/src/services/memory/message.repository.ts::usageBySession`（+`finiteNonNeg` + 注释；279 → **283** 行） | 不适用（非新功能） | 新判据 3 例红→绿；protected `sessions-detail.test.ts` 7 例零回归 | 写前 `.bak`：`codelens-run/backups/20261224-035126-685603__server_src_services_memory_message.repository.ts.bak` | **验收绿** |
| **R46-C3** | 增强 | 账本完整性（v4 §8） | `CAPABILITY-LEDGER.md` + `RSI-REVIEW-LOG-NEW.md` + `docs/review/round46-heldout-usage-caliber.md` | 不适用 | 账本 0 src 改动；check-protected 0 命中 | 写前 `.bak` | **进行中（仅阶段一日志已追加；其余未落盘）** |

---

## ③ 执行（逐张红→绿）

### R46-C1（判据先行 → 红 → 修源 → 绿）

1) 新判据 `server/tests/heldout-probe-usage-fallback.test.ts`（108 行，4 例）：
- 用例 1：usage 缺失 → `tokensUsed === maxTokens + 1 (65)` 且 `> maxTokens` → `budget.efficiency === 0`；
- 用例 2：usage 存在 → 精确 `10 + 5 = 15` → 1；超预算 `100 + 5 = 105` → 0；非有限 usage（`Infinity`）走缺失分支 → 65 且 `Number.isFinite` 为真；
- 用例 3（e2e）：`HeldoutService.evaluate` —— base(version 1) 有 usage（预算内 → 1）、candidate(version 2) 缺 usage（→ 0）→ `verdict === 'reject'`、`reason` 含 `CRITICAL_REGRESSION:budget.efficiency`、`scores.base['budget.efficiency']===1` / `candidate===0`；
- 用例 4（静态护栏）：`heldout-executor.ts` 源码必须含 `task.maxTokens + 1`，且不得再出现 `|| task.maxTokens`。

2) **首跑红（exit 1，4 failed / 0 passed）**：
- `AssertionError: expected 64 to be 65`（旧 fallback 恰落通过边界 = A1 假绿实证）；
- `AssertionError: expected Infinity to be 65`（非有限 usage 漏进 tokensUsed）；
- `AssertionError: expected 'accept' to be 'reject'`（e2e 假绿实证：缺 usage 的候选被接受）；
- `expected '…' to contain 'task.maxTokens + 1'`（静态护栏红）。

3) 修源（`heldout-executor.ts`）：
```ts
const declared = (result.usage?.promptTokens ?? 0) + (result.usage?.completionTokens ?? 0);
const tokensUsed = Number.isFinite(declared) && declared > 0 ? declared : task.maxTokens + 1;
// 注释：判据是 tokensUsed <= maxTokens → 1，恰好等于上限仍算通过 → 缺失必须取 maxTokens + 1（严格越线，fail-closed）
```

4) **绿（exit 0）**：`vitest run tests/heldout-probe-usage-fallback.test.ts` → **4 passed**。

5) **protected 零回归（exit 0）**：`governance-heldout.test.ts`(7) + `governance-monotonic.test.ts`(14) + `policy-versions-heldout.test.ts`(2) = **3 文件 / 23 例全绿**。

### R46-C2（判据先行 → 红 → 修源 → 绿）

1) 新判据 `server/tests/sessions-usage-aggregation-guard.test.ts`（66 行，3 例）：负数 → 0 / `1e999`（Infinity）→ 0 且合计有限、JSON 往返不为 null / 正常行 100+50 与 30+20 求和 = 130·70、损坏 JSON 行仍 0。

2) 夹具修正（非源改动）：首跑遇 `Error: FOREIGN KEY constraint failed`（`messages.session_id` 有外键）→ 夹具改为先用 `SessionRepository.create` 建会话行并返回 `{ messages, sessionId }`。

3) **首跑红（exit 1，2 failed / 1 passed）**：`expected -5 to be +0`；`expected Infinity to be +0`（第三例正常路径先绿 = 零漂移锚）。

4) 修源（`message.repository.ts::usageBySession`）：新增局部 `finiteNonNeg(v)`（`typeof number && Number.isFinite && >= 0`，否则 0），替换两处 `typeof … === 'number'`；方法 JSDoc 补「数值口径 = 有限非负」。

5) **绿（exit 0）**：`vitest run tests/sessions-usage-aggregation-guard.test.ts tests/sessions-detail.test.ts` → **2 文件 / 10 passed**（新 3 + protected 7）。

### R46-C3（文档 / 账本）

- 已落盘：主日志 `RSI-REVIEW-LOG-NEW.md` 追加阶段一（诊断双清单 + 闸三问 + 变更单表），**531776 → 538355 bytes**，备份 `codelens-run/backups/2026-12-23T19-50-15-714Z__RSI-REVIEW-LOG-NEW.md.bak`。
- **未落盘**：`CAPABILITY-LEDGER.md`（文首 + §1 治理层行 + §4 四行 + §5 轮 46 段 + §6 两条）、`docs/review/round46-heldout-usage-caliber.md`、主日志收口段。

### 中途产物（本轮生成）

- `docs/review/round46-vitest.json`（收口全量 JSON 报告）
- 临时探针：`docs/review/_tmp46-slice.mjs`、`docs/review/_tmp46-seg1.md` —— **仍在盘，待收口自删**

---

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R46-C1 | 46 | 修复 | 空转 A1 / 裸奔 B1 | `heldout-executor.ts` tokensUsed → `Number.isFinite(declared) && declared > 0 ? declared : task.maxTokens + 1`；新判据 `heldout-probe-usage-fallback.test.ts` 4 例（4 failed → 4 passed）+ 静态防回退；protected 3 文件 23 例零回归 | —（非新功能） | **验收绿** |
| R46-C2 | 46 | 增强 | 裸奔 B2 | `message.repository.ts::usageBySession` 只认有限非负（否 → 0）；新判据 `sessions-usage-aggregation-guard.test.ts` 3 例（2 failed / 1 passed → 3 passed）；protected `sessions-detail` 7 例零回归 | —（非新功能） | **验收绿** |
| R46-C3 | 46 | 增强 | 账本完整性（v4 §8） | 主日志阶段一段已追加；账本 5 处 + 执行文档 + 收口段 **待落盘**（0 src 改动） | —（非新功能） | **进行中（未完成）** |

---

## 守护门禁表（本轮：2 src 改 + 2 新判据 + 1 JSON 报告 + 1 日志追加）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round46-vitest.json`（cwd=server） | **524 文件 / 1582 suites / 4062 用例全绿**（failed 0 / pending 0；基线 522·1578·4055 → **+2 判据文件 / +7 例**） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | env schema 键 85 = README 表项 85，独立读取键 1，OK | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1256/1256 达标 / 0 越线**（含新增 2 判据文件；heldout-executor 140 / message.repository 283，上限 300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（registered=30 / routes 27/27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3；classMethodWiring 18/12/77→0；clientDeadExports 140/320→25） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **767** / 现扫 **769**；drift 0 / missing 0 / added **2**（`tests/heldout-probe-usage-fallback.test.ts`、`tests/sessions-usage-aggregation-guard.test.ts`）→ 提案待 guardian（未自行 `--apply`，未写 `.self-upgrade/`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动文件全集>` | **未执行**（本轮未完成） | — |

---

## 能力账本更新（CAPABILITY-LEDGER.md）

**已落盘**：无。
**待落盘补丁（逐条）**：
1. **文首**「最近扫描」行 → 轮 46（heldout 探针 usage fallback 严格越线 + usage 聚合数值边界）+ 全量测试行 522/1578/4055 → **524/1582/4062**（轮 46 +2 判据文件 / +7 例）+ token 口径行补 heldout/usage 两条；
2. **§1 治理层行**：补 R46-C1（`heldout-executor` tokensUsed 缺失 usage = `maxTokens + 1`；判据 `heldout-probe-usage-fallback.test.ts` 4 例）；
3. **§4 四行**：protected 核对器 / vitest 汇总 / 基线重锚 / 行数棘轮 各补轮 46 读数（棘轮 1254 → **1256**；reanchor 767 → 769 added 2）；
4. **§5 新增「轮 46 段」**：C1 / C2 / C3 逐条 + 收口读数；
5. **§6 新增两条**：① heldout 探针 usage 缺失 fallback 维护（`tokensUsed <= maxTokens → 1` 的边界语义；缺失/非有限必须 `maxTokens + 1`；判据 `heldout-probe-usage-fallback.test.ts`；e2e critical 回归 reject）；② usage 聚合数值边界维护（`usageBySession` 只认有限非负，`-5` / `1e999` 按 0；判据 `sessions-usage-aggregation-guard.test.ts`）；并登记 **B3**（`run-recall-slot` 字符/token 口径混装维持不改的理由）。

---

## 收口总结

轮 46（主题 **tooken / 治理 / 功能**）以「治理细判的 token 口径假绿」为靶心，诊断出 2 张代码单并逐张红→绿：

- **R46-C1（修复 · 治理细判 token 口径）**：`createPinnedProbeExecutor` 的 usage 缺失 fallback 从「折成 `maxTokens`（= 通过边界，白送满效率分）」改为「**严格越线** `maxTokens + 1`」并加有限性守卫 → 缺账单的探针不再拿 `budget.efficiency = 1`；新增常设判据 4 例（含 e2e：base 有 usage / candidate 缺 → `CRITICAL_REGRESSION:budget.efficiency` → reject），先红（`expected 64 to be 65` / `expected 'accept' to be 'reject'`）→ 后绿；3 个 heldout 相关 protected 文件 23 例零回归。同时补上了治理细判面「0 常设判据、只有 candidates 草案（被 vitest exclude）」的护栏空转。
- **R46-C2（增强 · token 账边界）**：`messages.usageBySession` 从「`typeof === 'number'` 就当真」收紧为「**有限非负**才认」→ 合法 JSON 里的 `-5` / `1e999`（Infinity）不再把 `/api/v1/sessions/:id/usage` 的 token 账拉成负值或 null；新判据 3 例（`expected -5 to be +0` / `expected Infinity to be +0` → 3 passed）；protected `sessions-detail` 7 例零回归。
- **R46-C3（增强 · 文档面 · 0 src）**：**未完成**（主日志只追加了阶段一诊断段；账本 5 处 + 执行文档 + 收口段待落盘）。

**数据（已实跑）**：typecheck 0 / build 0 / 全量 **524 文件 · 1582 suites · 4062 用例全绿**（failed 0 / pending 0）/ env 文档闸 85=85 / arch 漂移 PASS（2.78.0）/ 棘轮 **1256/1256 · 0 越线** / `--selfcheck` **12/12** / `reanchor --check` 767 → 769（drift 0 / missing 0 / added **2**，提案待 guardian）。
**未跑**：`check-protected`（D4 核对）；**未做**：账本/文档落盘、临时探针自删（`docs/review/_tmp46-slice.mjs`、`docs/review/_tmp46-seg1.md` 仍在盘）。

---

## 待执行清单（本轮收尾未完成，按序补跑）

1. 写 `CAPABILITY-LEDGER.md` 5 处补丁（文首 / §1 治理层行 / §4 四行 / §5 轮 46 段 / §6 两条 + B3 登记）；
2. 写 `docs/review/round46-heldout-usage-caliber.md`（执行文档：诊断 + 变更单 + 执行 + 门禁表 + 收口，可复用本正文）；
3. 向 `RSI-REVIEW-LOG-NEW.md` 追加轮 46 的 ③ 执行 / ④ 验收 / 门禁表 / 收口段（写前备份）；
4. 删临时探针 `docs/review/_tmp46-slice.mjs`、`docs/review/_tmp46-seg1.md`；
5. 跑 `node scripts/review/check-protected.mjs server/src/services/governance/heldout-executor.ts server/src/services/memory/message.repository.ts server/tests/heldout-probe-usage-fallback.test.ts server/tests/sessions-usage-aggregation-guard.test.ts docs/review/round46-vitest.json docs/review/round46-heldout-usage-caliber.md CAPABILITY-LEDGER.md RSI-REVIEW-LOG-NEW.md docs/review/_tmp46-*.md`（本轮改动文件全集）并记录命中数；
6. 未写 `.self-upgrade/`；D4 added 2 只提案，由 guardian 执行 `--apply`。

---

## 剩余风险

1. **本轮收口未完成**：账本 / 执行文档 / 收口段未落盘，`check-protected` 未实跑，临时探针未自删 —— 未补齐前本轮不满足「交付定义」（实现 + 测试 + 文档 + 账本登记）。
2. **生效面受限**：`createHeldoutShadow` 仅 `HELDOUT_SHADOW=1` 才建（默认 off），细判 reject 语义在 `monotonicGate` 默认（observe）模式下也只记录 → R46-C1 的修正默认不改变生产行为（语义修正只在开关打开时有效；可测性已落地）。
3. **`<=` 边界本身不改**：`budget.efficiency` 的「等于上限算通过」由 protected `governance-heldout.test.ts:50`（`tokensUsed:10, maxTokens:10 → 1`）钉死，故只改上游 fallback；若 `task.maxTokens` 非有限 / ≤0，`maxTokens + 1` 可能非有限 → `NaN <= NaN` 为 false → 记 0（fail-closed，可接受）。
4. **B3 登记不改**：`run-recall-slot` 的「字符数装进 tokens 字段」仍在（protected `run-recall-slot.test.ts` 钉住 + 同源自洽）；后人改 `recallRecord.tokens` 必须同步 `recallBudget`，否则 4× 偏差。
5. **candidates 草案仍不跑**：`heldout-p2-intercept.guard.candidate.ts` 里的 P2-2（`rollbackByVersion`）/ P2-3（enforce 两阶段）/ P2-5（组合根）三组至今**只有草案覆盖**，本轮只补了 executor 面 → 建议后续轮次转正为常设判据。
6. **D4 基线待重锚**：新增 2 判据文件 → `reanchor --check` added 2；本轮不写 `.self-upgrade/`，由 guardian 确认后 `--apply`。
7. **全量读数时点**：524/1582/4062 是「2 src 改 + 2 新判据」后的读数；补写账本 / 文档（0 src / 0 test）不改测试面，但收尾后仍应复核一次全量或至少复核棘轮与 check-protected。