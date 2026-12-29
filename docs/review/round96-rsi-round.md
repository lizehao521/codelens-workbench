# 轮 96 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 14/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

本轮循环已跑完：诊断 → 立项 → 执行（四步）→ 验收。收口正文如下。

---

# 收口正文 · 轮 96（自主 RSI 处理上一轮遗留 · 20 轮任务第 14/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R92-C2** —— 轮 92 立的 R92-C1 判据（`phase-criteria-h5.test.ts`）以**读文本**方式核验清单、**不 import** 被测模块本体（因为导出会打红 R24-C15 死导出巡检）。这条「判据只读文本不 import 本体」的约定在 R92-C2 被登记为**「约定无闸」**，此后 3 轮未处理。本轮实测把它从一句登记变成了机器读数。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：约定管**全部「判据读文本」的判据**（当前 4 份），而判据是闸的守卫。
- **风险最高**：违反约定的三种形态，在判据、typecheck、死导出巡检三处全部 exit 0；缺闸即补闸是 v5.5 六道硬闸之一。
- **依赖最干净**：零权限侧、零生产代码改动、零契约变更，`scripts/file-size-baseline.json` 未改，可独立红→绿。

**未选单如实上报**：R84-C1（**连续第 13 轮未选**，LOCKED 枚举扩值 = ADR-023 契约变更，需人决策）· R83-C5 / R87-C3 / R88-C1′（权限侧）· ~~R92-C2~~（本轮闭合 → 移出）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R96-C1** | 增强 | 空转#（R92-C2 · 约定无闸） | 新判据 `server/tests/criteria-text-read-convention.test.ts`（**4 例**，含 2 条反向探针 + 1 条判别力自证）+ 被修判据 `server/tests/file-size-ratchet-exempt-shrink.test.ts`（补 ⓪ 存在性核验，7→8 例）+ 14 个 `_r96_*.mjs` | 判据 4 例红→绿 + 被修判据 8 例绿 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `3a9cc49` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=4 例 · 闸门=typecheck + 行数棘轮 + 死导出巡检 + 全量 vitest + 判据塔 · 账本=本轮记录 + 对账表。**判为增强**（补既有路径的闸缺口），**生产行为改动 0**，**尺子未改**。**另立单：无新增**。

## ③ 逐单红→绿读数

**缺口取证（先取证，再动手）**

| 探针 | 违反约定的形态 | 判据 | typecheck | 死导出巡检 |
|---|---|---|---|---|
| 坏状态 A | 判据 **import 被测本体** | **exit 0** | **exit 0** | **exit 0** |
| 坏状态 B | 判据读的**文本路径写错** | exit 1（巧合） | exit 0 | exit 0 |
| 坏状态 C | 判据里 **existsSync 被删** | **exit 0** | exit 0 | exit 0 |
| 模块改名 | 文本读对象不在盘上 | **exit 1** ← 约定**有后果** | — | — |

约定成立度：4/4 份判据**全部只读文本**、**0 份 import 本体**、3/4 有 existsSync（`file-size-ratchet-exempt-shrink.test.ts` 只 import 了 existsSync 却没用 → 缺约定 ②）。

**新判据红 → 绿**

| 状态 | 新判据（4 例） | 读数 |
|---|---|---|
| 首跑 | **exit 1** · 3 passed / **1 failed**（用例 ①） | **红** ← 真红，红在「4 份判据合规」 |
| 修复后（补 existsSync 核验） | **exit 0** · **4 passed / 4** | **绿** |
| 坏状态 · 判据 import 本体 | **exit 1** | 红（该拦） |
| 坏状态 · 判据没有 existsSync | **exit 1** | 红（该拦） |
| 还原后 | **exit 0** | 绿 |

**假绿自纠**：新判据首跑就红（用例 ①），且红得对；按 §18.4「首跑立刻绿不算交付」本轮是「红→修→绿」，四态判决翻转成立（非永真）。修复形态是给那份判据补 `assertOnDisk` + 用例 ⓪（+1 例），不是放宽判据迁就结果。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。
**自用验用**：`_r96_dogfood.mjs` → **exit 0**，五步走真实入口（判据正跑 4 例绿 → 被修判据 8 例绿 → 坏状态红 → 还原回绿）。

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **0 越线**（1507 文件 / 97 豁免；`git diff HEAD -- scripts/file-size-baseline.json` **为空**）· 死导出巡检 ✓ 2 个测试文件全绿 · 全量 **4507 / 4496 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（既有红 9 条与基线**同名同序** → 基线豁免；4502 → 4507，**+5** = 新判据 4 + 被修判据 1）。
对账：`round96-reconcile.json` → `newRed: []` / `goneRed: []`。
**提交纪律**：`git diff --cached --name-only` 两次恰好 **16 / 17** 文件，全部本轮产物；无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。提交 `31ff8d2`（判据+脚本）、`c3d0821`（记录+证据）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round96-rsi-round.md` · `round96-gap-facts{,2}.json` / `round96-gap-probe{,4,5,6}.json` / `round96-redgreen{,2}.json` / `round96-red-newjudge.json` / `round96-after-newjudge.json` / `round96-final-criteria.json` / `round96-postcommit.json` / `round96-after-vitest.json` / `round96-reconcile.json` / `round96-dogfood.{txt,json}` / `round96-commit-scope.txt` · 新判据 `server/tests/criteria-text-read-convention.test.ts` · 被修判据 `server/tests/file-size-ratchet-exempt-shrink.test.ts` · 脚本 `server/scripts/_r96_{facts,facts2,probe_b,probe_gap,probe_gap4,probe_gap5,probe_gap6,redgreen,redgreen2,dogfood,facts_summary,reconcile,commit_scope,cleanup}.mjs` · **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改** · **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

R84-C1（需人决策 · **连续第 13 轮未选**）· R83-C5（权限侧）· R87-C3（权限侧）· R88-C1′（权限侧）· ~~R92-C2~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 5 条（−1 闭合 R92-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用轮 92 载体 + 新判据 4 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份 + 本轮临时副本，已清理）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符（一次 `git commit -m` 含全角引号被拒 → 改写提交信息后通过）。

token 账：本轮 prompt=9229068 / completion=33071（来源：session_r96.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。