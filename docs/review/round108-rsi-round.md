# 轮 108 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 5/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 108 · 自主 RSI 收口（内容已备好，提交已完成：`b39291c` 单本体 + `eca05a9` 记录与证据）**

**① 自主 RSI 择优声明**
选中的单是 **R107-C2**（上轮新立，是唯一不依赖外部条件的单）：`docs/review/repro/` 盘上有 **20** 份 `.repro.mjs`，`git ls-files` 只跟踪 **5** 份 → 15 份未跟踪（12 份 `L2Q-empty-catch` 已 GREEN + 3 份 `Q2L-high-cyclomatic` RED）。复现判据目录是 cross-review 闸门链路的证据来源，因此按目录枚举读取该目录的脚本，在作者本机看到 20 条，在干净检出或 CI 上只看到 5 条 —— 同一证据目录会出现两套读数（与 R105-C1 同族，§8 账本不许事实）。择优理由：R84-C1 需要人决策；R83-C5、R98-C2 涉及权限；R99-C2、R100-C2 因浅克隆缺少 tag；R99-C3 涉及 `.env*` 禁止写入。本单不依赖外部条件、可独立完成从红到绿的验证，且属于**闸门证据缺失**（判据只在盘上、不在库里），优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R108-C1（承接 R107-C2） | 修复·入库 | 15 份未跟踪 `.repro.mjs` 入库（逐字节未改，保留生成器头）；新判据 `server/tests/scripts/repro-dir-tracked.test.ts`（3 例含 1 反向探针） | 3 例红→绿 · 未跟踪 0 · tracked=目录=20 · 反向探针有效 · `manifest.closed` 5 条锚点在库内 · `--verify`/`--check`/`--coverage` 读数不变 · 9 个既有 repro/debt 判据 57/57 不退 · 引入红 0 | `b39291c` | 验收绿 |
| R108-C2（新立） | 核查 | 3 条 `Q2L-high-cyclomatic @ JudgePanelModal.tsx` RED 判据此前在干净检出中不可见，也从未进入 `gate-debt.json`（故 `--coverage` 不报 stale）→ 需裁定「真回归进台账 / 已判有据销账」 | 待定 | — | 待办 |

闸三问：判据=3 例新测试+真 `git ls-files` 读数；闸门=typecheck+棘轮+`repro --verify/-check`+`gate-debt --check/--coverage`+`--gate`+`--reconcile`+全量 vitest；账本=本轮记录+`round108-dogfood.txt`。**未动** `scripts/review/**`、`manifest.json`、`gate-debt.json`、`review-baseline.json`、`server/src/**`。新发现**未顺手修**，另立 R108-C2。

**③ 逐单红→绿读数**
首跑 **exit 1 · 1 failed / 2 passed**（反向探针 + closed 锚点先绿=判别力仍在；失败例列出 15 份 untracked）→ 入库后 **3/3 passed**；既有 9 个判据文件 **57/57**。自用验用 `_r108_dogfood.mjs` **FAIL=0/7**：20=20、未跟踪 0、暂存区仅本单 16 文件（0 外部脏文件）、15 份含生成器头、`--verify` exit 0/counts 全 0、`--check` 0、`--coverage` stale 0。逐条真跑 20 份判据：**GREEN 17 / RED 3 / ERROR 0**。

**④ 判据塔验收**
`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=pass · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**
typecheck 0 · 棘轮 1613 文件/0 越线 · `repro --verify` exit 0（entries 0）· `repro --check` 0 · `gate-debt --check` 0 · `--coverage` stale 0 · `--gate` exit 0 PASS（76 项/阻断 0，与轮 104-107 同读）· `--reconcile` unchanged=true（0/0/0/0）· 全量 vitest **4555 tests · 4544 passed / 9 failed / 2 pending**（基线 4552/4541/9，+3=新判据）→ **引入红 0**；9 条 failed 与轮 107 基线同名同序 → 基线豁免。

**⑥ 交付物路径**
`docs/review/round108-rsi-round.md` · `round108-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 证据 `round108-full-vitest.json` / `round108-full-vitest-summary.json` / `round108-gate-probe.json` / `round108-dogfood.txt` · 脚本 `server/scripts/_r108_probe.mjs` / `_r108_probe2.mjs` / `_r108_dogfood.mjs` / `_r108_sum.mjs` / `_r108_mksummary.mjs` · 判据 `server/tests/scripts/repro-dir-tracked.test.ts` · 提交 `b39291c`（16 文件）+ `eca05a9`（10 文件）。

**⑦ 剩余 backlog**
R108-C2（新立）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R107-C2~~ 已闭合移出。

**⑧ 自检读数**
H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符。**本轮结论：R108-C1 验收绿，轮验绿。**

token 账：本轮 prompt=4069768 / completion=24377（来源：session_r108.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。