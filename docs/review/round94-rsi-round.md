# 轮 94 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 12/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

尺子 diff 为空 · 两份判据 13/13 全绿（提交后新锚点 = 含新判据的 HEAD，仍绿）。

轮 94 收口。

---

# 收口正文 · 轮 94（自主 RSI 处理上一轮遗留 · 20 轮任务第 12/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R93-C2** —— 行数棘轮的「尺子不许改大」判据（轮 93 的 R93-C1，7 例）只封了**两个方向**（加一条豁免 / 抬 ceiling），**第三个方向「删掉一条豁免」没有判据**：实测删掉 `client/src/components/kernel/JudgePanelModal.tsx`（ceiling 648）后，判据 **7/7 全绿**。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：`server` / `client` 两个包 `test:acceptance` 都串上的验收闸，管 1486 文件 / 97 条豁免。豁免清单 = 闸的尺子；尺子被改小同样使闸失效。
- **风险最高**：**闸红但判据绿** —— 删条后闸会红（该文件按 `limit=300` 判，647 行越线），但判据层全绿 → 判据失去判别力。R93-C1 判据 ③ 只查「清单条目在磁盘上存在」，删条后该条已不在清单 → **③ 恒绿**；判据 ① 的 `entries.length <= anchor.length` 是**单向**比较，少了几条它只会更绿。§18.3「可以拧紧，不允许拧松到失效」——**删条也是拧松**。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更（LOCKED 枚举未动），可独立红→绿。

**未选单如实上报**：R84-C1（**连续第 11 轮未选**，LOCKED 枚举扩值 = ADR-023 契约变更，需人决策）· R83-C5 / R87-C3 / R88-C1′（权限侧）· R92-C2（约定无闸，影响面小，排后）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R94-C1** | 增强 | 空转#（R93-C2 · 判据层对「删条」失明） | 新判据 `server/tests/file-size-ratchet-exempt-shrink.test.ts`（6 例含 2 条反向探针）+ 9 个 `_r94_*.mjs` | 判据 6 例红→绿 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `5c74d04` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=6 例（含 2 条反向探针）· 闸门=typecheck + 行数棘轮 + `--self-test` + 全量 vitest · 账本=本轮记录 + 对账表。
**判为增强**：补既有路径缺口，不新增外部可观察行为。**生产行为改动 0**。锚点仍用 `git show HEAD:` 而非 JSON 副本。**另立单：无**；R93-C2 本轮闭合 → 移出 backlog。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据 6 例（干净树） | — | ✓ **6 passed / 6** |
| **坏状态 A**：删掉 1 条豁免（648） | 新判据 **3 failed / 6**（①④⑤） | — |
| **坏状态 B**：删掉 2 条豁免 | 新判据 **3 failed / 6** | — |
| **坏状态 C**：清空 97 条豁免 | 新判据 **3 failed / 6** | — |
| 旧判据 7 例（同一坏状态下） | **7/7 全绿** ← 缺口双向证实 | — |
| 闸本体（删条后） | **exit 1**（`新文件 647 行 > 300`） | — |
| `_r94_dogfood.mjs` | — | ✓ **exit 0**（判据能绿也能红，非永真） |
| 闸自证 `--self-test` | — | ✓ **PASS** |
| typecheck | 0 | ✓ **0** |
| 行数棘轮 | 0 越线（1477/97） | ✓ **0 越线**（1486/97 · 尺子 diff **为空**） |
| 全量 vitest | 4488 / 4477 / 9 failed | **4494 / 4483 / 9 failed**（+6 = 本轮新判据） |
| **本轮引入红** | — | **0**（9 条既有红同名同序） |

**假绿自纠**：判据第一版写完 **6/6 立刻全绿**——那是「绿」不是「红→绿」，按 §18.4 不算交付。改为跑**真实坏状态**（删条 / 删两条 / 清空）才拿到红读数，并确认旧判据同样坏状态下 7/7 全绿。用例 6 例零删除，**打回 0 次**，自修 1 次（`_r94_reconcile.mjs` cwd 路径：脚本 cwd=server，需按仓库根解析）。

## ④ 判据塔验收（§18）

`node --import tsx server/scripts/_r92_tower.mjs` → **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。
**自用验用**：`_r94_dogfood.mjs` exit 0，走真实入口五步（判据正跑 → 闸正跑 → 坏状态判据红 → 坏状态闸红 → 还原回绿）。

## ⑤ 全量回归结果

typecheck ✓ 0 · 棘轮 ✓ 0 越线（1486 文件 / 97 豁免，`git diff HEAD -- scripts/file-size-baseline.json` **为空**）· 闸自证 ✓ PASS · 全量 **4494 / 4483 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（既有红 9 条与基线同名同序 → 基线豁免）。
**提交纪律**：`git diff --cached --name-only` 两次恰好 **10 / 25** 文件，全部本轮产物，无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。提交 `32f70ff`（代码+判据+脚本）、`ca4b87b`（记录+证据）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round94-rsi-round.md` · `round94-before-vitest.json` / `round94-after-vitest.json` / `round94-before-summary.json` / `round94-after-summary.json` / `round94-reconcile.json` / `round94-redgreen.json` / `round94-gap-facts.json` / `round94-harm-shape.json` / `round94-dogfood.json` · 新判据 `server/tests/file-size-ratchet-exempt-shrink.test.ts` · 脚本 `server/scripts/_r94_{facts,facts2,probe_gap,probe_chain,redgreen,harm,dogfood,sum,reconcile}.mjs` · **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改** · **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

R92-C2 · R84-C1（需人决策 · 连续第 11 轮未选）· R83-C5（权限侧）· R87-C3（权限侧）· R88-C1′（权限侧）· ~~R93-C2~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 6 条（−1 闭合 R93-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用轮 92 载体 + 新判据 6 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=3855807 / completion=20004（来源：session_r94.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。