# 轮 93 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

---

## ① 自主 RSI 择优声明

**选中的单：R91-C2** —— 行数棘轮（`scripts/check-file-size.mjs` + `scripts/file-size-baseline.json`）只保证「行数不增长」，**「尺子本身不许改大」这件事没有任何闸**：给 `entries` 加一条豁免、把某条 `ceiling` 调大、把清单条目删掉——这道闸和它的 33 例判据全都不会红。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：这道闸是 `server` / `client` **两个包 `test:acceptance` 都串上**的验收闸，管 **1472 个文件**的行数。豁免清单 97 条 = 闸的**尺子**；尺子可改大 → 整道闸失效。本轮 backlog 里它是**唯一**直接关系「闸本身可被绕过」的单。
- **风险最高**：本轮实测 **67 / 97 条存量上限 == 实测行数（slack = 0）**，即 69% 的豁免文件涨 1 行就立刻红；而放松手段存在且**零闸**——`file-size-baseline.json` 是纯文本，`--tighten` 只下调，但手工编辑 `entries` 没有任何拦截。这正是 §18.3「自我修改可以把闸拧紧，**不允许拧松到失效**」的漏洞。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更（LOCKED 枚举未动），判据可独立红→绿。

**未选单如实上报**：**R92-C2**（「判据只读文本不 import」约定无闸 · 纯内部 · 影响面小于本单）· **R84-C1**（LOCKED 枚举第 11 值 · **连续第 10 轮未选** · ADR-023 契约变更需人决策）· **R83-C5**（权限侧）· **R87-C3**（权限侧 · 实测仍复现：`node <相对路径>` 被 managed loader 拦）· **R88-C1′**（权限侧 · 形参同名，无害但误导）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R93-C1** | 增强 | 空转#（R91-C2：棘轮尺子无增长闸） | 新判据 `server/tests/file-size-ratchet-exempt-growth.test.ts`（**7 例**，含 3 条反向探针）+ 事实脚本 `server/scripts/_r93_facts.mjs` / 红绿脚本 `_r93_redgreen.mjs` / 自用脚本 `_r93_dogfood.mjs` / 汇总脚本 `_r93_sum.mjs` | 判据 7 例红→绿 + typecheck 0 + 棘轮 0 越线 + 闸自证 PASS + 全量引入红 0 | `5c74d04` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`file-size-ratchet-exempt-growth.test.ts`（7 例）· 闸门=typecheck + 行数棘轮自身 + `--self-test` + 全量 vitest · 账本=本轮记录 + 对账表。

**判为「增强」**：补既有路径（棘轮闸）的缺口（护栏），不新增外部可观察行为（§3 分类判定表）。**一张单只做一件事**：只给尺子补「不增长」闸，不动棘轮判定逻辑、不动 97 条存量、**生产行为改动 0**。

**锚点为什么用 git 而不是副本**：闸脚本读的就是那份清单，**它无法自证清单没被改过**；用「另一份 JSON 副本」做锚点，副本自己也会被改大。锚点必须落在仓库历史里 → `git show HEAD:scripts/file-size-baseline.json`。取不到（无 git / 无 HEAD）→ 判据**红**（抛错），不静默放行。

**另立单（未顺手修，铁律）**：**R93-C2（新立）**——红绿实测暴露的缺口：**场景 3「删掉一条豁免」判据 7/7 全绿**（删条目是合法方向），但「删了再在同路径新建一个 500 行文件」这条**没被拦**。本轮**故意不修**（会混进 R93-C1 的两件事），进队列。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（7 例）· 正跑 | — | ✓ **7 passed / 7** |
| **坏状态 A**：加一条豁免（2000 行上限） | **3 failed**（① 98 > 97 · ② 1543→2000 · ⑥ 同一条路径非空） | — |
| **坏状态 B**：抬 ceiling 648 → 900 | **2 failed**（② 刻度被改大 · ⑥） | — |
| **坏状态 C**：删掉一条豁免 | **7 passed** ← **缺口** → 另立 R93-C2 | — |
| `_r93_dogfood.mjs`（自用验用） | — | ✓ **exit 0**（闸能绿也能红，非永真） |
| 闸自证 `--self-test` | — | ✓ **PASS**（能红/能绿/空扫描 UNEXEC/孤儿判红/上限只降不升） |
| typecheck | 0 | ✓ **0** |
| 行数棘轮 | 0 越线（1472 文件 / 97 豁免） | ✓ **0 越线**（1477 文件 / 97 豁免，**尺子未改**） |
| 靶区判据（`file-size-ratchet` + `gate-self-tests`） | 40 绿 | ✓ **40 passed** |
| 全量 vitest（基线） | 4481 / 4470 passed / 9 failed | **4488 / 4477 passed / 9 failed**（+7 用例 = 本轮新判据） |
| **本轮引入红** | — | **0**（9 条既有红同名同序） |

**假绿自纠（本轮最重要的一条读数）**：判据第一版写完，**6/6 立刻全绿**——那是「绿」，**不是「红→绿」**。按 §18.4「判据必须对应空转 / 裸奔项，红 → 绿对照」不能算交付。改为**跑真实坏状态**（`_r93_redgreen.mjs` 构造三种改尺子状态），才拿到红读数；并补 ⑦「尺子改动必须有出口」把闸脚本 `--tighten`（只下调、无 `Math.max` 分支）钉进判据。**用例 7 例，零删除，打回 0 次，自修 3 次**（① 判据调用了不存在的 helper 名 ② ⑥ 条反向探针恒真需补「当前清单必须零违规」 ③ 场景 3 缺口不顺手修 → 另立单）。

## ④ 判据塔验收（§18）

`node --import tsx server/scripts/_r92_tower.mjs` → **exit 0**：
- **L0 = pass**（5 条 pass：`tool.success_rate` / `task.terminal` / `loop.health` / `approval.friction` / `budget.efficiency`；`plan.admission` = **unexec**）
- **L1 = pass**（canary 判别力：好 1 / 坏 0.244 / **差距 0.756**）
- **L2 / L3 = unexec**（`assessor_not_wired`）
- **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons = []`

分母只算 `available === true` 的层，**UNEXEC ≠ PASS**（unexec 既不算通过也不算失败）。证据 τ：`round93-after-vitest.json`。

**自用验用（§2）**：`node server/scripts/_r93_dogfood.mjs` → **exit 0**，走**真实入口**（闸脚本 + vitest 判据），四步：① 闸正跑 exit 0（1477 文件 / 0 越线）② 判据正跑 7/7 绿 ③ **反向探针：改大尺子 → 判据 exit 1**（3 条用例红，证明闸**能红**）④ 还原 → 复验 exit 0。痕迹：脚本输出（本记录 ③ 表）。

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **0 越线**（1477 文件 / 97 豁免 · **`git diff scripts/file-size-baseline.json` 为空，尺子未改**）· 闸自证 ✓ PASS · 全量 **4488 / 4477 passed / 9 failed / 0 pending** · **本轮引入红 = 0**（既有红 9 条与基线**同名同序** → 基线豁免）。
既有红名单（9 条，与轮 92 基线一致）：`version-ssot-check` ×3 · `playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1 · `check-review-independence` ×2。

**提交纪律**：`git diff --cached --name-only` 精确路径控制，无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round93-rsi-round.md`（本文件）· `round93-before-vitest.json` / `round93-after-vitest.json` / `round93-redgreen.json` · 新判据 `server/tests/file-size-ratchet-exempt-growth.test.ts` · 脚本 `server/scripts/_r93_{facts,redgreen,dogfood,sum}.mjs` · **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改（diff 为空）** · **主日志追加节内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R92-C2**（约定无闸）· **R84-C1**（LOCKED 枚举第 11 值 · 需人决策 · 连续第 10 轮未选）· **R83-C5**（权限侧）· **R87-C3**（权限侧）· **R88-C1′**（权限侧）· **R93-C2（新立 · 本轮红绿实测暴露：删掉一条豁免不判红 → 「删了再建」可继承旧上限）** · ~~**R91-C2**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增生产能力（增强类 · 新增仅 1 个判据文件 + 4 个脚本） | PASS |
| H3 | 缺陷池载体 | 7 条（+1 新立 R93-C2 · −1 闭合 R91-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用（轮 92 的 `phase-criteria.ts` 载体）+ 新判据 7 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；`CAPABILITY-LEDGER.md` 未改写；`scripts/file-size-baseline.json` **未改（diff 为空）**；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」不填数字，由驱动补录）。
