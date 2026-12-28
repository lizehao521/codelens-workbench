## 轮 106 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 3/20 轮（合并节）

- 择优：R106-C1（承接 R105-C2 的根因面）。理由：其余候选需人决策 / 权限侧 / 浅克隆环境 / 禁写 `.env*`；本单零依赖、可独立红→绿，且 5 条复现判据是否为「真判据」取决于它。
- 诊断：`L2Q-empty-catch` 在 R101-C1 加了「空 catch 写明理由 → 放行」口径（`check()` 给 `silenced: true`，`cross-review` 把 silenced 摘出 active，`gate-debt.json` 该规则 0 条）；但 `scripts/review/lib/repro-spec.mjs::runReproSpec` 仍只看原始命中、不看 `silenced` → `docs/review/repro/manifest.json` 5 条复现判据**永久假红**（`--verify` 仍红 5，同屏 `cross-review` 对这 3 文件只报 2 条别的规则）；`--coverage` 的 `stale 3` 是同一根因的下游症状。
- 变更单 R106-C1（修复）：rule-hit 分支过滤 `silenced !== true` 得 active，`hit` 与 `otherLines` 只算 active；该行命中但 silenced → ok=true 且 detail 写明「已判有据静默（R101-C1 口径）」。
- 红→绿：新判据 `server/tests/scripts/repro-silenced.test.ts`（5 例含 2 反向探针）首跑 **4 failed / 1 passed**（负例「无据空 catch 仍 RED」先绿 = 反探针有效）→ 改码后 **5/5 passed**；既有 7 判据文件 **50/50** 不退。
- 自用验用：`server/scripts/_r106_dogfood.mjs` **FAIL=0/7** —— `--verify` exit 1 / stillRed 0 / fixed 5 = entries 5 / error 0 · `closure.readyToClose=true`（不自动销账口径不变）· **反向探针**（临时无据空 catch → 仍 still-red）· 5 个 `.repro.mjs` 单跑 5/5 GREEN · `--coverage` 仍 exit 0（stale 3 未动）。痕迹 `docs/review/round106-dogfood.txt`。
- 判据塔：exit 0 · verdict=pass · coverage 0.727（L0 0.7 / L1 1 / L2、L3 unexec，UNEXEC ≠ PASS）· l0Trusted=true · 金丝雀 0.756。
- 全量：typecheck 0 · 棘轮 1605 文件 / 0 越线 · `repro --check` 0 · `gate-debt --check` 0 · `--gate` PASS（76 项 / 阻断 0，与轮 104-105 同读）· `repro --verify` **exit 1**（仍红 0 / 转绿 5 / 错误 0 = 本单成果，非回归）· vitest 4549 tests / 4538 passed / 9 failed（既有红 9 同名同序）→ **引入红 0**。
- 账本：`CAPABILITY-LEDGER.md` 不在写白名单未改（修复类、无新增能力；登记见 round106-rsi-round.md 对账行）。
- 未动：`docs/review/repro/manifest.json`（销账 = 人工确认，另立 R106-C2）· `gate-debt.json` · `review-baseline.json` · `server/src/**`。
- 新立 R106-C2：manifest 5 条已 `fixed` 条目销账（`--verify` 现 exit 1 待人工确认）；R105-C2 降级为症状项。
- 剩余 backlog：R105-C2 / R106-C2 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R100-C2 · R99-C3。~~复现判据假红（R101-C1 口径未对齐）~~ 已由 R106-C1 闭合移出。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造）。
