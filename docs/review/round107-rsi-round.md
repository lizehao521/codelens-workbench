# 轮 107 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 4/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

两处提交已单独落盘：`ad7ddb5` 是变更单本身，`1849fb5` 是记录与证据；两次都用精确路径核对，没有携带既有脏改动。

---

**轮 107 · 自主 RSI 收口**

**① 自主 RSI 择优声明**

选中的单是 **R107-C1**，它把 R105-C2 与 R106-C2 两张待办合并结算。`docs/review/repro/manifest.json` 的 5 条复现判据在 R106-C1 口径对齐后，实测 `--verify` 为 **fixed 5 / stillRed 0 / error 0**（`closure.readyToClose=true`），但**一直没销账**。后果有三处：`repro-test.mjs --verify` 永久 `exit 1`（有 fixed 就有变化，永远进不了通过状态，导致闭环无终点）；`gate-debt.mjs --coverage` 永久 `stale 3`；5 条判据停在「待人工确认」，判据账是清是烂无人知道。

择优理由：R84-C1 需人决策（ADR-023）；R83-C5 / R98-C2 权限侧（`studio.*` 仍 `??`）；R99-C2 / R100-C2 根因是浅克隆缺 tag；R99-C3 涉 `.env*` 禁写。R107-C1 零外部依赖、可独立红 → 绿，且它决定这条闸链的终态读数能否收敛：**永久 exit 1 = 一条闸门被固定在红灯位置**，属红闸门最高优先。单内发现的新问题**未顺手修**，另立 R107-C2。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R107-C1 | 修复 | `manifest.json`（5 条已确认 fixed 摘出 `entries` → `closed[]` 留痕 slug/closedAt/closedIn/reason/verifyAt；生成快照 `counts` 保留，销账读数落 `countsAfterClose`）· 新判据 `server/tests/scripts/repro-manifest-closed.test.ts`（3 例含 2 反向探针）· 对齐 R106 判据⑤ exit 码 | 3 例红→绿 · `--verify` exit 0 / counts 全 0 · `--coverage` stale 3→0 · 反向探针 · 14 判据文件 89/89 不退 · 生成快照未改写 · 引入红 0 | `ad7ddb5` | 验收绿 |
| R107-C2（新立） | 修复 | `repro/` 下 15 个 `.repro.mjs` 未入库（`git ls-files` 只认 5 份 + manifest；盘上 20 份）—— 与 R105-C1 同族 | 待定 | — | 待办 |

闸三问：判据=3 例新测试 + 真 manifest CLI 读数 + 2 反向探针；闸门=typecheck + 棘轮 + `repro --check` + `gate-debt --check` + `--gate` + `--reconcile` + 全量 vitest；账本=本轮记录 + `round107-dogfood.txt`。**未动** `scripts/review/**`（口径与 `runReproSpec`/`verifyManifest` 语义不变）、`gate-debt.json`、`review-baseline.json`、`server/src/**`。

**③ 逐单红→绿读数**

首跑 **exit 1 · 2 failed / 1 passed**（反向探针③ 先绿 = 判别力仍在）：`entries` 仍 5 条断言失败、真 `--verify` 仍 exit 1 断言失败 → 销账后 **3/3 passed**。对齐中发现 R106 判据⑤ 把「exit 1 待确认」写死，销账后实测 exit 0 → 改为「有 fixed 才 exit 1；entries 已 0 故 exit 0」，**口径未放宽**（仍断言 stillRed 0 / error 0 / fixed===entries）。自用验用 `_r107_dogfood.mjs` **FAIL=0/7**：`--verify` exit 0 / 全 0 · 留痕 entries 0 / closed 5 · 生成快照 5/5 未改写 · `--coverage` stale 0 · 反向探针 1（无据空 catch → still-red 1，exit 0）· 反向探针 2（有据 → fixed 1，exit 1）· `--verify` 只读。

**④ 判据塔验收**

`_r92_tower.mjs` **exit 0**：verdict=pass · coverage=0.727（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` unexec、L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**

typecheck **exit 0** · 棘轮 **1609 文件 / 0 越线** · `repro --check` 0 · `gate-debt --check` 0 · `--gate` exit 0 PASS（76 项 / 阻断 0，与轮 104-106 同读）· `--reconcile` **unchanged=true** · `repro --verify` **exit 0**（R106 的 exit 1 收敛为绿 = 本单成果）· 全量 vitest **4552 tests · 4541 passed / 9 failed / 2 pending**（基线 4549/4538/9，+3 = 新判据）→ **引入红 0**；9 条 failed 与基线同名同序（缺 tag / 版本 SSOT）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round107-rsi-round.md` · `round107-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round107-gate-probe.json` / `round107-full-vitest-summary.json` / `round107-dogfood.txt` · 脚本 `server/scripts/_r107_dogfood.mjs` / `_r107_sum.mjs` · 判据 `server/tests/scripts/repro-manifest-closed.test.ts` · 提交 `ad7ddb5`（单本体 3 文件）+ `1849fb5`（记录与证据 7 文件）。

**⑦ 剩余 backlog**

R107-C2（新立）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R105-C2~~ / ~~R106-C2~~ 已由 R107-C1 合并闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −2 闭合，活跃数下降）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R107-C1 验收绿，轮验绿。**

token 账：本轮 prompt=10757422 / completion=64012（来源：session_r107.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。