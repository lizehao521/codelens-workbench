# 轮 114 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 114 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给的空 backlog。诊断探针 `server/scripts/_r114_probe.mjs` 实测（只读）：

- **R113-C2**（遗留：`defect-registrar.ts:183` 私有函数 `readBacklog()` 零调用方）**已证伪性确认**——实测「定义 1 / 真实调用 0」→ 纯死代码，影响面小（无行为影响、无风险）→ **不选**，留在队列。
- **R113-C3**（遗留：`.self-upgrade/backlog.json` 341 entries 全 `candidate`、promote 接线待查）**本轮查实**：`promoteAgentActionable` 全仓**零非测试调用方**（agent-finish.ts / work-proposal.* 命中 0）→ 这不是「接线待查」而是**已写未接线**的实锤。
- 择优选出 **R114-C1**：`server/src/services/agent/agent-finish.ts` 的 run 收尾缺陷登记闸只调 `writeToBacklog`，**从不调 `promoteAgentActionable`** → 登记的条目永远停在 `status='candidate'`，转正这一步从未发生，内循环的 `agent_actionable` 入口形同虚设。

择优理由：① 影响面最大——挂在 run 收尾的**账本写路径**（三问「判据/闸门/账本」之账本），且是**跨模块接线**（agent 层 → rsi 层）；② 风险最高——静默不转正（账本只进不出，341 条 candidate 积压的真实原因）；③ 判据可红→绿独立验收（有对照组 + 反向探针）；④ 优于 R113-C2 的死代码清理（零行为影响）。按 §3 分类判定：**补调用方 → 增强（接线单）**。

**新立单（不顺手修）**：
- **R114-C2**｜修复｜诊断新立 A2｜`defect-registrar.ts` 的默认账本路径 `BACKLOG_PATH` 是**模块加载期**求值的 `const` —— 判据 / 自用验用设 env 永远不生效（vitest 在 import 之后才设 env），只能写生产账本（`.self-upgrade/` 禁写区）或读空账本。**本轮判据首跑就是被这条卡红的**（见 ③），故在 C1 单内**一并**处理（同一件事：让「收尾后条目真的离开 candidate」可验）——**已在本单内修复**（改为调用期求值的 `defaultBacklogPath()`）。
- **R114-C3**｜核查｜诊断新立 A3｜`propose-gaps.ts` 读的缺口池是 `server/self-upgrade/backlog.json`（`items[]` 38 条），而缺陷登记落盘的是 `.self-upgrade/backlog.json`（`entries[]` 341 条）——**两份同名不同结构、互不相通**。待办。

闸三问：判据=`finish-promote-wiring.test.ts` 4 例（① 静态接线 + ② 真行为 + ③ 对照组 + ④ 锁残留，可打红不恒真）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check` + `check:doc-refs`；账本=本轮记录 + `round114-dogfood.txt` + `round114-vitest-summary.json`。**未顺手修** R113-C2 / R114-C3。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R114-C1 | 增强（接线单） | 未接线 A1（诊断新立；承接 R113-C3） | `server/src/services/agent/agent-finish.ts` + `server/src/services/rsi/defect-registrar.ts`（默认路径调用期求值）+ 新增 `server/src/services/agent/finish-promote-wiring.test.ts` | 4 例红→绿（静态接线 / 真行为 / 对照组 / 锁残留）+ 反向探针；既有 68 例全绿；引入红 0 | `e990c92` | 验收绿 |
| R114-C2 | 修复 | 裸奔 A2（诊断新立） | `defect-registrar.ts` 默认账本路径 = 模块加载期 `const` → 改为调用期 `defaultBacklogPath()` | 由 C1 判据 ② 覆盖（红→绿） | `e990c92`（与 C1 同提交） | 验收绿 |
| R114-C3（新立） | 核查 | 未接线 A3 | `propose-gaps.ts` 缺口池（`server/self-upgrade/backlog.json` `items[]` 38）≠ 缺陷登记账本（`.self-upgrade/backlog.json` `entries[]` 341） | 待定 | — | 待办 |

**回滚点**：C1+C2 同提交，`git revert e990c92` 一步回退（两文件 + 一测试文件）。

---

**③ 逐单红→绿读数**

**① 判据先行首跑（红）**：`1 failed / 3 passed` —— 失败正为 ①「agent-finish 未导入 promoteAgentActionable」（判据命中真实缺口，非恒真）。随后修判据自身两处笔误（`fileURLToPath` 路径拼接把 `server/src` 变成 `server/src/src`；`finishRun` 登记段是 fire-and-forget，读盘断言需等落盘）→ 再跑：**2 failed / 2 passed**（① 静态接线 + ② 真行为红，③④ 对照组绿）。

**② 实现到绿（两处改动，同一件事：让「收尾→转正」这条链真的走通且可验）**：
- `agent-finish.ts:22` 导入 `promoteAgentActionable`；`:132-143` 在 `writeToBacklog` 之后调 `promoteAgentActionable()`（fire-and-forget 段内），失败 `console.warn` 留痕（不谎报「已转正」）。
- `defect-registrar.ts`：`BACKLOG_PATH`（模块加载期 `const`）→ `defaultBacklogPath()`（**调用期**求值，env `CODELENS_DEFECT_BACKLOG` 注入临时账本，缺省仍生产路径）。
  **为何这是必需的（不是顺手修）**：判据首跑第二次仍红在 ②，根因是 `promoteAgentActionable()` 未传参时用的默认值在**模块加载期**就固化了 —— vitest 在 import 之后才设 env，注入永不生效 → 收尾写的是生产账本（`.self-upgrade/` 禁写区），判据既不该写它也无法断言。缺这条，② 永远无法红→绿。

**读数**：`finish-promote-wiring.test.ts` **4/4 passed**（① 静态接线 · ② 真行为 · ③ 对照组 · ④ 锁残留）。

**③ 自用验用** `_r114_dogfood.mjs`（真实模块入口 `finishRun`，非测试内 import）：临时账本 → `entriesAfter=1` · `statuses={"agent_actionable":1}` · `lockResidue=false` · `pass=true` → **PASS**，痕迹 `docs/review/round114-dogfood.txt`。接线前同形观测为 `status=candidate`（对照组 ③ 已钉住）。

**④ 对账**：状态 = **验收绿**；反向探针 `_r114_redprobe.mjs` 证明判据 ① 非恒真（旧代码形态 → `FAIL-EXPECTED`，移除 12 行接线块）；受影响 12 文件 **68/68 passed**；`src/services/rsi` 全目录（含 R113-C1 的 `backlog-promote-lock.test.ts` 5 例）全绿。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756（好 1 / 坏 0.244 / 差距 0.756）；`plan.admission` / L2 / L3 为 `unexec`（**UNEXEC ≠ PASS**，如实登记，与轮 113 读数一致）。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1656 文件 / 0 越线**（轮 113：1643 / 0，+13 为本轮新增文件）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0**（4 度量 / 25 规则命中 / 2 不支持）· `check:doc-refs` **9/9** · `check:review-independence` **7/7** · `check-self-upgrade-staged` **PASS** · 全量 vitest **4588 tests · 4577 passed / 9 failed / 2 pending**（基线 4584 / 4573 / 9 / 2，**+4 = 本轮新判据 4 例**）→ 失败名单逐条比对 `_r114_vdiff.mjs`：**introducedCount = 0 / fixedCount = 0**（9 条与基线**同名同类**，集合完全相同）→ **引入红 0**，基线豁免。明细 `docs/review/round114-vitest-summary.json` / `round114-vitest-diff.json`。

---

**⑥ 交付物路径**

`docs/review/round114-rsi-round.md`（本文件）· `docs/review/round114-rsi-round-log-append.md`（合并节，840KB 主日志未直读 / 未直写）· `docs/review/round114-dogfood.txt` · `docs/review/round114-vitest.json` / `round114-vitest-summary.json` / `round114-vitest-diff.json` · 脚本 `server/scripts/_r114_{probe,probe2,probe3,probe4,probe5,probe6,redprobe,dogfood,vsum,vdiff}.mjs` · 判据 `server/src/services/agent/finish-promote-wiring.test.ts` · 改动 `server/src/services/agent/agent-finish.ts` / `server/src/services/rsi/defect-registrar.ts` · 提交 `e990c92`（单本体）+ 记录/证据提交（精确路径）。

---

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`，实测 0 调用）· **R114-C3**（缺口池 `items[]` 38 条 vs 缺陷账本 `entries[]` 341 条，两份同名不同结构互不相通）· R112-C2（gate-debt-cli 四子命令行为探针）· R112-C3（前提已证伪，建议降级/关闭）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（本轮新增能力 = 接线，非新能力；`promoteAgentActionable` 由「已写未接线」→「自用中（验用）」）· H3 PASS（+1 新立 R114-C3，活跃数如实登记）· H4 PASS（引入红 0，9 条同名同类基线豁免）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。

写入仅 `server/src/services/agent/`、`server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（工作区既有脏文件 `.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round8*-rsi-round.md` 等**未被携带**，轮 81 教训未重演）。

**本轮结论：R114-C1（含 R114-C2）验收绿，轮验绿。**

token 账：本轮 prompt=8521350 / completion=63112（来源：session_r114.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
