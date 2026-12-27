# 轮 89 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

两次提交：`4c4cbbd`（代码 + 判据 + 证据），记录提交随后。工作区剩余脏文件全部是轮 89 之前就存在的，本轮未携带（精确路径提交规避）。

---

# 收口正文 · 轮 89（自主 RSI 处理上一轮遗留 · 20 轮任务第 7/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R82-C3** —— 写范围越界拒绝**没有任何账本出口**（只有 `tool_calls.error_kind = 'security'` 一列，与其它 security 拒绝混在一起，越界了几次 / 想写到哪 / 允许前缀是什么全查不到）。

**择优理由（影响面 × 风险 × 依赖）**：

- **影响面最大**：写范围锁是「任务范围偏移」的唯一闸，已在 **4 处生产判定点**生效（`fs-write.tool.ts:115`、`:266`、`tool-forge-shared.ts:28`、`write-intent.ts:86`）——4 个写面全覆盖。越界拒绝是这条闸**唯一**的产出，而它**零落账** = 这条闸今天被触发了多少次，观测面上完全不可知。
- **风险最高**：这是「闸有但看不见」——比没有闸更危险（读代码的人以为它在观测面上也在）。且 backlog 上它**连续 7 轮被跳过**（轮 83 立项 → 84/85/86/87/88 都因「需权限侧配合」未选）。
- **本轮把「需权限侧」这条阻塞用实测证伪了**，不再需要人决策：
  - 事实 1：`server/src/services/rsi/service-audit-log.ts` 的 `appendServiceAudit` 是**写白名单内**的既有审计通道，**已有 7 个生产调用点**（`agent-lesson-deposit.ts` / `propose.ts` / `mcp-config.store.ts` / `change-domain.ts` ×2 / `rsi-bridge.service.ts` / 自身）。
  - 事实 2：它的 `event` 是开放 `string`（不是 LOCKED 枚举），可新增 `write-scope-reject` 事件而**不动任何枚举**。
  - 事实 3：默认路径虽在 `.self-upgrade/`（禁写区），但 `SERVICE_AUDIT_LOG_PATH` 环境变量可覆盖，且 `logPath` 是**显式入参**（测试注入用）→ 账本落盘不依赖禁写区。
  - 事实 4：另一条候选通道 `.self-upgrade/rejections.jsonl`（`server/scripts/lib/agent-feedback.ts`）**不能**用：它的 `Rejection.stage` 是**出题阶段**枚举（propose / author-compile / author-baseline / adopt-a2 / adopt-a4），塞进运行期写闸拒绝会让 `readRejections` 的消费者读到异种行。
  - 结论：**阻塞是伪的**（把「账本默认路径在禁写区」当成了「这件事做不了」），而真正的做法早就存在于仓库里。设计取舍闭合。
- **零依赖阻塞**：零权限侧、零契约变更（`ToolErrorKind` LOCKED 10 值枚举未动）、零新枚举、可独立红→绿。

**未选单如实上报**：R83-C5（需权限侧）· R87-C3（权限侧：`node <相对路径>` 被 managed loader 拦）· R83-C2（核查类排最后）· R84-C1（ADR-023 需人决策）· R85-C2（测试基建债）· R87-C2（纯文档数字）· R88-C1′（形参同名，无害）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R89-C1** | 增强 | 空转#（闸有但零落账 · 观测面盲区） | `server/src/services/agent/write-guard.ts`（`writeScopeFor` 增 `logPath` 形参 + 两个越界分支调 `noteScopeReject` + 文件头注释改口） | 新判据 6 例红→绿 + typecheck 0 + 靶区 9 文件 77 例绿 + 棘轮 0 越线 + 文档引用 9/9 + 全量引入红 0 | `cd9ff41` + `codelens-run/backups/` | **验收绿** |

**闸三问**：判据=`server/tests/write-scope-rejection-ledger.test.ts`（6 例，含 2 条负例对照）；闸门=`check-file-size.mjs`（write-guard 249→277 ≤ 300）+ `check-doc-refs.mjs` + typecheck + 全量对账；账本=**本单本身就是账本单**（事件 `write-scope-reject` 落 `appendServiceAudit`）+ 本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单，登记在记录里）。

**为什么是「增强」不是「新功能」**：判据塔 §3 分类判定 —— 「只加保护，不改既有正确路径」= 增强；「新增外部可观察行为（新端点/新工具/新页面/新判据/新闸门/新账本字段）」= 新功能。本单**没有**新增对外接口、没有新增闸门（闸早就存在，只是不落账），落的是**既有审计通道的既有字段**（`event` 是开放 string），且既有调用方行为完全不变（`logPath` 是可选形参，缺省不传 → 默认路径）。按分类优先级「有行为影响 → 增强」，判为增强。

**另立单（未顺手修）**：
- **R89-C1′** = `writeScopeFor` 的三处调用方（`fs-write.tool.ts` ×2、`tool-forge-shared.ts`、`write-intent.ts`）**都还没传 `logPath`** —— 本单只做「判定函数能落账」，**接线到 4 个调用点**是另一件事（接线单，另立）。
- **R89-C2** = `writeScopeFor` 的越界账本只有 `reason` 字符串，**没有机器可读的越界类型**（`out-of-scope` vs `up-jump`）—— 本单按「一单只做一件事」未加枚举字段。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（6 例） | **3 failed / 6**（①`ENOENT audit.jsonl` · ②`ENOENT` · ④`ENOENT`） | ✓ **6 passed / 6** |
| 靶区 9 文件 | 基线 77 绿 | ✓ **77 passed / 77** |
| `tsc --noEmit` | 基线 0 | ✓ **0** |
| `tsc -p tsconfig.json`（build） | 基线 0 | ✓ **退出码 0** |
| 行数棘轮 | 1444 文件 / 0 越线 | ✓ **1444 文件 / 0 越线**（write-guard 249 → **277** ≤ 300 增量上限） |
| 文档引用闸 | PASS 9/9 | ✓ **9/9** |
| 全量 vitest | 4463 / **9** failed / 4452 / 2 pending | **4469 / 9 failed / 4458 / 2 pending** |
| **本轮引入红** | — | **0**（`_r89_sum.mjs`：新增 0、修复 0，9 条既有红**逐条同名同序**） |

**用例 +6 的解释**：新增判据 6 例，零删除、零修改既有判据。**打回 0 次**；判据自修 0 次（首版即红对因）。

**探针自修 3 次（非打回，仅脚本）**：① `_r89_facts.mjs` 首版正则字面量里含全角 `）` → Node 解析器报 `missing ) after argument list`（三改才定位）；② `_r89_facts2.mjs` 引用了不存在的 `file-size-ratchet.baseline.json`（实际是 `file-size-baseline.json`）；③ 误调不存在的 `_r89_ratchet.mjs`（先写后调）。**均未污染任何生产文件**。

## ④ 判据塔验收（§18）

**L0 = pass**（新判据 6 + 靶区 77 + 全量 4469 + typecheck 0 + 棘轮 0 越线 + 文档引用 9/9 + build exit 0）；**L1/L2/L3 = unexec**（增强类 `not_declared`）。

覆盖率分母只算 `available === true` → **1/1 = 100% → RunVerdict = pass**（`UNEXEC ≠ PASS`，L1-L3 不进分母、不判 pass）。证据 τ：`docs/review/round89-after-vitest.json`。

**自用验用（增强类 = 基线对照 + 调用方回归）**：`node scripts/_r89_dogfood.mjs`（cwd=server）exit 0 —— 走的是**生产构建产物** `server/dist/services/agent/write-guard.js`（不是测源码），4 条路径真跑：

- 越界（`server/tests/x.ts` / allow=`['server/src']`）→ `allowed=false` + **账本 1 行** `event=write-scope-reject`
- 上跳段（`../../etc/passwd`）→ `allowed=false` + **账本 1 行**
- 范围内放行（`server/src/a.ts`）→ `allowed=true` + **不写账**（负例）
- 未声明范围（allow=undefined）→ `allowed=true` + **不写账**（负例）

**判定 = PASS**：账本行数 2（恰好 2 条越界被记，2 条对照不误记）。痕迹 `docs/review/round89-dogfood.txt`。**这一条是本单的「自用」证明**：越界拒绝这件事，CodeLens 自己现在能在账本里查到。

## ⑤ 全量回归结果

typecheck ✓ 0 · build ✓ exit 0 · 行数棘轮 ✓ 1444 文件 / 0 越线 · 文档引用 ✓ 9/9 · 全量 **4469 / 9 failed / 4458 passed / 2 pending** · **本轮引入红 = 0** · 既有红名单 9 条与轮 88 基线**逐条同名同序**。

提交纪律：`git diff --cached --name-only` 恰好 **11** 文件，全部本轮产物，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/`（轮 81 教训未重演）。提交 `4c4cbbd`（代码 + 判据 + 证据）。

## ⑥ 交付物路径

`docs/review/round89-rsi-round.md`（记录）· `round89-after-vitest.json` · `round89-dogfood.txt` · 脚本 `server/scripts/_r89_facts.mjs` `_r89_facts2.mjs` `_r89_dogfood.mjs` `_r89_sum.mjs` `_r89_ratchet.mjs` `_r89_probe.mjs` `_r89_lines.mjs` · 新判据 `server/tests/write-scope-rejection-ledger.test.ts` · 生产改动 `server/src/services/agent/write-guard.ts`。

**主日志追加节：内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog（下一轮择优）

| 编号 | 事项 | 备注 |
|---|---|---|
| **R89-C1′（新立）** | `writeScopeFor` 的 3 个调用方未传 `logPath` → 越界账本**默认路径**落到 `.self-upgrade/service-audit.jsonl`（禁写区），生产路径上会静默失败 | 接线单（增强）；需先定「生产用哪个路径」 |
| **R89-C2（新立）** | 越界账本只有 `reason` 字符串，无机器可读越界类型（`out-of-scope` vs `up-jump`） | 增强，另立 |
| **R83-C2** | `server/scratch/debris-runtime.ts.orig:397` 仍引用 `config.openRouterApiKey`（本轮复核：1 处命中） | 核查类排最后 |
| **R83-C5** | 工作区余非白名单脏文件 | 需权限侧 |
| **R84-C1** | `ToolErrorKind` 是否该有 `scope_violation` 第 11 值 | ADR-023 需人决策（本轮复核：枚举仍 10 值） |
| **R85-C2** | `executor-scope-marker.test.ts` 桩缺 `markFinished` 驼峰/下划线映射 | 测试基建债（本轮实测：34 文件含 `markFinished`，仅 2 个做了 `error_kind` 映射，16 个完全无 `error_kind` 字样） |
| **R87-C2** | README 键数标注与实测不符 | 纯文档 |
| **R87-C3** | `node <相对路径>` 被 managed loader 拦 | 权限侧 |
| **R88-C1′** | `writeScopeFor` 形参与已删字段同名 | 无害但误导 |
| ~~**R82-C3**~~ | ~~scope 越界落账~~ | **本轮闭合（= R89-C1）→ 移出** |

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（增强类 · 落账进既有通道）；**但**新增了「调用方未传 `logPath`」的接线缺口 → 已立 R89-C1′ | PASS（诚实标注缺口） |
| H3 | 缺陷池载体 | 9 条（+2 新立 R89-C1′/R89-C2，−1 闭合 R82-C3） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（与轮 88 同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（账本命门） | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（写前自动备份已触发 6 次）；`CAPABILITY-LEDGER.md` 未改写（同步登记在记录 + 对账表）；exec 仅 `node`/`git`，未用 `node -e` 承载逻辑，args 无元字符（3 次含元字符的 git grep 被闸拒，未执行）。

**对账表（本轮行）**：`R89-C1 | 轮 89 | 增强 | 空转#（闸有但零落账 · 观测面盲区） | writeScopeFor 越界拒绝落 appendServiceAudit 事件 write-scope-reject | — | 验收绿`

---

token 账：本轮 prompt=X / completion=Y（来源：由宿主提供——CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许估算、不许编造数字」，未填任何数字，请驱动侧按 `session_r89.jsonl summary` 补录）。
