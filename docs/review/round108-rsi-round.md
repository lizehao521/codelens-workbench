# 轮 108 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 5/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

---

**轮 108 · 自主 RSI 收口**

**① 自主 RSI 择优声明**

选中的单是 **R107-C2**（上轮新立的唯一零外部依赖单）：`docs/review/repro/` 盘上有 **20** 份 `.repro.mjs`，`git ls-files` 只认 **5** 份 —— 其余 15 份（12 份 `L2Q-empty-catch` 已 GREEN + 3 份 `Q2L-high-cyclomatic` RED）是**未跟踪**文件。复现判据目录是 cross-review 闸链的证据源，任何按目录枚举消费它的人或脚本，在本机看到 20 条，而在干净检出 / CI 上只看到 5 条，同一份证据目录会出现两套读数（与 R105-C1 `gate-debt-history` 同族：**账本不许事实**，§8）。

择优理由：R84-C1 需要人决策（ADR-023）；R83-C5 / R98-C2 属于权限侧（`studio.*` 仍 `??`）；R99-C2 / R100-C2 的根因是浅克隆缺 tag（环境事实）；R99-C3 涉及 `.env*` 的禁写限制。R107-C2 不依赖外部条件，因此可以独立走完红→绿；它决定「复现判据本体」到底是版本库里的资产，还是只存在于作者本机的临时文件 —— 「判据在盘上、不在库里」会让闸门的证据在 CI 侧消失，属于**闸门证据缺失**一类，优先于纯核查类。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R108-C1（承接 R107-C2） | 修复 · 入库 | `docs/review/repro/` 15 份未跟踪 `.repro.mjs` 入库（内容逐字节未改，全部保留生成器头）；新判据 `server/tests/scripts/repro-dir-tracked.test.ts`（3 例含 1 反向探针） | 3 例红→绿 · 未跟踪 = 0 · tracked 份数 = 目录份数 = 20 · 反向探针有效（少跟踪 1 份必报）· `manifest.closed` 5 条锚点仍在库内 · `--verify` / `--check` / `--coverage` 读数不变 · 9 个既有 repro/debt 判据文件 57/57 不退 · 引入红 0 | `b39291c` | 验收绿 |
| R108-C2（新立） | 核查 | `Q2L-high-cyclomatic @ JudgePanelModal.tsx` 3 条 RED 复现判据（L186 C=26 / L368 C=16 / L61 C=23）现在才在库里可见：此前干净检出侧 0 条、作者本机 3 条 —— 3 条**从未被任何闸门消费**（不在 `gate-debt.json` items 里，故 `--coverage` 不报 stale）。需裁定「真回归 → 进债务台账 / 已判有据 → 销账」 | 待定 | — | 待办 |

闸三问：判据=新测试 3 例（含反向探针）+ 真仓 `git ls-files` 读数 + 目录份数读数；闸门=typecheck + 行数棘轮 + `repro --verify` + `repro --check` + `gate-debt --check` + `--coverage` + `--gate` + `--reconcile` + 全量 vitest；账本=本轮记录 + `round108-dogfood.txt`。**未动** `scripts/review/**`（口径与 `runReproSpec`/`verifyManifest`/`buildDebtCoverage` 语义不变）、`manifest.json`、`gate-debt.json`、`review-baseline.json`、`server/src/**`、`client/src/**`；新发现的 3 条 RED 判据**未顺手修**，另立 R108-C2。

**③ 逐单红→绿读数**

首跑（先写判据）**exit 1 · 1 failed / 2 passed**（反向探针 + `manifest.closed` 锚点先绿 = 判别力仍在；失败例报 `untracked` 列出 15 份）→ `git add` 15 份精确路径入库后 **3/3 passed**；9 个既有 repro / gate-debt 判据文件 **57/57** 不退。自用验用 `server/scripts/_r108_dogfood.mjs` **FAIL=0/7**：盘上 20 = tracked 20 · 目录未跟踪 0 · 暂存区仅本单 16 文件（15 入库 + 1 判据，0 外部脏文件）· 15 份新增均含生成器模板头（内容未手改）· `--verify` 仍 exit 0 / counts 全 0 · `--check` exit 0 · `--coverage` 仍 `stale 0`。痕迹 `docs/review/round108-dogfood.txt`。

另跑一次目录级读数（`server/scripts/_r108_probe2.mjs`，逐条真跑 20 份 `.repro.mjs`）：**GREEN 17 / RED 3 / ERROR 0** —— 20 份现在都在版本库里，因此这一读数在干净检出侧同样成立。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：verdict=pass · coverage=0.727（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` unexec、L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **1613 文件 / 0 越线** · `repro --verify` **exit 0**（entries 0 / stillRed 0 / fixed 0 / error 0，与轮 107 同读）· `repro --check` **exit 0**（4 度量 / 25 规则命中 / 2 不支持）· `gate-debt --check` **exit 0** · `--coverage` **stale 0** · `--gate` **exit 0 PASS**（76 项 / 阻断 0，与轮 104-107 同读）· `--reconcile` **unchanged=true**（0/0/0/0）· 全量 vitest **4555 tests · 4544 passed / 9 failed / 2 pending**（基线 4552 / 4541 / 9，+3 = 新判据）→ **引入红 0**；9 条 failed 与轮 107 基线**同名同序**（`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2，浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round108-rsi-round.md`（本记录）· `docs/review/round108-rsi-round-log-append.md`（合并节，840KB 主日志未直读 / 未直写）· 证据 `round108-full-vitest.json` / `round108-full-vitest-summary.json` / `round108-gate-probe.json` / `round108-dogfood.txt` · 脚本 `server/scripts/_r108_probe.mjs` / `_r108_probe2.mjs` / `_r108_dogfood.mjs` / `_r108_sum.mjs` / `_r108_mksummary.mjs` · 判据 `server/tests/scripts/repro-dir-tracked.test.ts` · 提交 `b39291c`（单本体 16 文件：15 入库 + 1 判据）+ 记录与证据提交（精确路径，未携带既有脏改动）。

**⑦ 剩余 backlog**

R108-C2（新立）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R107-C2~~ 已由 R108-C1 闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复 + 入库，无新增未接线，`manifest.json` / `gate-debt.json` 未改）· H3 PASS（+1 新立 / −1 闭合，活跃数持平）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `docs/review/`、`server/tests/scripts/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R108-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造；由驱动补录）。
