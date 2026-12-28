# 轮 99 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

---

# 收口正文 · 轮 99（自主 RSI 处理上一轮遗留 · 20 轮任务第 17/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R99-C1** —— CI 阻断门禁 **`check:review-independence` R5 假红**（`.github/workflows/ci.yml:92` `static` job 阻断步骤）。

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R99-C1**（选中 · 本轮新发现） | **最大**：`ci.yml:92` `static` job **阻断步骤** —— 它红 = CI 红 = §5 轮间铁律「上一轮未验收绿不开下一轮」被卡；且连带 2 条 vitest 判据红 | **最高**：R5 假红会诱导人**改 D2 记录去迁就判据** = 改证据迁就判据，比 bug 本身更危险 | **零**：只改 scripts 层读入口一行；零权限侧、零契约、零数据改动 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策** | 未选（**连续第 16 轮**） |
| R83-C5 | 低（工作区卫生） | 中 | **需权限侧**（提交/丢弃） | 未选 |
| R98-C2 | 低 | 低 | **需权限侧** | 未选 |
| R99-G1（新发现 · `check:defects` D6 红） | 中（也是 CI 阻断步骤 `ci.yml:99`） | 中 | **环境事实**：本地浅克隆 | **否决**（见下） |
| R99-G3（新发现 · `check-eval-config` 红） | 低 | 低 | **禁写 `.env*`**（硬约束 1） | 否决 |

**任务书给的三个候选全部被人/权限阻塞**（R84-C1 需人决策；R83-C5 / R98-C2 需权限侧），因此按 §5「恢复红闸门优先」从本轮诊断中**新发现**的 CI 红里择优。

**诊断实测（`round99-facts.json`）**：R84-C1 `ToolErrorKind` 仍 10 值（`LOCKED 10-value enum` 文档声明在）· R83-C5 19 已跟踪 + 654 未跟踪 · R98-C2 `studio.pipeline.ts` 仍 `tracked=false` · **R99-G1** `check:defects` D6 FAIL 26 处（`fixed_in` 指向本地不存在的 tag，但 **CHANGELOG 36 个版本段含这些版本** → 数据正确，是 `shallow=true`（50 提交 / 10 tag 自 v2.86.7）导致本地拉不到 → **改 defects.jsonl 抹掉 = 假绿，否决**）· **R99-G2** `check:review-independence` R5 FAIL 7 张（7 张 D2 记录**全部 CRLF**，`CR==LF`，标题 `"## 红队身份\r"` 在 `$` 正则下匹配 false → 五个字段全判缺）· **R99-G3** `server/.env` 未入 git，CI 无此文件。

**判为修复**（改错的行为）：闸的读入口**没有归一换行** —— 闸的判据口径本身正确，是读入实现错了。

**关键取舍**：**不改 D2 记录**。7 张记录是**审查证据**（红队/蓝军读数）；改证据去迁就判据 = 把「审查过」变成「改到能过」。证据不动，动读入 —— 修在读入口一次（`normalizeEol`），**不是**给每条正则各加 `\r?`（后者会把补丁撒到每一处）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R99-C1** | 修复 | 空转#（R99-G2 · CI 门禁 R5 假红） | `scripts/check-review-independence.mjs`（读入口 +7 行 · `normalizeEol` / `readNormalized`）· 新判据 `server/tests/scripts/check-review-independence-crlf.test.ts`（**4 例**，含 1 反向探针 + 1 判别力自证） | 新判据 4 例红→绿 + 闸本体 exit 1→0（R5 FAIL→PASS、R6 FAIL→PASS）+ typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `12d39d2` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=4 例 · 闸门=typecheck + 行数棘轮（291 ≤ 300）+ 文档引用 + 账本 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。

**不判红改动面**：`check-review-independence.mjs` 291 行（300 红线内）· 未触 `server/src/**`（权限面 = 空）· 未触写范围锁 / 审批 / jail 顺序 / 契约文件。

## ③ 逐单红→绿读数

| 状态 | 新判据（4 例） | 闸本体 |
|---|---|---|
| 首跑 | **exit 1** · **3 failed / 1 passed** ← 红在 ①②④（③ 反向探针本来就该绿：闸现在确实会判红） | **exit 1** · **4/6** · R5 FAIL `7 张 D2 记录不合规`（每张五项全缺）· R6 FAIL `声明 D2 的 7 轮 ↔ 解析到四件套的 0 张记录` |
| 修复后 | **exit 0** · **4 passed / 4** | **exit 0** · **7/7** · R5 PASS `7 张 D2 记录四件齐` · R6 PASS `7 轮 ↔ 7 张记录` |

**根因实测**（`_r99_probe_crlf.mjs`）：`bytes=5302 CR=61 LF=61`，标题原始串 `"## 红队身份\r"` → 正则 false；归一后 `"## 红队身份"` → true。

typecheck **0** · 棘轮 **1536 文件 / 0 越线**（`file-size-baseline.json` 未改）· 文档引用 **9/9** · 账本 **8/8**。
**假绿自纠**：首跑即红、红得对，修完转绿 → 四态翻转成立（非永真）；用例 ③ 用「删掉红队分数」证明归一换行**不是**「不判了」。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。

**自用验用**：`_r99_dogfood.mjs` → **exit 0 · FAIL=0/5** —— ① 真仓 R5 PASS ② CRLF 完整记录 → exit 0 ③ **CRLF 删分数 → 闸 exit 1**（R5 `1 张 D2 记录不合规`）④ LF 完整记录 → exit 0 ⑤ CRLF 与 LF 判决一致。痕迹 `docs/review/round99-dogfood.txt`。**闸能红也能绿**。

## ⑤ 全量回归结果

typecheck ✓ **0** · 棘轮 ✓ **1536 文件 / 0 越线**（`file-size-baseline.json` 未改）· 文档引用 ✓ **9/9** · 账本 ✓ **8/8** · `check:review-independence` ✓ **exit 1 → exit 0（7/7）** · 全量 **4522 / 4511 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（对账 `newRed: []` / `goneRed: []` / `sameOrder: true`；既有红 9 条同名同序 → 基线豁免；4507→4511 = 新判据 +4）。
**既有红基线名单**（9 条 · 本轮未变）：`version-ssot-check` ×3 · `playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1 · `check-review-independence` ×2（后 2 条断言本地 30 轮 / 4 权限面轮 / 10 张 D2 —— 本地浅克隆只有 10 轮 / 1 权限面轮 / 7 张 D2 = **本地环境事实**，基线豁免）。

**提交纪律**：精确路径提交，`git diff --cached --name-only` 恰为 2 个文件（闸 + 新判据）；19 个既有脏文件**一个都没被携带**（轮 81 教训未重演）。

## ⑥ 交付物路径

`docs/review/round99-rsi-round.md`（记录）· `round99-{facts,baseline-vitest,after-vitest,reconcile,red-newjudge,green-newjudge}.json` / `round99-dogfood.txt` · 新判据 `server/tests/scripts/check-review-independence-crlf.test.ts` · 改 `scripts/check-review-independence.mjs`（读入口 +7 行）· 脚本 `server/scripts/_r99_{facts,probe_ci,probe_d6,probe_r5,probe_heads,probe_head2,probe_crlf,probe_crlf_all,probe_g1,probe_g2,probe_size,dogfood,reconcile,sum,evidence}.mjs` · **生产行为改动 0** · **`CAPABILITY-LEDGER.md` 未改写**（不在白名单 → 登记在记录 + 对账表）· **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R84-C1**（需人决策 · **连续第 16 轮未选**）· **R83-C5**（权限侧 · 实测 19 已跟踪 + 654 未跟踪）· **R98-C2**（权限侧 · studio 目录未入库）· **R99-C2（新立）**：`check:defects` D6 26 处 `fixed_in` 指向本地不存在的 tag —— 根因 = 本地浅克隆（`shallow=true`）；**不是数据缺陷**（CHANGELOG 36 段含这些版本），处置须由权限侧**拉全历史 / 深克隆**或让闸区分「本地无 tag」与「tag 真不存在」· **R99-C3（新立）**：`check-eval-config` 红 —— `server/.env` 的 `TRIAL_BASE_URL` 与源码不一致，`.env` 未入 git 且**禁写**（硬约束 1）→ 权限侧处置 · ~~**R99-C1**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 修复类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（+2 新立 R99-C2 / R99-C3 · −1 闭合 R99-C1） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 4 例 | PASS |

写范围仅 `scripts/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=10225522 / completion=26886（由宿主提供 · CodeLens 按 §15.2「拿不到 usage 时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」未自填数字，驱动补录）。
