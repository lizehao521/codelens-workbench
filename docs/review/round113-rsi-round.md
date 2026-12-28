# 轮 113 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 10/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 113 · 自主 RSI 择优 · 20 轮任务第 10/20 轮 · 收口**

**① 自主 RSI 择优声明**

任务书给的空 backlog。诊断（双循环互审 · 探针 `server/scripts/_r113_probe{,2,3}.mjs`）实测两条线索：

- **R112-C3**（`.self-upgrade/backlog.json` 1.9MB 读不动 → 是否建只读投影）：实测 `readFileSync` 全文可解析（server 侧 340 entries / 4094 defects ∈ 32.6% 冗余字段），**「读不动」前提已被证伪**；且该目录**禁写**，投影只能是新增只读产物——收益低（无调用方消费）、风险中（再造一份会漂移的第二账）。→ **降级为核查类，不选**。
- **R112-C2**（`gate-debt-cli.mjs` 四子命令无常驻行为探针）：vitest 层已有 `gate-debt-reconcile/history` 等 6 个文件覆盖，属纯核查补强，影响面小。→ 不选。

择优选出**新诊断出的红**：`server/src/services/rsi/defect-registrar.ts` 的 `promoteAgentActionable` 是**锁外读-改-写**。同文件 `writeToBacklog` 早在 FIX(H) 里就上了 `withBacklogLock`（并发收尾相互覆盖丢记录），而 `promoteAgentActionable` 仍 `readBacklogFrom` → 改内存 → `writeBacklogAtomic` 整段锁外。两 run 并发收尾时后写者用旧快照整体覆写，把先写者刚登记的缺陷**静默丢弃**（账本丢条、内循环燃料丢失）。择优理由：① 影响面最大——它挂在 run 收尾的**账本写路径**（判据塔/闸门/账本三问里的「账本」）；② 风险最高——静默丢数据、无任何报错，属最坏的一类失效；③ 零外部依赖、可红→绿独立验收；④ 单文件小改（+20/−14），不触碰既有契约。优于纯核查类（R112-C2/C3 与其余需人决策、权限侧、浅克隆项）。

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R113-C1 | 修复 | 所示红（诊断新立 · 锁外 RMW） | `server/src/services/rsi/defect-registrar.ts`（`promoteAgentActionable` 整段纳入 `withBacklogLock`）· 新增判据 `server/src/services/rsi/backlog-promote-lock.test.ts`（5 例，含反向探针 + 对照组） | 5 例红→绿：① promote 持锁（陈旧 `.lock` 被回收、调用后锁清除）② candidate+actionable → agent_actionable 计数 1 ③ 无可提升 → 0 且不写盘（逐字节不变）④ 对照组 `writeToBacklog` 同断言成立（观测非恒真）⑤ 反向探针：无锁 RMW 形态下 ① 必红；行为不变（既有 12 例 `defect-registrar.test.ts` 全绿）；引入红 0 | `7f48930` | 验收绿 |
| R113-C2（新立） | 修复 | 诊断新立（不顺手修） | `server/src/services/rsi/defect-registrar.ts` 模块内私有函数 `readBacklog()`（line 183）**零调用方**（全仓仅定义处出现）→ 死代码 | 待定 | — | 待办 |
| R113-C3（新立） | 核查 | 诊断新立 | `.self-upgrade/backlog.json` 1.9MB / 340 entries 全为 `status=candidate`（323 条含 `agentActionable` 缺陷）——**无 `agent_actionable`/`done` 收口态**，即 backlog 只进不出；promote 从未被真实调用（能力账本「已写未接线」疑点） | 待定 | — | 待办 |

闸三问：判据=新增 5 例（含 1 反向探针 + 1 对照组，可打红不可恒真）+ 既有 `defect-registrar.test.ts` 12 例行为不变；闸门=typecheck、行数棘轮、vitest 全量（`backlog-promote-lock.test.ts` 入全量门禁）、`gate-debt --check`、`repro --check`；账本=本轮记录 + `round113-dogfood.txt`（自用痕迹）+ 新立 R113-C2/C3 进 backlog。未动 `backlog-store.ts` / `review-baseline.json` / `gate-debt.json` / `manifest.json`；新问题（死代码 `readBacklog`、backlog 只进不出）**另立单，不顺手修**。

**③ 逐单红→绿读数**

- 判据先行：先写 `backlog-promote-lock.test.ts` 5 例 → 首跑 **1 failed / 4 passed**（失败正是 ①「promote 未持有/未回收锁」，message：`promote 未持有/未回收锁 → 写路径仍在锁外裸奔`）；通过的四例中 ④（对照组 `writeToBacklog`）与 ⑤（无锁 RMW 反向探针）证明观测手段**不是恒真**。
- 实现到绿：`promoteAgentActionable` 整段包进 `withBacklogLock(backlogPath, () => { … })`（+20/−14，行为语义零变化）→ **5/5 passed**；受影响 2 个测试文件 **17/17 全绿**（`backlog-promote-lock` 5 + `defect-registrar` 12）。
- 自用验用（内部增强级 → 基线对照 + 调用方回归，另加端到端真跑）：`server/scripts/_r113_dogfood.mjs` 经**真实模块入口**（子进程 `node --import tsx` 调 `writeToBacklog` / `promoteAgentActionable` 交替 4 次，同一 temp backlog）→ `entries=3`（种子 1 + 两次 write 各 1，**无丢条**）· 状态 `{"agent_actionable":3}` · 残留 `.lock` = false → **PASS**，痕迹 `docs/review/round113-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 L1 判别力 0.756（好 1 / 坏 0.244）；`plan.admission` / `semantic.task_completion` / `adversarial.claim_evidence_match` 均为 `unexec`（**UNEXEC ≠ PASS**，如实登记）。

**⑤ 全量回归结果**

- typecheck（`tsc --noEmit`，cwd=server）：**exit 0**。
- 行数棘轮：扫 **1643 文件 / 0 越线**（新增 2 个文件未入豁免清单：`defect-registrar.ts` 264 行、`backlog-promote-lock.test.ts` 127 行，均 ≤300 增量上限）。
- `gate-debt --check` exit 0（`[OK]`，含行为自检四项）· `gate-debt --coverage --json` blocking 0 / ratio 1 / allItems 76 / allRatio 0（口径未动）· `repro --check` exit 0 · `repro --verify` 0/0/0 · 偏好 `--check` **28 条** 0 · `check:doc-refs` **9/9** · `check:review-independence` **7/7**。
- 全量 vitest（`--reporter=json`，cwd=server）：**4584 tests · 4573 passed / 9 failed / 2 pending**（基线 4579 / 4568 / 9 / 2，+5 = 本轮新判据）→ **引入红 0**；9 条 failed 与基线同名同类（版本生成链 ×3、手册注入 ×1、`check:defects` ×2、`check:doc-figures` ×1、`check:review-independence` ×2，均为既有文档/版本类基线红）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round113-rsi-round.md`（本文件）· `docs/review/round113-rsi-round-log-append.md`（合并节，840KB 主日志未直读/未直写）· 自用痕迹 `docs/review/round113-dogfood.txt` · 证据 `docs/review/round113-vitest.json` / `docs/review/round113-vitest-summary.json` · 探针/采集脚本 `server/scripts/_r113_{probe,probe2,probe3,dogfood,vsum,lines,move}.mjs` · 判据 `server/src/services/rsi/backlog-promote-lock.test.ts` · 实现 `server/src/services/rsi/defect-registrar.ts` · 提交 `7f48930`（单本体）。

**⑦ 剩余 backlog**

R113-C2（死代码 `readBacklog()`）· R113-C3（backlog 只进不出 / promote 接线待查）· R112-C2（gate-debt-cli 行为探针）· R112-C3（**前提已证伪：1.9MB 可全文解析，建议降级或关闭**）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+2 新立，活跃数如实登记）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 如实登记）。写入仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符；提交按精确路径 `git add`（2 文件），未携带既有脏文件（轮 81 教训）。**本轮结论：R113-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许估算」未填数字，驱动补录）。
