## 轮 104 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮（合并节）

- 择优：R101-C3（其余候选需人决策 / 权限侧 / 浅克隆环境 / 禁写 `.env*`；本单零依赖且能独立红→绿）。
- 诊断：`--gate` exit 0 PASS（回归 76：P0=0 / P1=0 / P2=20 / P3=56，阻断 0），但 76 项无任何裁决载体；`--reconcile` **exit 1**（added 1 / grown 1 / shrunk 1 / cleared 4）—— 台账 `gate-debt.json` 仍是 12-26 快照（79 回归 / 4 阻断，那 4 条 P1 轮 102 已修完）。
- 变更单 R101-C3（修复）：76 项 P2/P3 **不落基线**（落基线 = 把存量回归合法化），一律入债务台账并刷新快照；裁决书 `round104-gate-adjudication.json` 由报告程序化生成（不手抄数字）；`failOn` 不动（仍 P0,P1）。
- 红→绿：新判据 `server/tests/scripts/gate-debt-r101c3-adjudication.test.ts`（5 例，含 1 反向探针）首跑 **3 failed / 1 passed** → **5 passed**；`--reconcile` exit 1 → **exit 0（0/0/0/0）**。
- 自用验用：`_r104_dogfood.mjs` **FAIL=0/6**（真仓绿 → 删台账 3 条触发真红 exit 1 → 还原复绿；`review-baseline.json` 逐字节不变 sha 88d4af2adc62），证据 `docs/review/round104-dogfood.txt`。
- 判据塔：exit 0 · verdict=pass · coverage 0.727（L0 0.7 / L1 1 / L2、L3 unexec，UNEXEC ≠ PASS）。
- 全量：typecheck 0 · 棘轮 1601 文件 / 0 越线 · vitest 4540 tests / 4529 passed / 9 failed（既有红 9 同名同序）→ **引入红 0**。
- 账本：`CAPABILITY-LEDGER.md` 不在写白名单未改（无新增能力，登记见 round104-rsi-round.md 对账行）。
- 提交：`8713d18`（单本体精确路径 5 文件）+ 记录提交。
- 新立 R104-C1：历史快照 4 份（12-24/12-25）未入库 + manifest stale 3 键 → 进 backlog。
- 剩余 backlog：R104-C1 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R99-C3 · R100-C2。~~R101-C3~~ 闭合移出。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造）。
