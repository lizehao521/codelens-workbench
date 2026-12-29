# 轮 111 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 8/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 111 · 自主 RSI 处理上一轮遗留（backlog 择优） · 20 轮任务第 8/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空，因此我改为**自主诊断后立项**。诊断探针 `server/scripts/_r111_probe.mjs` 的实测结果是：轮 110 的 R110-C1 刚刚为 `buildDebtCoverage` 补上全量口径的 `allRatio` 等 8 个字段，但自检闸 `node scripts/review/gate-debt.mjs --check` 只校验「schema 常量名 / lib 导出 typeof / 只读护栏」，对覆盖度口径的**行为没有任何探针**（输出里 `allRatio`、`ratio`、「全量口径」三项全为 false）。如果有人把全量口径的分母误改回 blocking，或者把 `allRatio` 硬写成 1，`--check` 仍会 exit 0 并打印 `[OK]`。这正是 R58-C5 修过的「自检恒真」在新口径下的残留。因此我选定 **R111-C1**（增强）。择优理由：其余存量项（R110-C2 是否给 76 条非阻断回归补判据或设阈值、R84-C1 需人决策、R83-C5 / R98-C2 权限侧、R99-C2 / R100-C2 浅克隆缺 tag、R99-C3 涉 `.env*` 禁写）外部依赖重或需人定；R111-C1 直接补强上轮新口径的**闸门**自检（即判据、闸门、账本三问里的「闸门」），没有外部依赖，可以独立完成红→绿，优先于纯核查类事项。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R111-C1（诊断新立） | 增强 | `scripts/review/lib/gate-debt.mjs`（新增纯函数 `checkDebtCoverageSelf(impl = buildDebtCoverage)`：用合成夹具「0 条 blocking + 1 条非阻断裸奔」断言 `ratio===1 && allRatio===0 && allItems===1`，可注入坏实现来验证判别力）· `scripts/review/gate-debt.mjs`（`--check` 中导入并调用它，导出表同步检查 6 个函数，并输出「全量口径自检」）· 新判据 `server/tests/scripts/debt-check-coverage-probe.test.ts`（3 例，其中 1 个是反向探针）· `scripts/governance/review-preferences.json` 登记第 27 条 | 3 例红→绿；把 `allRatio` 硬编码为 1 必须被打红；`--check` exit 0 且输出包含 `allRatio`；既有 blocking-only 口径逐字段不变；行数棘轮 0 越线；引入红 0 | `0c25fa7` | 验收绿 |
| R111-C2（新立） | 核查 | 同一自检对 `compareDebt` / `buildDebtHistory` 也只有 typeof 检查，缺行为探针；是否扩大自检覆盖范围，列入下轮候选 | 待定 | — | 待办 |

闸三问：判据=3 例新测试（其中一条反向探针注入 `allRatio:1` 的坏实现，必须判红）+ `--check` 前后真台账和 manifest 逐字节不变的只读校验；闸门=typecheck、行数棘轮、`gate-debt --check`、`--coverage`、`repro --check/--verify`、偏好 `--check`、判据塔、全量 vitest；账本=本轮记录 + `round111-dogfood.txt` + 偏好新条目（`CAPABILITY-LEDGER.md` 不在写入白名单，账本同步登记进本轮对账）。未动 `review-baseline.json`、`gate-debt.json`（只读）、`manifest.json`、`server/src/**`；新问题另立 R111-C2，没有顺手修。

**③ 逐单红→绿读数**

首跑 exit 1，**2 failed / 1 passed**（先通过的是「`--check` 只读锁」，说明判据有判别力；2 例失败＝`--check` 输出不含 `allRatio` 和「全量口径自检」、lib 导出 `checkDebtCoverageSelf` 为 undefined）→ 实现到绿 → **3/3 passed**（`round111-green-probe.json`；连带 `gate-debt.test.ts` 7/7、`debt-coverage-all-scope.test.ts` 7/7 全绿）。`tests/scripts` 全跑 **312 例 · 305 passed / 5 failed / 2 pending**（5 条 failed 与轮 110 基线同名同序，均属基线豁免类）。自用验用 `_r111_dogfood.mjs` 经**真实 CLI 入口**触发 → **FAIL=0/8**，痕迹在 `round111-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2、L3 与 `plan.admission` 为 unexec（UNEXEC 不等于 PASS）。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1628 文件 / 0 越线** · `repro --check` 0 · `--verify` exit 0（0/0/0）· `gate-debt --check` 0（含新增的全量口径自检）· `gate-debt --coverage` → blocking 0 / ratio 1 / **allItems 76 / allRatio 0** · 偏好 `--check` 0（27 条，source 全部存在）· 全量 vitest **4571 tests · 4560 passed / 9 failed / 2 pending**（基线 4568 / 4557 / 9 / 2，+3 全部来自本轮新判据 3/3 绿）→ **引入红 0**；9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round111-rsi-round.md` · `docs/review/round111-rsi-round-log-append.md`（合并节，840KB 主日志未直读、未直写）· 证据 `round111-green-probe.json` / `round111-full-vitest.json` / `round111-full-vitest-summary.json` / `round111-scripts-vitest.json` / `round111-dogfood.txt` · 脚本 `server/scripts/_r111_probe.mjs` / `_r111_dogfood.mjs` / `_r111_vsum.mjs` · 判据 `server/tests/scripts/debt-check-coverage-probe.test.ts` · 提交 `0c25fa7`（单本体 7 文件）+ `592a219`（记录与证据）+ `66d536f`（合并节）+ `ceb25f8`（记录表回填）。

**⑦ 剩余 backlog**

R111-C2（新立）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。**R111-C1 已闭合。**

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立 / −1 闭合，活跃数如实登记）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`、`scripts/review/`、`scripts/governance/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`，未携带既有工作区脏文件（轮 81 教训）。**本轮结论：R111-C1 验收绿，轮验绿。**

token 账：本轮 prompt=15461927 / completion=79812（来源：session_r111.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。