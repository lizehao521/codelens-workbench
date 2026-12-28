# 轮 112 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 9/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 112 · 自主 RSI 处理上一轮遗留（backlog 择优） · 20 轮任务第 9/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给的空 backlog 实为「上轮已闭合 R111-C1、R111-C2 新立待办」。本轮**从 R111-C2 择优接手**（诊断探针 `server/scripts/_r112_probe.mjs` + `_r112_probe2.mjs` 实测）：

- 轮 111 只给 `buildDebtCoverage` 补了行为探针（`checkDebtCoverageSelf`），lib 其余导出在 `--check` 里**仍只有 `typeof === 'function'`**；`--check` 的 stdout 实测 `compareDebt / reconcileDebt / buildDebtHistory / 对账 / 历史` **全为 false**。
- 后果可复现：`reconcileDebt` 的 `unchanged` 恒写 true → 对账永远 0/0/0/0、永不报警；`buildDebtHistory` 在单份快照上编造 trend；`snapshotFileName` 删掉冒号/点替换（Windows 非法文件名 + 字典序失效）—— 三种坏法 `--check` 都仍 exit 0 打印 `[OK]`。
- 这是 R58-C5（恒真自检）、R111-C1（覆盖度无行为探针）之后，同一「只验存在不验行为」缺口在**剩余 4 个纯函数**上的残留。

**择优理由**（按 影响面 × 风险 × 依赖）：其余存量项（R110-C2 是否给 76 条非阻断回归补判据、R84-C1 需人决策、R83-C5 / R98-C2 权限侧、R99-C2 / R100-C2 浅克隆缺 tag、R99-C3 涉 `.env*` 禁写）外部依赖重或需人定；R112-C1 直接补强**闸门自检**（判据/闸门/账本三问里的「闸门」），零外部依赖、可红→绿独立验收，优先于纯核查类事项。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R112-C1（承接 R111-C2） | 增强 | 新 `scripts/review/lib/gate-debt-selfcheck.mjs`（4 个行为自检 `checkCompareSelf` / `checkReconcileSelf` / `checkHistorySelf` / `checkSnapshotNameSelf` + 入口 `runGateDebtSelfChecks()`，每个可注入 impl 做反向探针）· `scripts/review/gate-debt.mjs`（导入并在 `--check` 里调用，`[OK]` 行增「行为自检四项」）· 新判据 `server/tests/scripts/gate-debt-selfcheck-probe.test.ts`（8 例，含 4 个反向探针）· `scripts/governance/review-preferences.json` 登记第 28 条 | 8 例红→绿；`--check` exit 0 且输出含 4 个自检段；4 个坏实现必须被打红；既有 `--check` 段与 blocking 口径逐字段不变；行数棘轮 0 越线；引入红 0 | `71b37e9` | 验收绿 |
| R112-C2（新立） | 核查 | `--reconcile` / `--coverage` / `--history` / `--snapshot` 四个**子命令分支**（`lib/gate-debt-cli.mjs`）仍无常驻行为探针（只有 vitest 层用例），是否扩进 `--check` 列入下轮候选 | 待定 | — | 待办 |
| R112-C3（新立） | 核查 | `.self-upgrade/backlog.json`（1.5MB 级）本轮读不动（Read 超限），且 `.self-upgrade/` 属**禁写**目录 → 无自动派单入口，只能靠轮任务书注入 backlog；是否建只读投影（写白名单内的 `docs/review/backlog-view.json`）列入下轮候选 | 待定 | — | 待办 |

闸三问：判据=8 例新测试（含 4 条反向探针，每个坏实现注入必须判红）+「真台账与 manifest 逐字节不变」的只读校验 + `--check` exit 0 断言；闸门=typecheck、行数棘轮、`gate-debt --check`（CI 已接：`npm run --silent review:debt -- --check`）、`--coverage`、`repro --check/--verify`、偏好 `--check`、判据塔、全量 vitest；账本=本轮记录 + `round112-dogfood.txt` + 偏好新条目（`CAPABILITY-LEDGER.md` 不在写白名单，账本同步登记进本轮对账）。未动 `review-baseline.json`、`gate-debt.json`（只读）、`manifest.json`、`server/src/**`；新发现另立 R112-C2 / R112-C3，没有顺手修。

**③ 逐单红→绿读数**

首跑 `npx vitest run tests/scripts/gate-debt-selfcheck-probe.test.ts`（cwd=server）→ **exit 1，6 failed / 2 passed**（先通过的两例正是「`--check` 只读」与「夹具自身形状」——说明判据在测行为不是恒真；6 例失败 ＝ `--check` 输出缺 4 个自检段 + `lib/gate-debt-selfcheck.mjs` 不存在）→ 实现到绿 → **8/8 passed**。连带受影响用例 `gate-debt` 7/7、`gate-debt-reconcile` 7/7、`gate-debt-history` 7/7、`debt-check-coverage-probe` 3/3、`debt-coverage-all-scope` 7/7、`gate-self-tests` 7/7 → **38/38 全绿**（无新增红）。

自用验用：`server/scripts/_r112_dogfood.mjs` 经**真实 CLI 入口**（`node scripts/review/gate-debt.mjs --check`）触发四项自检 + 在 lib 层注入 4 个坏实现验证判别力 → **FAIL=0/10**，痕迹 `docs/review/round112-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2、L3 与 `plan.admission` 为 unexec（UNEXEC ≠ PASS）。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1639 文件 / 0 越线**（承接轮次记录提交后复读；新增 `gate-debt-selfcheck.mjs` 124 行 / `gate-debt-selfcheck-probe.test.ts` 147 行，`gate-debt.mjs` 202 行，均 ≤300）· `repro --check` 0 · `--verify` exit 0（0/0/0）· `gate-debt --check` 0（含四项新行为自检）· `gate-debt --coverage` → blocking 0 / ratio 1 / **allItems 76 / allRatio 0**（读数与轮 111 一致，未改口径）· 偏好 `--check` 0（**28 条**，source 全部存在）· `check:doc-refs` 9/9 PASS · `check:review-independence` 7/7 PASS · `tests/scripts` **320 例 · 313 passed / 5 failed / 2 pending**（基线 312/305/5/2，+8 全来自本轮新判据 8/8 绿；5 条 failed 与基线同名同序 → 基线豁免）· 全量 vitest **4579 tests · 4568 passed / 9 failed / 2 pending**（基线 4571/4560/9/2）→ **引入红 0**；9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round112-rsi-round.md`（本文件）· `docs/review/round112-rsi-round-log-append.md`（合并节，840KB 主日志未直读、未直写，供有权限侧合并）· 证据 `docs/review/round112-dogfood.txt` / `round112-full-vitest.json` / `round112-full-vitest-summary.json` / `round112-scripts-vitest.json` / `round112-scripts-vitest-summary.json` · 探针/自用/汇总脚本 `server/scripts/_r112_probe.mjs` / `_r112_probe2.mjs` / `_r112_dogfood.mjs` / `_r112_vsum.mjs` / `_r112_vsum_full.mjs` / `_r112_lines.mjs` / `_r112_grep.mjs` / `_r112_wc.mjs` · 判据 `server/tests/scripts/gate-debt-selfcheck-probe.test.ts` · 实现 `scripts/review/lib/gate-debt-selfcheck.mjs` + `scripts/review/gate-debt.mjs` · 偏好第 28 条 · 提交 `71b37e9`（单本体 4 文件：+290/−1）+ `7afc341`（记录/合并节/痕迹/证据 15 文件）+ `17e1d7b`（读数回填）。

**⑦ 剩余 backlog**

R112-C2（新立）· R112-C3（新立）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。**R111-C2 已闭合（由 R112-C1 承接并验收绿）。**

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（本轮无新增能力条目；新实现是既有闸门自检的补强，非新对外能力）· H3 PASS（+0 新立，活跃数如实登记：R112-C2 / R112-C3 进 backlog）· H4 PASS（引入红 0；全量 9 条 failed 与基线同名同序）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `scripts/review/`、`scripts/governance/`、`server/tests/scripts/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（4 文件），未携带既有工作区脏文件（轮 81 教训）。**本轮结论：R112-C1 验收绿，轮验绿。**

token 账：由宿主提供（Agent 不可见，按 §15.2 不估算、不编造）。
