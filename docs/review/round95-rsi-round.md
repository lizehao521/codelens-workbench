# 轮 95 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 13/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**改动前基线**：typecheck 0 · 行数棘轮 1489 文件 / 97 豁免 / 0 越线 · 全量 **4494 / 4483 passed / 9 failed / 2 pending**（既有红 9 条）。

轮 95 收口。

---

## ① 自主 RSI 择优声明

**选中的单：R94-C2** —— 轮 94 的 R94-C1 判据（`file-size-ratchet-exempt-shrink.test.ts`）把「锚点里有、当前清单里没有的条目 = 删条」**一律判红**，但行数棘轮**自己规定了两条合法删条出口**：文件缩到 ≤300 时闸打印「可从豁免里移除」（可出清单），文件被删除/改名时闸判孤儿红并要求「必须同步清单」。判据把这两条合法出口**全堵死**了 —— 实测三个坏状态下 R94 判据**全红**，而闸本体在 B1/B2 是 **exit 0 放行**的。

**择优理由（影响面 × 风险 × 依赖）**
- **影响面最大**：`server` / `client` 两个包 `test:acceptance` 都串上的验收闸（`npm run check:file-size`），管 **1494 文件 / 97 条豁免**；豁免清单 = 闸的尺子。判据把闸的合法收紧出口堵死 → 豁免清单只增不减 → 棘轮失去收紧能力（`scripts/lib/file-size-ratchet.mjs` 口径 4 自己写着「否则清单只增不减，最后变成一份谁也不看的豁免名单」）。
- **风险最高**：**判据与闸判决相反** —— B1（文件缩到 299 行后删豁免）闸 **exit 0 放行**，R94 判据 **红**。也就是说：**按闸的指示做了合法收紧动作，判据会把你打回**。合法操作被逼成红测试，或者干脆不敢动尺子。§18.1「每条判据都必须能被破坏夹具打红，否则不是判据是装饰」的反面 —— 这条判据**红在了错的地方**（假红）。
- **依赖最干净**：零权限侧、**零生产代码改动**、零契约变更（LOCKED 枚举未动、`scripts/file-size-baseline.json` **未改**），可独立红→绿。

**未选单如实上报**：R84-C1（**连续第 12 轮未选**，LOCKED 枚举扩值 = ADR-023 契约变更，需人决策）· R83-C5（权限侧：本轮补了事实读数 —— 工作区 15 修改 / 628 未跟踪，其中 **61 条非白名单**，`.self-upgrade/backlog.json` 与 `RSI-REVIEW-LOG-NEW.md` 是**已 tracked 且被改**的那两条，`git commit -a` 会误带）· R87-C3（权限侧；本轮实测**复现**：cwd=server 跑 `node scripts/_r95_facts.mjs` 被 managed loader 拦为 `Cannot find module .../server/node`，需 cwd=server 后跟相对 server 根的路径）· R88-C1′（权限侧，纯误导形参）· R92-C2（判据只读文本不 import 的约定无闸，影响面小，排后）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R95-C1** | 增强 | 空转#（R94-C2 · 判据把闸的合法删条出口堵死 = 假红） | 新判据 `server/tests/file-size-ratchet-exempt-shrink-legal.test.ts`（**8 例**，含 2 条反向探针 + 1 条判别力自证）+ 7 个 `_r95_*.mjs` | 判据 8 例红→绿 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `97f49cb` 前一提交 `ca4b87b` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=8 例（①有据删条必绿 · ②③反向探针 · ④⑤⑥⑦ 形态 · ⑧判别力非永真）· 闸门=typecheck + 行数棘轮 + `--self-test` + 全量 vitest + 死导出巡检 · 账本=本轮记录 + 对账表。
**判为增强**：补既有路径缺口（判据层的误杀），不新增外部可观察行为。**生产行为改动 0**。**`scripts/file-size-baseline.json` 未改**（`git diff HEAD -- scripts/file-size-baseline.json` **为空**）。锚点仍用 `git show HEAD:`（与 R93-C1 / R94-C1 共用）。
**另立单（未顺手修）**：无新增；R94-C2 本轮闭合 → 移出 backlog。

**判据本体可注入假磁盘**：`exemptShrinkJudge(entries, anchor, limit, diskLines)` —— `diskLines` 默认读真实磁盘，注入假磁盘即可在**真实坏状态**下取红读数。这是为 §18.4「判据必须能红」服务的设计，不是为测试而测试（用例 ⑧ 直接断言「同一份清单在两种假磁盘下判决相反」）。

---

## ③ 逐单红→绿读数

### 事实面（择优前，`_r95_facts.mjs` / `_r95_facts2.mjs` / `_r95_probe_gap.mjs`）

| 读数 | 值 |
|---|---|
| 棘轮 | limit 300 · 豁免 **97** 条 · 扫描 1489 文件 · 0 越线 |
| 「可出清单」条目（缩到 ≤300 可合法删） | **0** 条（当前无） |
| 「清单孤儿」条目（文件已删可合法删） | **0** 条（当前无） |
| 工作区脏文件 | 修改 15 / 未跟踪 628 · **非白名单 61** |
| R87-C3 复现 | ✓ 仍成立（cwd=server 跑 `node scripts/_r95_facts.mjs` 被拦） |

### 红 → 绿（三个**真实坏状态**，临时副本里造，不写仓库源码）

| 坏状态 | R94 旧判据 | R95 新判据 | 闸本体 |
|---|---|---|---|
| **B1** 合法删条①：文件**真缩到 299 行**后删豁免 | **红（误杀）** | ✓ **放行**（`graduated`） | **exit 0 放行** |
| **B2** 合法删条②：文件**已从磁盘删除**后同步删豁免 | **红（误杀）** | ✓ **放行**（`gone`） | **exit 0 放行** |
| **B3** 真删条：文件仍在盘上且 >300，删豁免 | 红 | ✓ **红（该拦）** | **exit 1 拦** |
| **G** 干净树 | 绿 | ✓ **绿** | **exit 0** |

> **假红是双向证实的**：B1/B2 下闸 exit 0（合法）、R94 判据红 → 判据判决与闸相反 → 判据错。
> B3 下闸 exit 1（该拦）、R95 判据红 → 判别力没被放宽吃掉。

### 判据 8 例读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据 8 例（干净树） | — | ✓ **8 passed / 8** |
| 坏状态 B1 判据本体（`_r95_judge_discrim.mjs`） | — | ✓ **GREEN**（`judgeLegal=1`） |
| 坏状态 B2 判据本体 | — | ✓ **GREEN**（`judgeLegal=1`） |
| 坏状态 B3 判据本体 | — | ✓ **RED**（`judgeViolations=1`） |
| 旧判据 6 例（R94-C1，同一坏状态下） | 全绿 | ✓ 6 passed / 6（本轮未改它） |
| 增长判据 7 例（R93-C1） | 全绿 | ✓ 7 passed / 7 |
| `_r95_dogfood.mjs` | — | ✓ **exit 0**（五步全绿） |
| 闸自证 `--self-test` | PASS | ✓ **PASS** |
| typecheck | 0 | ✓ **0** |
| 行数棘轮 | 0 越线（1489/97） | ✓ **0 越线**（1494/97 · 尺子 diff **为空**） |
| 死导出巡检（`scan-capabilities.test.ts`） | 17 passed | ✓ **17 passed**（新判据的 `export` 在 tests/ 下，不计入） |
| 全量 vitest | 4494 / 4483 / 9 failed | **4502 / 4491 / 9 failed**（**+8 = 本轮新判据**） |
| **本轮引入红** | — | **0**（9 条既有红同名同序 → 基线豁免） |

**假绿自纠**：新判据第一版写完 **6/6 立刻全绿** —— 按 §18.4 那是「绿」不是「红→绿」，不算交付。改为**跑真实坏状态**（临时副本里真删豁免 + 真缩文件 / 真删文件）才拿到红读数，并确认 B3 下判据判红、B1/B2 下放行（不误杀）。用例 8 例零删除，**打回 0 次**，自修 1 次（`_r95_facts.mjs` 首版在 ESM 下用 `require` → 已删掉该行）。

---

## ④ 判据塔验收（§18）

`node --import tsx server/scripts/_r92_tower.mjs` → **exit 0**：
- **L0 = pass**（5 条 pass：`tool.success_rate` / `task.terminal` / `loop.health` / `approval.friction` / `budget.efficiency`；`plan.admission` **unexec**）
- **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756** · 判别力成立）
- **L2 / L3 = unexec**（`assessor_not_wired`）
- **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`
- 分母只算 `available === true` 的层，**UNEXEC ≠ PASS**

**自用验用**：`_r95_dogfood.mjs` → **exit 0**，五步走通（真实入口，不是只跑单测）：
1. 判据正跑（干净树，vitest 真入口）→ **8 passed**
2. 闸正跑（干净树）→ **exit 0**（1495 文件 / 0 越线）
3. 坏状态 B3 判据判红 → `violations=1`（victim `JudgePanelModal.tsx`）
4. 坏状态 B3 闸 → **exit 1**（`新文件 647 行 > 300`）
5. 还原回绿 → `violations=0`

---

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **0 越线**（1494 文件 / 97 豁免，`git diff HEAD -- scripts/file-size-baseline.json` **为空**）· 闸自证 ✓ **PASS** · 死导出巡检 ✓ **17 passed** · 全量 **4502 / 4491 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（既有红 9 条与基线同名同序 → 基线豁免）。

**提交纪律**：`git diff --cached --name-only` 恰好 **8** 文件，全部本轮产物（新判据 1 + 脚本 7），无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`（轮 81 教训未重演）。提交 `97f49cb`（判据 + 脚本）。**白名单越界 0 次**。

---

## ⑥ 交付物路径

`docs/review/round95-rsi-round.md` · `round95-after-vitest.json` / `round95-reconcile.json` · 新判据 `server/tests/file-size-ratchet-exempt-shrink-legal.test.ts`（8 例）· 脚本 `server/scripts/_r95_{facts,facts2,probe_gap,redgreen,judge_discrim,dogfood,reconcile}.mjs` · **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改** · **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

---

## ⑦ 剩余 backlog

R92-C2 · R84-C1（需人决策 · **连续第 12 轮未选**）· R83-C5（权限侧 · 本轮补事实：61 条非白名单，2 条 tracked-modified 会被 `git commit -a` 误带）· R87-C3（权限侧 · 本轮实测复现）· R88-C1′（权限侧）· ~~R94-C2~~（本轮闭合 → 移出）。

---

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 5 条（−1 闭合 R94-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用轮 92 载体 + 新判据 8 例 | PASS |

写范围仅 `server/tests/`、`server/scripts/`、`docs/review/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份 + 本轮临时副本，已清理）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）（按 §15.2：拿不到时写「由宿主提供」，**不许估算、不许编造数字**）。
