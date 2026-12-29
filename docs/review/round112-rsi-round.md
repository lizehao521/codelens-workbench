# 轮 112 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 9/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 112 · 自主 RSI 择优 · 20 轮任务第 9/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给的空 backlog，实测等于「上轮已闭合 R111-C1、R111-C2 新立待办」。本轮从 **R111-C2 择优接手**并新立 **R112-C1**。诊断探针 `server/scripts/_r112_probe.mjs` 实测：R111-C1 只给 `buildDebtCoverage` 补了行为探针，lib 其余 4 个导出在 `--check` 里**仍只有 `typeof`**——`--check` 的 stdout 实测 `compareDebt / reconcileDebt / buildDebtHistory / 对账 / 历史` 全为 **false**。后果可复现：`reconcileDebt.unchanged` 恒写 true → 对账永远 0/0/0/0、永不报警；`buildDebtHistory` 在单份快照上编造 trend；`snapshotFileName` 删掉冒号、点替换（Windows 文件名非法、字典序失效）——这三种坏法中，`--check` 都仍 exit 0 并打印 `[OK]`。择优理由：其余存量（R110-C2 需人定 / R84-C1 需人决策 / R83-C5、R98-C2 权限侧 / R99-C2、R100-C2 浅克隆缺 tag / R99-C3 涉 `.env*`）外部依赖重；R112-C1 直接补强**闸门自检**（三问里的「闸门」），零外部依赖、可红→绿独立验收，优于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R112-C1（承接 R111-C2） | 增强 | 新增 `scripts/review/lib/gate-debt-selfcheck.mjs`（4 个行为自检 + 排水口 `runGateDebtSelfChecks()`，均可注入 impl 做反向探针）· `scripts/review/gate-debt.mjs`（`--check` 调用，`[OK]` 增「行为自检四项」）· 新增判据 `server/tests/scripts/gate-debt-selfcheck-probe.test.ts`（8 例含 4 反向探针）· 偏好第 28 条 | 8 例红→绿；4 个坏实现必被打红；`--check` exit 0 且输出含 4 自检段；只读逐字节不变；行数棘轮 0 越线；引入红 0 | `71b37e9` | 验收绿 |
| R112-C2（新立） | 核查 | `lib/gate-debt-cli.mjs` 四个子命令分支（`--reconcile/--coverage/--history/--snapshot`）仍无常驻行为探针（仅 vitest 层） | 待定 | — | 待办 |
| R112-C3（新立） | 核查 | `.self-upgrade/backlog.json` 1.5MB 读不动且该目录**禁写** → 无自动派单入口；是否建只读投影 `docs/review/backlog-view.json` | 待定 | — | 待办 |

闸三问：判据=8 例新测试（4 反向探针）+ 只读逐字节校验 + `--check` exit 0；闸门=typecheck、行数棘轮、`--check`（CI static 已接）、`--coverage`、`repro --check/--verify`、偏好 `--check`、判据塔、全量 vitest；账本=本轮记录 + `round112-dogfood.txt` + 偏好第 28 条。未动 `review-baseline.json` / `gate-debt.json` / `manifest.json` / `server/src/**`；新问题另立 R112-C2/C3，未顺手修。

**③ 逐单红→绿读数**

首跑 exit 1 → **6 failed / 2 passed**（通过的两例是「只读」与「夹具形状」，证明判据测的是行为，并非恒真）→ 实现到绿 → **8/8 passed**；受影响 6 个测试文件 **38/38 全绿**。自用验用 `_r112_dogfood.mjs` 经**真实 CLI 入口** `node scripts/review/gate-debt.mjs --check` + lib 层坏实现注入 → **FAIL=0/10**，痕迹 `docs/review/round112-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2、L3 与 `plan.admission` 为 unexec（UNEXEC ≠ PASS）。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1639 文件 / 0 越线** · `gate-debt --check` 0（含四项新自检）· `--coverage` blocking 0 / ratio 1 / **allItems 76 / allRatio 0**（口径未动）· `repro --check` 0 · `--verify` 0/0/0 · 偏好 `--check` **28 条** 0 · `check:doc-refs` 9/9 · `check:review-independence` 7/7 · `tests/scripts` **320 例 · 313 passed / 5 failed / 2 pending**（基线 312/305/5/2，+8 = 本轮新判据）· 全量 vitest **4579 / 4568 passed / 9 failed / 2 pending**（基线 4571/4560/9/2）→ **引入红 0**，9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round112-rsi-round.md` · `docs/review/round112-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round112-dogfood.txt` / `round112-full-vitest(.json/-summary.json)` / `round112-scripts-vitest(.json/-summary.json)` · 脚本 `server/scripts/_r112_{probe,probe2,dogfood,vsum,vsum_full,lines,grep,wc}.mjs` · 判据 `server/tests/scripts/gate-debt-selfcheck-probe.test.ts` · 提交 `71b37e9`（单本体）+ `7afc341`（记录/证据）+ `17e1d7b`（读数回填）+ `c0be46b`（提交号回填）。

**⑦ 剩余 backlog**

R112-C2 · R112-C3 · R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。**R111-C2 已闭合。**

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立，活跃数如实登记）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `scripts/review/`、`scripts/governance/`、`server/tests/scripts/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`，未携带既有脏文件（轮 81 教训）。**本轮结论：R112-C1 验收绿，轮验绿。**

token 账：本轮 prompt=9194230 / completion=56777（来源：session_r112.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。