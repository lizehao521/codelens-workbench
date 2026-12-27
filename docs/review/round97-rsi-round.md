# 轮 97 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 15/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读 / 不直接追加；本轮节记录落于此文件，供主日志合并 / 引用。

本轮循环已跑完：诊断 → 立项 → 执行（四步）→ 验收。收口正文如下。

---

# 收口正文 · 轮 97（自主 RSI 处理上一轮遗留 · 20 轮任务第 15/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R88-C1′** —— `writeScopeFor` 的**形参名**与轮 88（R88-C1）删掉的死字段同名（`relPath` / `allowedPrefixes`）。

**择优理由（影响面 × 风险 × 依赖）**

| 候选 | 影响面 | 风险 | 依赖 | 本轮处置 |
|---|---|---|---|---|
| **R88-C1′**（选中） | 中（写范围锁是 6 环节之「闸门」的命门之一；4 处生产调用点） | **中高**：同名让读代码的人以为「写范围锁的输入就是那两个字段」→ 进而以为范围锁已随死字段一起废了 | **零**：零权限侧、零契约变更（LOCKED 枚举未动）、可独立红→绿 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策**，本侧不可闭合 | 未选（**连续第 14 轮**） |
| R83-C5 | 低（工作区卫生） | 中 | **需权限侧**（提交/丢弃决定） | 未选 |
| R87-C3 | 低（执行面文档口径） | 低 | **需权限侧**（驱动常量） | 未选 |

**为什么不是 R84-C1（影响面最大那张）**：扩 `ToolErrorKind` 是 ADR-023 的**契约变更**，本侧不可单方面做（轮 84 的 typecheck 实证已钉死：直接塞第 11 值 → `tsc` 红）。按 §7「重大分叉停轮等用户确认」+ §12.7，它是**阻塞在人**的单，不属于 RSI 可择优执行面。

**为什么 R88-C1′ 排第一**：backlog 里**唯一一张既无权限阻塞、又落在命门（写闸）上、且能独立红→绿**的单。R83-C5 / R87-C3 的阻塞都在权限侧（我改不了驱动），纯核查类排最后。

**实测复核（先取证，再动手）**：`docs/review/round97-facts.json`

| 单 | 实测读数 | 结论 |
|---|---|---|
| R84-C1 | `TOOL_ERROR_KIND` **10 值**（`invalid_args,not_found,security,timeout,rate_limit,network,upstream,mcp,circuit_open,internal`） | 仍 10 值 · 未变 |
| R88-C1′ | 改前形参 = `relPath: string, allowedPrefixes?: readonly string[] \| null, logPath?: string` · `GateWriteCallInput` 已无这两个字段 | **缺口成立** |
| R83-C5 | 已跟踪脏文件 **18**（`.self-upgrade/backlog.json` · `RSI-REVIEW-LOG-NEW.md` · `docs/review/round8[1-9x]-rsi-round.md` 15 个 · 本轮 `write-guard.ts`）· 未跟踪 665 | 仍成立 · 权限侧 |
| R87-C3 | 驱动 `ALLOWED_WRITE` 14 项 vs 协议 §16.2 **13 行 → 逐条一致**（本轮实测对账） | 白名单**无漂移**；R87-C3 的「exec 相对路径被拒」属驱动执行面，权限侧 |

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R97-C1** | 精炼 | 空转#（R88-C1′ · 命名歧义） | `server/src/services/agent/write-guard.ts`（`writeScopeFor` 形参 + 模块注释）· 新判据 `server/tests/write-scope-formal-param-names.test.ts`（**6 例**，含 2 条反向探针 + 1 条判别力自证） | 判据 6 例**红→绿** + typecheck 0 + 调用方回归 **48/48** + 棘轮 0 越线 + 全量引入红 0 | `c3d0821` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=`write-scope-formal-param-names.test.ts` 6 例（① 形参名静态锁 · ② 形参个数/语义不变 · ③ 反向探针「接口不得反向接线」 · ④ 反向探针「闸门层不得加回范围锁」 · ⑤ 判别力自证「旧形参名必被否」 · ⑥ 零行为变化）· 闸门=typecheck + 行数棘轮 + 死导出巡检 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。

**判为精炼**：只改**形参名**（`relPath`→`targetPath` · `allowedPrefixes`→`allow`），**零行为变化**，不动任何调用方（调用方是位置实参，7 处生产调用**一个都不用改**）。**生产行为改动 0**，**尺子未改**（`scripts/file-size-baseline.json` 未动）。

**另立单**：无新增（本轮未顺手修任何旁支问题）。

## ③ 逐单红→绿读数

**① 判据/红（改前）**

| 状态 | 新判据（6 例） | 读数 |
|---|---|---|
| 首跑 | **exit 1** · 2 failed / 4 passed | **红** ← 红在 ①（形参仍叫 `relPath`/`allowedPrefixes`）与 ⑤（判别力自证：当前形参被否） |

红读数原文：`writeScopeFor 形参仍叫 relPath（与 R88-C1 已删死字段同名）` · `writeScopeFor 形参仍叫 allowedPrefixes（与 R88-C1 已删死字段同名）`

**② 实现到绿（改后）**

| 状态 | 读数 |
|---|---|
| 新判据 | **exit 0** · **6 passed / 6** |
| typecheck | **0** |
| 调用方回归（8 文件） | **48 passed / 48**（`write-scope-lexical` · `write-scope-rejection-ledger` · `write-scope-callers-wired` · `write-scope-order-guard` · `gate-write-call-dead-scope-fields` · `executor-scope-kind` · `self-upgrade/write-scope` · `self-upgrade/gate-rejection-kind`） |
| 行数棘轮 | ✓ **1527 文件 / 0 越线**（基线 1521 → 1527 = 新判据 + 本轮脚本） |
| 文档引用闸 | ✓ **9/9** |

**改动片段（精炼 · 零行为变化）**

```ts
export function writeScopeFor(
  targetPath: string,              // ← was relPath
  allow?: readonly string[] | null, // ← was allowedPrefixes
  logPath?: string,
): WriteGateVerdict {
```

- 函数体内 4 处同名引用一并改名（`normalizeRelPath(targetPath)` · `targetPath` 拼接进 reason 文案 ×2 · `noteScopeReject(targetPath, allow, ...)` ×2）。
- `noteScopeReject` 的形参同步改名（`relPath`→`targetPath` · `allowedPrefixes`→`allow`）。
- **审计载荷的键名未改**（`{ relPath: targetPath, allowedPrefixes: [...allow], reason }`）：那是**落盘 JSONL 的数据格式**，改它就是行为变化 —— 只改**形参名**，不改**数据形状**。
- 模块注释补一段「形参命名」说明：形参名不得再用已删死字段名，并写明理由。

**假绿自纠**：新判据首跑就红（2/6），红得对（正是缺口本身），修完转绿 —— 四态翻转成立（非永真）。用例 ⑤ 用**真实源码 + 人为塞回旧形参名**双向验证判据有判别力（旧名 → 必报 · 现名 → 不报）。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：

| 层 | 判决 | 读数 |
|---|---|---|
| **L0** | **pass** | 5 条 pass（`tool.success_rate` / `task.terminal` / `loop.health` / `approval.friction` / `budget.efficiency`）· `plan.admission` **unexec** |
| **L1** | **pass** | canary 好 1 / 坏 0.244 / **差距 0.756** |
| **L2 / L3** | **unexec** | `assessor_not_wired`（精炼类 · 不判语义/对抗） |

**coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。
分母只算 `available === true` 的层；**UNEXEC ≠ PASS**（L2/L3 不进分母、不判 pass）。

**自用验用（精炼类 = 基线对照 + 调用方回归）**

`node --import tsx scripts/_r97_dogfood.mjs`（cwd=server）→ **exit 0** · **FAIL=0 / 9**：

- 走真实入口 `writeScopeFor` 7 条语义（越界拒 · 范围内放 · 上跳段拒 · 无前缀放行 · 空前缀放行 · 近似前缀不误匹配 · 同前缀放行）
- 走真实入口 `gateWriteCall` 2 条（默认放行 · 见顶拒绝）
- 逐条读数与改前**等价**（越界仍 `WRITE_GATE_CLOSED` + `kind: 'security'` + `retryable: false`）
- 痕迹：`docs/review/round97-dogfood.txt`

## ⑤ 全量回归结果

| 闸 | 读数 |
|---|---|
| typecheck | ✓ **0** |
| 行数棘轮 | ✓ **1527 文件 / 0 越线**（`scripts/file-size-baseline.json` **未改**） |
| 文档引用闸 | ✓ **9/9** |
| 死导出巡检 + 文本读判据 | ✓ **27 passed / 27**（4 文件） |
| 全量 vitest | **4513 / 4502 passed / 9 failed / 2 pending** |
| **本轮引入红** | **0**（`round97-reconcile`：`newRed: []` / `goneRed: []`） |
| 既有红名单 | **9 条与轮 96 基线逐条同名同序** → **基线豁免** |

**用例 +6 的解释**：4507 → 4513 = 新判据 6 例（净 +6，无删除）。

**提交纪律**：`git diff --cached --name-only` 逐次核对，**全部本轮产物**；无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`、无 `docs/review/round8[1-9x]-rsi-round.md`（**轮 81 教训未重演**：18 个既有脏文件一个都没被携带）。

## ⑥ 交付物路径

- 记录 `docs/review/round97-rsi-round.md`（本文件）
- 证据：`docs/review/round97-facts.json` · `round97-vitest.json` · `round97-dogfood.txt`
- 判据 `server/tests/write-scope-formal-param-names.test.ts`（6 例）
- 生产改动 `server/src/services/agent/write-guard.ts`（仅形参名 + 注释）
- 脚本 `server/scripts/_r97_{facts,facts_dump,dogfood,reconcile,cleanup}.mjs`
- **生产行为改动 0** · **`scripts/file-size-baseline.json` 未改** · **`CAPABILITY-LEDGER.md` 未改写**（不在写白名单 → 同步登记在记录 + 对账表）
- **主日志追加节内容备好（= 本正文），未直读 / 未追加（840KB > 500KB）**

## ⑦ 剩余 backlog

| 编号 | 事项 | 状态 | 连续未选 |
|---|---|---|---|
| **R84-C1** | `ToolErrorKind` 是否该有 `scope_violation` 第 11 值 | **需人决策**（ADR-023 契约变更）；本轮实测仍 10 值 | **第 14 轮** |
| **R83-C5** | 提交后工作区余非白名单脏文件 | **需权限侧**；本轮实测 18 已跟踪 + 665 未跟踪 | — |
| **R87-C3** | 执行面 `node <相对路径>` / `cwd:""` 被 managed loader 拦 | **需权限侧**（驱动常量）；本轮实测白名单 **无漂移** | — |
| ~~**R88-C1′**~~ | `writeScopeFor` 形参与已删死字段同名 | **本轮闭合 → 移出** | — |

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 精炼类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（−1 闭合 R88-C1′） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 6 例（写闸命门） | PASS |

写范围仅 `server/src/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份 + 本轮临时副本，已清理）；`CAPABILITY-LEDGER.md` 未改写；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：由宿主提供（Agent 不可见）——CodeLens 按 §15.2「拿不到 usage 时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」未填数字，驱动补录。
