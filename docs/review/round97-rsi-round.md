# 轮 97 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 15/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**提交后复核通过**：`write-guard.ts` 已不在脏文件列表（已入库），17 个既有脏文件（`.self-upgrade/backlog.json`、`RSI-REVIEW-LOG-NEW.md`、`docs/review/round8[1-9x]-rsi-round.md`）**全部保持原状、一个都没被携带**（轮 81 教训未重演）。

---

# 收口正文 · 轮 97（自主 RSI 处理上一轮遗留 · 20 轮任务第 15/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R88-C1′** —— `writeScopeFor` 的**形参名**与轮 88（R88-C1）删掉的死字段同名（`relPath` / `allowedPrefixes`）。

**择优理由（影响面 × 风险 × 依赖）**

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R88-C1′**（选中） | 中（写闸 = 6 环节之「闸门」命门；4 处生产调用点） | **中高**：同名让人以为「范围锁的输入就是那两个字段」→ 进而以为范围锁已随死字段一起废了 | **零**：零权限侧、零契约变更、可独立红→绿 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策**，本侧不可闭合 | 未选（**连续第 14 轮**） |
| R83-C5 | 低（工作区卫生） | 中 | **需权限侧**（提交/丢弃） | 未选 |
| R87-C3 | 低（执行面口径） | 低 | **需权限侧**（驱动常量） | 未选 |

**为什么不是影响面最大的 R84-C1**：扩 `ToolErrorKind` 是 ADR-023 的**契约变更**，本侧不可单方面做（轮 84 typecheck 实证已钉死）。按 §7「重大分叉停轮等用户确认」，它阻塞在人。R83-C5 / R87-C3 的阻塞都在权限侧（驱动常量我改不了）。**R88-C1′ 是 backlog 里唯一一张既无权限阻塞、又落在命门、又能独立红→绿的单。**

**实测复核**（`docs/review/round97-facts.json`）：R84-C1 仍 **10 值** · R88-C1′ 形参确为 `relPath`/`allowedPrefixes` 且 `GateWriteCallInput` 已无此二字段 → 缺口成立 · R83-C5 已跟踪脏文件 **18** · R87-C3 驱动 `ALLOWED_WRITE` 14 项 vs 协议 §16.2 **13 行逐条一致（白名单无漂移）**。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R97-C1** | 精炼 | 空转#（R88-C1′ · 命名歧义） | `server/src/services/agent/write-guard.ts`（形参 + 注释）· 新判据 `server/tests/write-scope-formal-param-names.test.ts`（**6 例**，含 2 反向探针 + 1 判别力自证） | 判据 6 例**红→绿** + typecheck 0 + 调用方回归 **48/48** + 棘轮 0 越线 + 全量引入红 0 | `c3d0821` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=6 例（① 形参名静态锁 · ② 形参个数/语义不变 · ③ 反向探针「接口不得反向接线」· ④ 反向探针「闸门层不得加回范围锁」· ⑤ 判别力自证 · ⑥ 零行为变化）· 闸门=typecheck + 行数棘轮 + 死导出巡检 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。
**判为精炼**：只改**形参名**（`relPath`→`targetPath` · `allowedPrefixes`→`allow`），**零行为变化**，**7 处生产调用一个都不用改**（位置实参）· 生产行为改动 0 · 尺子未改 · **另立单：无新增**。
**关键取舍**：审计载荷键名**未改**（`{ relPath: targetPath, allowedPrefixes: [...allow] }`）——那是落盘 JSONL 的**数据形状**，改它就是行为变化。

## ③ 逐单红→绿读数

| 状态 | 新判据（6 例） | 读数 |
|---|---|---|
| 首跑 | **exit 1** · 2 failed / 4 passed | **红** ← 红在 ① 与 ⑤ |
| 修复后 | **exit 0** · **6 passed / 6** | **绿** |
| typecheck | **0** | 绿 |
| 调用方回归（8 文件） | **48 passed / 48** | 绿 |
| 行数棘轮 | **1527 文件 / 0 越线** | 绿 |
| 文档引用闸 | **9/9** | 绿 |

红读数原文：`writeScopeFor 形参仍叫 relPath（与 R88-C1 已删死字段同名）` / `...allowedPrefixes...`。**假绿自纠**：首跑即红、红得对，修完转绿 → 四态翻转成立（非永真）；用例 ⑤ 用**真实源码 + 人为塞回旧名**双向验证判别力。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs` → **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。

**自用验用**（精炼类 = 基线对照 + 调用方回归）：`_r97_dogfood.mjs` → **exit 0 · FAIL=0/9**（`writeScopeFor` 7 条语义 + `gateWriteCall` 2 条，逐条与改前**等价**，越界仍 `WRITE_GATE_CLOSED` + `kind: 'security'` + `retryable: false`）→ 痕迹 `docs/review/round97-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **1527 文件 / 0 越线**（`file-size-baseline.json` **未改**）· 文档引用 ✓ **9/9** · 死导出巡检 + 文本读判据 ✓ **27/27** · 全量 **4513 / 4502 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（对账 `newRed: []` / `goneRed: []`；既有红 9 条与轮 96 **同名同序** → 基线豁免；4507→4513 = 新判据 +6）。
**提交纪律**：两次 `git diff --cached --name-only` 恰好 **7 / 4** 文件，全部本轮产物；无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`、无 `round8[1-9x]-rsi-round.md`（**17 个既有脏文件一个都没被携带**）。提交 `cb2ff29`（判据+源码+脚本）、`cba5ea5`（记录+证据）。

## ⑥ 交付物路径

`docs/review/round97-rsi-round.md`（记录）· `round97-facts.json` / `round97-vitest.json` / `round97-dogfood.txt` · 新判据 `server/tests/write-scope-formal-param-names.test.ts` · 生产改动 `server/src/services/agent/write-guard.ts`（仅形参名 + 注释）· 脚本 `server/scripts/_r97_{facts,facts_dump,dogfood,reconcile,cleanup}.mjs` · **生产行为改动 0** · **`CAPABILITY-LEDGER.md` 未改写**（不在白名单 → 登记在记录 + 对账表）· **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R84-C1**（需人决策 · **连续第 14 轮未选**）· **R83-C5**（权限侧 · 实测 18 已跟踪 + 665 未跟踪）· **R87-C3**（权限侧 · 白名单无漂移）· ~~**R88-C1′**~~（**本轮闭合 → 移出**）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 精炼类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（−1 闭合 R88-C1′） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（写闸命门） | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符（一次 `git commit -m` 因信息含 `->` 被拒 → 改写后通过）。

token 账：本轮 prompt / completion 由宿主提供（Agent 不可见）——CodeLens 按 §15.2「拿不到 usage 时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」未填数字，驱动补录。

token 账：本轮 prompt=8444848 / completion=25353（来源：session_r97.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
