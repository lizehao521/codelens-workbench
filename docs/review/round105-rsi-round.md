# 轮 105 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 2/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 105 · 自主 RSI 收口**

**① 自主 RSI 择优声明**

选中的单是 **R105-C1**，它承接上一轮新立的 R104-C1 中可独立闭环的那一半：`docs/review/gate-debt-history/` 盘上有 6 份历史快照，而 `git ls-files` 只认 2 份（12-26、12-28），12-24 的 3 份与 12-25 的 1 份都是**未跟踪**文件。`--history` 通过 `readdirSync` 读取，因此同一本账在两侧得到两套读数：本机是 6 份 / 首末 Δ 回归 −15、Δ 阻断 −16，干净检出只有 2 份，趋势只剩 79→76 一段。历史只有作者本机能看见，就是账本不许事实（§8）。

择优理由：R84-C1 需要人做决策（ADR-023）；R83-C5、R98-C2 属于权限侧（`studio.*` 仍为 `??`）；R99-C2、R100-C2 的根因是浅克隆缺 tag（环境事实）；R99-C3 涉及禁止写入 `.env*`。R105-C1 没有外部依赖，可以独立走完红→绿，而且它是 4 条债务判据的证据源，两侧读数不一致会让这些判据在 CI 与本地给出不同结论。本单内发现的 `repro/manifest.json` stale 3 键问题**没有顺手修**，另立 R105-C2 进队列。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R105-C1 | 修复 | 将 4 份未跟踪快照入库（12-24 的 3 份、12-25 的 1 份）；新判据 `server/tests/scripts/gate-debt-history-tracked.test.ts`（4 例，含 1 个反向探针） | 4 例红→绿 · 本机份数 = tracked 份数（6=6）· 未跟踪 0 · 反探针有效 · 引入红 0 | `93f691f` | 验收绿 |
| R105-C2（新立） | 修复 | `docs/review/repro/manifest.json` stale 3 键 | 待定 | — | 待办 |

闸三问：判据=4 例新测试；闸门=typecheck + 行数棘轮 + `--check` + `--reconcile` + 全量 vitest；账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 在写白名单外，未改）。本单不触碰 `server/src/**`，也不改台账口径与 `review-baseline.json`。

**③ 逐单红→绿读数**

首跑（先写判据）**exit 1 · 2 failed / 2 passed**：真仓未跟踪 4 项，`tracked 2` 与 `目录 6` 不符 → 用 `git add` 入库后 **4/4 passed**；既有 `gate-debt-history.test.ts` **7/7** 不退。自用验用 `_r105_dogfood.mjs` **FAIL=0/6**：`--history` count 6 等于 `git ls-files` 的 6 份，未跟踪 0，**反向探针**（拷历史目录删 2 份 → 6→4，证明读数非恒真），`--reconcile` 仍 exit 0（0/0/0/0）。痕迹 `docs/review/round105-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true` · 金丝雀 0.756（好 1 / 坏 0.244）；`plan.admission` 为 unexec，L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **1603 文件 / 0 越线** · 相关判据 **12/12** · `--gate` exit 0 PASS（新增违规 76 项 / 阈值 P0,P1 / 阻断 0）· `repro --verify` exit 0（5 条仍红 5 / 已转绿 0 / 漂移 0）· 全量 vitest **4544 tests · 4533 passed / 9 failed / 2 pending**（基线 4540 / 4529 / 9，+4=新判据）→ **引入红 0**；9 条 failed 与既有基线同名同序（`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2，浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round105-rsi-round.md`（本记录）· `docs/review/round105-rsi-round-log-append.md`（主日志合并节，主日志 840KB > 500KB 未直读 / 未直写）· 证据 `round105-gate-probe.json` / `round105-full-vitest-summary.json` / `round105-dogfood.txt` · 脚本 `server/scripts/_r105_dogfood.mjs` · 提交 `93f691f`（单本体 5 文件）+ `bb40670`（记录与证据 6 文件），`git diff --cached --name-only` 逐次核对，未携带既有 23 项脏改动。

**⑦ 剩余 backlog**

R105-C2（新立）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R104-C1 的历史快照未入库半单~~ 已闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复类，无新增未接线，无账本状态漂移）· H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `docs/`、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R105-C1 验收绿，轮验绿。**

token 账：本轮 prompt=3560676 / completion=40268（来源：session_r105.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。