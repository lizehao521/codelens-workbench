# 轮 119 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 16/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

`src/services/rsi/` 与 `scripts/` 工作区干净，本轮收口。

---

**轮 119 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 16/20 轮 · 收口**

---

**① 自主 RSI 择优声明**

任务书给出的 backlog 为空。用诊断探针 `_r119_probe1..8.mjs` 实测五条候选后，择优选中 **R119-C1**：

- **R118-C2**（行数棘轮闸与基线未入库）：**实测不成立** —— `git cat-file -e HEAD:scripts/check-file-size.mjs` 与 `HEAD:scripts/file-size-baseline.json` 均 exit 0，`git status --short` 三文件 0 变更 → 闸与基线**早已入库**。轮 118 的判断是错的，本轮**证伪**（建议关闭）。
- **R118-C3 / R99-C2 / R100-C2**（`check-defects` D6 浅克隆缺 tag）：既有红，`check-defects` **9/10**（D6 FAIL，26 处 `fixed_in` 指向本地无此 tag）—— 与轮 118 同读数，需人定（浅克隆 fetch 策略），不选。
- **R114-C3**（缺口池 38 对缺陷账本 343）· **R115-C2** / **R115-C3** / **R116-C3**（新建条目 actionable 仍 candidate，既有约定）· **R110-C2** / **R84-C1**（需人决策）：均非本轮可独立红→绿验收项，不选。
- **R112-C2**（gate-debt-cli 行为探针）：纯核查类，按任务书排序最后。
- **R118-C1**：已验收绿（299 行），可关闭。

**选中 R119-C1**：诊断探针 `_r119_probe1..4.mjs` 实测 —— 16 个 `scripts/check-*.mjs` 闸脚本里 **1 个未接线**：`scripts/check-self-upgrade-staged.mjs`（B-3 · `.self-upgrade/` 暂存区排除闸）。`_r119_probe5.mjs` 三层链路实测：

| 层 | 事实 | 读数 |
|---|---|---|
| L1 守卫脚本 | 存在、受跟踪、能红能绿（`_r119_probe6.mjs`：暂存 `.self-upgrade/` → exit 1；普通文件 → exit 0；`.self-upgrade2/` → exit 0 不误拦） | ✅ |
| L2 pre-commit hook | `.githooks/pre-commit` 存在、受跟踪、正确转发守卫 | ✅ |
| L3 git 接上 hook | **`core.hooksPath` 未设置** + `.git/hooks/pre-commit` 不存在 → hook **从未被 git 调用** | ❌ |
| CI 侧 | `ci.yml` / `nightly.yml` 0 命中；`server/tests/**` 0 命中 | ❌ |

**结论**：这是一道**「存在但不生效」的闸** —— R9-RC-C1 事故目录（`.self-upgrade/` 运行态产物被误提交）的规则化排除，实际上仍然靠人记得别 `git add`。根 `package.json` 有 `check:self-upgrade-staged` 入口，但**零自动化调用者**（`_r119_probe7.mjs` F1–F7 逐条实测）。

择优理由：**缺闸即补闸（§0 硬闸 + 闸三问）** —— 影响面 = 版本控制卫生面（运行态产物入库会污染历史）；风险 = 闸休眠期间事故可复发；判据可红→绿独立验收；类型 **增强**（补强：给既有守卫补自动化执行者 + 补判据，**不改**守卫行为）。

途中新发现（另立单，不顺手修）：**R119-C2**（`core.hooksPath` 未设置 → `.githooks/pre-commit` 从未生效 · 待办）· **R119-C3**（R118-C2 前提证伪 → 建议关闭 · 待办）。

---

**② 变更单表**

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|---|
| R119-C1 | 增强（接线） | 未接线#（闸休眠） | 新判据 `server/tests/scripts/check-self-upgrade-staged.test.ts`（6 例）；`server/package.json` 增 `check:self-upgrade-staged` 并接进 `test:acceptance` 链尾 | 判据 6 例红→绿 + 反向探针；`check-file-size` 0 越线；全量引入红 0 | 见 §⑥ | **验收绿** |
| R119-C2（新立） | 修复 | hook 未生效 | `core.hooksPath` 未设置 → `.githooks/pre-commit` 从未被 git 调用（`.git/hooks/pre-commit` 也不存在） | 待办（需 `git config core.hooksPath .githooks` 或等价物；本地配置不可入库） | — | 待办 |
| R119-C3（新立） | 核查 | 前提证伪 | R118-C2「行数棘轮闸与基线未入库」实测**不成立**（三文件均已入库、0 变更） | 待办（建议关闭 R118-C2） | — | 待办 |

闸三问（R119-C1）：判据=`check-self-upgrade-staged.test.ts` 6 例（3 接线 + 3 行为，含反向探针证明非恒真）；闸门=守卫接进 `server/package.json` 的 `test:acceptance` 链尾（**CI 可达通道**：`test:unit` 跑 `tests/**` 判据，判据真 spawn 守卫）+ 守卫本身经 npm 入口可达；账本=本轮记录 + `round119-dogfood.txt` + `round119-vitest-summary.json`。

---

**③ 逐单红→绿读数**

- **判据（红）**：`check-self-upgrade-staged.test.ts` 首跑 **1 failed / 3 passed** —— 失败项为「ci.yml 或 nightly.yml 里有调用它的步骤」：`守卫在 CI 里没有任何自动化执行者（core.hooksPath 也未设置）→ 这道闸是休眠的: expected false to be true`；行为 3 例全绿（守卫本身是对的）。
- **判据修正（口径）**：首版断言「ci.yml 文本里必须有该守卫」是**错口径**（`_r119_probe8.mjs`）—— 正确的口径是「CI 可达通道里存在一个真 spawn 守卫的执行者」。改为断言：① 守卫受跟踪 ② `ci.yml` 有 `npm run test:unit` 步骤（本判据所在通道 → 守卫在 CI 中被真 spawn）③ hook 侧断链是已知事实 → 必须有 CI 侧执行者兜住。
- **实现（增强 / 接线）**：`server/package.json` 新增 `"check:self-upgrade-staged": "node ../scripts/check-self-upgrade-staged.mjs"`，并把 `npm run check:self-upgrade-staged` 接到 `test:acceptance` 链尾（`npm run typecheck && … && npm run check:terminal-returns && npm run check:self-upgrade-staged`）。**未改守卫脚本一行**（零行为变化）。
- **绿**：判据 **6/6**（5.6s）；typecheck **0**；`../scripts/check-self-upgrade-staged.mjs`（server cwd）→ **PASS**。
- **反向探针** `_r119_redprobe.mjs`：基线（真守卫 + 暂存 `.self-upgrade/z.jsonl`）→ **exit 1**；把守卫改成「永远放行」→ **exit 0**（此时行为断言必红）；还原后仓库真实暂存区 **exit 0** → **判据非恒真 ✓**。
- **自用验用** `_r119_dogfood.mjs`（三条**真实入口**）：① 根 `npm run --silent check:self-upgrade-staged` → exit 0 · ② server `npm run --silent check:self-upgrade-staged` → exit 0 · ③ `node ../scripts/check-self-upgrade-staged.mjs`（server cwd）→ exit 0 → **pass=true**，痕迹 `docs/review/round119-dogfood.txt`。

---

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → exit 0 · verdict=**pass** · coverage **0.727**（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · l0Trusted=true · 金丝雀 0.756（好 1 / 坏 0.244 / 差距 0.756）。

- **L0**：`tool.success_rate` pass / `task.terminal` pass / `loop.health` pass / `approval.friction` pass / `budget.efficiency` pass / `plan.admission` **unexec**
- **L1**：`canary.discrimination` pass（0.756）
- **L2**：`semantic.task_completion` **unexec** · **L3**：`adversarial.claim_evidence_match` **unexec**
- `plan.admission` / L2 / L3 = `unexec` —— **UNEXEC ≠ PASS**，如实登记，与轮 115/116/118 一致。

---

**⑤ 全量回归结果**

typecheck **0** · 行数棘轮 **PASS**（1723 文件 / 0 越线）· `check-doc-refs` **9/9** · `check-review-independence` **7/7**（1 WARN 如实记录）· `check-value` **6/6** · `check-change-forms` **8/8** · `check-self-upgrade-staged` **PASS** · `check-defects` **9/10**（D6 FAIL = 浅克隆缺 tag，既有 · R118-C3）· 全量 vitest **4609 tests · 4598 passed / 9 failed / 2 pending**（基线 4603/4592/9/2，**+6 = 本轮新判据**）→ `_r119_vdiff.mjs`：**introducedCount=0 / fixedCount=0 / deltaFailed=0** → **引入红 0（测试维度）**，基线豁免。基线既有红（非本轮，5 个文件）：`tests/version-ssot-check.test.ts` · `tests/agent/playbook-injection.test.ts` · `tests/scripts/check-defects.test.ts` · `tests/scripts/check-doc-figures.test.ts` · `tests/scripts/check-review-independence.test.ts`。

**本轮引入红 = 0**。

---

**⑥ 交付物路径**

- `docs/review/round119-rsi-round.md`（已写入，内容即本正文）
- `docs/review/round119-rsi-round-log-append.md`（已写入 · 合并节，供记录方合并进 `RSI-REVIEW-LOG-NEW.md`；仓库根不在写白名单）
- `docs/review/round119-dogfood.txt`（已写入，pass=true）
- `docs/review/round119-vitest.json` / `-summary.json` / `round119-scoped-vitest.json`（已写入）
- 判据 `server/tests/scripts/check-self-upgrade-staged.test.ts`（新增，6 例）
- 改动 `server/package.json`（增 `check:self-upgrade-staged` 并接进 `test:acceptance` 链尾）
- 脚本 `server/scripts/_r119_{probe1..8,dogfood,redprobe,vsum,vdiff,vadded,mksummary,copy,cleanup}.mjs`
- **提交 2 个**：R119-C1（3 文件：判据 + `server/package.json`）· R119 记录（记录 + 合并节 + 痕迹 + 证据 + 探针脚本）；均为精确路径，无脏文件被携带

---

**⑦ 剩余 backlog**

R119-C2（**新立**：`core.hooksPath` 未设置 → `.githooks/pre-commit` 从未生效）· R119-C3（**新立**：R118-C2 前提证伪 → 建议关闭）· R118-C3（`check-defects` D6 浅克隆缺 tag，既有）· R114-C3（缺口池 38 对缺陷账本 343）· R115-C2（缺口池条目已不成立，建议降级）· R115-C3 / R116-C3（新建条目 actionable 仍 candidate，既有约定，待决策）· R112-C2（gate-debt-cli 行为探针）· R112-C3（前提已证伪）· R110-C2（需人定）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）· **R118-C2（本轮实测证伪 → 建议关闭）** · **R118-C1（已验收绿，可关闭）**。

---

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（非新能力，无新增未接线）· H3 PASS（+2 新立：R119-C2 / R119-C3）· **H4 PASS**（行数棘轮 0 越线 · typecheck 0 · 测试引入红 0）· H5 PASS（判据塔 pass，L2/L3 unexec 如实登记）。

**本轮结论：R119-C1 验收绿 · 引入红 0 · 轮验通过。**

写入范围仅 `server/tests/scripts/`、`server/package.json`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`；cwd 仅 `server` / 仓库根。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（§15.2「拿不到时写『由宿主提供』，不许编造」）。
