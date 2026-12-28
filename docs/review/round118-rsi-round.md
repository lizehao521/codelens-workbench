# 轮 118 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 15/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 879KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 118 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 15/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。诊断脚本 `_r118_probe1..5.mjs` 实测四条候选后，择优选中 **R118-C1**：

- **R113-C2**（`defect-registrar.ts` 私有 `readBacklog()`）：轮 117 实测源码内仍有 1 处调用 → 非死代码，不选。
- **R115-C3 / R116-C3**（新建条目 actionable 仍 `candidate`）：既有约定，已有 `promoteAgentActionable` 通路，不选。
- **R112-C2**（gate-debt-cli 行为探针）：纯核查类，按任务书排序最后。
- **选中 R118-C1**：**轮 117 引入红的唯一一处** —— `scripts/check-file-size.mjs` 报 `server/src/services/rsi/defect-registrar.ts` **301 行 > 300 增量上限，且不在棘轮清单里**（`_r118_probe2.mjs`：limit=300 / entries=97 / targetEntry=null / defectRegistrarLines=301）。轮 117 的 R117-C1 给两个调用方加 `onLockTimeout` 选项块 **+8 行**（`git show HEAD:…` = **293 行** → 工作区 **301 行**，`_r118_probe4.mjs` 实测），越线确由轮 117 引入；按 §5「验收只对本轮引入的红负责」+ 上一轮未验收绿不开下一轮，**这张红是本轮最高优先级**（影响面：整条行数棘轮闸由红转绿的唯一阻塞；风险：闸门红 = 轮验 FAIL，阻塞下一轮准入）。

择优理由：**恢复红闸门 / 解除阻塞**（影响面最大、风险最高）· 判据可红→绿独立验收（含反向探针）· 类型 **精炼**（零行为变化，只压注释与空白）。

**途中新发现（另立单，不顺手修）**：
- **R118-C2（新立 · 修复）**：`scripts/check-file-size.mjs` 与 `scripts/file-size-baseline.json` **不在 git 索引、也不在 HEAD**（`git ls-files --full-name` 两者均空；`git show HEAD:server/scripts/file-size-baseline.json` → `path does not exist in 'HEAD'`；`git check-ignore --no-index` 亦为空 = 未被忽略）→ 闸门与棘轮清单**未入库**。后果：干净 clone 上这道闸会 UNEXEC（exit 2），棘轮清单无从复算；R117 / R118 两轮的「行数棘轮」读数都是对**未入库文件**取的。这是既有状态（非本轮引入），登记为待办。
- **R118-C3（新立 · 核查）**：`check-defects.mjs` D6 FAIL（26 处 fixed 条目 `fixed_in` 指向本地不存在的 tag，本地仅 10 个 tag，`_r118_probe5.mjs` 实测 `hasV2801=false`）→ 既有浅克隆缺口（R99-C2 / R100-C2 同因），非本轮引入。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R118-C1 | 精炼 | 轮 117 引入红（行数棘轮） | `server/src/services/rsi/defect-registrar.ts`（注释/空白压缩 301→299）· 新判据 `defect-registrar-lines.test.ts` | 判据 3 例红→绿 + 反向探针；`check-file-size` 0 越线；31 文件 / 309 测试不回归；引入红 0 | **14790e7** | **验收绿** |
| R118-C2（新立） | 修复 | 闸门未入库 | `scripts/check-file-size.mjs` + `scripts/file-size-baseline.json` 不在 git 索引 | 待办 | — | 待办 |
| R118-C3（新立） | 核查 | 浅克隆缺 tag | `check-defects.mjs` D6（26 处 `fixed_in` 指向本地无此 tag） | 待办 | — | 待办 |

校验三问：判据=`defect-registrar-lines.test.ts` 3 例（① 行数 ≤300 / ② 不在清单也走增量口径 pass / ③ 反向探针：301 行 → ① 必红）；校验=typecheck 0 + `check-file-size` PASS + 31 文件 309 测试 + 全量 vitest + `check-doc-refs` 9/9 + `check-review-independence` 7/7 + `check-value` 6/6 + `check-self-upgrade-staged` PASS；账本=本轮记录 + `round118-dogfood.txt` + `round118-vitest-summary.json`。

---

**③ 逐单红→绿读数**

- **红**：判据首跑 **2 failed / 1 passed**（① ② 失败，③ 通过）→ 判据命中真实缺口。失败信息：`defect-registrar.ts 应为 ≤300 行，实测 301 行: expected 301 to be less than or equal to 300`；② 失败信息：`不在清单的文件必须走增量口径 ≤300 才 pass: expected false to be true`。
- **实现**（零行为变化，只压注释与空白）：
  - `defect-registrar.ts` 第 260-265 段：R117-C1 的 4 行注释压成 1 行（`onLockTimeout` 抛错行为不变）；
  - 第 296-299 段：同上（4 行注释 → 1 行）；
  - 合计 **−5 行**（301 → **299 行**，`_r118_probe1.mjs` 实测）。
  - **未改**：任何可执行语句、任何错误文案的语义、任何返回值路径。判据 `backlog-lock-timeout.test.ts` 4 例仍全绿（见下）→ 零行为变化成立。
- **绿**：判据 **3/3**（5ms）；`src/services/rsi` 全目录 **31 文件 / 309 测试全绿**（含 R117-C1 `backlog-lock-timeout.test.ts` 4/4、`backlog-promote-lock.test.ts` 5/5、`promote-invariant.test.ts` 4/4、`promote-source-invariant.test.ts` 4/4、`defect-registrar.test.ts` 12/12）。
- **反向探针** `_r118_redprobe.mjs`：人为补 2 行回 301 → ① 必红（`redOk=true`）；还原后绿（`greenOk=true`）→ **判据非恒真**。
- **自用验用** `_r118_dogfood.mjs`（真实入口 `writeToBacklog` / `promoteAgentActionable` / `withBacklogLock`，注入临时账本）：① 锁可用 → 登记 1 / 状态 `candidate` · ② `promoteAgentActionable` → 1 / 状态 `agent_actionable` · ③ 新鲜锁被占 → 抛错、`ids=null`、耗时 3003ms、字节不变（不谎报）· ④ `withBacklogLock` 直接调用 → `ran=true` / warn 1 条 · ⑤ 陈旧锁回收 `recycled=true` → **pass=true**，痕迹 `docs/review/round118-dogfood.txt`。
- **行数棘轮闸**：`node ../scripts/check-file-size.mjs` → **PASS**（1713 文件 / 1713 未超自身上限 / **0 越线**；轮 117 为 1703 / 1702 / **1 越线**）。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756（判别力成立：好 1 / 坏 0.244 / 差距 0.756）。

- **L0**：`tool.success_rate` pass / `task.terminal` pass / `loop.health` pass / `approval.friction` pass / `budget.efficiency` pass / `plan.admission` **unexec**
- **L1**：`canary.discrimination` pass（0.756）
- **L2**：`semantic.task_completion` **unexec** · **L3**：`adversarial.claim_evidence_match` **unexec**
- `plan.admission` / L2 / L3 = `unexec` —— **UNEXEC ≠ PASS**，如实登记，与轮 115 / 116 / 117 一致。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **PASS**（1713 文件 / 0 越线）· `check-doc-refs` **9/9** · `check-review-independence` **7/7**（1 条 WARN 如实记录）· `check-value` **6/6**（SKIP/INFO/WARN 3 项不影响）· `check-self-upgrade-staged` **PASS** · `check-defects` **9/10**（D6 FAIL = 浅克隆缺 tag，既有 · 见 R118-C3）· 全量 vitest **4603 tests · 4592 passed / 9 failed / 2 pending**（基线 4600/4589/9/2，**+3 = 本轮新判据**）→ `_r118_vdiff.mjs`：**introducedCount=0 / fixedCount=0 / deltaFailed=0** → **引入红 0（测试维度）**，基线豁免。基线既有红（非本轮，逐条登记，5 个文件）：`tests/version-ssot-check.test.ts` · `tests/agent/playbook-injection.test.ts` · `tests/scripts/check-defects.test.ts` · `tests/scripts/check-doc-figures.test.ts` · `tests/scripts/check-review-independence.test.ts`。

**本轮引入红 = 0**（行数棘轮红已闭环为绿）。

---

**⑥ 交付物路径**

- `docs/review/round118-rsi-round.md`（**已写入**，内容即本正文）
- `docs/review/round118-dogfood.txt`（**已写入**，pass=true）
- `docs/review/round118-vitest.json` / `-summary.json` / `-vitest-after.json` / `-vitest-summary-after.json`（**已写入**）
- 判据 `server/src/services/rsi/defect-registrar-lines.test.ts`（**已提交** 14790e7）
- 改动 `server/src/services/rsi/defect-registrar.ts`（**已提交** 14790e7，299 行）
- 判据 / 改动 `server/src/services/rsi/backlog-store.ts` · `backlog-lock-timeout.test.ts`（轮 117 遗留，本轮一并提交 14790e7）
- 脚本 `server/scripts/_r118_{probe1,probe2,probe3,probe4,probe5,dogfood,redprobe,vsum,vdiff}.mjs`（9 个，**未提交**）
- **提交：本轮 1 个提交**（14790e7，4 文件，精确路径，无脏文件被携带）

---

**⑦ 剩余 backlog**

R118-C2（**新立**：行数棘轮闸与基线未入库 · 需入索引）· R118-C3（**新立**：`check-defects` D6 浅克隆缺 tag，既有）· R117-C2（`defect-registrar.ts` 301 行越棘轮 — **本轮已闭环为 299 行，可关闭**）· R113-C2（死代码，本轮实测**不成立** → 建议关闭）· R114-C3（缺口池 38 对缺陷账本 343）· R115-C2（缺口池条目已不成立，建议降级）· R115-C3 / R116-C3（新建条目 actionable 仍 candidate，既有约定，待决策）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力）· H3 PASS（+2 新立：R118-C2 / R118-C3）· **H4 PASS**（行数棘轮 0 越线 · typecheck 0 · 测试引入红 0）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**本轮结论：R118-C1 验收绿 · 引入红 0 · 轮验通过。**

写入范围仅 `server/src/services/rsi/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`；cwd 仅 `server`。

token 账：由宿主提供（Agent 不可见）—— §15.2：Agent 拿不到自身 usage，不估算、不编造数字；由驱动在合并时补录 `session_r118.jsonl` summary 读数。

token 账：本轮 prompt=未记录 / completion=未记录（来源：session_r118.jsonl summary 待驱动补录；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字）。
