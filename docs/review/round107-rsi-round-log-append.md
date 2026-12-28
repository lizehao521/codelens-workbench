## 轮 107 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 4/20 轮（合并节）

- 择优：R107-C1（合并结算 R105-C2 + R106-C2）。理由：其余候选需人决策 / 权限侧 / 浅克隆环境 / 禁写 `.env*`；本单零依赖、可独立红→绿，且「复现判据 `--verify` 永久 exit 1」= 把一条闸门钉死在红灯位（红闸门最高优先）。
- 诊断：R106-C1 口径对齐后 `--verify` 实测 fixed 5 / stillRed 0 / error 0、`closure.readyToClose=true`，但 manifest 未销账 → `--verify` 永久 exit 1（有 fixed 必有变化）、`--coverage` 永久 `stale 3`（3 个 manifest 键不在债务 items 里）、5 条判据账停在「待人工确认」无终点。
- 变更单 R107-C1（修复）：5 条已确认 fixed 从 `entries` 摘出 → `closed[]` 留痕（slug / closedAt / closedIn / reason / verifyAt / 原 spec）；生成快照 `counts` 保留原样（生成时刻 ≠ 当前态），销账后读数落 `countsAfterClose`。
- 红→绿：新判据 `server/tests/scripts/repro-manifest-closed.test.ts`（3 例含 2 反向探针）首跑 **2 failed / 1 passed**（反向探针先绿 = 判别力在）→ 销账后 **3/3 passed**；顺带对齐 R106 判据 ⑤ 的 exit 码口径（有 fixed 才 exit 1 / entries 0 → exit 0，口径未放宽）；14 个复现 + gate-debt 判据文件 **89/89** 不退。
- 自用验用：`server/scripts/_r107_dogfood.mjs` **FAIL=0/7** —— `--verify` exit 0 / entries 0 / stillRed 0 / fixed 0 / error 0 · 销账留痕 entries 0 / closed 5 · 生成快照 counts 5/5 未改写 · `--coverage` stale 0 · 反向探针 1（无据空 catch → still-red 1，exit 0）· 反向探针 2（有据静默 → fixed 1，exit 1）· `--verify` 只读。痕迹 `docs/review/round107-dogfood.txt`。
- 判据塔：exit 0 · verdict=pass · coverage 0.727（L0 0.7 / L1 1 / L2、L3 unexec，UNEXEC ≠ PASS）· l0Trusted=true · 金丝雀 0.756。
- 全量：typecheck 0 · 棘轮 1609 文件 / 0 越线 · `repro --check` 0 · `gate-debt --check` 0 · `--gate` PASS（76 项 / 阻断 0，与轮 104-106 同读）· `--reconcile` unchanged=true · `repro --verify` **exit 0**（entries 0，R106 的 exit 1 收敛为绿 = 本单成果）· vitest 4552 tests / 4541 passed / 9 failed（既有红 9 同名同序，+3 = 新判据）→ **引入红 0**。
- 账本：`CAPABILITY-LEDGER.md` 不在写白名单未改（修复类、无新增能力；登记见 round107-rsi-round.md 对账行）。
- 未动：`scripts/review/**`（不动 `runReproSpec` / `verifyManifest` 语义、不动 `repro --check` 口径）· `gate-debt.json` · `review-baseline.json` · `server/src/**`。
- 新立 R107-C2：`docs/review/repro/` 下 15 个 `.repro.mjs` 未入库（`git ls-files` 只认 5 份 + manifest；盘上 20 份）—— 与 R105-C1 同族（判据本体在盘上、不在版本库里，干净检出只看得见 5 份）；本单不顺手 add。
- 剩余 backlog：R107-C2 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R100-C2 · R99-C3。~~R105-C2（stale 3 键）~~ / ~~R106-C2（manifest 5 条 fixed 销账）~~ 已由 R107-C1 合并闭合移出。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造；由驱动补录）。
