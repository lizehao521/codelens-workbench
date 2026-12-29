# 轮 91 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 9/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后复跑结果稳定（4 个文件、20 个用例全部通过）。现在收口。

---

# 收口正文 · 轮 91（自主 RSI 处理上一轮遗留 · 20 轮任务第 9/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R85-C2**：`markFinished` 测试桩缺少「驼峰 patch → 下划线列」映射，本轮实测 **12 个文件**存在这个缺口。

**择优理由（影响面 × 风险 × 依赖）**：
- **影响面最大**：轮 85 登记时只指出 1 个文件；本轮用 `_r91_facts.mjs` 独立扫描整个 `server/tests/**`，实测 **12 个文件**有缺口（`accounting-integrity`、`approval-dedup`、`executor-scope-marker`、`executor.service`、`mcp-first-use-approval`、`output-governance`、`review-facts-projection`、`self-upgrade/file-batch-atomicity`、`self-upgrade/fs-read-observation`、`sys-exec`、`tool-timeout-closure`、`tool-timeout-followup`）。这是整个测试面上的**假绿（测试通过但实际没测到）来源**，并非单个文件的问题。
- **风险最高**：`markFinished` 的入参是驼峰键名（`errorKind`/`errorMsg`），而 `ToolCallRow` 的列是下划线（`error_kind`/`error_msg`）。桩里直接 `Object.assign(r, patch)` 会把驼峰键写到行上，于是断言 `row.error_kind` **永远读到 null**。判据看似通过，实际读的是从未被写入的列。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更（LOCKED 枚举未动），可独立红→绿。
- **批量同构豁免（§5.5，N ≥ 3 自动适用）**：12 个文件是同一契约、同一模式、同一验收方式，因此合并为 1 张单。

**未选单如实上报**：R83-C5、R87-C3、R88-C1′（需权限侧）· R84-C1（ADR-023 契约需人决策）· R87-C2（纯文档，排后）· R83-C2（核查类，排最后）。**本轮复核**：R83-C2 仍命中 1 处 · R87-C2 仍成立 · R84-C1 仍 10 值 · R83-C5 脏文件仍在。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R91-C1** | 增强 | 空转#（测试假绿源） | 12 个 `server/tests/**` 桩 + 新 helper `server/tests/fixtures/mark-finished-camel-snake.ts` | 新判据 4 例红→绿 + 靶区 137 例绿 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `9c9442a` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`mark-finished-stub-mapping.test.ts`（4 例含反向探针）· 闸门=`check-file-size.mjs` + typecheck + 全量对账 · 账本=本轮记录 + 对账表。

**判为「增强」**：桩不写错任何生产行为，只缺一道映射，因此属于「补既有路径的缺口」，并非「改错」。
**关键取舍**：4 行 × 12 个文件会把 **5 个被行数棘轮封顶**的测试文件顶过上限（棘轮只许缩不许涨，硬闸），所以抽成共享 helper，每个桩只留一行调用，import 并进已有 import 行，**净增 0 行**。
**另立单**：**R91-C2（新立）** 棘轮「存量豁免文件不该再增长」的结构性约束。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（4 例） | **1 failed / 4**（① 命中 12 文件缺口清单） | ✓ **4 passed / 4** |
| `_r91_facts.mjs` 独立扫描 | **12 files GAP** | ✓ **0 files GAP** |
| 靶区 15 文件 | 基线 137 绿 | ✓ **137 passed** |
| typecheck / 行数棘轮 | 0 / 0 越线 | ✓ **0 / 0 越线**（1460 文件） |
| 全量 vitest | 4473 / 9 failed / 4462 / 2 pending | **4477 / 9 failed / 4466 / 2 pending** |
| **本轮引入红** | — | **0**（9 条既有红同名同序） |

用例 +4，零删除。**打回 0 次**；判据/实现自修 6 次（判据自指 · 单行桩插错位 · 映射缺存在性守卫 · **行数棘轮** · import 路径错一级 · 判据识别口径没跟上 helper 写法），全在测试/脚本文件。

## ④ 判据塔验收（§18）

**L0 = pass**；**L1/L2/L3 = unexec**（增强类 `not_declared`）。分母只算 `available===true` → **1/1 = 100% → RunVerdict = pass**（`UNEXEC ≠ PASS`）。证据 τ：`round91-after-vitest.json`。

**自用验用**：`node scripts/_r91_dogfood.mjs`（cwd=server）**exit 0**：闸本体正跑 exit 0（1460 文件 / 0 越线）+ 反向造 401 行未豁免文件 → 闸 **exit 1**（证明闸**能红也能绿**，非永真），临时文件已清理。**PASS**。痕迹 `round91-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ 0 · 行数棘轮 ✓ 0 越线 · 全量 **4477 / 9 failed / 4466 passed / 2 pending** · **本轮引入红 = 0**。既有红 9 条与轮 90 基线逐条同名同序（`version-ssot-check` ×3 · `playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1 · `check-review-independence` ×2）。
**提交纪律**：两次 `git diff --cached --name-only` 恰好 **28 / 1** 文件，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/`（轮 81 教训未重演）。提交 `a782a49`（代码+判据+脚本+证据）、`ae1cdd9`（记录）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round91-rsi-round.md` · `round91-before-vitest.json` / `round91-after-vitest.json` / `round91-dogfood.txt` · 新判据 `server/tests/mark-finished-stub-mapping.test.ts` · helper `server/tests/fixtures/mark-finished-camel-snake.ts` · 脚本 `server/scripts/_r91_*.mjs`（11 个）· 测试改动 12 文件 · **生产改动 0**。**主日志追加节：内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R83-C2** · **R83-C5**（权限侧）· **R84-C1**（需人决策）· **R87-C2** · **R87-C3**（权限侧）· **R88-C1′**（权限侧）· **R91-C2（新立）** · ~~**R85-C2**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（增强类） | PASS |
| H3 | 缺陷池载体 | 8 条（+1 新立，−1 闭合） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 4 例（含反向探针） | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=11120550 / completion=29998（来源：session_r91.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。