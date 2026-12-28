## 轮 109 · 自主 RSI（backlog 择优）· repro 孤儿判据裁定销账 · 混合模式（诊断 → 修复）

> 本节内容由 CodeLens 备好，待有权限侧合并进 `RSI-REVIEW-LOG-NEW.md`（主日志 840KB > 500KB，按任务书不直读/不直写）。

### ① 诊断（双循环互审 → 择优）

- 空转项 A1｜`docs/review/repro/manifest.json`｜盘上 20 份 `.repro.mjs`，`entries=0` / `closed=5` → **15 份孤儿**（12 份 `L2Q-empty-catch` 已 GREEN + 3 份 `Q2L-high-cyclomatic @ JudgePanelModal.tsx` 仍 RED）｜判据资产在盘上、账上无名（§8 账本只记事实）｜销账入 `closed[]` 并留 reason + verifyAt。
- 闸三问：A1 → 判据=6 例新测试（含 1 反向探针）；闸门=typecheck + 行数棘轮 + `repro --check/--verify` + `gate-debt --check/--coverage/--reconcile` + `--gate` + 全量 vitest；账本=本轮记录 + `docs/review/round109-dogfood.txt`。
- 新问题（未顺手修）→ 另立 **R109-C2**：`gate-debt --coverage` 分母只算 `blocking`（failOn=P0,P1），blocking=0 时 ratio 恒 1，76 条 P2/P3 未结回归的复现判据覆盖度无人计算 —— 本轮 15 条孤儿正因此隐身。

### ② 变更单

C1（R109-C1）｜修复｜来源 空转 A1（承接 R108-C2）｜位置 `docs/review/repro/manifest.json` + `server/tests/scripts/repro-orphan-adjudicated.test.ts`｜闸三问 见上｜回滚点 `f283cc8` 前一提交 `eca05a9`｜状态 **验收绿**
C2（R109-C2）｜核查｜来源 空转 A2（--coverage 分母口径）｜状态 待办

### ③ 执行

- `manifest.closed` 5 → 20：15 条逐条入账（`closedIn=R109-C1` / `closedAt` / `reason` / `verifyAt{state,detail,counts}` / `file` / `spec`）；`entries` 保持 0、`counts` 生成快照不改写（生成时刻 ≠ 当前态，两侧读数各记各的）。
- 裁定分两组（实测 `verifyManifest`，非推断）：12 条 `fixed`（非 drifted）→ 销账；3 条 `still-red`（cyclomatic 26/16/23 @ JudgePanelModal 186/368/61）→ `review-baseline.json` 同键 `Q2L-high-cyclomatic@@JudgePanelModal.tsx = 3`，now=3 → delta 0 → **非回归、不进 gate-debt 台账**（台账只收 regression）→ 裁定「基线内已知项，非回归」销账，度量义务仍留在基线棘轮上。
- 两处旧判据锚点对齐（口径未放宽）：`repro-manifest-closed` ①由「closed 恒 5 条」改为「`closedIn=R107-C1` 组恒 5 条」；`repro-dir-tracked` ③改为「R107 组恒 5 条 + **全部** closed 判据均在跟踪集合内」。
- 未动 `scripts/review/**`、`gate-debt.json`、`review-baseline.json`、`server/src/**`、`.self-upgrade/`、`.env*`、`codelens-run/`。

### ④ 验收

- 判据/红 → 绿：首跑 exit 1 · 3 failed / 3 passed（反向探针① / 只读不变量④ / tracked ⑤ 先绿 = 判别力在）→ 销账后 **6/6 passed**。`tests/scripts` 全跑 302 例 · 295 通过 / 5 failed（与轮 108 同名同序）/ 2 pending。
- 自用验用：`node server/scripts/_r109_dogfood.mjs` → **FAIL=0/9**（closed 20 / entries 0；孤儿 0；`--verify` exit 0 counts 全 0；`--coverage` stale 0；`--reconcile` unchanged 0/0/0/0；12 fixed / 3 still-red 理由含「基线」「非回归」；baseline 同键=3 delta 0；反向探针仍判 still-red；20 份全部 tracked）。痕迹 = `docs/review/round109-dogfood.txt`。
- 判据塔：`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=pass · coverage 0.727（8/11）· L0=0.7 / L1=1 / L2=null / L3=null · l0Trusted=true · 金丝雀 0.756；L2/L3 与 `plan.admission` unexec（UNEXEC ≠ PASS）。
- 全量回归：typecheck 0 · 行数棘轮 1621 文件 / 0 越线 · `repro --check` 0 · `--verify` exit 0 · `gate-debt --check` 0 · `--coverage` stale 0 · `--gate` exit 0 PASS（76 项 / 阻断 0）· `--reconcile` unchanged=true · 全量 vitest **4561 · 4550 passed / 9 failed / 2 pending**（基线 4555/4544/9/2，+6 = 本轮新判据 6/6 绿）→ **引入红 0**，9 条 failed 与基线同名同序 → 基线豁免。
- 账本：本轮记录 + `round109-dogfood.txt` + `round109-full-vitest-summary.json`；backlog 更新：R108-C2 闭合移出，R109-C2 新立。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（§15.2：拿不到时写「由宿主提供」，不许编造）。
