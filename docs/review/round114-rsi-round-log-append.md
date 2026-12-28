## 轮 114 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮

> 本节为 `RSI-REVIEW-LOG-NEW.md`（840KB > 500KB 读上限）的合并节，供有权限侧合并；全文见 `docs/review/round114-rsi-round.md`。

### ① 诊断（双循环互审）

- **未接线清单 A1**｜`server/src/services/agent/agent-finish.ts:131`｜run 收尾缺陷登记闸只调 `writeToBacklog`，**从不调 `promoteAgentActionable`**（全仓零非测试调用方，`_r114_probe.mjs` 实测）｜风险：登记的条目永远停在 `status='candidate'`，转正这一步从未发生，内循环 `agent_actionable` 入口形同虚设｜修复方向：接线（补调用方）→ **R114-C1**。
- **裸奔清单 A2**｜`server/src/services/rsi/defect-registrar.ts:21`｜默认账本路径 `BACKLOG_PATH` 是**模块加载期**求值的 `const`｜风险：判据 / 自用验用设 env 永不生效（vitest 在 import 后才设），只能写生产账本（`.self-upgrade/` 禁写区）或读空账本｜修复方向：改调用期求值 → **R114-C2**（与 C1 同提交）。
- **未接线清单 A3**｜`server/scripts/propose-gaps.ts:45`｜缺口池读 `server/self-upgrade/backlog.json`（`items[]` 38 条），缺陷登记落盘 `.self-upgrade/backlog.json`（`entries[]` 341 条）——两份同名不同结构、互不相通｜→ 另立 **R114-C3**。
- 闸三问：A1 → 判据=`finish-promote-wiring.test.ts` 4 例；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check`；账本=本轮记录 + `round114-dogfood.txt`。

### ② 变更单

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R114-C1 | 增强（接线单） | 未接线 A1 | `server/src/services/agent/agent-finish.ts` | 4 例红→绿（静态接线/真行为/对照组/锁残留）+ 反向探针 | `e990c92` | 验收绿 |
| R114-C2 | 修复 | 裸奔 A2 | `defect-registrar.ts` 默认路径改调用期求值 | 由 C1 判据 ② 覆盖 | `e990c92` | 验收绿 |
| R114-C3（新立） | 核查 | 未接线 A3 | 缺口池 `items[]` 38 vs 缺陷账本 `entries[]` 341 | 待定 | — | 待办 |

### ③ 执行

- 判据先行首跑：**1 failed / 3 passed**（失败为 ①「未导入 promoteAgentActionable」）；修判据自身两处笔误后 **2 failed / 2 passed**（①② 红，③④ 绿）。
- 实现：`agent-finish.ts` 导入 + 调 `promoteAgentActionable()`（失败 `console.warn` 留痕）；`defect-registrar.ts` 默认路径改调用期 `defaultBacklogPath()`（env `CODELENS_DEFECT_BACKLOG`）。
- 到绿：**4/4 passed**；受影响 12 文件 **68/68 passed**。

### ④ 验收

- 命令与结果：typecheck **0** · 行数棘轮 **1656/0 越线** · `gate-debt --check` 0 · `repro --check` 0 · `check:doc-refs` 9/9 · `check:review-independence` 7/7 · `check-self-upgrade-staged` PASS · 判据塔 **pass / coverage 0.727 / L2=L3=unexec** · 全量 vitest **4588 / 4577 passed / 9 failed / 2 pending**（基线 4584/4573/9/2，+4=新判据）→ `_r114_vdiff.mjs` **introducedCount=0 / fixedCount=0** → **引入红 0**。
- 自用确认：`_r114_dogfood.mjs` 真实模块入口 `finishRun` → `statuses={"agent_actionable":1}` / `lockResidue=false` / `pass=true`，痕迹 `docs/review/round114-dogfood.txt`。
- 账本更新：`promoteAgentActionable` 由「已写未接线」→「自用中（验用）」。

**本轮结论：R114-C1（含 R114-C2）验收绿，轮验绿。**
token 账：本轮 prompt=8521350 / completion=63112（由驱动补录）。
