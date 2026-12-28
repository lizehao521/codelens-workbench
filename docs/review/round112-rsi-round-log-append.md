## 轮 112 · gate-debt 自检闸行为补全（承接 R111-C2）· 自主 RSI 择优 · 20 轮任务第 9/20 轮

> 本节为 `RSI-REVIEW-LOG-NEW.md`（840KB > 500KB 读上限，CodeLens 不直读/不直写）的**合并节**，供有权限侧合并。全文另见 `docs/review/round112-rsi-round.md`。

- **模式**：自主 RSI 择优（backlog 为空 → 诊断后自主立项；从轮 111 遗留 R111-C2 择优接手）
- **变更单**：R112-C1（增强，承接 R111-C2）→ 验收绿；新立 R112-C2 / R112-C3 进 backlog
- **提交**：`71b37e9` R112-C1 增强: gate-debt --check 补 4 个纯函数行为自检（compare/reconcile/history/snapshotFileName + 反向探针）

### 诊断（双循环互审）

- **空转清单 A1**｜`scripts/review/gate-debt.mjs` `--check`｜R111-C1 只给 `buildDebtCoverage` 补了行为探针，lib 其余 4 个导出仍只有 `typeof` 存在性检查（实测 `--check` 输出 `compareDebt=false / reconcileDebt=false / buildDebtHistory=false / 对账=false / 历史=false`）｜风险：把 `reconcileDebt.unchanged` 恒写 true（对账永不报警）、把单份快照编造 trend、删掉 `snapshotFileName` 的冒号/点替换，`--check` 都仍 exit 0 打印 [OK]｜修复方向：给 4 个纯函数补合成夹具 + 反向探针
- **裸奔清单 B1**｜同上｜`--check` 是 CI 阻断步骤（`npm run --silent review:debt -- --check`），其自检恒真等于 CI 假绿｜修复方向同 A1
- **闸三问**：A1 → 判据=`gate-debt-selfcheck-probe.test.ts`（8 例，含 4 个反向探针）；闸门=`--check` + CI static job + 行数棘轮 + typecheck；账本=本轮记录 + `round112-dogfood.txt` + 偏好第 28 条

### 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R112-C1 | 增强 | 空转 A1（承接 R111-C2） | `scripts/review/lib/gate-debt-selfcheck.mjs`（新，124 行）· `scripts/review/gate-debt.mjs`（203 行）· `server/tests/scripts/gate-debt-selfcheck-probe.test.ts`（新，147 行）· `scripts/governance/review-preferences.json`（第 28 条） | 8 例红→绿；4 个坏实现必被打红；`--check` exit 0 且输出含 4 个自检段；只读（台账/manifest 逐字节不变）；引入红 0 | `71b37e9` | 验收绿 |
| R112-C2 | 核查 | 诊断新立 | `scripts/review/lib/gate-debt-cli.mjs` 的 4 个子命令分支（`--reconcile` / `--coverage` / `--history` / `--snapshot`）仍无常驻行为探针（仅 vitest 层） | 待定 | — | 待办 |
| R112-C3 | 核查 | 诊断新立 | `.self-upgrade/backlog.json` 1.5MB 读不动且该目录**禁写** → 无自动派单入口；是否建只读投影 `docs/review/backlog-view.json` | 待定 | — | 待办 |

### 四步执行

1. **判据/红**：`gate-debt-selfcheck-probe.test.ts` 8 例（4 条反向探针）→ 首跑 **6 failed / 2 passed**（通过的 2 例是「只读」与「夹具形状」，证明判据测行为非恒真）
2. **实现到绿**：新 lib 提供 `checkCompareSelf` / `checkReconcileSelf` / `checkHistorySelf` / `checkSnapshotNameSelf` + 入口 `runGateDebtSelfChecks()`，`--check` 调用并 `[OK]` 增「行为自检四项」→ **8/8 passed**；受影响 6 个测试文件 **38/38 全绿**
3. **自用验用**：`_r112_dogfood.mjs` 经真实 CLI 入口 `node scripts/review/gate-debt.mjs --check` 触发四项自检 + lib 层注入 4 个坏实现 → **FAIL=0/10**，痕迹 `docs/review/round112-dogfood.txt`
4. **对账/账本/提交**：`71b37e9`（精确路径 4 文件，+290/−1）

### 验收（判据塔 + 全量回归）

- 判据塔：`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / L2=null / L3=null · l0Trusted=true · 金丝雀 0.756
- typecheck 0 · 行数棘轮 1635 文件 / 0 越线 · `gate-debt --check` 0 · `--coverage` blocking 0 / ratio 1 / allItems 76 / allRatio 0 · `repro --check` 0 · `--verify` 0/0/0 · 偏好 `--check` 28 条 0 · `check:doc-refs` 9/9 · `check:review-independence` 7/7
- 全量 vitest **4579 tests · 4568 passed / 9 failed / 2 pending**（基线 4571/4560/9/2）→ **引入红 0**，9 条 failed 与基线同名同序（基线豁免）
- `tests/scripts` **320 例 · 313 passed / 5 failed / 2 pending**（基线 312/305/5/2，+8 为本轮新判据）
- 自检 H1 UNEXEC / H2 PASS / H3 PASS / H4 PASS（引入红 0）/ H5 PASS

### 剩余 backlog

R112-C2 · R112-C3 · R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。**R111-C2 已闭合。**

token 账：由宿主提供（Agent 不可见，按 §15.2 不估算、不编造）。
