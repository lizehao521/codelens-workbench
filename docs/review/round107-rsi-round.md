# 轮 107 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 4/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 107 · 自主 RSI 收口**

**① 自主 RSI 择优声明**

选中的变更单是 **R107-C1**，把 R105-C2 / R106-C2 两张待办合并结算：`docs/review/repro/manifest.json` 的 5 条复现判据在 R106-C1 口径对齐后实测 `--verify` **fixed 5 / stillRed 0 / error 0**（`closure.readyToClose=true`），但**销账一直没人做**。后果是三件事同时卡住：`node scripts/review/repro-test.mjs --verify` 永久 `exit 1`（有 fixed = 有变化，永远不会静），闭环没有终点；`node scripts/review/gate-debt.mjs --coverage` 永久报 `stale 3`（3 个 manifest 键不在债务 items 里）；5 个 `.repro.mjs` 与 manifest 的对应关系停在「待人工确认」这一档，谁也不知道这份判据账是清的还是烂的。

择优理由：R84-C1 需要人决策（ADR-023）；R83-C5、R98-C2 属于权限侧（`studio.*` 仍为 `??`）；R99-C2、R100-C2 的根因是浅克隆缺 tag（环境事实）；R99-C3 涉及禁止写入 `.env*`。R107-C1 无外部依赖，可独立红→绿，且它决定复现判据这条闸链的终态读数是不是可收敛（永久 exit 1 等于把一条闸门钉死在红灯位，属「红闸门」最高优先）。本单内发现的新问题**没有顺手修**，另立 R107-C2 进队列。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R107-C1 | 修复 | `docs/review/repro/manifest.json`（5 条已确认 fixed 从 `entries` 摘出 → `closed[]` 留痕含 slug/closedAt/closedIn/reason/verifyAt；生成快照 `counts` 保留，销账后读数落 `countsAfterClose`）；新判据 `server/tests/scripts/repro-manifest-closed.test.ts`（3 例含 2 反向探针）；顺带对齐 R106 判据 ⑤ 的 exit 码口径（`server/tests/scripts/repro-silenced.test.ts`） | 3 例红→绿 · `--verify` exit 0 / counts 全 0 · `--coverage` stale 3→0 · 反向探针（无据空 catch 仍 still-red / 有据仍 fixed·exit 1）· 14 个复现/gate-debt 判据文件 89/89 不退 · 生成快照 counts 未被改写 · 引入红 0 | `ad7ddb5` | 验收绿 |
| R107-C2（新立） | 修复 | `docs/review/repro/` 下 15 个 `.repro.mjs` 未入库（`git ls-files` 只认 5 份 + manifest；盘上 20 份 `.repro.mjs`）—— 与 R105-C1 同族：判据本体在盘上、不在版本库里，干净检出只看得见 5 份 + manifest（本单不顺手 add） | 待定 | — | 待办 |

闸三问：判据=3 例新测试 + 真 manifest `--verify`/`--coverage` CLI 读数 + 2 个反向探针；闸门=typecheck + 行数棘轮 + `repro --check` + `gate-debt --check` + `--gate` + `--reconcile` + 全量 vitest；账本=本轮记录 + `round107-dogfood.txt`（`CAPABILITY-LEDGER.md` 在写白名单外，未改）。本单未改动 `scripts/review/**`（不动口径、不动 `runReproSpec`/`verifyManifest` 语义）、未改 `gate-debt.json`、未改 `review-baseline.json`、未改 `server/src/**`。

**③ 逐单红→绿读数**

首跑（先写判据）**exit 1 · 2 failed / 1 passed**（反向探针③ 先绿 = 判别力仍在）：`entries` 仍 5 条 → 断言 `toEqual([])` 失败；真 manifest `--verify` 仍 exit 1 → 断言 `toBe(0)` 失败。销账后 **3/3 passed**。对齐过程中另发现 R106 判据 ⑤ 把「exit 1 待人工确认」写死了，销账后实测 exit 0 → 按新读数改为「口径不变：有 fixed 才 exit 1；entries 已 0 故 exit 0」并补注释，**口径未放宽**（仍断言 `stillRed 0 / error 0 / fixed === entries`）。既有 14 个复现 / gate-debt 判据文件 **89/89** 不退。自用验用 `server/scripts/_r107_dogfood.mjs` **FAIL=0/7**：`--verify` exit 0 / entries 0 / stillRed 0 / fixed 0 / error 0 · 销账留痕 entries 0 / closed 5 · 生成快照 counts 5/5 未被改写 · `--coverage` stale 0 · 反向探针 1（临时无据空 catch → still-red 1，exit 0 = 复现成立）· 反向探针 2（有据静默 → fixed 1，exit 1 待确认，口径不变）· `--verify` 只读（manifest 逐字节不变）。痕迹 `docs/review/round107-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true` · 金丝雀 0.756；`plan.admission` 为 unexec，L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **1609 文件 / 0 越线** · `repro --check` exit 0（4 度量 / 25 规则命中 / 2 不支持）· `gate-debt --check` exit 0 · `--gate` exit 0 PASS（76 项 / 阻断 0，与轮 104-106 同读）· `--reconcile` **unchanged=true**（added/grown/shrunk/cleared 全 0，台账 `docs/review/gate-debt.json` 未被本单触碰）· `repro --verify` **exit 0**（entries 0 → 全 0，本单成果，由 R106 的 exit 1 收敛为绿）· 全量 vitest **4552 tests · 4541 passed / 9 failed / 2 pending**（基线 4549 / 4538 / 9，+3 = 新判据）→ **引入红 0**；9 条 failed 与既有基线同名同序（`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2，浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round107-rsi-round.md` · `docs/review/round107-rsi-round-log-append.md`（主日志合并节，840KB 未直读 / 未直写）· 证据 `round107-gate-probe.json` / `round107-full-vitest-summary.json` / `round107-dogfood.txt` · 脚本 `server/scripts/_r107_dogfood.mjs` / `_r107_sum.mjs` · 判据 `server/tests/scripts/repro-manifest-closed.test.ts` · 提交 `ad7ddb5`（单本体 3 文件：manifest + 2 判据文件）+ 记录提交（记录与证据，精确路径），`git diff --cached --name-only` 逐次核对，未携带既有 23 项脏改动。

**⑦ 剩余 backlog**

R107-C2（新立：`repro/` 15 个 `.repro.mjs` 未入库）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R105-C2（manifest stale 3 键）~~ / ~~R106-C2（manifest 5 条 fixed 销账）~~ 已由 R107-C1 合并闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复类，无新增未接线）· H3 PASS（+1 新立 R107-C2 / −2 闭合 R105-C2 + R106-C2，活跃数下降）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `docs/review/repro/`（manifest）、`docs/review/`（记录与证据）、`server/tests/scripts/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R107-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字；来源：session_r107.jsonl summary，由驱动补录）。
