# 轮 110 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 110 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮 · 收口**

**① 自主 RSI 择优声明**

选中的单是 **R109-C2**（上一轮新立、本轮唯一在架可做单）。实测读数（`server/scripts/_r110_probe.mjs`）：`docs/review/gate-debt.json` = **76 条回归 / blocking 0**（P2 20 / P3 56），`failOn=[P0,P1]`；`gate-debt --coverage --json` → `blocking 0 / covered 0 / uncovered 0 / ratio 1`。即 `buildDebtCoverage` 的分母只算 blocking，**blocking=0 时 ratio 恒 1（"无事可盖"）**，76 条未结回归的复现判据覆盖度**从来没人计算**（探针另测：76 条按 rule+file 对 manifest 的覆盖度 = 0，全是裸奔）。轮 109 那 15 份孤儿判据正是因此隐身——两本账都不查非阻断项。这违反 §18「覆盖率分母只算 available（有能力判定的）层」的同族口径问题，也是闸门证据面最大的一处盲区。

择优理由：R84-C1 需人决策；R83-C5 / R98-C2 权限侧；R99-C2 / R100-C2 浅克隆缺 tag；R99-C3 涉 `.env*` 禁写。R109-C2 零外部依赖、可独立红→绿、只动只读纯函数 + CLI 渲染，且属**闸门读数口径**（影响面最大、风险最低耦合），优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R110-C1（承接 R109-C2） | 修复 | `scripts/review/lib/gate-debt.mjs`（`buildDebtCoverage` 抽出 `classify(list)`；**另加**全量口径 `allItems/allUnsupported/allCoverable/allCovered/allUncovered/allCoverableCovered/allRatio/allCoverableRatio` + `nonBlockingUncovered[]`；既有 blocking-only 字段语义**一个不动**）· `scripts/review/lib/gate-debt-cli.mjs`（文本渲染「全量口径」行 + 非阻断未覆盖清单）· 新判据 `server/tests/scripts/debt-coverage-all-scope.test.ts`（7 例含 1 反向探针）· 偏好登记 `scripts/governance/review-preferences.json`（`review-debt-coverage-all-scope`） | 7 例红→绿 · 全量口径真读数 `allItems 76 → covered 0 / uncovered 76 / allRatio 0` · 旧口径 `ratio` 在 blocking=0 仍 1（回归锁）· 行数棘轮 0 越线 · 引入红 0 | 见提交 | 验收绿 |
| R110-C2（新立） | 增强 | 76 条非阻断未结回归（P2 20 / P3 56）**全量裸奔**：`allCovered 0 / allUncovered 76 / allRatio 0`，`nonBlockingUncovered[]` 已逐条列出（首条 `Q2L-high-cyclomatic @ permission-contract.ts now=3`）。是否按 P2 优先补复现判据、以及是否给 `allRatio` 设闸门阈值，需人定阈值（本轮只把读数补出来，不改闸门放行口径） | 待定 | — | 待办 |

闸三问：判据=7 例新测试（含「零 blocking 时 ratio 仍 1 而 allRatio 必须如实报裸奔」的反向探针，判别力在）+ 真数据自洽例；闸门=typecheck + 行数棘轮 + `gate-debt --check/--coverage/--reconcile` + `repro --check/--verify` + 偏好 `--check` + 全量 vitest；账本=本轮记录 + `round110-dogfood.txt` + `review-preferences.json` 新条目。**未动** `review-baseline.json`（改基线=把存量回归合法化，须单独立辩论单）、`gate-debt.json`（只读）、`manifest.json`、`server/src/**`。新问题另立 R110-C2，未顺手修。

**③ 逐单红→绿读数**

首跑 `tests/scripts/debt-coverage-all-scope.test.ts` → exit 1 · **6 failed / 1 passed**（先绿的那 1 例是「既有 blocking-only 口径逐字段不变」回归锁 = 判别力在；失败 6 例＝`allItems` 等新字段 undefined、CLI 文本无「全量口径」）→ 实现到绿 → **7/7 passed**；连带受影响的既有三份覆盖度判据 `debt-repro-coverage` 8 例 / `debt-coverage-cap` 6 例 / `gate-debt*` 26 例全绿（`tests/scripts` 7 文件 48 例全绿）。`tests/scripts` 全跑 **309 例 · 302 通过 / 5 failed / 2 pending**（5 条与轮 109 同名同序，非本轮引入）。自用验用 `_r110_dogfood.mjs` **FAIL=0/14**：`allItems 76 = blocking 0 + 非阻断 76`、`allCovered+allUncovered = 76`、`allUnsupported+allCoverable = 76`、旧 `ratio` 仍 1、新 `allRatio 0`、`nonBlockingUncovered` 76 条、幂等、台账/manifest 逐字节不变、`--check` exit 0。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=pass · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2/L3 与 `plan.admission` unexec（**UNEXEC ≠ PASS**）。本轮不改塔本身，只补闸门证据面的覆盖度读数口径。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1623 文件 / 0 越线**（轮 109 为 1621，+2 = 本轮新增判据 + 探针/验用脚本；实现期曾因 `gate-debt.mjs` 涨到 313 行触发 1 越线，压缩注释与排序块后回到 300 行内）· `repro --check` 0 · `--verify` exit 0（0 条 → 0/0/0）· `gate-debt --check` 0 · `--coverage` exit 0（blocking 0 · ratio 1 · **allItems 76 / allRatio 0**）· `--reconcile --report round109-gate-probe.json` exit 0（**0/0/0/0 unchanged**）· 全量 vitest **4568 tests · 4557 passed / 9 failed / 2 pending**（基线 4561/4550/9/2，+7 全来自本轮新判据 7/7 绿）→ **引入红 0**；9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round110-rsi-round.md` · `docs/review/round110-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round110-full-vitest.json` / `round110-full-vitest-summary.json` / `round110-scripts-vitest.json` / `round110-dogfood.txt` · 脚本 `server/scripts/_r110_probe.mjs` / `_r110_dogfood.mjs` · 判据 `server/tests/scripts/debt-coverage-all-scope.test.ts` · 改动 `scripts/review/lib/gate-debt.mjs` / `gate-debt-cli.mjs` / `scripts/governance/review-preferences.json`。

**⑦ 剩余 backlog**

R110-C2（新立：76 条 P2/P3 未结回归全量裸奔，补判据 / 设阈值需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R109-C2~~ 已闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`、`scripts/review/lib/`、`scripts/governance/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。**本轮结论：R110-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
