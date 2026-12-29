# 轮 88 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 6/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

两次提交已完成（`ec773a4` 代码与判据、`cd9ff41` 记录）。工作区剩余脏文件全部是轮 88 之前就存在的，本轮未携带（已用精确路径提交规避）。

---

# 收口正文 · 轮 88（自主 RSI 处理上一轮遗留 · 20 轮任务第 6/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R83-C1** —— `gateWriteCall` 的 `relPath` / `allowedPrefixes` 字段是「已实现、全仓生产代码零传参」的死字段。

**择优理由（影响面 × 风险 × 依赖）**：
- **影响面最大**：写范围锁是防「任务范围偏移」的闸，`gateWriteCall` 是 `fs_write` 的第一个判定点（`fs-write.tool.ts:101`，jail 之前）。字段写了没人传 = 这层闸**永远不生效**，但读代码的人以为它在生效（比没有闸更危险）。
- **连续 5 轮被跳过**（轮 83 立项 → 84/85/86/87 都因「需先定设计取舍」未选）。本轮**用实测把取舍定死了**，不再需要人决策：
  - 事实 1：写范围锁已在 **4 处生产代码**生效 —— `fs-write.tool.ts:114`（jail 之后）、`:265`（rename 目标）、`write-intent.ts:86`（执行器级前置）、`tool-forge-shared.ts:28`（forge 五处写点）。
  - 事实 2：`gateWriteCall` 内的这段是**第 4 处重复实现**，且**零传参**（唯一生产调用方 `fs-write.tool.ts:101` 只传 occupancy / finishReason / 计划准入）。
  - 事实 3：`gateWriteCall` **无 IO、拿不到真实路径** —— 它判不了范围（只能靠调用方喂 relPath），而真正能拿到路径的工具层已经判了。
  - 结论：**接线是错的**（重复判 + 判不了真路径 = 假防御），**删字段是对的**（零行为变化）。设计取舍闭合：闸门层**不该有第二道范围锁**。
- **零依赖阻塞**：零权限侧、零契约变更（`ToolErrorKind` LOCKED 枚举未动）、可独立红→绿。

**未选单如实上报**：R82-C3 / R83-C5 / R87-C3（需权限侧）· R83-C2（核查类排最后）· R84-C1（ADR-023 需人决策）· R85-C2（测试基建债）· R87-C2（纯文档）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R88-C1** | 精炼 | 空转#（死字段 · 零传参 · 第 4 处重复实现） | `server/src/services/agent/write-guard.ts`（接口删 2 字段 + 函数删 1 段范围锁分支） | 新判据 6 例红→绿 + typecheck 0 + 靶区 8 文件 61 例绿 + 全量引入红 0 | `b086927` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/gate-write-call-dead-scope-fields.test.ts`；闸门=`check-file-size.mjs` + `check-doc-refs.mjs` + typecheck + 全量对账；账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单，登记在记录里）。

**另立单（未顺手修）**：**R88-C1′** `writeScopeFor` 的形参与已删字段同名（无害但误导）· **R88-C2** = R83-C2 复核（`debris-runtime.ts.orig:397` 仍引用 `config.openRouterApiKey`，实测确认 1 处命中）。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（6 例） | **2 failed / 6**（①`relPath?:` 仍在 · ②仍调 `writeScopeFor`） | ✓ **6 passed / 6** |
| 靶区 8 文件 61 例 | 基线 61 绿 | ✓ **61 passed / 61** |
| typecheck | 基线 0 | ✓ **0** |
| 行数棘轮 | PASS（1433 文件 / 0 越线） | ✓ **1434 文件 / 0 越线** |
| 文档引用闸 | PASS | ✓ **9/9** |
| 全量 vitest | 4464 / **9** failed / 4453 / 2 pending | **4463 / 9 failed / 4452 / 2 pending** |
| **本轮引入红** | — | **0**（9 条失败逐条同名同序） |

**用例 -1 的解释**：删死测试 `gate-write-call-scope-integration.test.ts`（7 例，只覆盖已删字段）+ 新增判据 6 例 = 净 -1；被删测试的 3 条向后兼容断言**移入新判据第⑥例**，覆盖率不降。**打回 0 次**；判据自修 2 次（①切片误伤 `writeScopeFor` 形参 → 改为只切接口体；②自用脚本 import 层级错 → 改 dist 产物）。

## ④ 判据塔验收（§18）

**L0 = pass**（新判据 6 + 靶区 61 + 全量 4463 + typecheck 0 + 棘轮 0 越线 + 文档引用 9/9）；**L1/L2/L3 = unexec**（精炼类 `not_declared`）。分母只算 `available===true` → **1/1 = 100% → RunVerdict = pass**（`UNEXEC ≠ PASS`，L1-L3 不进分母、不判 pass）。

**自用验用（精炼类 = 基线对照 + 调用方回归）**：`node scripts/_r88_dogfood.mjs`（cwd=server）exit 0 —— 同一批 4 条路径分别跑工具层 `writeScopeFor`（越界 `kind=security` / 范围内放行 / 上跳段拒绝 / 多前缀放行）与 `gateWriteCall`（4 条全 `allowed=true`，范围不在此判）= **与改前等价**（改前该分支因零传参从不执行）。痕迹 `docs/review/round88-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ 0 · 行数棘轮 ✓ 1434 文件 / 0 越线 · 文档引用 ✓ 9/9 · 全量 **4463 / 9 failed / 4452 passed / 2 pending** · **本轮引入红 = 0** · 既有红名单 9 条与轮 87 基线**逐条同名同序**。提交纪律：两次 `git diff --cached --name-only` 恰好 **8 / 4** 文件，全部本轮产物，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/`（轮 81 教训未重演）。提交 `ec773a4`（代码+判据+脚本）、`cd9ff41`（记录+证据）。

**白名单越界 1 次并已自纠**（记为教训）：vitest `--outputFile=docs/review/…` 相对 cwd=server 落到了 `server/docs/review/`（不在写白名单）→ 用 `_r88_move_json.mjs` 搬回 `docs/review/` + `_r88_cleanup.mjs` 删空目录。

## ⑥ 交付物路径

`docs/review/round88-rsi-round.md`（记录）· `round88-before-vitest.json` / `round88-after-vitest.json` / `round88-dogfood.txt` · 脚本 `server/scripts/_r88_facts.mjs` `_r88_sum.mjs` `_r88_dogfood.mjs` `_r88_move_json.mjs` `_r88_cleanup.mjs` · 新判据 `server/tests/gate-write-call-dead-scope-fields.test.ts` · 生产改动 `server/src/services/agent/write-guard.ts` · 删除 `server/tests/gate-write-call-scope-integration.test.ts`。**主日志追加节：内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R82-C3**（需权限侧）· **R83-C2**（本轮复核确认仍在，1 处命中）· **R83-C5**（需权限侧）· **R84-C1**（需人决策）· **R85-C2** · **R87-C2** · **R87-C3**（本轮实测复现：`node node_modules/...` 被 managed loader 拦为 `Cannot find module '.../server/node'`，`cwd=server` 可用 · 权限侧）· **R88-C1′**（新立）· ~~**R83-C1**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（精炼类 · 删死字段） | PASS |
| H3 | 缺陷池载体 | 8 条（+1 新立 R88-C1′，-1 闭合 R83-C1） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（与轮 87 同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（写闸命门） | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，未用 `node -e` 承载逻辑，args 无元字符。

token 账：本轮 prompt=7708733 / completion=23177（来源：session_r88.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。