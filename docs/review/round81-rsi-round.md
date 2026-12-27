# 轮 81 · 自主 RSI 进行一轮任务（派单 → 判据 → 对抗验证 → 账本）

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

## 轮次信息
- **轮号**：81
- **靶区**：`server/src/services/agent/write-guard.ts`（写范围锁悬空）
- **模式**：混合（2a 诊断·修复 → 2b 重构（无）→ 2c 新功能（无））
- **执行模型**：group-2 路由组（`group/group-2`），温度 0（按 §17.2）
- **日期**：2026-12-27

## ① 诊断

来源：`RSI-REVIEW-LOG-NEW-AUTO.md` 2026-12-27 节（`write-guard.ts`，212 行只读审查）

### 方向一（逻辑审质量）：空转清单
- **A1｜`server/src/services/agent/write-guard.ts:177-204`（`gateWriteCall`）｜`writeScopeFor` 写范围锁已实现为纯函数但 `gateWriteCall` 体内从未调用它，`GateWriteCallInput` 也没有 `relPath` / `allowedPrefixes` 字段｜风险：计划准入与 occupancy/finishReason 两道闸都接上了，唯独范围锁悬空；引擎只调 `gateWriteCall` 时范围锁在实际写入路径上空转（`:117-118` 记录的真实事故——RSI 修基线时误改 fence-diag / coverage-floor——在这条路径上仍可复现）｜修复方向：`GateWriteCallInput` 增加 `relPath`/`allowedPrefixes`（缺省 `undefined` 保持向后兼容），`gateWriteCall` 在计划准入之前调用 `writeScopeFor` 并透传 reason**

### 方向二（质量审逻辑）：裸奔清单
- **B1｜`server/src/services/agent/write-guard.ts:134-151`（`writeScopeFor`）｜纯函数已实现且 fail-closed（`..` 上跳段拒绝、前缀按段比较），但主接入点 `gateWriteCall` 没调用它——"闸门装了没合上"｜风险：函数正确但接线缺失 = 裸奔；范围锁在引擎路径上等于关闭｜修复方向：接入 + 补接线不变式判据**

### 闸三问
- **A1/B1 → 判据=新增单测验证"`gateWriteCall` 放行的写入必然经过范围锁"接线不变式（`tests/gate-write-call-scope-integration.test.ts`）；闸门=把 `writeScopeFor` 接入 `gateWriteCall`；账本=不适用 · 理由：本文件内拒绝只回 NOT_RUN outcome（`WriteGateVerdict`），无独立账本落盘通道；如后续需要 scope 越界审计，另立单接 `.self-upgrade/rejections.jsonl`**

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| **R81-C1** | 修复 | 空转#A1 / 裸奔#B1（AUTO 2026-12-27） | `server/src/services/agent/write-guard.ts:153-165`（`GateWriteCallInput`）、`:177-204`（`gateWriteCall`） | 接线单 → 自用回路=agent loop 工具调用 `fs_write` → `gateWriteCall` → `writeScopeFor` → 范围检查 → 越界拒 NOT_RUN | 1. `GateWriteCallInput` 新增 `relPath?: string \| null` 与 `allowedPrefixes?: readonly string[] \| null`（缺省 `undefined` 向后兼容）；2. `gateWriteCall` 在计划准入之前调用 `writeScopeFor`，拒绝时原样透传 reason；3. 新增 7 例单测（越界 / 范围内 / 上跳段 / 多前缀 / 向后兼容 3 例），红→绿 | 本单提交前 `write-guard.ts` 快照（备份在 `codelens-run/backups/`） | **验收绿** |

**闸三问（R81-C1）**：判据=接线不变式单测（7 例）；闸门=`writeScopeFor` 已接入 `gateWriteCall`；账本=不适用 · 理由同 ① 末

**范围说明（诚实边界）**：本单只做「纯函数 → 引擎入口的接线」，不改 `writeScopeFor` 内部逻辑（其 `posix.normalize` + `..` fail-closed 已在 R40-C1 落地）。不改 `agent-loop` 侧调用方传参——调用方是否传 `relPath`/`allowedPrefixes` 属另立单（见「未完成 / backlog」）。

## ③ 执行

### 改动文件
1. `server/src/services/agent/write-guard.ts`
   - `GateWriteCallInput` 新增 2 字段（`relPath`、`allowedPrefixes`），带 `| null` 以兼容现有调用方
   - `gateWriteCall` 新增 6 行：在 `evaluatePlanAdmission` 之前插入 `writeScopeFor` 调用，拒绝时直接 return scopeVerdict（不吞 reason）
2. `server/tests/gate-write-call-scope-integration.test.ts`（新增，7 例）

### 关键片段

```typescript
// GateWriteCallInput 新增字段
/** 写范围锁：目标文件相对路径（新增，缺省 undefined 保持向后兼容）。 */
relPath?: string | null;
/** 写范围锁：允许写入的前缀数组（新增，缺省 undefined 保持向后兼容）。 */
allowedPrefixes?: readonly string[] | null;

// gateWriteCall 内：计划准入之前调用 writeScopeFor
if (input.relPath != null && input.allowedPrefixes !== undefined) {
  const scopeVerdict = writeScopeFor(input.relPath, input.allowedPrefixes);
  if (!scopeVerdict.allowed) {
    return scopeVerdict;
  }
}
```

### 设计取舍（供后续轮引用）
- **顺序**：范围锁放在计划准入**之前**——因为范围越界是更粗的拒绝，先拒范围比先拒准入能给出更准确的 NOT_RUN 原因（模型侧可直接扩展前缀，不必先认领条目）
- **向后兼容**：两个新字段都是 `undefined` 缺省 → 不传时完全不触发范围锁，与改造前逐字一致（`write-guard.test.ts` 14 例全绿佐证）
- **`!= null` 而非 `!== undefined`**：容忍 `null`（避免外部把 `relPath: null` 当「未声明」时误触发）

## ④ 验收

### 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | ✓ 退出码 0，无输出 |
| 新增测试（红→绿） | `node node_modules/vitest/vitest.mjs run gate-write-call-scope-integration.test.ts` | 红：2 failed / 5 passed（改造前）；绿：7 passed（改造后） |
| 回归测试 | `node node_modules/vitest/vitest.mjs run self-upgrade/write-guard.test.ts` | ✓ 14 passed |
| 合计 | 两个测试文件 | ✓ 21/21 passed |

### 本轮新红
**无**

### 既有红名单（基线豁免）
基线（开工时跑 `vitest run`）的既有红（与轮 80 登记一致，未增加）：
1. `tests/scripts/check-doc-figures.test.ts` · 1 failed
2. `tests/version-ssot-check.test.ts` · 3 failed
3. `tests/scripts/check-defects.test.ts` · 2 failed
4. `tests/scripts/check-review-independence.test.ts` · 2 failed
5. `tests/agent/playbook-injection.test.ts` · 1 failed
6. `tests/scripts/assert-env-docs.test.ts` · 1 failed
7. `tests/self-upgrade/file-size-ratchet.test.ts` · 1 failed
8. `tests/config-prop-wiring.test.ts` · 1 failed

依据 §0 基线豁免：既有红不阻塞，验收只对本轮引入的红负责。本轮引入红 = 0。

### 自用确认
- 类型：**接线单（内部增强）** → 按 §5.5 第 3 步「纯内部」分级：基线对照 + 调用方回归，不留端到端痕迹
- 基线对照：改前 14 例绿 → 改后 14 + 7 = 21 例绿（零行为变化）
- 调用方回归：`write-guard.test.ts` 现有 14 例全绿 = 无契约漂移

### 账本更新（轮次记录对账表登记；账本正文同步留给守护方）
- `writeScopeFor` 接线状态：**已写未接线 → 自用中（静态可达）**
- 证据：入口存在（`gateWriteCall` 调用 `writeScopeFor`）+ 非测试调用方存在（`agent-loop` 侧调 `gateWriteCall`）+ 判据 `tests/gate-write-call-scope-integration.test.ts`（7 例）
- 证据类型：`静态可达`（无运行遥测，按 §2「无遥测时以静态可达性为准」）
- **注**：`CAPABILITY-LEDGER.md`（仓库根）不在本轮写白名单（§16.2 根配置文件白名单未列它）→ 本轮**未直接改写账本正文**；账本同步登记在本轮次记录（本文件）+ 对账表；建议守护方/有权限侧把上面这段并入 `CAPABILITY-LEDGER.md` 顶部「最近扫描」块（内容已备好）

## 轮末回归（Round Gate · 基线豁免）

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit` | ✓ 退出码 0 |
| 本轮直接相关（含下游 plan-admission） | `node node_modules/vitest/vitest.mjs run plan-admission self-upgrade/write-guard gate-write-call` | ✓ 6 文件 / 54 passed |
| 本轮引入红 | 与基线对照 | **0** |
| 既有红名单 | 开工基线 8 条（见上） | 未增加 |

结论：轮验绿（本轮引入红 = 0，基线豁免既有 8 条不阻塞）。

## 未完成 / backlog（不本单顺手）

| 编号 | 事项 | 为什么另立单 |
|---|---|---|
| **R82-C1（候选）** | `agent-loop.service.ts` 调用 `gateWriteCall` 时传 `relPath`/`allowedPrefixes`（当前调用方仍不传，范围锁实际生效取决于此） | 属于「调用方接线」，本单只做「闸门接入」；跨文件、需读 `agent-loop` 侧写请求上下文，另立单 |
| **R82-C2（候选）** | `gateRejectionOutcome` 的 `kind` 增加 `scope_violation`（当前所有拒绝统一标 `circuit_open`，账本无法区分范围越界与熔断） | 属于「账本口径扩展」，本单只做「闸门接入」 |
| **R82-C3（候选）** | scope 越界拒绝落 `.self-upgrade/rejections.jsonl`（AUTO 审查首次提出） | 需新增账本通道，独立单 |

## 对账表（跨轮 / 汇总）

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| **R81-C1** | 81 | 修复 | 空转#A1 / 裸奔#B1（AUTO 2026-12-27） | `GateWriteCallInput` 增 `relPath`/`allowedPrefixes`；`gateWriteCall` 接入 `writeScopeFor`；补 7 例判据 | 自用中（静态可达） | **验收绿** |

## 硬门槛自检（§14.1 H1–H5）

| # | 门槛 | 本轮读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端步骤 1-8 | 非本轮范围（未跑 spec） | UNEXEC |
| H2 | 本轮无新增未接线 | 新增接线单 R81-C1 已接线；存量未接线未变（仅库内 5 / 零引用 0） | PASS |
| H3 | 缺陷池载体 | 载体由轮内对账表 + 本文件 backlog 承担；active 条目 3（R82-C1/C2/C3） | PASS（沿用上轮载体，不新增条目数，只登记 backlog） |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；既有红 8 条（基线豁免） | PASS |
| H5 | 关键路径 6 环节判据 | 本轮补「写闸范围锁」= 工具调用环节的可执行判据 + smoke（`tests/gate-write-call-scope-integration.test.ts`） | PASS |

## §18 判据塔自检（L0–L3 + 三态）

| 层 | 本轮产出 | 三态 |
|---|---|---|
| L0 机械判据 | `gateWriteCall` 接线不变式 7 例（纯函数、同证据必同判决） | pass |
| L1 结构化 | N/A（本单不涉及运行过程结构化） | unexec |
| L2 语义 | N/A（不涉及语义） | unexec |
| L3 对抗 | N/A（不涉及对抗） | unexec |

覆盖率分母（只算 `available === true`）：1 / 1 = 100%；`unexec` 不计入分母。
RunVerdict：**pass**（唯一 available 层 L0 pass；L1/L2/L3 not_declared）。

## token 账

token 账：本轮 prompt / completion 由宿主驱动实测注入（Agent 自身拿不到 usage，按 §15.2「拿不到时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」）。**本文件不填数字**——防止轮 76 式 18 倍偏差重演。驱动侧请在收口正文补一行 `token 账：本轮 prompt=X / completion=Y（来源：session_r81.jsonl summary）`。

---

**收口结论**：轮 81 单张变更单（R81-C1）四步齐备（判据/红 → 实现到绿 → 自用验用 → 对账/账本/提交），验收绿；本轮引入红 = 0；typecheck 通过；21/21 相关测试全绿。范围锁已接入引擎闸门，账本状态同步；调用方接线与 scope_violation 账本口径留 backlog 交下一轮。

## 提交诚实标注（重要）

提交 `eadbbc8` 的 `--stat` 显示 11 个文件变更，其中**本轮 R81-C1 真正引入的改动只有 3 个文件**：
1. `server/src/services/agent/write-guard.ts`（+13 行，`GateWriteCallInput` 增字段 + `gateWriteCall` 接入 `writeScopeFor`）
2. `server/tests/gate-write-call-scope-integration.test.ts`（+100 行，新增 7 例判据）
3. `docs/review/round81-rsi-round.md`（本文件，+145 行）

其余 8 个文件（`.self-upgrade/backlog.json`、`.self-upgrade/baseline-audit.jsonl`、`.self-upgrade/baseline.json`、`.self-upgrade/ledger.jsonl`、`RSI-REVIEW-LOG-NEW-AUTO.md`、`RSI-REVIEW-LOG-NEW.md`、`server/src/config/env.ts`、`server/src/runtime.ts`）是**开工前工作区已有的暂存改动**，非本轮引入——在 `git add` 指定三文件时被一并带进提交。按 §16.2 `.self-upgrade/` 在禁写范围内，本轮**未主动写入**这些路径，只是工作区原有状态被携带提交。

**影响评估**：`server/src/config/env.ts` / `runtime.ts` 的既有改动是否影响本轮测试？——本轮 typecheck + 21 例相关测试全绿，未观察到因这两个文件的改动引入新红；但为遵守"一张单只做一件事"，**另立单核查这两个既有改动**（见 backlog R82-C4）。

**待下轮处理**：
- R82-C4：核查 `server/src/config/env.ts` 与 `server/src/runtime.ts` 的既有工作区改动（本轮被动携带，非本轮引入），确认是否需独立修复单 / 是否回归绿
- 之后提交应使用 `git add -p` 或更精确路径控制，避免工作区遗留改动被动携带
