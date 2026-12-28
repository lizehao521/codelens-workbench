## 轮 108 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 5/20 轮（合并节）

- 择优：R107-C2（上轮新立）。理由：其余候选需人决策 / 权限侧 / 浅克隆环境 / 禁写 `.env*`；本单零依赖、可独立红→绿，且「复现判据在盘上不在库里」= 闸门证据在干净检出 / CI 侧消失（与 R105-C1 同族），属闸门证据缺失，优先于纯核查类。
- 诊断：`docs/review/repro/` 盘上 20 份 `.repro.mjs`，`git ls-files` 只认 5 份 → 15 份未跟踪（12 份 L2Q-empty-catch 已 GREEN + 3 份 Q2L-high-cyclomatic RED）。目录枚举消费方（true 读数）本机 20 / 干净检出 5，同一证据目录两套读数 = 账本不许事实。
- 变更单 R108-C1（修复 · 入库）：15 份 `.repro.mjs` 精确路径入库（内容逐字节未改、保留生成器头）；新判据 `server/tests/scripts/repro-dir-tracked.test.ts`（3 例含 1 反向探针）。
- 红→绿：首跑 exit 1 · 1 failed / 2 passed（反向探针 + `manifest.closed` 锚点先绿 = 判别力在；失败例报 15 份 untracked）→ 入库后 3/3 passed；9 个既有 repro / gate-debt 判据文件 57/57 不退。
- 自用验用：`server/scripts/_r108_dogfood.mjs` FAIL=0/7 —— 盘上 20 = tracked 20 · 目录未跟踪 0 · 暂存区仅本单 16 文件（0 外部脏文件）· 15 份含生成器头（未手改）· `--verify` exit 0 / counts 全 0 · `--check` exit 0 · `--coverage` 仍 stale 0。逐条真跑 20 份判据：GREEN 17 / RED 3 / ERROR 0（`_r108_probe2.mjs`）。
- 判据塔：exit 0 · verdict=pass · coverage 0.727（L0 0.7 / L1 1 / L2、L3 unexec，UNEXEC ≠ PASS）· l0Trusted=true · 金丝雀 0.756。
- 全量：typecheck 0 · 棘轮 1613 文件 / 0 越线 · `repro --verify` exit 0（entries 0）· `repro --check` exit 0 · `gate-debt --check` exit 0 · `--coverage` stale 0 · `--gate` PASS（76 项 / 阻断 0，与轮 104-107 同读）· `--reconcile` unchanged=true · vitest 4555 tests / 4544 passed / 9 failed（+3 = 新判据，9 条既有红同名同序）→ 引入红 0。
- 账本：`CAPABILITY-LEDGER.md` 不在写白名单未改（修复 + 入库类、无新增能力；登记见 round108-rsi-round.md 对账行）。
- 未动：`scripts/review/**`（不动 `runReproSpec` / `verifyManifest` / `buildDebtCoverage` 语义）· `manifest.json` · `gate-debt.json` · `review-baseline.json` · `server/src/**` · `client/src/**`。
- 新立 R108-C2：`Q2L-high-cyclomatic @ JudgePanelModal.tsx` 3 条 RED 复现判据（L186 C=26 / L368 C=16 / L61 C=23）在本轮入库前干净检出侧不可见、也从未进 `gate-debt.json`（故 `--coverage` 不报 stale）—— 需裁定「真回归进台账 / 已判有据销账」；本单不顺手修。
- 剩余 backlog：R108-C2 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R100-C2 · R99-C3。~~R107-C2（repro 目录 15 份未入库）~~ 已由 R108-C1 闭合移出。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造；由驱动补录）。
