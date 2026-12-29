# 轮 93 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 11/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

Stable post-commit (anchor `HEAD` now includes the new test file — the criterion still green, confirming the anchor comparison holds). Round 93 closes.

---

# 收口正文 · 轮 93（自主 RSI 处理上一轮遗留 · 20 轮任务第 11/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R91-C2** —— 行数棘轮只保证「行数不增长」，**「尺子本身不许改大」没有任何闸**：给 `scripts/file-size-baseline.json` 的 `entries` 加一条豁免、把某条 `ceiling` 调大、删掉一条，这道闸和它 33 例判据全都不会红。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：这是 `server` / `client` **两个包 `test:acceptance` 都串上**的验收闸，管 1472 个文件。豁免清单 97 条 = 闸的尺子；尺子可改大 → 整道闸失效。backlog 里**唯一**直接关系「闸本身可被绕过」的单。
- **风险最高**：实测 **67/97 条存量上限 == 实测行数（slack=0）**，69% 的豁免文件涨 1 行就红；放松手段存在且**零闸**——`--tighten` 只下调，但手工编辑 `entries` 无任何拦截。正是 §18.3「可以拧紧，不允许拧松到失效」的漏洞。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更（LOCKED 枚举未动），可独立红→绿。

**未选单如实上报**：R92-C2（约定无闸，影响面小）· R84-C1（**连续第 10 轮未选**，需人决策）· R83-C5 / R87-C3 / R88-C1′（权限侧）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R93-C1** | 增强 | 空转#（R91-C2） | 新判据 `server/tests/file-size-ratchet-exempt-growth.test.ts`（7 例含 3 条反向探针）+ 4 个 `_r93_*.mjs` | 判据 7 例红→绿 + typecheck 0 + 棘轮 0 越线 + 闸自证 PASS + 全量引入红 0 | `5c74d04` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=7 例 · 闸门=typecheck + 棘轮 + `--self-test` + 全量 vitest · 账本=本轮记录 + 对账表。
**判为增强**：补既有路径缺口，不新增外部可观察行为。**生产行为改动 0**。锚点用 `git show HEAD:` 而非 JSON 副本——闸读的就是那份清单，**无法自证清单没被改过**；副本自己也会被改大。
**另立单 R93-C2**（未顺手修）：红绿实测暴露「删掉一条豁免判据 7/7 全绿」→「删了再建可继承旧上限」没被拦。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据 7 例 | — | ✓ **7 passed / 7** |
| **坏状态 A**：加一条豁免（2000 行） | **3 failed**（98>97 · 1543→2000 · ⑥ 同路径非空） | — |
| **坏状态 B**：抬 ceiling 648→900 | **2 failed**（② 刻度被改大 · ⑥） | — |
| **坏状态 C**：删掉一条豁免 | **7 passed** ← 缺口 → 另立 R93-C2 | — |
| `_r93_dogfood.mjs` | — | ✓ **exit 0**（闸能绿也能红，非永真） |
| 闸自证 `--self-test` | — | ✓ **PASS** |
| typecheck | 0 | ✓ **0** |
| 行数棘轮 | 0 越线（1472/97） | ✓ **0 越线**（1477/97 · 尺子 diff 为空） |
| 全量 vitest | 4481 / 4470 / 9 failed | **4488 / 4477 / 9 failed**（+7 = 本轮新判据） |
| **本轮引入红** | — | **0**（9 条既有红同名同序） |

**假绿自纠**：判据第一版写完 **6/6 立刻全绿**——那是「绿」不是「红→绿」，按 §18.4 不算交付。改为跑**真实坏状态**才拿到红读数，并补第 ⑦ 条把闸脚本出口（`--tighten` 只下调、无 `Math.max`）钉进判据。用例 7 例零删除，**打回 0 次**，自修 3 次。

## ④ 判据塔验收（§18）

`node --import tsx server/scripts/_r92_tower.mjs` → **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。证据 τ：`round93-after-vitest.json`。
**自用验用**：`_r93_dogfood.mjs` exit 0，走真实入口四步（闸正跑 / 判据正跑 / 反向探针改尺子→exit 1 / 还原→exit 0）。

## ⑤ 全量回归结果

typecheck ✓ 0 · 棘轮 ✓ 0 越线（1477 文件 / 97 豁免，`git diff scripts/file-size-baseline.json` **为空**）· 闸自证 ✓ PASS · 全量 **4488 / 4477 passed / 9 failed / 0 pending** · **本轮引入红 = 0**（既有红 9 条与基线同名同序 → 基线豁免）。
**提交纪律**：`git diff --cached --name-only` 两次恰好 **8 / 1** 文件，无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。提交 `4a5eeca`（代码+判据+脚本+证据）、`2a3595e`（记录）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round93-rsi-round.md` · `round93-before-vitest.json` / `round93-after-vitest.json` / `round93-redgreen.json` · 新判据 `server/tests/file-size-ratchet-exempt-growth.test.ts` · 脚本 `server/scripts/_r93_{facts,redgreen,dogfood,sum}.mjs` · **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改** · **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

R92-C2 · R84-C1（需人决策 · 连续第 10 轮未选）· R83-C5（权限侧）· R87-C3（权限侧）· R88-C1′（权限侧）· **R93-C2（新立）** · ~~R91-C2~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 7 条（+1 新立 R93-C2 · −1 闭合 R91-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用轮 92 载体 + 新判据 7 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=2486294 / completion=18147（来源：session_r93.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。