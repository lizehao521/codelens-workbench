# 轮 95 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

差异恰好是 11 个本轮文件，没有基线改动，也没有其他内容被混入。**轮 95 收口。**

---

# 收口正文 · 轮 95（自主 RSI 处理上一轮遗留 · 20 轮任务第 13/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R94-C2** —— R94-C1 的判据（`file-size-ratchet-exempt-shrink.test.ts`）把「锚点里有、当前清单里没有的条目 = 删条」**一律判红**，但行数棘轮**自己规定了两条合法删条出口**：文件缩到 ≤300 时，闸会打印「可从豁免里移除」；文件被删除或改名时，闸会判孤儿红，并要求「必须同步清单」。判据把这两条合法出口**全部堵死**了。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：`server` / `client` 两个包 `test:acceptance` 都串上的验收闸，管 **1494 个文件 / 97 条豁免**。豁免清单 = 闸的尺子。
- **风险最高**：**判据与闸判决相反**——B1（文件真缩到 299 行后删豁免）下，闸 **exit 0 放行**，R94 判据 **红**。按闸的指示做合法收紧动作，会被判据打回 → 豁免清单只增不减，棘轮失去收紧能力。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更、**`scripts/file-size-baseline.json` 未改**，可独立红→绿。

**未选单如实上报**：R84-C1（**连续第 12 轮未选**，LOCKED 枚举扩值 = ADR-023 契约变更，需人决策）· R83-C5（权限侧；本轮补事实：**61 条非白名单**，其中 2 条 tracked-modified 会被 `git commit -a` 误带）· R87-C3（权限侧；本轮实测**复现**）· R88-C1′（权限侧）· R92-C2（约定无闸，影响面小，排后）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R95-C1** | 增强 | 空转#（R94-C2 · 判据把闸的合法删条出口堵死 = 假红） | 新判据 `server/tests/file-size-ratchet-exempt-shrink-legal.test.ts`（**8 例**，含 2 条反向探针 + 1 条判别力自证）+ 7 个 `_r95_*.mjs` | 判据 8 例红→绿 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `97f49cb` 前 `ca4b87b` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=8 例 · 闸门=typecheck + 行数棘轮 + `--self-test` + 全量 vitest + 死导出巡检 · 账本=本轮记录 + 对账表。
**判为增强**（补判据层误杀缺口），**生产行为改动 0**，**尺子未改**。**另立单：无新增**；R94-C2 本轮闭合 → 移出 backlog。

## ③ 逐单红→绿读数

| 坏状态（临时副本里造，不写仓库源码） | R94 旧判据 | R95 新判据 | 闸本体 |
|---|---|---|---|
| **B1** 合法删条①：文件**真缩到 299 行**后删豁免 | **红（误杀）** | ✓ **放行** | **exit 0 放行** |
| **B2** 合法删条②：文件**已从磁盘删除**后同步删豁免 | **红（误杀）** | ✓ **放行** | **exit 0 放行** |
| **B3** 真删条：文件仍在盘上且 >300 | 红 | ✓ **红（该拦）** | **exit 1 拦** |
| **G** 干净树 | 绿 | ✓ **绿** | **exit 0** |

**假绿自纠**：新判据第一版 **6/6 立刻全绿**——按 §18.4 那是「绿」不是「红→绿」，不算交付。改为跑**真实坏状态**才拿到红读数。用例 8 例零删除，**打回 0 次**，自修 1 次。

## ④ 判据塔验收（§18）

`node --import tsx server/scripts/_r92_tower.mjs` → **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。
**自用验用**：`_r95_dogfood.mjs` → **exit 0**，五步走通（判据正跑 8 passed → 闸正跑 exit 0 → B3 判据红 → B3 闸 exit 1 → 还原回绿）。

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **0 越线**（1494 文件 / 97 豁免，`git diff HEAD -- scripts/file-size-baseline.json` **为空**）· 闸自证 ✓ **PASS** · 死导出巡检 ✓ **17 passed** · 全量 **4502 / 4491 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（既有红 9 条同名同序 → 基线豁免）。
**提交纪律**：`git diff --cached --name-only` 恰好 **8** / **3** 文件，全部本轮产物，无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。提交 `97f49cb`（判据+脚本）、`3a9cc49`（记录+证据）。**白名单越界 0 次**。

## ⑥ 交付物路径

`docs/review/round95-rsi-round.md` · `round95-after-vitest.json` / `round95-reconcile.json` · 新判据 `server/tests/file-size-ratchet-exempt-shrink-legal.test.ts` · 脚本 `server/scripts/_r95_{facts,facts2,probe_gap,redgreen,judge_discrim,dogfood,reconcile}.mjs` · **生产行为改动 0** · **尺子未改** · **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

R92-C2 · R84-C1（需人决策 · 连续第 12 轮未选）· R83-C5（权限侧 · 本轮补事实读数）· R87-C3（权限侧 · 本轮实测复现）· R88-C1′（权限侧）· ~~R94-C2~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 5 条（−1 闭合 R94-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用轮 92 载体 + 新判据 8 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份 + 本轮临时副本，已清理）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=4072636 / completion=31943（来源：session_r95.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。