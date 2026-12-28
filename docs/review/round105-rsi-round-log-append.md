## 轮 105 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 2/20 轮（合并节）

- 择优：R105-C1（承接 R104-C1 的「历史快照未入库」半单）。理由：其余候选需人决策 / 权限侧 / 浅克隆环境 / 禁写 `.env*`；本单零依赖、可独立红→绿，且 gate 债务台账是 4 条债务判据的证据源，两侧读数不一致会让判据在 CI 与本地给出不同结论。
- 诊断：`docs/review/gate-debt-history/` 盘上 6 份快照，`git ls-files` 只认 2 份（12-26 / 12-28）；12-24×3 + 12-25×1 未跟踪 → `--history`（`readdirSync`）本机读 6 份 / 首末 Δ 回归 −15 / Δ 阻断 −16，干净检出只 2 份（趋势只剩 79→76）。账本不许事实。
- 变更单 R105-C1（修复）：4 份未跟踪快照入库（不改内容、不新增快照）；新判据口径锁死为 **`git ls-files`**（干净检出侧事实源），不是 `readdir`。
- 红→绿：新判据 `server/tests/scripts/gate-debt-history-tracked.test.ts`（4 例含 1 反向探针）首跑 **2 failed / 2 passed**（未跟踪 4 项 · tracked 2 vs 目录 6）→ `git add` 后 **4/4 passed**；既有 `gate-debt-history.test.ts` 7/7 不退。
- 自用验用：`server/scripts/_r105_dogfood.mjs` **FAIL=0/6** —— `--history` count 6 == `git ls-files` 6 · 未跟踪 0 · **反向探针**（拷历史目录删 2 份 → 6→4，读数非恒真）· `--reconcile` 仍 exit 0（0/0/0/0）。痕迹 `docs/review/round105-dogfood.txt`。
- 判据塔：exit 0 · verdict=pass · coverage 0.727（L0 0.7 / L1 1 / L2、L3 unexec，UNEXEC ≠ PASS）· l0Trusted=true · 金丝雀 0.756。
- 全量：typecheck 0 · 棘轮 1603 文件 / 0 越线 · `--gate` PASS（76 项新增 / 阻断 0）· `repro --verify` 5 仍红 5 / 漂移 0 · vitest 4544 tests / 4533 passed / 9 failed（既有红 9 同名同序）→ **引入红 0**。
- 账本：`CAPABILITY-LEDGER.md` 不在写白名单未改（修复类、无新增能力；登记见 round105-rsi-round.md 对账行）。
- 提交：`93f691f`（单本体精确路径 5 文件 = 4 快照 + 1 判据）；未携带既有 23 项脏改动。
- 新立 R105-C2：`docs/review/repro/manifest.json` stale 3 键（`--coverage` 实测 stale 3，债务 blocking=0 时 manifest 已越位）→ 进 backlog，本单不顺手修。
- 剩余 backlog：R105-C2 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R100-C2 · R99-C3。~~R104-C1「历史快照未入库」半单~~ 闭合移出。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造）。
