# 轮 99 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后复核通过：门禁本体 **exit 0 · 7/7**，新判据 **4 passed / 4**。本轮循环已经跑完。

---

# 收口正文 · 轮 99（自主 RSI 处理上一轮遗留 · 20 轮任务第 17/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R99-C1** —— CI 阻断门禁 **`check:review-independence` R5 假红**（`.github/workflows/ci.yml:92` `static` job 阻断步骤）。

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R99-C1**（选中 · 本轮新发现） | **最大**：`ci.yml:92` 阻断步骤 —— 红 = CI 红 = §5 轮间铁律「上一轮未验收绿不开下一轮」被卡；并连带 2 条 vitest 判据红 | **最高**：R5 假红会诱导人**改 D2 记录迁就判据** = 改证据迁就判据，比 bug 更危险 | **零**：只改 scripts 读入口一行 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策** | 未选（连续第 16 轮） |
| R83-C5 | 低 | 中 | **需权限侧** | 未选 |
| R98-C2 | 低 | 低 | **需权限侧** | 未选 |
| R99-G1（新 · `check:defects` D6 红） | 中 | 中 | **环境事实**（本地浅克隆） | **否决** |
| R99-G3（新 · `check-eval-config` 红） | 低 | 低 | **禁写 `.env*`** | 否决 |

任务书给的三个候选全部被人或权限阻塞，按 §5「恢复红闸门优先」，从本轮诊断新发现的 CI 红里择优。

**诊断实测**（`round99-facts.json`）：R84-C1 `ToolErrorKind` 仍 10 值 · R83-C5 19 已跟踪 + 654 未跟踪 · R98-C2 `studio.pipeline.ts` 仍 `tracked=false` · **R99-G1** D6 FAIL 26 处（`fixed_in` 指向本地不存在的 tag，但 CHANGELOG 36 段含这些版本 → 数据正确，是 `shallow=true`（50 提交 / 10 tag 自 v2.86.7）→ **改 defects.jsonl 抹掉 = 假绿，否决**）· **R99-G2** R5 FAIL 7 张（7 张 D2 记录**全部 CRLF**，标题 `"## 红队身份\r"` 在 `$` 正则下匹配 false → 五字段全判缺）· **R99-G3** `server/.env` 未入 git。

**判为修复**：闸的**判据口径正确**，是**读入口没归一换行**。**关键取舍：不改 D2 记录**（审查证据不动，动读入）——修在读入口一次（`normalizeEol`），不是给每条正则各加 `\r?`。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R99-C1** | 修复 | 空转#（R99-G2） | `scripts/check-review-independence.mjs`（读入口 +7 行）· 新判据 `server/tests/scripts/check-review-independence-crlf.test.ts`（**4 例**，含 1 反向探针 + 1 判别力自证） | 新判据 4 例红→绿 + 闸 exit 1→0 + typecheck 0 + 棘轮 0 越线 + 引入红 0 | `12d39d2` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=4 例 · 闸门=typecheck + 行数棘轮（291 ≤ 300）+ 文档引用 + 账本 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。未触 `server/src/**`（权限面 = 空）。

## ③ 逐单红→绿读数

| 状态 | 新判据（4 例） | 闸本体 |
|---|---|---|
| 首跑 | **exit 1** · **3 failed / 1 passed** ← 红在 ①②④ | **exit 1** · **4/6** · R5 FAIL `7 张 D2 记录不合规` · R6 FAIL `7 轮 ↔ 0 张` |
| 修复后 | **exit 0** · **4 passed / 4** | **exit 0** · **7/7** · R5 PASS `7 张 D2 记录四件齐` · R6 PASS `7 轮 ↔ 7 张` |

根因实测：`bytes=5302 CR=61 LF=61`，标题原始 `"## 红队身份\r"` → 正则 false；归一 → true。**假绿自纠**：首跑即红、红得对，修完转绿；用例 ③ 证明归一换行**不是**「不判了」。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs` → **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。

**自用验用**：`_r99_dogfood.mjs` → **exit 0 · FAIL=0/5**（真仓 R5 PASS → CRLF 完整 exit 0 → **CRLF 删分数 exit 1** → LF 完整 exit 0 → 两编码判决一致）。痕迹 `docs/review/round99-dogfood.txt`。**闸能红也能绿**。

## ⑤ 全量回归结果

typecheck ✓ **0** · 棘轮 ✓ **1536 文件 / 0 越线** · 文档引用 ✓ **9/9** · 账本 ✓ **8/8** · `check:review-independence` ✓ **exit 1 → 0（7/7）** · 全量 **4522 / 4511 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（`newRed: []` / `goneRed: []` / `sameOrder: true`；既有红 9 同名同序 → 基线豁免；4507→4511 = 新判据 +4）。

**提交纪律**：暂存区恰为 2 文件（闸 + 新判据）→ `1facb0d`；记录+证据 23 文件 → `751b0fe`。**19 个既有脏文件一个都没被携带**（轮 81 教训未重演）。

## ⑥ 交付物路径

`docs/review/round99-rsi-round.md` · `round99-{facts,baseline-vitest,after-vitest,reconcile,red-newjudge,green-newjudge}.json` / `round99-dogfood.txt` · 新判据 `server/tests/scripts/check-review-independence-crlf.test.ts` · 改 `scripts/check-review-independence.mjs` · 脚本 `server/scripts/_r99_*.mjs`（15 个）· **生产行为改动 0** · **`CAPABILITY-LEDGER.md` 未改写**（不在白名单 → 登记在记录 + 对账表）· **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R84-C1**（需人决策 · 连续第 16 轮）· **R83-C5**（权限侧 · 19 已跟踪 + 654 未跟踪）· **R98-C2**（权限侧 · studio 未入库）· **R99-C2（新立）**：`check:defects` D6 26 处 `fixed_in` 本地无 tag —— 根因 = `shallow=true`，**不是数据缺陷**，须权限侧拉全历史或让闸区分「本地无 tag」/「tag 真不存在」· **R99-C3（新立）**：`check-eval-config` 红 —— `server/.env` 未入 git 且**禁写** → 权限侧 · ~~R99-C1~~（闭合移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 修复类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（+2 新立 R99-C2 / R99-C3 · −1 闭合 R99-C1） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 4 例 | PASS |

写范围仅 `scripts/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=10496815 / completion=31153（来源：session_r99.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。