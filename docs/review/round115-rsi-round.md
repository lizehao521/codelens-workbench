# 轮 115 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 12/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后工作区状态已确认：剩余脏文件全是本轮之前就存在的（`.self-upgrade/`、主日志、round81-114 记录、各类既有探针）。本轮的 2 个提交都没有携带它们。

轮 115 收口完成。

---

**轮 115 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 12/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断探针 `_r115_probe.mjs` ～ `_r115_probe13.mjs` 实测三条候选后，择优选中 **R115-C1**：

- **R113-C2**（`defect-registrar.ts` 私有 `readBacklog()`）实测：定义 1 处、调用 0 处 → 纯死代码，零行为影响 → 不选。
- **R114-C3**（缺口池 `items[]` 38 vs 缺陷账本 `entries[]` 343）实测：缺口池唯一 open 的 `mcp-config-absolute-path-drift`（`agentActionable=true`）**配置已是相对路径**（`_r115_probe7.mjs`：含盘符=false）→ 该条已不成立 → 不选，另立单。
- **选中 R115-C1**：`defect-registrar.ts` 的 `writeToBacklog` 在**并入**（dedupKey 命中既有条目）后**不重新评估条目状态** → 条目里已有 `agentActionable=true` 的缺陷，`status` 仍是 `candidate`（实测 `_r115_probe13.mjs`：`status='candidate'` 且 `agentActionable=[false,true]`）。

择优理由：影响面最大（**账本写路径**，内循环唯一燃料来源）· 风险最高（账本谎报「候选」，Agent 拿不到可做的事）· 判据可红→绿独立验收（含对照组 + 反向探针）· 优于纯核查与死代码清理。类型：**增强**（补充状态一致性校验，不改既有正确路径）。

**新立单（不顺手修）**：R115-C2（缺口池 `mcp-config-absolute-path-drift` 已不成立，建议降级/关闭）· R115-C3（新建条目时 actionable 仍 candidate，本单边界）。

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R115-C1 | 增强 | 空转 A1 | `defect-registrar.ts` `writeToBacklog` 并入分支 + 新增 `promote-invariant.test.ts` | 4 例红→绿 + 反向探针；既有 302 例全绿；引入红 0 | `180f040` | 验收绿 |
| R115-C2（新立） | 核查 | 未接线 A2 | 缺口池条目已不成立 | 待定 | — | 待办 |
| R115-C3（新立） | 增强 | 裸奔 A3 | 新建条目时 actionable 仍 candidate（本单边界） | 待定 | — | 待办 |

闸三问：判据=`promote-invariant.test.ts` 4 例（可打红不恒真）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check` + `check:doc-refs` + `check:review-independence`；账本=本轮记录 + `round115-dogfood.txt` + `round115-vitest-summary.json`。回滚点 `180f040`。

**③ 逐单红→绿读数**

- **红**：判据首跑 **3 failed / 1 passed**（①「条目已含 actionable 缺陷，状态却仍是 candidate」、② 不变式被破坏 2 条、④ 不误伤被破坏）→ 判据命中真实缺口。
- **实现**：并入分支在 `existing.updatedAt` 之后重新评估：`status==='candidate' && defects.some(d => d.agentActionable)` → `agent_actionable`。新建条目仍是 candidate（由 `promoteAgentActionable` 负责，既有 3 处判据钉着，本单不碰）。
- **绿**：判据 **4/4 passed**；`src/services/rsi/` + `finish-promote-wiring.test.ts` **302/302 passed**（29 文件）。
- **自用验用** `_r115_dogfood.mjs`（真实入口 `finishRun`）：`entries=2` · 不一致条目数 **0** · 并入后状态 `agent_actionable` · 锁残留 `false` → **pass=true**，痕迹 `docs/review/round115-dogfood.txt`。
- **反向探针** `_r115_redprobe.mjs`：删掉 6 行新增（旧形态）→ **PASS-EXPECTED: 旧形态红（exit=1）**，判据非恒真。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 = `unexec`（**UNEXEC ≠ PASS**，如实登记，与轮 114 一致）。

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1676 文件 / 0 越线**（轮 114：1656/0）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0**（4 度量 / 25 规则命中 / 2 不支持）· `check:doc-refs` **9/9** · `check:review-independence` **7/7** · `check-self-upgrade-staged` **PASS** · 全量 vitest **4592 tests · 4581 passed / 9 failed / 0 pending**（基线 4588/4577/9，**+4 = 本轮新判据**）→ `_r115_vdiff.mjs` 逐条比对：**introducedCount=0 / fixedCount=0**（9 条同名同类）→ **引入红 0**，基线豁免。

**⑥ 交付物路径**

`docs/review/round115-rsi-round.md`（本记录）· `round115-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· `round115-dogfood.txt` · `round115-vitest.json` / `-summary.json` / `-diff.json` · `round115-baseline-vitest.json` / `-summary.json` · 脚本 `server/scripts/_r115_{probe,probe2…probe13,redprobe,dogfood,vsum,vdiff}.mjs`（17 个）· 判据 `server/src/services/rsi/promote-invariant.test.ts` · 改动 `server/src/services/rsi/defect-registrar.ts` · 提交 `180f040`（单本体）+ `adeefa7`（记录/证据 25 文件）。

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`，实测 0 调用）· R114-C3（缺口池 38 vs 缺陷账本 343，两份同名不同结构）· **R115-C2**（缺口池 `mcp-config-absolute-path-drift` 已不成立，建议降级/关闭）· **R115-C3**（新建条目时 actionable 仍 candidate，本单边界）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪，建议降级/关闭）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（本轮新增 = 状态不变式，非新能力）· H3 PASS（+2 新立 R115-C2 / C3）· H4 PASS（引入红 0，9 条同名同类基线豁免）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（2 文件 / 25 文件），工作区既有脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、round81-114 记录）**未被携带**（轮 81 教训未重演）。**本轮结论：R115-C1 验收绿，轮验绿。**

token 账：本轮 prompt=14375123 / completion=39904（来源：session_r115.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。