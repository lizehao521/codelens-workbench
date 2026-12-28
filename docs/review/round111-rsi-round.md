# 轮 111 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 8/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本节另存 `round111-rsi-round-log-append.md` 供主日志合并（`RSI-REVIEW-LOG-NEW.md` 合并内容由本记录方备好，不直写主日志）。

已在两个范围内精确完成提交（`0c25fa7` 为单本体、`R111 记录` 为记录与证据），未携带工作区既有暂存/未跟踪文件。本轮收口：

---

**轮 111 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 8/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书 backlog 标注为空，按「既有红/未接线/判据塔缺口诊断立项」。诊断探针 `server/scripts/_r111_probe.mjs` 实测：轮 110（R110-C1）刚给 `buildDebtCoverage` 补了全量口径 `allRatio` 等 8 个字段，但自检闸 `node scripts/review/gate-debt.mjs --check` 只验「schema 常量名 / 5 个 lib 导出齐 / 只读护栏」，对 `buildDebtCoverage` 的行为**零探针**（输出 `allRatio`/`ratio`/`全量口径` 三项全 false）。若有人把全量口径分母误改回 blocking（或 `allRatio` 硬写 1 掩盖裸奔），`--check` 仍 exit 0 报 `[OK]` —— 这正是 R58-C5 修过的「自检空转」在新增全量口径上的残留缺口。立项 **R111-C1**。择优：剩余存量 backlog（R110-C2 76 条非阻断回归是否补判据/设阈值需人定；R84-C1 需人决策；R83-C5/R98-C2 权限侧；R99-C2/R100-C2 浅克隆缺 tag；R99-C3 `.env*` 禁写）外部依赖重或需人定；R111-C1 直接巩固上轮新口径的闸门自检（判据/闸门/账本三问中的「闸门」），零外部依赖、可独立红→绿，优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R111-C1（诊断新立） | 增强 | `scripts/review/lib/gate-debt.mjs`（新增纯函数 `checkDebtCoverageSelf(impl = buildDebtCoverage)`：合成夹具「0 blocking + 1 条非阻断裸奔」断言 `ratio===1 && allRatio===0 && allItems===1`，可注入坏 impl 验判别力；压缩注释保持 ≤300 行）· `scripts/review/gate-debt.mjs`（`--check` 导入并调用 `checkDebtCoverageSelf()`、导出表同步检查、输出增「全量口径自检（ratio=1 时 allRatio=0 裸奔不掩盖）」）· 新判据 `server/tests/scripts/debt-check-coverage-probe.test.ts`（3 例含反向探针）· `review-preferences.json` 登记 `review-gate-debt-check-coverage-self`（第 27 条） | 3 例红→绿（含 `allRatio` 硬编码 1 必被打红的反向探针 + 只读锁）· `--check` exit 0 且输出含 `allRatio` / `全量口径自检` · 既有 blocking-only 口径逐字段不变 · 行数棘轮 0 越线 · 引入红 0 | `0c25fa7` | 验收绿 |
| R111-C2（新立） | 核查 | `--check` 同样未覆盖 `buildDebtHistory` / `compareDebt` 的行为探针（仅查导出 typeof function）；是否需要扩自检覆盖面或保持轻量，列入下轮候选 | 待定 | — | 待办 |

闸三问：判据=3 例新测试（含「`allRatio` 硬编码 1」反向探针 + `--check` 前后真台账/manifest 字节不变只读锁）+ 真 `--check` CLI 探针；闸门=typecheck + 行数棘轮 + `gate-debt --check` + `--coverage` + `repro --check/--verify` + 偏好 `--check` + 判据塔 + 全量 vitest；账本=本轮记录 + `round111-dogfood.txt` + `review-preferences.json` 新条目（`CAPABILITY-LEDGER.md` 根文件不在写白名单，账本同步登记于本轮对账）。未动 `review-baseline.json` / `gate-debt.json`（只读）/ `manifest.json` / `server/src/**`；新问题另立 R111-C2，未顺手修。

**③ 逐单红→绿读数**

首跑 exit 1 · **2 failed / 1 passed**（先绿者＝「`--check` 只读：真台账与 manifest 逐字节不变」锁，判别力在；失败 2 例＝`--check` stdout 不含 `allRatio`/`全量口径自检`、`lib` 导出 `checkDebtCoverageSelf` 为 undefined）→ 实现到绿 → **3/3 passed**（JSON 报告 `round111-green-probe.json` 连带 `gate-debt.test.ts` 7/7、`debt-coverage-all-scope.test.ts` 7/7 全绿）。`tests/scripts` 全跑 **312 例 · 305 passed / 5 failed / 2 pending**（5 条 failed 与轮 110 基线同名同序，均为基线豁免的浅克隆缺 tag / 台账数字类）。自用验用 `_r111_dogfood.mjs` **FAIL=0/8**（经真实 CLI 入口触发 `checkDebtCoverageSelf` 并留痕 `round111-dogfood.txt`）。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=pass · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2/L3 与 `plan.admission` unexec（UNEXEC ≠ PASS）。

**⑤ 全量回归结果**

typecheck 0 · 行数棘轮 **1628 文件 / 0 越线**（`gate-debt.mjs` 库文件保持 ≤300 行）· `repro --check` 0 · `--verify` exit 0（0/0/0）· `gate-debt --check` 0（新增全量口径自检）· 偏好 `--check` 0（27 条 / source 全部存在）· 全量 vitest **4571 tests · 4560 passed / 9 failed / 2 pending**（基线轮 110 = 4568 / 4557 / 9 / 2，+3 全部来自本轮新判据 3/3 绿）→ **引入红 0**；9 条 failed 与基线同名同序 → 基线豁免。

**⑥ 交付物路径**

`docs/review/round111-rsi-round.md` · `round111-rsi-round-log-append.md`（合并节）· 证据 `round111-green-probe.json` / `round111-full-vitest.json` / `round111-full-vitest-summary.json` / `round111-scripts-vitest.json` / `round111-dogfood.txt` · 脚本 `server/scripts/_r111_probe.mjs` / `_r111_dogfood.mjs` / `_r111_vsum.mjs` · 判据 `server/tests/scripts/debt-check-coverage-probe.test.ts` · 提交 `0c25fa7`（单本体 7 文件，精确路径 add）+ `592a219`（记录与证据）+ `66d536f`（主日志合并节，备合并）。

**⑦ 剩余 backlog**

R111-C2（新立 · `--check` 对 compareDebt/buildDebtHistory 行为探针缺口核查）· R110-C2（76 条 P2/P3 未结回归补判据 / `allRatio` 阈值需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立 / −0 闭合，活跃数如实登记 +2）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`、`scripts/review/`、`scripts/governance/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。**本轮结论：R111-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供
