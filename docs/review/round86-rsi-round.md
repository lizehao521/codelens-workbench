# 轮 86 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 4/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

轮 86 收口正文

## ① 自主 RSI 择优声明

**选中的单：R85-C1**：执行器级写范围准入拒绝**未置 `notExecuted`**，导致预扣不退回。

**择优理由（影响面 × 风险 × 依赖）**：
- **影响面**：`executeBatch` 的预扣/退回是**所有工具调用**的公共面（R34-C2 预扣 → R35-C3 未执行退回），对 `fs_write`、`code_merge`、`merge_adapt`、`tool_forge`、`eval_propose` 全部生效。
- **风险**：**安全闸自反**。越界被拒表示工具**从未执行**，但预扣不退回，于是预算被一次没发生的写吃掉；连续越界能把额度耗光，使“闸拦住写”变成“越界耗尽额度”。
- **依赖**：零前置。`ExecutionOutcome.notExecuted?` 契约（轮 35）与 `executeBatch` 的退回口都已在位，本单只把口径接到**另一条拒绝路径**，不新增契约、不扩 LOCKED 枚举。
- **同类比较**：R85-C2 是测试桩债（影响面小），故 R85-C1 优先。

**未选单如实上报**：R83-C1（设计取舍未定，**连续三轮未选，建议人决策**）· R82-C3 / R83-C5（需权限侧）· R83-C2（核查类排最后）· R83-C4（既有红）· R84-C1（ADR-023 契约变更需人决策）· R85-C2（测试基建债）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R85-C1** | 修复 | 空转#（预算账本口径失真 · 第三拒绝路径） | `executor.service.ts:593` + `recordFailure` 签名/返回 | 新判据 6 例（2 红→6 绿）；typecheck 0；build 0；调用方 64 例绿；棘轮 753≤754 | `97cc276` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/executor-scope-refund.test.ts`；闸门=typecheck + build + 行数棘轮 + 全量对账；账本=本轮记录 + 对账表。

**契约取舍**：首版曾直接给共享 `ToolOutcome` 加 `notExecuted`，typecheck 报 `TS2353`（这是**共享契约变更**，超出本单范围）；改为**只扩私有方法 `runHandler` 的返回类型**，`ToolOutcome`（113 处消费）零改动，`ToolErrorKind` 10 值枚举不动。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| `executor-scope-refund.test.ts` | **2 failed / 4 passed (6)**：① ② `expected undefined to be true` | ✓ **6 passed (6)** |
| `tsc --noEmit` | 基线 0 → 首版 TS2353 | ✓ 退出码 0 |
| `tsc -p tsconfig.json` | 基线 0 | ✓ 退出码 0 |
| 调用方回归（8 文件） | 34 passed | ✓ **64 passed**（含棘轮 33 例） |
| 行数棘轮 | 754 ≤ 754（顶格） | ✓ **753 ≤ 754** |
| 全量 vitest | 4454 / 10 failed / 4442 passed | **4460 / 10 failed / 4448 passed / 2 pending** |
| **本轮引入红** | — | **0**（`_r86_sum.mjs` 对账 10 条同名同序） |

**打回 0 次**；**判据自修 1 次**（TS2353 → 改回只扩私有类型）。

**自用验用**（`docs/review/round86-dogfood.txt`，走 `server/dist` 构建产物而非测试）：越界写 `docs/leak.md` → `notExecuted=true`、`errorKind=security`、预算调用顺序 `reserve -> refund`、`refundForTool` 1 次、`usage.toolCalls=0` → **PASS**。痕迹里审计行 `error_kind=null` 的根因是脚本桩缺驼峰映射，**与 R85-C2 同类，未另立单**（该债已在队列，记录中注明覆盖范围扩大）。

## ④ 判据塔验收（§18）

| 层 | 产出 | 三态 |
|---|---|---|
| **L0 机械判据** | 6 例新判据 + 64 例调用方 + 4460 例全量 | **pass** |
| L1/L2/L3 | N/A（修复类，`not_declared`） | unexec ×3 |

分母只算 `available === true`：**1/1 = 100%** → **RunVerdict = pass**（UNEXEC ≠ PASS）。证据 τ：`round86-after-vitest.json`、`round86-before-scoped.json`、`round86-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ 0 · build ✓ 0 · 全量 **4460 / 10 failed / 4448 passed / 2 pending** · **本轮引入红 = 0** · 提交后复跑 4 文件 25 passed ✓ 一致。

## ⑥ 交付物路径

`docs/review/round86-rsi-round.md`（记录）· `round86-after-vitest.json` / `round86-before-scoped.json` / `round86-dogfood.txt` · 脚本 `_r86_grep.mjs` `_r86_find.mjs` `_r86_dogfood.mjs` `_r86_sum.mjs` · 新判据 `server/tests/executor-scope-refund.test.ts` · 生产改动 `server/src/services/tools/executor.service.ts`。**主日志追加节：内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

**提交纪律**：`git diff --cached --name-only` 两次分别恰好 9 / 1 文件，无 `.self-upgrade/*` 等既有脏文件（轮 81 教训未重演）。提交 `a5ef382`（代码+判据+证据）、`d72f19a`（记录）。

## ⑦ 剩余 backlog

R83-C1（连续三轮未选，建议人决策）· R82-C3 · R83-C2 · R83-C4 · R83-C5（本轮确认仍在：`server/src/services/studio/`、`server/tests/studio/`）· R84-C1 · **R85-C2** · ~~R85-C1~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力 | PASS |
| H3 | 缺陷池载体 | 8 条（−1，无新增） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 10 未增加 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新增 6 例 | PASS |

写范围仅 `server/src/`、`server/tests/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=5712605 / completion=21242（来源：session_r86.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。