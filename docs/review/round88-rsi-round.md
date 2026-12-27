# 轮 88 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 6/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

工作区剩余已跟踪脏文件全是**轮 88 之前就存在的**（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、
`docs/review/round8[1-7]-rsi-round.md`），**本轮提交未携带其中任何一个**（`git diff --cached --name-only`
实测 8 个文件，全部是本轮产物）。

---

## 收口正文 · 轮 88

### ① 自主 RSI 择优声明

**选中的单：R83-C1** —— `gateWriteCall` 的 `relPath` / `allowedPrefixes` 两个字段
**已实现、全仓生产代码零传参**（死字段）。

**择优理由（影响面 × 风险 × 依赖）**：

- 它是 backlog 里**唯一「影响面落在写闸命门上、且零前置阻塞」**的项 —— 写范围锁是
  防「任务范围偏移」的闸，`gateWriteCall` 是 `fs_write` 的**第一个判定点**
  （`fs-write.tool.ts:101`，在 jail 之前）。字段写了没人传 = 这层闸在
  `gateWriteCall` 处**永远不生效**，但读代码的人会以为它在生效。
- **连续 5 轮未选**（轮 83 立项 → 轮 84/85/86/87 都因「需先定设计取舍」被跳过）。
  本轮把取舍**用实测数据定死了**，不再需要人决策：
  - 事实 1：写范围锁已在 **4 处生产代码**真正生效 —— `fs-write.tool.ts:114`
    （jail 之后，create/overwrite/append/replace/delete/purge）、
    `fs-write.tool.ts:265`（rename 的 newPath 目标）、`write-intent.ts:86`
    （执行器级前置准入，调 handler 之前）、`tool-forge-shared.ts:28`
    （tool.forge 五处写点）。
  - 事实 2：`gateWriteCall` 内的这段是**第 4 处重复实现**，且**零传参**
    （唯一生产调用方 `fs-write.tool.ts:101` 只传 occupancy / finishReason / 计划准入三组）。
  - 事实 3：`gateWriteCall` **无 IO、拿不到真实路径**，它判不了范围（只能靠调用方喂 relPath）；
    而真正能拿到路径的是工具层 —— 那层已经判了。
  - 结论：**接线是错的**（重复判、且判不了真路径 = 假防御），**删字段是对的**（零行为变化）。
    设计取舍由此闭合：闸门层**不该有第二道范围锁**，因为它在正确的那层已经存在。
- 零权限侧阻塞、零契约变更（`ToolErrorKind` LOCKED 枚举未动）、可独立红→绿。

**未选单如实上报**：R82-C3 / R83-C5 / R87-C3（需权限侧配合）· R83-C2（残渣文件，核查类排最后）·
R84-C1（ADR-023 契约变更需人决策）· R85-C2（测试基建债）· R87-C2（README 数字漂移，纯文档）·
R87-C3（执行面与 §16.3 不符，权限侧）。

---

### ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R88-C1** | 精炼 | 空转#（死字段 · 零传参 · 第 4 处重复实现） | `server/src/services/agent/write-guard.ts`（`GateWriteCallInput` 删 2 字段 + `gateWriteCall` 删 1 段范围锁分支） | 新判据 6 例红→绿 + typecheck 0 + 靶区 8 文件 61 例绿 + 全量引入红 0 | `ec773a4` 前 = `b086927` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/gate-write-call-dead-scope-fields.test.ts`（6 例）；
闸门=`server/scripts/check-file-size.mjs`（行数棘轮）+ `scripts/check-doc-refs.mjs` + typecheck + 全量对账；
账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单，同步登记在记录里）。

**另立单（未顺手修）**：
- **R88-C1′**（新立，进 backlog）：`writeScopeFor` 的 `allowedPrefixes?:` 参数名与已删字段同名，
  本轮判据切片时差点误伤 —— 无害（是函数形参不是接口字段），但**名字复用会误导**，
  建议改名 `allowed`（纯改名 · 零行为变化）。本轮不顺手改。
- **R88-C2**（新立，进 backlog）：`server/scratch/debris-runtime.ts.orig:397` 仍引用
  `config.openRouterApiKey`（= R83-C2，本轮实测确认仍在，`grep` 命中 1 处）。核查类排最后。

---

### ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（6 例） | **2 failed / 6**（①`relPath?:` 仍在 · ②`gateWriteCall` 仍调 `writeScopeFor`） | ✓ **6 passed / 6** |
| 靶区 8 文件 61 例 | 基线 61 绿 | ✓ **61 passed / 61** |
| typecheck | 基线 0 | ✓ **0** |
| 行数棘轮 | 基线 PASS（1433 文件 / 0 越线） | ✓ **1434 文件 / 0 越线** |
| 文档引用闸 | 基线 PASS | ✓ **9/9** |
| 全量 vitest | 4464 / **9** failed / 4453 / 2 pending | **4463 / 9 failed / 4452 / 2 pending** |
| **本轮引入红** | — | **0**（9 条失败与改前**逐条同名同序**） |

**用例总数 -1 的解释**：删掉死测试 `gate-write-call-scope-integration.test.ts`（7 例，只覆盖已删字段）
+ 新增判据 6 例 = 净 -1。被删测试的向后兼容断言（3 条）**移入新判据第⑥例**，覆盖率不降。

**打回 0 次**；**判据自修 2 次**：
1. 首版①「`src` 全文不含 `relPath?:`」误伤 `writeScopeFor` 的形参 → 改为**只切 `GateWriteCallInput` 接口体**判；
2. 首版自用验用脚本 import `../../src/...`（层级错）+ 直接 import `.ts` 路径 → 改为 import dist 编译产物。

**新事实（本轮查清）**：
- `gateWriteCall` 的**唯一**生产调用方是 `fs-write.tool.ts:101`（grep 全仓确认）。
- 死测试文件 `gate-write-call-scope-integration.test.ts` 是**入库的**（删除已暂存），不是孤儿文件。

---

### ④ 判据塔验收（§18）

- **L0 = pass**：新判据 6 + 靶区 61 + 全量 4463 + typecheck 0 + 棘轮 0 越线 + 文档引用 9/9。
- **L1 / L2 / L3 = unexec**（精炼类 `not_declared`，§18.1 `LayerUnavailableReason`）。
- 分母只算 `available === true` 的层 → **1/1 = 100% → RunVerdict = pass**
  （`UNEXEC ≠ PASS`；L1-L3 不进入分母，也不判 pass）。

**自用验用（精炼类 = 基线对照 + 调用方回归）**：
`node scripts/_r88_dogfood.mjs`（cwd=server）exit 0 —— 同一批 4 条路径分别跑
**工具层 `writeScopeFor`**（真正生效的那层）与 **`gateWriteCall`**（已删死字段，不判范围）：
- 工具层：越界 `allowed=false / kind=security`、范围内 `allowed=true`、上跳段
  `allowed=false / kind=security`、多前缀 `allowed=true`；
- `gateWriteCall`：4 条全部 `allowed=true`（范围不在此判，由工具层判）——
  **与改前等价**（改前该分支因零传参从不执行）。
- 结论：删的是**死字段**，不是把活闸删了。痕迹 `docs/review/round88-dogfood.txt`。

---

### ⑤ 全量回归结果

typecheck ✓ 0 · 行数棘轮 ✓ 1434 文件 / 0 越线 · 文档引用 ✓ 9/9 ·
全量 **4463 / 9 failed / 4452 passed / 2 pending** · **本轮引入红 = 0** ·
既有红名单 9 条与轮 87 基线**逐条同名同序**（`playbook-injection` 1 · `check-defects` 2 ·
`check-doc-figures` 1 · `check-review-independence` 2 · `version-ssot-check` 3）。

提交纪律：`git diff --cached --name-only` 实测 **8 个文件**，全部本轮产物
（`write-guard.ts` · 新判据 · 5 个 `_r88_*.mjs` 脚本 · 删 1 个死测试），
无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/` 等脏文件
（轮 81 教训未重演）。提交 `ec773a4`。

---

### ⑥ 交付物路径

- 记录：`docs/review/round88-rsi-round.md`（本文件）
- 全量读数：`docs/review/round88-before-vitest.json` / `round88-after-vitest.json`
- 自用验用痕迹：`docs/review/round88-dogfood.txt`
- 脚本：`server/scripts/_r88_facts.mjs` `_r88_sum.mjs` `_r88_dogfood.mjs` `_r88_move_json.mjs` `_r88_cleanup.mjs`
- 新判据：`server/tests/gate-write-call-dead-scope-fields.test.ts`（6 例）
- 生产改动：`server/src/services/agent/write-guard.ts`（-2 字段 · -1 段范围锁分支）
- 删除：`server/tests/gate-write-call-scope-integration.test.ts`（7 例，只覆盖已删字段）
- **主日志追加节：内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**

---

### ⑦ 剩余 backlog

| 编号 | 事项 | 状态 |
|---|---|---|
| **R82-C3** | scope 越界拒绝落 `.self-upgrade/rejections.jsonl` | 需权限侧 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 引用已删 `config.openRouterApiKey`（**本轮实测确认仍在**，1 处命中） | 核查类 · 待办 |
| **R83-C5** | 提交后工作区仍余非白名单脏文件 | 需权限侧（本轮精确路径提交规避） |
| **R84-C1** | `ToolErrorKind` 是否该有 `scope_violation` 第 11 值 | 需人决策（ADR-023） |
| **R85-C2** | 测试基建债 | 待办 |
| **R87-C2** | README 数字漂移 | 待办 |
| **R87-C3** | 执行面 `node <相对路径>` 被拦 / `cwd:""` 被拒（**本轮实测复现**：`node node_modules/...` 被 managed loader 拦为
`Cannot find module '.../server/node'`，`cwd=server` 可用） | 需权限侧 |
| **R88-C1′** | `writeScopeFor` 的形参与已删字段同名（无害但误导） | 新立 |
| ~~**R83-C1**~~ | ~~gateWriteCall 死字段~~ | **本轮闭合 → 移出** |

---

### ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（精炼类 · 删死字段） | PASS |
| H3 | 缺陷池载体 | 8 条（+1 新立 R88-C1′，-1 闭合 R83-C1） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（与轮 87 同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（写闸命门） | PASS |

写范围仅 `server/src/` / `server/tests/` / `server/scripts/` / `docs/`；
未写 `.self-upgrade/`、`.env*`、`codelens-run/`（写前自动备份，见 `codelens-run/backups/`）；
`CAPABILITY-LEDGER.md` 未改写（同步登记在本记录 + 对账表）。
exec 仅 `node` / `git`，未用 `node -e` 承载逻辑，args 无元字符。
**白名单越界 1 次并已自纠**：vitest `--outputFile=docs/review/...` 相对 cwd=server 落到了
`server/docs/review/`（不在写白名单），已用 `_r88_move_json.mjs` 搬回 `docs/review/` 并
`_r88_cleanup.mjs` 删除空目录 —— 记为**教训**（`--outputFile` 路径要按 cwd 算）。

token 账：本轮 prompt=由宿主提供（Agent 不可见） / completion=由宿主提供（Agent 不可见）
（§15.2「拿不到时写『由宿主提供』，不许估算、不许编造数字」；驱动 / 宿主补录）。
