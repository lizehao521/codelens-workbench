# 轮 110 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

已在两个范围内精确完成提交（`976a198` 为单本体、`b15981c` 为记录与证据），且未携带既有暂存区遗留的文件。本轮收口：

---

**轮 110 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮 · 收口**

**① 自主 RSI 择优声明**

选中的单是 **R109-C2**（上一轮新立、本轮唯一在架可做单）。实测（`server/scripts/_r110_probe.mjs`）：`docs/review/gate-debt.json` = **76 条回归 / blocking 0**（P2 20 / P3 56），`failOn=[P0,P1]`；`gate-debt --coverage --json` → `blocking 0 / covered 0 / uncovered 0 / ratio 1`。分母只算 blocking，于是 blocking=0 时 `ratio` 恒 1（“无事可盖”），**76 条未结回归的复现判据覆盖度无人计算**（探针另测：76 条按 rule+file 对 manifest 覆盖度 = 0，全裸奔）。轮 109 那 15 份孤儿判据正因此隐身。择优：R84-C1 需人决策；R83-C5 / R98-C2 权限侧；R99-C2 / R100-C2 浅克隆缺 tag；R99-C3 涉 `.env*` 禁写；R109-C2 零外部依赖、可独立红→绿、只动只读纯函数 + CLI 渲染，属闸门读数口径（影响面最大），优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R110-C1（承接 R109-C2） | 修复 | `scripts/review/lib/gate-debt.mjs`（抽出 `classify(list)`；另加全量口径 `allItems/allUnsupported/allCoverable/allCovered/allUncovered/allCoverableCovered/allRatio/allCoverableRatio` + `nonBlockingUncovered[]`；既有 blocking-only 字段语义一个不动）· `gate-debt-cli.mjs`（「全量口径」文本行 + 非阻断未覆盖清单）· 新判据 `server/tests/scripts/debt-coverage-all-scope.test.ts`（7 例含 1 反向探针）· `review-preferences.json` 登记 `review-debt-coverage-all-scope` | 7 例红→绿 · 真读数 `allItems 76 → covered 0 / uncovered 76 / allRatio 0` · 旧 `ratio` 在 blocking=0 仍 1（回归锁）· 行数棘轮 0 越线 · 引入红 0 | `976a198` | 验收绿 |
| R110-C2（新立） | 增强 | 76 条 P2/P3 未结回归全量裸奔；是否按 P2 优先补判据、是否给 `allRatio` 设闸门阈值需人定（本轮只补读数，不改放行口径） | 待定 | — | 待办 |

闸三问：判据=7 例新测试（含「零 blocking 时 ratio 仍 1 而 allRatio 必须如实报裸奔」反向探针）+ 真数据自洽例；闸门=typecheck + 行数棘轮 + `gate-debt --check/--coverage/--reconcile` + `repro --check/--verify` + 偏好 `--check` + 全量 vitest；账本=本轮记录 + `round110-dogfood.txt` + 偏好新条目。未动 `review-baseline.json` / `gate-debt.json`（只读）/ `manifest.json` / `server/src/**`；新问题另立单，未顺手修。

**③ 逐单红→绿读数**

首跑 exit 1 · **6 failed / 1 passed**（先绿者＝「既有 blocking-only 口径逐字段不变」回归锁，判别力在；失败 6 例＝`allItems` 等新字段 undefined、CLI 文本无「全量口径」）→ 实现到绿 → **7/7 passed**；连带 `debt-repro-coverage` 8 / `debt-coverage-cap` 6 / `gate-debt*` 26 / `repro-orphan-adjudicated` 6 全绿（7 文件 48 例）。`tests/scripts` 全跑 309 例 · 302 passed / 5 failed / 2 pending（5 条与轮 109 同名同序）。实现期行数棘轮三度报 `gate-debt.mjs` 越线（313→311→305），压缩注释与排序块后回到 300 行内 0 越线。自用验用 `_r110_dogfood.mjs` **FAIL=0/14**。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=pass · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2/L3 与 `plan.admission` unexec（UNEXEC ≠ PASS）。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1623 文件 / 0 越线**（轮 109 = 1621，+2 = 新判据 + 探针/验用脚本）· `repro --check` 0 · `--verify` exit 0（0/0/0）· `gate-debt --check` 0 · `--coverage` exit 0（blocking 0 / ratio 1 / **allItems 76 / allRatio 0**）· `--reconcile --report round109-gate-probe.json` exit 0（**0/0/0/0 unchanged**）· 全量 vitest **4568 tests · 4557 passed / 9 failed / 2 pending**（基线 4561/4550/9/2，+7 全来自本轮新判据 7/7 绿）→ **引入红 0**；9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round110-rsi-round.md` · `docs/review/round110-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round110-full-vitest.json` / `round110-full-vitest-summary.json` / `round110-scripts-vitest.json` / `round110-dogfood.txt` · 脚本 `server/scripts/_r110_probe.mjs` / `_r110_dogfood.mjs` · 判据 `server/tests/scripts/debt-coverage-all-scope.test.ts` · 提交 `976a198`（单本体 6 文件）+ `b15981c`（记录与证据 6 文件）。

**⑦ 剩余 backlog**

R110-C2（新立）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R109-C2~~ 已闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`、`scripts/review/lib/`、`scripts/governance/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。**本轮结论：R110-C1 验收绿，轮验绿。**

token 账：本轮 prompt=7367040 / completion=34299（来源：session_r110.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。