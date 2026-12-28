# 轮 105 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 2/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直读；本轮节记录落于此文件，供主日志合并 / 引用。

**① 自主 RSI 择优声明**

本次选中的单是 **R105-C1**（承接上轮新立的 R104-C1 之可独立闭环半单）—— `docs/review/gate-debt-history/` 目录本地有 6 份历史快照，但 `git ls-files docs/review/gate-debt-history` 只认 2 份（12-26 / 12-28）：12-24 的 3 份 + 12-25 的 1 份是**未跟踪**文件。`--history` 读的是 `readdirSync`，于是同一本账在两侧给出两套读数：本机「6 份 / 首末 Δ 回归 −15 / Δ 阻断 −16」，干净检出 / CI 只有 2 份（趋势只剩 79→76 一段）。账本出现「只有作者本机看得见的历史」= 账本不许事实（§8 账本只记事实）。

择优理由（按影响面 × 风险 × 依赖）：其余候选全部不可动手——R84-C1 需人决策（ADR-023）；R83-C5 / R98-C2 需权限侧处理（`studio.*` 仍为 `??` 未入库）；R99-C2 / R100-C2 根因是浅克隆缺 tag（环境事实，非本仓可改）；R99-C3 涉及禁止写入 `.env*`。本轮另有一项候选（`repro/manifest.json` stale 3 键）**在本单内发现但不顺手修**，已另立 **R105-C2** 进队列。R105-C1 零外部依赖、红→绿可独立验收、且影响面最大（gate 债务台账是全仓 4 条债务判据的证据源，两侧读数不一致会让这 4 条判据在 CI 与本地给出不同结论）。

诊断实测（改动前）：`git ls-files docs/review/gate-debt-history` → 2 份；`ls` 目录 → 6 份；`--history` → 6 份快照 / 首末 Δ 回归 −15 / Δ 阻断 −16；`--gate` exit 0 PASS（新增违规 76 项，P0=0 / **P1=0** / 阻断 0）；`--reconcile --report docs/review/round105-gate-probe.json` exit 0（0/0/0/0，台账无语漂移）；`--coverage` blocking 0 → covered 0 / uncovered 0 / ratio 1，manifest 5 条 / 3 键 / stale 3。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 回滚点/提交 | 状态 |
|---|---|---|---|---|---|
| R105-C1 | 修复 | `docs/review/gate-debt-history/`（4 份未跟踪快照入库：12-24×3 + 12-25×1）· 新判据 `server/tests/scripts/gate-debt-history-tracked.test.ts`（4 例含 1 反向探针） | 判据 4 例红→绿 + 本机份数 = `git ls-files` 份数（6=6）+ 未跟踪快照 0 + 既有 history/reconcile 判据不退 + 轮验引入红 0 | `67142cc` · 单提交 `93f691f`（精确路径 5 文件） | 验收绿 |
| R105-C2（新立） | 修复 | `docs/review/repro/manifest.json` stale 3 键（manifest 键不在债务 items 里，`--coverage` 报 stale 3；债务 blocking=0 时 manifest 已越位） | 待定 | — | 待办（进 backlog） |

闸三问：判据=新测试 4 例（反向探针能红 / 真仓未跟踪=0 / 口径是 `git ls-files` 且 tracked 数 = 目录 .json 数 ≥4 含四个日期 / tracked 快照可被 `buildDebtHistory` 消费且 trend 非 null）；闸门=typecheck + 行数棘轮（1603 文件 / 0 越线）+ `--check` + `--reconcile` + 全量 vitest；账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 在写白名单外，未改）。本单不触碰 `server/src/**`、不改台账口径、不改 `review-baseline.json`（基线逐字节不变）。

**③ 逐单红→绿读数**

- 首跑（先写判据，未 `git add`）：**exit 1 · 2 failed / 2 passed**（① 反向探针 pass；② 真仓未跟踪 4 项 → `expected [...] to deeply equal []`；③ `tracked 2` vs `目录 6` → `expected 2 to be 6`；④ `buildDebtHistory` 消费 pass）。
- 实现到绿：`git add` 4 份快照（只入库，不改内容、不新增 7 号快照）→ **4/4 passed**；既有 `gate-debt-history.test.ts` **7/7 passed**（不退）。
- 自用验用 `node scripts/_r105_dogfood.mjs` → **FAIL=0/6**：`--history` exit 0 · count 6 ≥4 · **count == `git ls-files` 份数（6=6）** · 未跟踪快照 0 · **反向探针**（拷一份历史目录删 2 份 → count 6→4，证读数非恒真）· `--reconcile` 仍 exit 0（0/0/0/0，本单未动台账口径）。痕迹 `docs/review/round105-dogfood.txt`。

**④ 判据塔验收（§18 · L0-L3 三态）**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· `layerCoverage` L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true` · `towerCoverage=0.615`；L1 金丝雀 pass（score 0.756，好 1 / 坏 0.244）；L0 中 5 项 pass、`plan.admission` 为 unexec；L2/L3 unexec（**UNEXEC ≠ PASS**）。判据塔源码未改动。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **exit 0 · 1603 文件 / 0 越线**（新判据 1 件入扫，仍在 300 行内）· 新判据 **4/4** · 既有相关判据（`gate-debt-history` 7 · `gate-debt-r101c3-adjudication` 5）**12/12** · `gate-debt --check` exit 0 · `--reconcile` exit 0（0/0/0/0）· `--gate` exit 0 PASS（新增违规 76 项，阈值 P0,P1，阻断 0）· `repro-test --verify` exit 0（5 条仍红 5 / 已转绿 0 / 漂移 0）· 全量 vitest **4544 tests · 4533 passed / 9 failed / 2 pending**（基线 4540 / 4529 / 9，+4 = 新判据）→ **本轮引入红 0**；9 条 failed 与既有基线名单同名同序（`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2，均为浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

记录 `docs/review/round105-rsi-round.md` · 主日志追加节 `docs/review/round105-rsi-round-log-append.md`（主日志 840KB > 500KB，未直读 / 未直写）· 证据 `round105-gate-probe.json` / `round105-full-vitest-summary.json` / `round105-dogfood.txt` · 脚本 `server/scripts/_r105_dogfood.mjs` · 判据 `server/tests/scripts/gate-debt-history-tracked.test.ts` · 提交 `93f691f`（单本体 5 文件：4 快照 + 1 判据）。`git diff --cached --name-only` 逐次核对，未携带既有脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、历史 round 文档等 23 项既有改动全部留在工作区未入库）。

**⑦ 剩余 backlog**

R105-C2（新立）· R104-C1 的余半（`repro/manifest.json` stale，即 R105-C2 本体）· R84-C1（需人决策）· R83-C5（权限侧）· R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R104-C1 的「历史快照未入库」半单~~ 已由 R105-C1 闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复类，无新增未接线；本轮未新增能力，`CAPABILITY-LEDGER.md` 在写白名单外未改，无状态漂移）· H3 PASS（+1 新立 R105-C2 / −1 闭合 R105-C1，活跃条目数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `docs/`、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R105-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（Agent 不可见 usage；按 §15.2「拿不到时写『由宿主提供』，不估算不编造」，由驱动补录）。
