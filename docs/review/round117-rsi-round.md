# 轮 117 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 14/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 117 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 14/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断脚本 `_r117_probe.mjs`–`_r117_probe13.mjs` 实测四条候选后，择优选中 **R117-C1**：

- **R113-C2**（`defect-registrar.ts` 私有 `readBacklog()`）：实测源码内仍有 1 处调用，并非死代码，因此不选。
- **R116-C3**（新建条目含 actionable 缺陷仍为 `candidate`）：实测 `statusAfterNew='candidate'`、`promoteAgentActionable=1` → 转正成功。这是既有约定，且已有通路，因此不选。
- **R116-C2**（写盘失败回执）：实测 `receiptConsistent=true`，已如实返回 `[]`，并非缺口，因此不选。
- **选中 R117-C1**：`backlog-store.ts` 的 `withBacklogLock` 在 **deadline（3s）耗尽后无条件 `return fn()`** —— 不抛错、不打日志、不给调用方任何信号。调用方以为自己在互斥保护下写盘，实际是**无锁 RMW**：两个 run 并发收尾时后写者用旧快照整体覆写 → 先写者刚登记的缺陷静默丢弃（账本丢条）——正是 FIX(H) 引入这把锁要防的事故。实测（`_r117_probe9/13.mjs`）：锁被占住时等满 3000ms 后 `ran=true / ret='IN-FN'`、`console.warn` 计数 **0**、`writeToBacklog` 同样 3004ms 后写盘成功且回执非空；现有判据 `backlog-promote-lock.test.ts` 全文无 `deadline`/`3000` 字样 → **命门没测**（假绿高危区）。

择优理由：影响面最大（**账本写路径**，内循环唯一燃料）· 风险最高（互斥保证形同虚设，派单会拿到丢条的账本）· 判据可红→绿独立验收（含对照组 + 反向探针）。类型：**增强**（只加保护，不改既有正确路径）。

新立单（不顺手修）：**R117-C2**（`defect-registrar.ts` 行数棘轮越线，见 ⑦）。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R117-C1 | 增强 | 裸奔 B1 | `backlog-store.ts`（`withBacklogLock` + 新 `BacklogLockOptions`）· `defect-registrar.ts`（两个调用方传 `onLockTimeout`）· 新判据 `backlog-lock-timeout.test.ts` | 4 例红→绿 + 反向探针；310 例相关测试不回归；引入红 0 | **未提交**（见 ⑧） | **判据绿 · 验收未闭环** |
| R117-C2（新立） | 修复 | 行数棘轮 | `defect-registrar.ts` 301 行 > 300 上限 | 待办 | — | 待办 |

校验三问：判据=`backlog-lock-timeout.test.ts` 4 例（① deadline 耗尽必须显式降级、不得静默进入 fn / ② 对照组：锁可用时正常进入、返回值透传、锁文件清除 / ③ 陈旧锁（mtime>5s）仍被回收、既有语义不回归 / ④ 反向探针：退回「deadline 后直接 `return fn()`」旧形态 → ① 必红）；校验=typecheck + 行数棘轮 + 全量 vitest + `gate-debt --check` + `repro-test --check` + `check:doc-refs` + `check:review-independence` + `check-self-upgrade-staged`；账本=本轮记录 + `round117-dogfood.txt` + `round117-vitest-summary.json`。

---

**③ 逐单红→绿读数**

- **红**：判据首跑 **1 failed / 3 passed**（① 失败，②③④ 通过）→ 判据命中真实缺口。失败信息：`deadline 耗尽后必须显式降级（抛错或 onLockTimeout），不得静默无锁进入: expected false to be true`（耗时 3026ms = 等满 deadline）。
- **实现**：
  - `backlog-store.ts`：新增 `BacklogLockOptions { deadlineMs?: number; onLockTimeout?: () => void }`；`withBacklogLock(backlogPath, fn, opts = {})`；`deadline` 改 `Date.now() + (opts.deadlineMs ?? 3000)`；在 `return fn()` 前插入「`fd === null` → 先调 `onLockTimeout()`（抛错则向上抛、不进入 fn），再 warn 一条」的显式降级段。
  - `defect-registrar.ts`：`writeToBacklog` / `promoteAgentActionable` 传 `onLockTimeout: () => { throw new Error(...) }` —— 宁可这次不写盘，也不在无锁状态下用旧快照覆写账本。
- **绿**：判据 **4/4**（175ms）；相关套件 `src/services/rsi` + `finish-promote-wiring.test.ts` **31 文件 / 310 测试全绿**（含 R113-C1 `backlog-promote-lock.test.ts` 5/5、R115-C1 `promote-invariant.test.ts` 4/4、R116-C1 `promote-source-invariant.test.ts` 4/4、`defect-registrar.test.ts` 12/12）。
- **自用验用** `_r117_dogfood.mjs`（真实入口 `writeToBacklog` / `promoteAgentActionable` / `withBacklogLock`，注入临时账本）：① 锁可用 → 登记 1 / promote 1 / 状态 `agent_actionable` · ② 锁被占住 → `writeToBacklog` 抛错、`ids=null`、耗时 3017ms、条目数不变（未写入、不谎报）· ③ 新鲜锁被占 → `promoteAgentActionable` 抛错 · ④ `withBacklogLock` 直接调用 → `ran=true` 且 **warn 1 条**（可观测痕迹）· ⑤ 陈旧锁回收 `ran=true` / 锁文件残留 `false` → **pass=true**，痕迹 `docs/review/round117-dogfood.txt`。
- **反向探针** `_r117_redprobe.mjs`（正则定位 CRLF 文件的 deadline 段，退回旧形态）：判据 **1 failed / 3 passed**（① 红）→ **PASS-EXPECTED: 旧形态红**，判据并非恒真；`restore` 已还原，判据复跑 **4/4**。
- **途中发现的既有语义**（非本轮引入，如实登记）：锁龄 > 5s 会被「陈旧回收」——所以 ② 等满 3s 后，③ 会在 ~2s 时拿到锁并成功转正。这是 FIX(H) 的既有设计（防永久卡死），不是缺陷。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756（判别力成立：好 1 / 坏 0.244 / 差距 0.756）。

- **L0**：`tool.success_rate` pass / `task.terminal` pass / `loop.health` pass / `approval.friction` pass / `budget.efficiency` pass / `plan.admission` **unexec**
- **L1**：canary.discrimination pass（0.756）
- **L2**：`semantic.task_completion` **unexec** · **L3**：`adversarial.claim_evidence_match` **unexec**
- `plan.admission` / L2 / L3 = `unexec` —— **UNEXEC ≠ PASS**，如实登记，与轮 115 / 116 一致。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **1703 文件 / 1702 未越线 / 1 越线**（轮 116：1682/0；本轮 **+21 文件** = 15 个脚本 + 判据 + 其它）→ **FAIL：`server/src/services/rsi/defect-registrar.ts` 301 行 > 300 上限，且不在棘轮清单里**（**本轮引入的红**，见 ⑧）· `gate-debt --check` **0**（含行为自检四项）· `repro-test --check` **0**（4 度量 / 25 规则命中 / 2 不支持）· `check:doc-refs` **9/9** · `check:review-independence` **7/7**（1 条 WARN 如实记录）· `check-self-upgrade-staged` **PASS** · 全量 vitest **4600 tests · 4589 passed / 9 failed / 2 pending**（基线 4596/4585/9/2，**+4 = 本轮新判据**）→ `_r117_vdiff.mjs`：**introducedCount=0 / fixedCount=0 / deltaFailed=0** → **引入红 0（测试维度）**，基线豁免。基线既有红（非本轮，逐条登记，5 个文件）：`tests/version-ssot-check.test.ts` · `tests/agent/playbook-injection.test.ts` · `tests/scripts/check-defects.test.ts` · `tests/scripts/check-doc-figures.test.ts` · `tests/scripts/check-review-independence.test.ts`。

**唯一未闭环项**：行数棘轮越线（见 ⑧）。

---

**⑥ 交付物路径**

- `docs/review/round117-rsi-round.md` —— **未写入**（见 ⑧，内容即本正文）
- `round117-rsi-round-log-append.md` —— **未写入**（主日志 840KB > 500KB 读上限，不直读/不直写；内容供记录方合并）
- `docs/review/round117-dogfood.txt`（**已写入**，pass=true）
- `docs/review/round117-vitest.json` / `-summary.json` / `-diff.json`（**已写入**）
- `docs/review/round117-baseline-summary.json`（**已写入**，从 `round116-vitest.json` 派生）
- 脚本 `server/scripts/_r117_{probe,probe2,probe3,probe4,probe5,probe6,probe7,probe8,probe9,probe10,probe11,probe12,probe13,dogfood,redprobe,cleanup,lines,vsum,vdiff}.mjs`（19 个，**未提交**）
- 判据 `server/src/services/rsi/backlog-lock-timeout.test.ts`（**已写入，未提交**）
- 改动 `server/src/services/rsi/backlog-store.ts` · `server/src/services/rsi/defect-registrar.ts`（**已写入，未提交**）
- 临时调试脚本 `_r117_dbg1..17.mjs` + `_r117_redprobe_original.txt`：已由 `_r117_cleanup.mjs` 清理（18 个文件）
- **提交：本轮 0 个提交**（未执行 `git add` / `git commit`）

---

**⑦ 剩余 backlog**

R117-C2（**新立**：`defect-registrar.ts` 301 行越棘轮，需拆/缩行）· R113-C2（死代码 `readBacklog`，本轮实测**不成立**：源码内仍有 1 处调用 → 建议关闭）· R114-C3（缺口池 38 对缺陷账本 343）· R115-C2（缺口池条目已不成立，建议降级/关闭）· R115-C3（新建条目 actionable 仍 candidate，本单边界）· R116-C3（新建条目含 actionable 缺陷仍 candidate，既有约定，待决策）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力）· H3 PASS（+1 新立 R117-C2）· H4 **FAIL**（行数棘轮 1 处越线 = 本轮引入的红）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**未做完项（如实写明）**：

1. **判据已绿，但本单未闭环**。§5.5 的第四步「对账/账本/提交」**没做**：`backlog-store.ts` / `defect-registrar.ts` / `backlog-lock-timeout.test.ts` / 19 个脚本**全部未提交**（`git status` 仍是 ` M` / `??`）。回滚点 = `9f98930`（HEAD）。
2. **本轮引入红 1 处**：`check-file-size.mjs` 报 `defect-registrar.ts` 301 行 > 300 上限。轮 116 时它是 304 行并通过（因为当时**已在棘轮清单里**）；我的改动 +1 行后闸门报「新文件 305 行 > 300，且不在棘轮清单里」。已做两轮压缩（305 → 301），**仍未回到 300 以内**，闸门仍 FAIL。按「验收只对本轮引入的红负责」，此项**不豁免**，如实登记为未闭环。
3. **两份交付文档未写入**：`docs/review/round117-rsi-round.md` 与 `round117-rsi-round-log-append.md` 均未写入（本轮工具调用已近上限，未执行写盘）。正文即本收口，可由记录方直接写入。
4. 既有未跟踪文件（`scripts/_r100_*`、`_r101_*`、`studio-demo.ts`、`src/services/studio/*`、`tests/*` 等）**非本轮创建**，本轮未触碰，亦未被任何提交携带（本轮无提交）。

写入范围仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符；cwd 仅 `server`（根 `""` 被拒）。**本轮结论：R117-C1 判据绿、引入红 1 处（行数棘轮）、本单未闭环、轮验未通过。**

token 账：由宿主提供（Agent 不可见）—— §15.2：Agent 拿不到自身 usage，不估算、不编造数字；由驱动在合并时补录 `session_r117.jsonl` summary 读数。

token 账：本轮 prompt=13771060 / completion=43685（来源：session_r117.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。