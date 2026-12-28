# 轮 104 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

## ① 自主 RSI 择优声明

**选中的单：R101-C3** —— `cross-review --gate` 的 76 项 P2/P3 增量**无载体、无裁决**，且债务台账 `docs/review/gate-debt.json` 仍是 12-26 的旧快照（报 **79 回归 / 4 阻断**，那 4 条 P1 已在轮 102 修完）→ `--reconcile` 实测 **exit 1**（台账空转）。

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R101-C3**（选中） | **中高**：闸的账本面 —— 76 项欠条没有任何落点，台账又是错的 | **高**：不裁决就只剩「`--update-baseline` 洗绿」一条歪路（把存量回归合法化） | **零**：只读报告 + 台账域 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | 需人决策 | 未选（连续第 20 轮） |
| R83-C5 | 低 | 中 | 需权限侧 | 未选 |
| R98-C2 | 低 | 低 | 需权限侧（`studio.*` 仍 `??` 未入库） | 未选（本轮复核仍红） |
| R99-C2 / R100-C2 | 中 | 中 | 环境事实（浅克隆缺 tag） | 未选（`check:defects` D6 仍 FAIL 26 处） |
| R99-C3 | 低 | 低 | 禁写 `.env*` | 未选（`check-eval-config` 仍红） |

**诊断实测**（`docs/review/round104-gate-baseline.json`）：`--gate` **exit 0 · PASS**，回归 76 项（P0=0 / **P1=0** / P2=20 / P3=56），阻断 0；`--reconcile` **exit 1**：added 1 / grown 1 / shrunk 1 / cleared 4（cleared = 3 条 `L2Q-empty-catch` + 1 条 `X2L-cross-hotspot`，即轮 102 修完的 P1 —— 台账还在报它们）。

**判为修复**（不是放宽闸）：76 项 **不落基线**（落基线 = 把存量回归合法化，须单独立辩论论文档），一律入债务台账（刷新快照、逐条可见、只许下降），并把「不落基线」写成裁决书落盘（`round104-gate-adjudication.json`，由报告程序化生成，不手抄数字）；`failOn` 不动（仍 `P0,P1`）——裁决 ≠ 降门槛。

**另立单 R104-C1**（进队列，不顺手修）：`docs/review/gate-debt-history/` 另有 **4 份 12-24/12-25 旧快照未入库**（`??`），本轮只提交了新的 1 份；另 `--coverage` 显示 manifest 5 条 / 3 键 / **stale 3**（复现判据与当前债务键不对齐）—— 与旧快照同属台账历史面对齐问题。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R101-C3** | 修复 | 空转#（R104-G1 · 76 项 P2/P3 无裁决 + 债务台账停更 79/4） | `docs/review/gate-debt.json`（刷新快照 79→76 / 4→0 阻断）· `docs/review/gate-debt-history/2026-12-28T03-47-38-455Z.json`（append-only 新快照）· `docs/review/round104-gate-adjudication.json`（裁决书，程序生成）· `docs/review/round104-gate-baseline.json`（本轮读数原文）· 新判据 `server/tests/scripts/gate-debt-r101c3-adjudication.test.ts`（**5 例**，含 1 反向探针） | 判据 5 例红→绿 + `--reconcile` exit 1→0 + `--gate` 仍 PASS + 基线文件逐字节不变 + typecheck/棘轮/判据塔/全量引入红 0 | `39768f2` · 单提交 `8713d18` | **验收绿** |
| **R104-C1**（新立） | 修复 | 空转#（R104-G2 · 历史快照 4 份未入库 + manifest stale 3 键） | `docs/review/gate-debt-history/`(4 份) · `docs/review/repro/manifest.json` | 待定 | — | **待办（进 backlog）** |

闸三问（R101-C3）：判据=新测试 5 例（台账==实测、反作弊不落基线、口径未放宽、欠条不丢、裁决书落盘）· 闸门=typecheck + 行数棘轮（1601 文件 / 0 越线）+ `--gate` + 全量 vitest · 账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单未改，已登记对账行）。

## ③ 逐单红→绿读数

| 状态 | 新判据 | 闸/台账 |
|---|---|---|
| 首跑（判据先行） | **exit 1 · 3 failed / 1 passed**（①③④红：台账 79 ≠ 本轮 76 · 旧台账 items 有 blocking=true · 76 项不在台账里；②反作弊绿 = 基线未被洗绿） | `--reconcile` **exit 1** · added 1 / grown 1 / shrunk 1 / cleared 4 |
| 实现到绿 | **exit 0 · 4/4**（刷新台账 + 快照后） | `--reconcile` **exit 0** · **0/0/0/0**；`--gate` exit 0 PASS |
| 补第 5 例（裁决书落盘） | **exit 0 · 5 passed** | `--history` 6 份快照，首末 Δ 回归 −15 / Δ 阻断 −16 |

**自用验用** `_r104_dogfood.mjs` → **exit 0 · FAIL=0/6**（痕迹 `docs/review/round104-dogfood.txt`）：
① 真仓 `--reconcile` exit 0（0/0/0/0）② `--gate` 仍 PASS（阻断 0）③ **反向探针**：删掉台账 3 条 → 对账**真红 exit 1**（「新增 3」）④ 还原后复绿 exit 0 ⑤ `review-baseline.json` 逐字节不变（sha `88d4af2adc62`）⑥ 台账已还原（逐字节）。

## ④ 判据塔验收（§18 · L0-L3 三态）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass` · `coverage=0.727`（executed 8/11，分母只算 available 层）· `layerCoverage` **L0=0.7 / L1=1 / L2=null / L3=null** · `l0Trusted=true`；L0 5 pass + `plan.admission` **unexec** · L1 金丝雀 pass（score 0.756）· L2/L3 **unexec**（UNEXEC ≠ PASS）。判据塔源码零改动。

## ⑤ 全量回归结果

| 门禁 | 读数 |
|---|---|
| typecheck（server） | **exit 0** |
| 行数棘轮 | **exit 0 · 1601 文件 / 0 越线**（`file-size-baseline.json` 未改） |
| 新判据 R101-C3 | **exit 0 · 5/5** |
| 相关既有判据（gate-debt / reconcile / history / coverage×2） | **exit 0 · 35/35** |
| `--gate` | **exit 0 · PASS** · 阻断 **0**（回归 76） |
| `--reconcile` | **exit 1 → exit 0**（0/0/0/0） |
| `repro --check` / `gate-debt --check` | exit 0 / exit 0 |
| 全量 vitest | **4540 tests · 4529 passed / 9 failed / 2 pending**（基线 4524 passed / 9 failed → **+5 = 新判据**） |

**本轮引入红 0**：9 条 failed 与既有基线名单**同名同序** —— `version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2（浅克隆缺 tag / 环境事实）→ 基线豁免。
**其余佐证闸**（非本轮改动面，抽跑）：`check-ledger` 8/8 · `check-value` 6/6（+`--project`）· `check-doc-refs` 9/9 · `check-change-forms` 8/8 · `check-service-writes` 5/5 · `check-version-ssot` 6/6 · `check-arch-drift` PASS。既有红（基线名单内）：`check-eval-config`（R99-C3 · `.env` 禁写）· `check-defects` D6（R99-C2 · 浅克隆）· `check-doc-figures` F3（R100-C2 · 同根因）。

## ⑥ 交付物路径

- 记录：`docs/review/round104-rsi-round.md`
- 主日志追加节（供有权限侧合并；主日志 840KB > 500KB 未直读/直写）：`docs/review/round104-rsi-round-log-append.md`
- 证据：`docs/review/round104-gate-baseline.json` · `round104-gate-adjudication.json` · `round104-dogfood.txt` · `round104-full-vitest.json` + `round104-full-vitest-summary.json` · `round104-gate-dogfood.json` · `round104-gate-timing.json`
- 脚本：`server/scripts/_r104_{probe,probe2,dogfood,vsum,adjudicate}.mjs`
- 提交：`8713d18`（单本体 5 文件，`git diff --cached --name-only` 恰为此 5 项；既有脏文件 0 个被携带）+ 记录提交

## ⑦ 剩余 backlog

**R104-C1**（新立 · 历史快照 4 份未入库 + manifest stale 3 键）· **R84-C1**（需人决策）· **R83-C5**（权限侧）· **R98-C2**（权限侧 · `studio.*` 未入库）· **R99-C2** / **R100-C2**（浅克隆缺 tag，同根因）· **R99-C3**（`.env` 禁写）。~~R101-C3~~ 已闭合移出。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 无新增未接线 | 修复类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（−1 闭合 R101-C3 · +1 新立 R104-C1） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9 同名同序 | PASS |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 5 例（判据塔实测 pass） | PASS |

写范围仅 `docs/`、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符；提交精确路径控制（轮 81 教训未重演）。

**本轮结论：R101-C3 验收绿（判据 5 例红→绿 + `--reconcile` exit 1→0 + 76 项裁决落盘不落基线 + 基线逐字节不变 + 轮验引入红 0），轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（Agent 不可见 usage，按 §15.2 不估算不编造）。
