# 轮 114 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

工作区剩余 33 个脏文件全部是本轮之前就存在的（`.self-upgrade/backlog.json`、主日志、round81-113 记录），**本轮提交没有携带其中任何一个**。轮 114 收口完成。

---

**轮 114 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断探针 `_r114_probe.mjs` 实测三条，择优选出 **R114-C1**：

- **R113-C2**（遗留：`defect-registrar.ts:183` 私有函数 `readBacklog()`）实测确认：定义 1 处、真实调用 0 处 → 纯死代码，零行为影响 → **不选**。
- **R113-C3**（遗留「promote 接线待查」）**本轮查实**：`promoteAgentActionable` 全仓**零非测试调用方** → 这不是「接线待查」，而是**已写未接线**的实锤。
- **择优选中 R114-C1**：`agent-finish.ts:131` 的 run 收尾缺陷登记闸只调 `writeToBacklog`，**从不调 `promoteAgentActionable`** → 登记的条目永远停在 `status='candidate'`，转正这一步从未发生（341 条 candidate 积压的真实原因）。

择优理由：影响面最大（run 收尾的**账本写路径**，跨模块接线 agent→rsi）· 风险最高（静默不转正，账本只进不出）· 判据可红→绿独立验收（有对照组 + 反向探针）· 优于纯核查类与死代码清理。类型判定：补调用方 → **增强（接线单）**。

**新立单（不顺手修）**：R114-C3｜核查｜缺口池 `server/self-upgrade/backlog.json` 的 `items[]`（38 条）与缺陷账本 `.self-upgrade/backlog.json` 的 `entries[]`（341 条）**同名不同结构、互不相通**。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R114-C1 | 增强（接线单） | 未接线 A1（诊断新立，承接 R113-C3） | `agent-finish.ts` + `defect-registrar.ts` + 新增 `finish-promote-wiring.test.ts` | 4 例红→绿 + 反向探针；既有 68 例全绿；引入红 0 | `e990c92` | 验收绿 |
| R114-C2 | 修复 | 裸奔 A2（诊断新立） | `defect-registrar.ts` 默认账本路径：模块加载期 `const` → 调用期 `defaultBacklogPath()` | 由 C1 判据 ② 覆盖 | `e990c92`（同提交） | 验收绿 |
| R114-C3（新立） | 核查 | 未接线 A3 | 两份同名不同结构的账本互不相通 | 待定 | — | 待办 |

闸三问：判据=`finish-promote-wiring.test.ts` 4 例（可打红不恒真）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check`；账本=本轮记录 + `round114-dogfood.txt`。**未顺手修** R113-C2 / R114-C3。

---

**③ 逐单红→绿读数**

- **红**：判据首跑 **1 failed / 3 passed**（失败正为 ①「未导入 promoteAgentActionable」）；修判据自身两处笔误（路径拼接把 `server/src` 变成 `server/src/src`；`finishRun` 登记段 fire-and-forget，读盘断言需等落盘）→ **2 failed / 2 passed**（①② 红，③④ 对照组绿）。
- **实现**：`agent-finish.ts` 导入 + 在 `writeToBacklog` 后调 `promoteAgentActionable()`（失败 `console.warn` 留痕，不谎报已转正）；`defect-registrar.ts` 默认路径改**调用期**求值。**为何 C2 必须同单**：第二次仍红在 ②，根因是未传参时默认值在模块加载期就固化 —— vitest 在 import 后才设 env，注入永不生效，判据只能写生产账本（`.self-upgrade/` 禁写区）。缺这条 ② 永远无法红→绿。
- **绿**：**4/4 passed**；受影响 12 文件 **68/68 passed**；`src/services/rsi` 全目录（含 R113-C1 的 5 例）全绿。
- **自用验用** `_r114_dogfood.mjs`（真实模块入口 `finishRun`）：`statuses={"agent_actionable":1}` · `lockResidue=false` · `pass=true` → **PASS**，痕迹 `docs/review/round114-dogfood.txt`（接线前同形观测为 `candidate`，对照组 ③ 已钉住）。
- **反向探针** `_r114_redprobe.mjs`：旧代码形态（移除 12 行接线块）→ `FAIL-EXPECTED`，证明判据 ① 非恒真。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 为 `unexec`（**UNEXEC ≠ PASS**，如实登记，与轮 113 一致）。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1656 文件 / 0 越线**（轮 113：1643/0）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0** · `check:doc-refs` **9/9** · `check:review-independence` **7/7** · `check-self-upgrade-staged` **PASS** · 全量 vitest **4588 tests · 4577 passed / 9 failed / 2 pending**（基线 4584/4573/9/2，**+4 = 本轮新判据**）→ `_r114_vdiff.mjs` 逐条比对：**introducedCount=0 / fixedCount=0**（9 条与基线同名同类，集合完全相同）→ **引入红 0**，基线豁免。

---

**⑥ 交付物路径**

`docs/review/round114-rsi-round.md`（本记录）· `round114-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· `round114-dogfood.txt` · `round114-vitest.json` / `-summary.json` / `-diff.json` · 脚本 `server/scripts/_r114_{probe,probe2,probe3,probe4,probe5,probe6,redprobe,dogfood,vsum,vdiff}.mjs` · 判据 `server/src/services/agent/finish-promote-wiring.test.ts` · 改动 `agent-finish.ts` / `defect-registrar.ts` · 提交 `e990c92`（单本体）+ `b34d1f4`（记录/证据 16 文件）。

---

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`，实测 0 调用）· **R114-C3**（缺口池 `items[]` 38 vs 缺陷账本 `entries[]` 341）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪，建议降级/关闭）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（本轮新增 = 接线，非新能力；`promoteAgentActionable` 由「已写未接线」→「自用中（验用）」）· H3 PASS（+1 新立 R114-C3，活跃数如实登记）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/agent/`、`server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（3 文件 / 16 文件），工作区 33 个既有脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`round81-113-rsi-round.md`）**未被携带**（轮 81 教训未重演）。**本轮结论：R114-C1（含 R114-C2）验收绿，轮验绿。**

token 账：本轮 prompt=11335718 / completion=41304（来源：session_r114.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
