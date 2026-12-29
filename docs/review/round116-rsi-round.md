# 轮 116 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

本轮 3 个提交都没有携带既有脏文件：3 个提交分别为 `458a1f1`、`e0720b4`、`9f98930`；`server/src/services/rsi/`、`server/scripts/` 和 `docs/review/round116*` 都没有残留改动。收口：

---

**轮 116 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断探针 `_r116_probe.mjs` 实测四条候选后，择优选中 **R116-C1**：

- **R113-C2**（`defect-registrar.ts` 私有 `readBacklog()`）：在 `src` 内 0 次调用（只有探针脚本引用），属于纯死代码，零行为影响，因此不选。
- **R115-C2**（缺口池 `mcp-config-absolute-path-drift` 已不成立）：实测缺口池共 38 项，其中 open 的只有 1 项，与轮 115 的结论一致；属于核查类，优先级最后，因此不选。
- **R115-C3**（新建条目含 actionable 缺陷仍为 `candidate`）：`statusAfterNew='candidate'`，这是 `writeToBacklog` 的**既有契约**（新建条目永不转正，由 `promoteAgentActionable` 负责），因此不选。
- **选中 R116-C1**：`writeToBacklog` 并入分支的转正判据写的是 `existing.defects.some(d => d.agentActionable)`，其中 `.some` 扫描的是**条目里已有的全部缺陷**，而不是**本次并入的那一条**。实测结果：新建条目（含 actionable 缺陷，`status=candidate`）之后，再并入一条 **agentActionable=false** 的缺陷，该条目就被**无条件转正**为 `agent_actionable`（`promotedBySeparateCall=0`，因为 `promoteAgentActionable` 只处理 candidate，之后再也看不见它），于是**状态谎报**。

择优理由：影响面最大（**账本写路径**，内循环唯一燃料）· 风险最高（账本谎报“可喂给 Agent”，派单会拿到错误的任务）· 判据可以红→绿独立验收（含对照组 + 反向探针）· 优于死代码清理与核查。类型：**增强**。

新立单（不顺手修）：**R116-C2**（写盘失败回执已如实返回 `[]`，非缺口，关闭）· **R116-C3**（新建条目含 actionable 缺陷仍为 candidate，属既有契约，待决策）。

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R116-C1 | 增强 | 空转 A1 | `defect-registrar.ts` 并入分支 + `promote-source-invariant.test.ts` | 4 例红→绿 + 反向探针；既有 20 例不回归；引入红 0 | `458a1f1` | 验收绿 |
| R116-C2（新立） | 核查 | 空转 A2 | 写盘失败回执 | 实测已如实返回 `[]` | — | 关闭 |
| R116-C3（新立） | 增强 | 裸奔 A3 | 新建条目仍 candidate（既有契约） | 待定 · 需人决策 | — | 待办 |

闸三问：判据=`promote-source-invariant.test.ts` 4 例（① 并入非 actionable 缺陷不得转正 / ② 并入 actionable 必须转正 / ③ 契约锁死“转正当且仅当本次并入的缺陷里有 actionable”/ ④ 对照组）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro-test --check` + `check:doc-refs` + `check:review-independence` + `check-self-upgrade-staged`；账本=本轮记录 + `round116-dogfood.txt` + `round116-vitest-summary.json`。回滚点 `458a1f1`。

**③ 逐单红→绿读数**

- **红**：判据首跑 **2 failed / 2 passed**（①、③ 场景 A）→ 判据命中真实缺口。
- **实现**：`if (existing.status === 'candidate' && existing.defects.some(...))` → `if (existing.status === 'candidate' && defect.agentActionable)`。
- **绿**：判据 **4/4**；R115-C1 `promote-invariant.test.ts` **4/4**；`defect-registrar.test.ts` **12/12**（3 文件 20/20）。
- **自用验用** `_r116_dogfood.mjs`（真实入口 `finishRun`）：收尾条目数 2（`agent_actionable:1 / candidate:1`）· 并入非 actionable 缺陷到 error 条目 → 仍 `agent_actionable`（缺陷数 3）· ③a 新建 → `candidate` · ③b 并入非 actionable → **仍 `candidate`**（命门）· ③c 并入 actionable → `agent_actionable` · 锁残留 `false` → **pass=true**，痕迹 `docs/review/round116-dogfood.txt`。
- **反向探针** `_r116_redprobe.mjs`：把修法回退成旧形态 → **PASS-EXPECTED: 旧形态红**，判据并非恒真（文件已恢复）。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 = `unexec`（**UNEXEC ≠ PASS**，如实登记，与轮 115 一致）。

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1682 文件 / 0 越线**（轮 115：1676/0；+6 = 本轮 6 个脚本 + 判据）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0**（4 度量 / 25 规则命中 / 2 不支持）· `check:doc-refs` **9/9** · `check:review-independence` **7/7**（1 条 WARN 如实记录）· `check-self-upgrade-staged` **PASS** · 全量 vitest **4596 tests · 4585 passed / 9 failed / 2 pending**（基线 4592/4581/9/2，**+4 = 本轮新判据**）→ `_r116_vdiff.mjs`：**introducedCount=0 / fixedCount=0** → **引入红 0**，基线豁免。基线既有红（非本轮，逐条登记）：`check-terminal-return-paths`（`runLoop:494`，`agent-loop.ts` 未改，`git diff --stat HEAD` 为空）· `check-defects` D6（26 处 `fixed_in` 指针漂移 · 浅克隆缺 tag，轮 99-C2 / 100-C2 已登记）。

**⑥ 交付物路径**

`docs/review/round116-rsi-round.md`（本记录）· `round116-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· `round116-dogfood.txt` · `round116-vitest.json` / `-summary.json` / `-diff.json` · `round116-baseline-vitest.json` / `-summary.json` · 脚本 `server/scripts/_r116_{probe,probe2,redprobe,dogfood,vsum,vdiff}.mjs`（6 个）· 判据 `server/src/services/rsi/promote-source-invariant.test.ts` · 改动 `server/src/services/rsi/defect-registrar.ts` · 提交 `458a1f1`（单本体）+ `e0720b4`（记录/证据 14 文件）+ `9f98930`（提交号回填）。

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`）· R114-C3（缺口池 38 对缺陷账本 343）· R115-C2（缺口池条目已不成立，建议降级/关闭）· R115-C3（新建条目 actionable 仍 candidate，本单边界）· **R116-C3**（新建条目含 actionable 缺陷仍 candidate，既有契约，待决策）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力）· H3 PASS（+2 新立 R116-C2 / C3）· H4 PASS（引入红 0，9 条同名同类基线豁免）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（2 文件 / 14 文件 / 1 文件），工作区既有脏文件**未被携带**。**本轮结论：R116-C1 验收绿，轮验绿。**

token 账：由宿主提供（Agent 不可见）—— §15.2：Agent 拿不到自身 usage，不估算、不编造数字；由驱动在合并时补录 `session_r116.jsonl` summary 读数。

token 账：本轮 prompt=4853955 / completion=24874（来源：session_r116.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
