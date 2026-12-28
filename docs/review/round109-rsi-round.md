# 轮 109 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 6/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 109 · 自主 RSI 收口（内容已备好，提交已完成：`f283cc8` 单本体 + 记录与证据提交见 ⑥）**

**① 自主 RSI 择优声明**
选中的单是 **R108-C2**（上轮新立，backlog 中唯一「零外部依赖 + 判据资产账本不一致」的单）：轮 108 把 15 份 `.repro.mjs` 入库后，`docs/review/repro/` 盘上 20 份判据里只有 5 份被 `manifest.closed` 认领，**15 份是孤儿**（既不在 `entries`、也不在 `closed`）。实测（`server/scripts/_r109_probe.mjs`）：12 份 `L2Q-empty-catch` 已 GREEN + 3 份 `Q2L-high-cyclomatic @ JudgePanelModal.tsx` 仍 RED（cyclomatic 26 / 16 / 23）。孤儿 = 判据资产在盘上但**两本账都查无此条**：`--verify` 因 `entries=0` 只报 counts 全 0，`gate-debt` 台账只收 regression，而这 3 条的 file 在 `review-baseline.json` 里 `base=3 = now=3`（delta 0）→ 谁也没记着它们（§8 账本只记事实）。
择优理由：R84-C1 需人决策（ADR-023）；R83-C5 / R98-C2 权限侧（`studio.*` 仍 `??`）；R99-C2 / R100-C2 根因浅克隆缺 tag；R99-C3 涉 `.env*` 禁写。R108-C2 不依赖外部条件、可独立红→绿，且属**闸门证据账本完整性**（判据在盘上、账上无名 → 同一证据目录两套读数），优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R109-C1（承接 R108-C2） | 修复 | `docs/review/repro/manifest.json`（15 条孤儿逐条裁定入 `closed[]`：`closedIn=R109-C1` + reason + `verifyAt` + file + spec；`entries` 保持 0，`counts` 生成快照不改写）· 新判据 `server/tests/scripts/repro-orphan-adjudicated.test.ts`（6 例含 1 反向探针）· 两处旧判据的 `closed.length===5` 锚点改为按 `closedIn` 分组 | 6 例红→绿 · 盘上 20 份全被 `entries ∪ closed` 认领（孤儿 0）· 12 fixed / 3 still-red 分账 · 3 条 still-red 的 baseline 同键=3（delta 0 非回归）· `--verify` exit 0 counts 全 0 不变 · `--coverage` stale 0 · 20 份均 tracked · 引入红 0 | `f283cc8` | 验收绿 |
| R109-C2（新立） | 核查 | `gate-debt --coverage` 的分母只算 `blocking`（failOn=P0,P1）；当前 blocking=0 → `ratio=1` **恒绿**，76 条 P2/P3 未结回归的复现判据覆盖度无人计算（本轮 15 条孤儿正因此隐身） | 待定 | — | 待办 |

闸三问：判据=6 例新测试 + 真 `manifest.json` 读数 + 1 反向探针；闸门=typecheck + 行数棘轮 + `repro --check` / `--verify` + `gate-debt --check` / `--coverage` / `--reconcile` + `--gate` + 全量 vitest；账本=本轮记录 + `round109-dogfood.txt`。**未动** `scripts/review/**`（口径与 `runReproSpec`/`verifyManifest` 语义不变）、`gate-debt.json`、`review-baseline.json`、`server/src/**`。新发现**未顺手修**，另立 R109-C2。

**③ 逐单红→绿读数**
首跑（改 manifest 前）**exit 1 · 3 failed / 3 passed**（反向探针①、只读不变量④、tracked ⑤ 先绿 = 判别力在；失败例①列出 15 份孤儿、②`closed.length` 为 5 而非 20、③ still-red 计数 0 而非 3）→ `_r109_apply.mjs` 写入裁定后 **6/6 passed**。连带两处旧锚点按新事实对齐（**口径未放宽，仅从「closed 恒为 5 条」改成「closedIn=R107-C1 组恒为 5 条 + 全部 closed 判据均在跟踪集合内」**）：`repro-manifest-closed.test.ts` ①、`repro-dir-tracked.test.ts` ③。`tests/scripts` 全跑 **302 tests · 295 passed / 5 failed / 2 pending**，5 条 failed 与轮 108 同名同序（`check-defects` ×2、`check-doc-figures` ×1、`check-review-independence` ×2）。自用验用 `_r109_dogfood.mjs` **FAIL=0/9**：closed 20 / entries 0、孤儿 0、`--verify` exit 0 counts 全 0、`--coverage` stale 0、`--reconcile` unchanged=true 0/0/0/0、12 fixed / 3 still-red 且理由含「基线」「非回归」、baseline 同键=3 delta 0、反向探针仍判 still-red、20 份全部 tracked。

**④ 判据塔验收**
`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0 · verdict=pass · coverage 0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2/L3 及 `plan.admission` unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**
typecheck **exit 0** · 行数棘轮 **1621 文件 / 0 越线**（比轮 108 的 1613 增 8 = 本轮新增测试/脚本，无越线）· `repro --check` 0（4 度量 / 25 规则 / 2 不支持）· `repro --verify` **exit 0**（counts 全 0，与轮 108 同读）· `gate-debt --check` 0 · `--coverage` stale 0 / manifestKeys 0 · `--gate` **exit 0 PASS**（新增违规 76 项 / 阻断 0，与轮 104-108 同读）· `--reconcile` **unchanged=true（0/0/0/0）** · 全量 vitest **4561 tests · 4550 passed / 9 failed / 2 pending**（基线 4555/4544/9/2）→ **+6 全部来自本轮新判据（6/6 绿）**，**引入红 0**；9 条 failed 与基线同名同序（浅克隆缺 tag / 版本 SSOT / 文档数字台账）→ 基线豁免。

**⑥ 交付物路径**
`docs/review/round109-rsi-round.md` · `round109-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round109-gate-probe.json` / `round109-judgepanel-probe.json` / `round109-full-vitest.json` / `round109-full-vitest-summary.json` / `round109-scripts-vitest.json` / `round109-dogfood.txt` · 脚本 `server/scripts/_r109_probe.mjs` / `_r109_probe2.mjs` / `_r109_apply.mjs` / `_r109_vsum.mjs` / `_r109_dogfood.mjs` · 判据 `server/tests/scripts/repro-orphan-adjudicated.test.ts` · 提交 `f283cc8`（单本体 7 文件，精确路径 add，无既有脏文件被携带）。

**⑦ 剩余 backlog**
R109-C2（新立：`--coverage` 分母只算 blocking → P2/P3 覆盖度无人计算，blocking=0 时恒绿）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R108-C2~~ 已闭合移出。

**⑧ 自检读数**
H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`（含 `docs/review/repro/manifest.json`）、`server/tests/scripts/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R109-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」，不填数字）。
