# 轮 116 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后工作区状态已确认：剩余脏文件全是本轮之前就存在的（`.self-upgrade/`、主日志、round81-114 记录、各类既有探针）。本轮 2 个提交都没有携带它们。

轮 116 收口完成。

---

**轮 116 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断探针 `_r116_probe.mjs` 实测四条候选后，择优选中 **R116-C1**：

- **R113-C2**（`defect-registrar.ts` 私有 `readBacklog()`）实测：src 内 0 调用（仅探针脚本引用）→ 纯死代码，零行为影响 → 不选。
- **R115-C2**（缺口池 `mcp-config-absolute-path-drift` 已不成立）实测：缺口池 38 项 / open 仅 1 项，与轮 115 结论一致 → 核查类，优先级最后 → 不选。
- **R115-C3**（新建条目含 actionable 缺陷仍 `candidate`）实测：`statusAfterNew='candidate'` —— 这是 `writeToBacklog` 的**既有契约**（新建永不转正，由 `promoteAgentActionable` 负责）→ 不选。
- **选中 R116-C1**：`writeToBacklog` 并入分支的转正判据写的是 `existing.defects.some(d => d.agentActionable)` —— `.some` 扫的是**条目里已有的全部缺陷**，不是**本次并入的那一条**。实测（`_r116_probe.mjs` C 段）：新建条目（含 actionable 缺陷，`status=candidate`）之后再并入一条 **agentActionable=false** 的缺陷 → 条目被**无条件转正**为 `agent_actionable`（`statusAfterMergeNonActionable='agent_actionable'`，且 `promotedBySeparateCall=0`——`promoteAgentActionable` 只处理 candidate，再也看不见它）→ **状态谎报**。

择优理由：影响面最大（**账本写路径**，内循环唯一燃料）· 风险最高（账本谎报「可喂给 Agent」，派单拿到错的事）· 判据可红→绿独立验收（含对照组 + 反向探针）· 优于死代码清理与核查。类型：**增强**（修正既有判据的判定来源，不改 `writeToBacklog` 的既有契约）。

**新立单（不顺手修）**：R116-C2（`writeToBacklog` 写盘失败回执已如实返回 `[]`，`_r116_probe.mjs` D 段确认 → 非缺口，登记关闭）· R116-C3（新建条目含 actionable 缺陷仍 candidate —— 既有契约，需人确认是否要改 → 待决策）。

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R116-C1 | 增强 | 空转 A1 | `defect-registrar.ts` `writeToBacklog` 并入分支 + 新增 `promote-source-invariant.test.ts` | 4 例红→绿 + 反向探针；R115-C1 判据 4 例不回归；既有 12 例全绿；引入红 0 | `458a1f1` | 验收绿 |
| R116-C2（新立） | 核查 | 未接线 A2 | `writeToBacklog` 写盘失败回执 | 实测已如实返回 `[]` → 非缺口 | — | 关闭（核查结论） |
| R116-C3（新立） | 增强 | 裸奔 A3 | 新建条目含 actionable 缺陷仍 candidate（既有契约） | 待定 · 需人决策 | — | 待办 |

闸三问：判据=`promote-source-invariant.test.ts` 4 例（① 并入非 actionable 缺陷不得转正 / ② 并入 actionable 必须转正（R115-C1 不回归）/ ③ 契约锁死「转正 ⟺ 本次并入有 actionable」/ ④ 对照组）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro-test --check` + `check:doc-refs` + `check:review-independence` + `check-self-upgrade-staged`；账本=本轮记录 + `round116-dogfood.txt` + `round116-vitest-summary.json`。回滚点 `458a1f1`。

**③ 逐单红→绿读数**

- **红**：判据首跑 **2 failed / 2 passed**（①「新建条目之后并入非 actionable 缺陷 → 仍是 candidate」、③ 场景 A「本次并入非 actionable → 不转正」）→ 判据命中真实缺口。
- **实现**：并入分支的转正判据从 `existing.defects.some(d => d.agentActionable)` 改为只看**本次并入的缺陷** `defect.agentActionable`。新建条目仍是 candidate（既有契约不动）。
- **绿**：判据 **4/4 passed**；R115-C1 `promote-invariant.test.ts` **4/4**；`defect-registrar.test.ts` **12/12**（3 文件 20/20）。
- **自用验用** `_r116_dogfood.mjs`（真实入口 `finishRun`）：第一次收尾 → 条目数 2（`agent_actionable:1 / candidate:1`）；②b 并入**非 actionable** 缺陷到 error 条目（同一 dedupKey）→ 状态仍 `agent_actionable`（缺陷数 3）；③a 新建 → `candidate`；③b 并入非 actionable → **仍 `candidate`**（命门）；③c 并入 actionable → `agent_actionable`；锁残留 `false` → **pass=true**，痕迹 `docs/review/round116-dogfood.txt`。
- **反向探针** `_r116_redprobe.mjs`：把修法回退成 `existing.defects.some(...)` 旧形态 → **PASS-EXPECTED: 旧形态红（exit≠0）**，判据非恒真；文件已恢复（`git diff` 无残留）。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 = `unexec`（**UNEXEC ≠ PASS**，如实登记，与轮 115 一致）。

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1682 文件 / 0 越线**（轮 115：1676/0；+6 = 本轮 4 个脚本 + 1 判据 + 1 辅助）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0**（4 度量 / 25 规则命中 / 2 不支持）· `check:doc-refs` **9/9** · `check:review-independence` **7/7**（1 条 WARN 如实记录）· `check-self-upgrade-staged` **PASS** · 全量 vitest **4596 tests · 4585 passed / 9 failed / 2 pending**（基线 4592/4581/9/2，**+4 = 本轮新判据**）→ `_r116_vdiff.mjs` 逐条比对：**introducedCount=0 / fixedCount=0**（9 条同名同类）→ **引入红 0**，基线豁免。基线既有红（不在本轮范围，逐条登记）：`check-terminal-return-paths`（`runLoop:494`，`agent-loop.ts` 本轮未改，`git diff --stat HEAD` 为空）· `check-defects` D6（26 处 `fixed_in` 指针漂移 · 浅克隆缺 tag，轮 99-C2 / 100-C2 已登记）。

**⑥ 交付物路径**

`docs/review/round116-rsi-round.md`（本记录）· `round116-rsi-round-log-append.md`（合并节，840KB 主日志未直读 / 未直写）· `round116-dogfood.txt` · `round116-vitest.json` / `-summary.json` / `-diff.json` · `round116-baseline-vitest.json` / `-summary.json` · 脚本 `server/scripts/_r116_{probe,probe2,redprobe,dogfood,vsum,vdiff}.mjs`（6 个）· 判据 `server/src/services/rsi/promote-source-invariant.test.ts` · 改动 `server/src/services/rsi/defect-registrar.ts` · 提交 `458a1f1`（单本体）+ `〈本轮记录提交〉`（记录/证据）。

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`，实测 0 调用）· R114-C3（缺口池 38 vs 缺陷账本 343，两份同名不同结构）· **R115-C2**（缺口池 `mcp-config-absolute-path-drift` 已不成立，建议降级/关闭）· **R115-C3**（新建条目时 actionable 仍 candidate，本单边界）· **R116-C3**（新建条目含 actionable 缺陷仍 candidate，既有契约，待决策）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪，建议降级/关闭）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（本轮新增 = 状态判定来源修正，非新能力）· H3 PASS（+2 新立 R116-C2 / C3）· H4 PASS（引入红 0，9 条同名同类基线豁免）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`，工作区既有脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、round81-115 记录）**未被携带**（轮 81 教训未重演）。**本轮结论：R116-C1 验收绿，轮验绿。**

token 账：由宿主提供（Agent 不可见）—— §15.2：Agent 拿不到自身 usage，不估算、不编造数字；由驱动在合并时补录 `session_r116.jsonl` summary 读数。
