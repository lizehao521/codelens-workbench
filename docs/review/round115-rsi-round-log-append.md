## 轮 115 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 12/20 轮

> 本节为 `RSI-REVIEW-LOG-NEW.md` 的合并节（备合并）。主日志 840KB > 500KB，CodeLens 不直读/不直写，由记录方合并。
> 完整记录见 `docs/review/round115-rsi-round.md`。

### ① 诊断（双清单）
- 空转清单 **A1**｜`server/src/services/rsi/defect-registrar.ts` `writeToBacklog` 并入分支｜dedupKey 命中既有条目后**不重新评估状态** → 条目里已有 `agentActionable=true` 缺陷，`status` 仍是 `candidate`（实测 `_r115_probe13.mjs`：`status='candidate'` 且 `agentActionable=[false,true]`）｜风险：账本谎报「候选」，内循环拿不到可做的事｜修复方向：并入后重新评估状态（状态与事实一致的不变式）。
- 未接线清单 **A2**｜缺口池 `server/self-upgrade/backlog.json` 的 `mcp-config-absolute-path-drift`（唯一 open、`agentActionable=true`）｜配置已改为相对路径（`_r115_probe7.mjs` 含盘符=false）｜该条已不成立｜方向：另立单降级/关闭。
- 裸奔清单 **A3**｜新建条目时 `agentActionable=true` 仍停在 candidate｜本单**有意不碰**（新建时转正会改 `writeToBacklog` 既有契约，3 处既有判据钉着 candidate）｜方向：另立单。
- 闸三问：A1 → 判据=`promote-invariant.test.ts` 4 例；闸门=typecheck + 行数棘轮 + 全量 vitest + gate-debt --check + repro --check；账本=本轮记录 + `round115-dogfood.txt`。

### ② 变更单
C1｜增强｜空转 A1｜`server/src/services/rsi/defect-registrar.ts` + 新增 `server/src/services/rsi/promote-invariant.test.ts`｜验收判据=4 例红→绿 + 反向探针 + 既有 302 例全绿 + 引入红 0｜回滚点=`180f040`｜状态=验收绿
C2（新立）｜核查｜缺口池 `mcp-config-absolute-path-drift` 已不成立｜待定｜待办
C3（新立）｜增强｜新建条目时 actionable 仍 candidate（本单边界）｜待定｜待办

### ③ 执行
- **判据/红**：判据首跑 **3 failed / 1 passed**（① 状态与事实不一致、② 不变式被破坏 2 条、④ 不误伤被破坏）→ 命中真实缺口。
- **实现**：`writeToBacklog` 并入分支重新评估 `existing.status === 'candidate' && defects.some(d => d.agentActionable)` → `agent_actionable`。新建条目仍是 candidate（本单边界）。
- **绿**：判据 **4/4 passed**；`src/services/rsi/` + `finish-promote-wiring.test.ts` **302/302 passed**（29 文件）。
- **自用验用** `_r115_dogfood.mjs`（真实入口 `finishRun`）：`entries=2` · 不一致条目数=0 · 并入后状态 `agent_actionable` · 锁残留 false → **pass=true**，痕迹 `docs/review/round115-dogfood.txt`。
- **反向探针** `_r115_redprobe.mjs`：旧形态（删 6 行新增）→ 红，判据非恒真。
- **对账**：状态 = 验收绿；账本更新 = 本轮记录 + dogfood 痕迹 + vitest 读数。

### ④ 验收
- typecheck ✓（exit 0）· 行数棘轮 **1676 文件 / 0 越线**（轮 114：1656/0）· gate-debt --check ✓ · repro --check ✓ · check:doc-refs **9/9** · check:review-independence **7/7** · check-self-upgrade-staged PASS · 全量 vitest **4592 / 4581 passed / 9 failed / 0 pending**（基线 4588/4577/9，+4 本轮新判据）→ diff：**introducedCount=0 / fixedCount=0**（9 条同名同类）→ 引入红 0，基线豁免。
- 判据塔：verdict=**pass** · coverage **0.727**（8/11）· L0=0.7 / L1=1 / L2=null / L3=null · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 = `unexec`（UNEXEC ≠ PASS）。
- 自用确认：新功能 N/A（本轮为增强）；验用命令 + 痕迹 `docs/review/round115-dogfood.txt`。
- 账本更新：本轮记录 + 对账表。

### ⑤ 自检
H1 UNEXEC · H2 PASS · H3 PASS（+2 新立）· H4 PASS（引入红 0）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**本轮结论：R115-C1 验收绿，轮验绿。**

token 账：本轮 prompt=0 / completion=0（由宿主提供 · Agent 不可见；§15.2「拿不到时写『由宿主提供』，不许编造」，驱动补录）。
