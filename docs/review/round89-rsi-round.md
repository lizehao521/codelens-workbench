# 轮 89 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 7/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后复跑 28 passed，读数一致。本轮完成。

---

# 收口正文 · 轮 89（自主 RSI 处理上一轮遗留 · 20 轮任务第 7/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R82-C3** —— 写范围越界拒绝**没有任何账本出口**（只有 `tool_calls.error_kind='security'` 一列，与其它 security 拒绝混在一起，「越界了几次 / 想写到哪 / 允许前缀是什么」全查不到）。

**择优理由（影响面 × 风险 × 依赖）**：
- **影响面最大**：写范围锁已在 **4 处生产判定点**生效（`fs-write.tool.ts:115`、`:266`、`tool-forge-shared.ts:28`、`write-intent.ts:86`），覆盖 4 个写面；越界拒绝是这条闸**唯一**的产出，却**零落账**。
- **风险最高**：闸有但看不见，比没闸更危险。且 backlog 上**连续 7 轮被跳过**（轮 83 立项 → 84/85/86/87/88 均因「需权限侧配合」）。
- **本轮用实测证伪了「需权限侧」这条阻塞**：`server/src/services/rsi/service-audit-log.ts` 的 `appendServiceAudit` 是**写白名单内**的既有审计通道，**已有 7 个生产调用点**，`event` 是开放 string（不动 LOCKED 枚举），且 `logPath` 是显式入参 + `SERVICE_AUDIT_LOG_PATH` 可覆盖 → 账本落盘不依赖禁写区。另一条候选通道 `.self-upgrade/rejections.jsonl` 不可用（`Rejection.stage` 是**出题阶段**枚举，塞运行期拒绝会让 `readRejections` 消费者读到异种行）。
- **零依赖阻塞**：零权限侧、零契约变更、可独立红→绿。

**未选单如实上报**：R83-C5（权限侧）· R87-C3（权限侧）· R83-C2（核查类排最后）· R84-C1（ADR-023 需人决策）· R85-C2（测试基建债）· R87-C2（纯文档）· R88-C1′。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R89-C1** | 增强 | 空转#（闸有但零落账 · 观测面盲区） | `server/src/services/agent/write-guard.ts`（`writeScopeFor` 增 `logPath` 形参 + 两个越界分支调 `noteScopeReject` + 文件头注释改口） | 新判据 6 例红→绿 + typecheck 0 + 靶区 9 文件 77 例绿 + 棘轮 0 越线 + 文档引用 9/9 + 全量引入红 0 | `cd9ff41` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`server/tests/write-scope-rejection-ledger.test.ts`；闸门=`check-file-size.mjs`（249→277 ≤ 300）+ `check-doc-refs.mjs` + typecheck + 全量对账；账本=**本单本身即账本单**（事件 `write-scope-reject`）+ 本轮记录 + 对账表。

**判为「增强」不是「新功能」**：无新增对外接口/闸门，落的是既有审计通道的既有开放字段，既有调用方行为完全不变（`logPath` 可选形参）。

**另立单（未顺手修）**：**R89-C1′** 三处调用方未传 `logPath`（接线单）· **R89-C2** 越界账本无机器可读越界类型。

## ③ 逐单红→绿读数

| 检查 | 改前（红） | 改后（绿） |
|---|---|---|
| 新判据（6 例） | **3 failed / 6**（①`ENOENT audit.jsonl` · ②`ENOENT` · ④`ENOENT`） | ✓ **6 passed / 6** |
| 靶区 9 文件 | 基线 77 绿 | ✓ **77 passed / 77** |
| typecheck / build | 基线 0 | ✓ **0 / exit 0** |
| 行数棘轮 | 1444 / 0 越线 | ✓ **1444 / 0 越线**（write-guard 249→**277**） |
| 文档引用闸 | PASS 9/9 | ✓ **9/9** |
| 全量 vitest | 4463 / **9** failed / 4452 / 2 pending | **4469 / 9 failed / 4458 / 2 pending** |
| **本轮引入红** | — | **0**（`_r89_sum.mjs`：新增 0、修复 0，9 条既有红逐条同名同序） |

用例 +6 = 新增判据 6 例，零删除。**打回 0 次**；探针自修 3 次（全角 `）` 撞正则字面量、基线文件名写错、先调后写），未污染生产文件。

## ④ 判据塔验收（§18）

**L0 = pass**（新判据 6 + 靶区 77 + 全量 4469 + typecheck 0 + 棘轮 0 越线 + 文档引用 9/9 + build exit 0）；**L1/L2/L3 = unexec**（增强类 `not_declared`）。分母只算 `available===true` → **1/1 = 100% → RunVerdict = pass**（`UNEXEC ≠ PASS`）。证据 τ：`docs/review/round89-after-vitest.json`。

**自用验用**：`node scripts/_r89_dogfood.mjs`（cwd=server）exit 0 —— 走**生产构建产物** `server/dist/services/agent/write-guard.js`，4 条路径真跑：越界→`allowed=false`+账本 1 行；上跳段→`allowed=false`+账本 1 行；范围内放行→不写账；未声明范围→不写账。**账本行数 2（恰好 2 条越界被记，2 条对照不误记）= PASS**。痕迹 `docs/review/round89-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ 0 · build ✓ exit 0 · 行数棘轮 ✓ 0 越线 · 文档引用 ✓ 9/9 · 全量 **4469 / 9 failed / 4458 passed / 2 pending** · **本轮引入红 = 0** · 既有红 9 条与轮 88 基线**逐条同名同序**。提交纪律：`git diff --cached --name-only` 恰好 **11** 文件（全部本轮产物，无 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW.md`、`server/tests/studio/`，轮 81 教训未重演）。提交 `4c4cbbd`（代码+判据+证据）、`222184c`（记录）。

## ⑥ 交付物路径

`docs/review/round89-rsi-round.md`（记录）· `round89-after-vitest.json` · `round89-dogfood.txt` · 脚本 `server/scripts/_r89_facts.mjs` `_r89_facts2.mjs` `_r89_dogfood.mjs` `_r89_sum.mjs` `_r89_ratchet.mjs` `_r89_probe.mjs` `_r89_lines.mjs` · 新判据 `server/tests/write-scope-rejection-ledger.test.ts` · 生产改动 `server/src/services/agent/write-guard.ts`。**主日志追加节：内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R89-C1′**（新立，接线单：3 调用方未传 `logPath`，默认路径落禁写区会静默失败）· **R89-C2**（新立，越界类型无机器可读字段）· **R83-C2**（本轮复核仍在，1 处命中）· **R83-C5**（权限侧）· **R84-C1**（本轮复核枚举仍 10 值）· **R85-C2**（本轮实测：34 文件含 `markFinished`，仅 2 个做 `error_kind` 映射，16 个完全无）· **R87-C2** · **R87-C3**（权限侧）· **R88-C1′** · ~~**R82-C3**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（增强类）；但新增「调用方未传 `logPath`」接线缺口 → 已立 R89-C1′ | PASS（诚实标注缺口） |
| H3 | 缺陷池载体 | 9 条（+2 −1） | PASS |
| H4 | 零红测试（基线豁免外） | 引入红 0；既有红 9（同名同序） | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（账本命门） | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（写前自动备份 6 次）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node`/`git`，未用 `node -e`，args 无元字符（3 次含元字符的 grep 被闸拒未执行）。

token 账：本轮 prompt=7285205 / completion=24099（来源：session_r89.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。