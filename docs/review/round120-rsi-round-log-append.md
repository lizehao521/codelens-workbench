## 轮 120 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 17/20 轮

> 主日志 840KB > 500KB 读上限，本节由记录方合并；完整记录见 `docs/review/round120-rsi-round.md`。

### ① 诊断

- 空转清单：A1｜`scripts/reanchor-baseline.mjs --apply`（重锚工具）｜**missing 阻塞死锁**：baseline 里存有 2 条已被删除的受保护文件条目（`scripts/check-a12-candidate.mjs` / `scripts/failure-stats.mjs`，R58-M-C6 commit `94510a2` 裁撤），工具**只报不清理** → `--apply` 100% 抛错 → 重锚路径永久封死；`wiring-decisions.json` 记 defer 且写「先重锚再考虑接 `gate-self-tests`」——「先重锚」从来做不到｜风险：受保护文件指纹尺子与仓库真实状态持续偏离（drift 25），围栏 `check-self-upgrade` 恒 exit 1｜修复方向：补显式解除路径（`--apply-drop-missing`，带 `--reason` + 审计）
- 证伪清单（**不立项**）：`check-*` 闸未接线（16/16 全有 CI 执行者；probe4 用脚本名 stem 匹配漏掉 `check:` 冒号写法，误报 10 个）· `plan.admission` unexec（`collectPlanAdmissionEvidence` 已接 `judge.evidence.ts:34`，`_r92_tower.mjs` 探针没构造证据）· `server/src` 零生产调用者 4 个（`phase-criteria.ts` 是设计上的文本清单 + 已有真闸；`process-death-*` 是轮 21-22 已登记仅库内辅助；`tool-forge-sandbox.mjs` 零引用）
- 闸三问：A1 → 判据=`reanchor-missing-unblock.test.ts` 5 例（含反向探针）；闸门=判据在 `tests/**` → `npm run test:unit` → CI 可达；账本=本轮记录 + `round120-dogfood.txt` + `round120-vdiff.json`

### ② 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 状态 |
|---|---|---|---|---|---|
| R120-C1 | 增强（闸门解除阻塞） | 闸三问# | `server/tests/scripts/reanchor-missing-unblock.test.ts`（新，5 例）+ `scripts/reanchor-baseline.mjs` | 5 例红→绿 + `--self-test` 仍绿 + 行数棘轮 0 越线 + 全量引入红 0 | **验收绿** |
| R120-C2（新立） | 修复 | 验用踩到 | `reanchor-baseline.mjs` 用 `REPO_ROOT` 不读 cwd → 漏 `--root=` 误写真实 baseline | 待办 | 待办 |
| R120-C3（新立） | 核查 | 前提复核 | drift 25 条从未重锚（R58-M-C14）→ 围栏恒 exit 1 | 待办（需人裁决） | 待办 |

### ③ 执行

- 改动（增强）：`applyReanchor` 增 `opts.dropMissing` 分支（摘 missing 条目 + `missingDropped` 计数）；前置拒绝条件改为 `a.missing.length > 0 && !opts.dropMissing`（**设计不变**：`--apply` 仍拒绝 missing）；审计行 `magnitude` 增 `missingDelta`；`main` 增 `--apply-drop-missing`（并入 `isApply`，`--reason` 必填）；`--check` 与 dry-run 都给出处置提示行；`--self-test` 增第 5 段自证。
- 行数棘轮红→绿（本轮自己引入并自己修）：实现后 373 行 > 上限 327 → `check-file-size` FAIL → 精炼（零行为变化）→ 0 越线。
- 自用验用 `_r120_dogfood.mjs`：四条真实入口（dry-run / `--check` / 夹具全链路 / `--self-test`）→ **pass=true**，痕迹 `docs/review/round120-dogfood.txt`。
- **验用踩坑（已回滚，另立 R120-C2）**：首版验用只传 `cwd` 没传 `--root=` → 误写真实 `.self-upgrade/baseline.json` → `git checkout` 回滚干净；副产物 `.self-upgrade/baseline.json.bak.2026-12-28T12-40-02-819Z`（untracked，`.self-upgrade/` 不在写白名单，未删，交记录方处置）。

### ④ 验收

- 命令与结果：typecheck **0** / 行数棘轮 **PASS**（1741 文件 / 0 越线）/ 全量 vitest **4614 tests · 4602 passed / 10 failed / 2 pending**（基线 4609/4598/9/2，+5 = 本轮新判据）/ **本轮引入红 = 0**
- 判据塔：`_r92_tower.mjs` → verdict=**pass** · coverage **0.727**（8/11）· L0=0.7 / L1=1 / L2=null / L3=null · 金丝雀 0.756 · `plan.admission` / L2 / L3 = **unexec**（UNEXEC ≠ PASS，如实登记）
- 唯一的 introduced 判定为**既有环境红（基线豁免）**：`check-review-independence-crlf.test.ts :: R99-C1 ②` —— 根因是 `check-review-independence.mjs` **R1 项 FAIL**：`git diff v2.78.1^..v2.78.1` → `fatal: ambiguous argument`（浅克隆缺 tag），与轮 119 已登记 `check-defects` D6 同源；R5 本身 PASS
- 自用确认：`docs/review/round120-dogfood.txt`（pass=true）
- 账本更新：本轮记录 + 对账表；CAPABILITY-LEDGER.md 不在写白名单，由记录方同步

### ⑤ 剩余 backlog

R120-C2 / R120-C3（新立）· R119-C2 · R119-C3 · R118-C3 · R114-C3 · R115-C2 · R115-C3 · R116-C3 · R112-C2 · R112-C3 · R110-C2 · R84-C1 · R83-C5 · R98-C2 · R99-C2 · R100-C2 · R99-C3 · R118-C1（可关闭）· R119-C1（可关闭）

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供
