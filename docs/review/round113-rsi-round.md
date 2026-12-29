# 轮 113 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 10/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 113 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 10/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给的空 backlog。诊断探针 `server/scripts/_r113_probe{,2,3}.mjs` 实测三条：

- **R112-C3** 前提「`.self-upgrade/backlog.json` 1.9MB 读不动」**已被证伪**——`readFileSync` 全文可解析（340 entries / 4094 defects）→ 降级/建议关闭，不选。
- **R112-C2**（gate-debt-cli 四子命令行为探针）：vitest 层已有 6 个测试文件覆盖，影响面小、属纯核查补强 → 不选。
- 择优选出**新诊断出的红（B1）**：`server/src/services/rsi/defect-registrar.ts` 的 `promoteAgentActionable` 是**锁外读-改-写**。同文件 `writeToBacklog` 早已在 FIX(H) 上 `withBacklogLock`（防并发收尾覆盖丢记录），`promoteAgentActionable` 仍 `readBacklogFrom` → 改内存 → `writeBacklogAtomic` 整段锁外 → 两 run 并发收尾时后写者用旧快照整体覆写，先写者刚登记的缺陷**静默丢弃**（账本丢条、无报错）。

择优理由：① 影响面最大——挂在 run 收尾的**账本写路径**（三问「判据/闸门/账本」之账本）；② 风险最高——静默丢数据；③ 零外部依赖、可红→绿独立验收；④ 单文件小改（+20/−14）不触契约。优于纯核查类。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R113-C1 | 修复 | 裸奔 B1（诊断新立） | `server/src/services/rsi/defect-registrar.ts` + 新增 `server/src/services/rsi/backlog-promote-lock.test.ts` | 5 例红→绿（含反向探针 + 对照组）；行为不变（既有 12 例全绿）；引入红 0 | `7f48930` | 验收绿 |
| R113-C2（新立） | 修复 | 空转 A1 | 同文件私有函数 `readBacklog()`（line 183）**零调用方 → 死代码** | 待定 | — | 待办 |
| R113-C3（新立） | 核查 | 裸奔 B2 | `.self-upgrade/backlog.json` 340 entries 全 `candidate`、无收口态；promote 未见真实调用（**已写未接线**疑点） | 待定 | — | 待办 |

闸三问：判据=`backlog-promote-lock.test.ts` 5 例（可打红不恒真）；闸门=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro --check`；账本=本轮记录 + `round113-dogfood.txt` + 新立两单进 backlog。**未顺手修** R113-C2/C3。

---

**③ 逐单红→绿读数**

- 判据先行首跑：**1 failed / 4 passed**（失败正为 ①「promote 未持有/未回收锁」）；④ 对照组（`writeToBacklog` 同断言成立）与 ⑤ 反向探针（无锁 RMW 形态下 ① 必红）证明观测非恒真。
- 实现到绿：整段纳入 `withBacklogLock` → **5/5 passed**；受影响 2 文件 **17/17 全绿**；`src/services/rsi` 全目录 **27 文件 / 294 passed**。
- 自用验用 `_r113_dogfood.mjs`：子进程经**真实模块入口**交替 write/promote 4 次 → `entries=3`（种子 1 + 两次 write，无丢条）· 状态 `{"agent_actionable":3}` · 残留 `.lock`=false → **PASS**，痕迹 `docs/review/round113-dogfood.txt`。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756；`plan.admission` / L2 / L3 为 `unexec`（**UNEXEC ≠ PASS**，如实登记）。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1643 文件 / 0 越线** · `gate-debt --check` 0（含行为自检四项）· `--coverage` blocking 0 / ratio 1 / allItems 76 / allRatio 0 · `repro --check` 0 · `--verify` 0/0/0 · 偏好 `--check` **28 条** 0 · `check:doc-refs` **9/9** · `check:review-independence` **7/7** · 全量 vitest **4584 tests · 4573 passed / 9 failed / 2 pending**（基线 4579/4568/9/2，+5 = 本轮新判据）→ **引入红 0**，9 条 failed 与基线同名同类 → 基线豁免。

---

**⑥ 交付物路径**

`docs/review/round113-rsi-round.md` · `docs/review/round113-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· `docs/review/round113-dogfood.txt` · `docs/review/round113-vitest.json` / `round113-vitest-summary.json` · 脚本 `server/scripts/_r113_{probe,probe2,probe3,dogfood,vsum,lines,move}.mjs` · 判据 `server/src/services/rsi/backlog-promote-lock.test.ts` · 提交 `7f48930`（单本体）+ `88c05e9`（记录/证据）。

---

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog`）· R113-C3（backlog 只进不出 / promote 接线待查）· R112-C2 · **R112-C3（前提已证伪，建议降级/关闭）** · R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立，活跃数如实登记）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（2 文件 / 12 文件），工作区既有脏文件 `.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md` **未被携带**（轮 81 教训未重演）。**本轮结论：R113-C1 验收绿，轮验绿。**

token 账：本轮 prompt=8237944 / completion=65248（来源：session_r113.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。