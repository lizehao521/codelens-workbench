# RSI 审查日志 NEW38

> 轮次：NEW38（agent-loop.executeToolRound 外提）
> 日期：2026-12-14
> 归因：attribution = human（用户显式指令）
> 结论先行：**1534 → 1486 行（-48）**，ceiling 1539，余量从 5 行变成 **53 行**。
> 新模块 `agent-tool-round.ts` 110 行（≤300 ✓）。
> `executeToolRound` 复杂度 **35 → 28**（未到 ≤10，如实记）。

## 0 立契

- 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md。
- 硬约束：不破坏既有正确行为；不抬 ceiling；未跑写 UNEXEC。
- **本轮的关键认知修正**：ceiling 是**按文件**算的。外提后原文件行数下降，
  新文件只要 ≤300 即可。所以「外提必然净增」是我前几轮的误判——
  真正的问题是「外提多少」，不是「能不能外提」。

## 1 盘点：约束实测

| 项 | 值 | 来源 |
|---|---|---|
| `agent-loop.service.ts` 当前行数 | **1534** | node 实测 |
| ceiling | **1539** | `scripts/file-size-baseline.json` |
| 余量 | **5 行** | 1539 - 1534 |
| 文件内 `this.` 引用总数 | **178** | node 实测 |
| `executeToolRound` 起止 | **674-937** | code.search |
| `executeToolRound` 行数 | **264** | 937 - 674 + 1 |
| `executeToolRound` 复杂度 | **35** | code.review（NEW33） |
| 可直删的未使用导入 | **4 条** | code.review 死代码维度（本轮实测） |

### 1.1 可直删的 4 条导入（先删，再拆）

| 行 | 符号 |
|---|---|
| 16 | `ApprovalDedupService` |
| 29 | `canRetry` |
| 31 | `consumeRetry` |
| 44 | `buildReverseIndex` |

这 4 行是「预算」——先删掉，外提时才有腾挪空间。

### 1.2 executeToolRound 的九件事

| # | 职责 | 行 | 是否持有跨调用状态 |
|---|---|---|---|
| 1 | assistant 消息装配 + 落库 | 695-720 | 否（只写库） |
| 2 | `resolver.resolve` | 722-728 | 否 |
| 3 | 熔断反馈收集 + 早退 | 729-739 | **是**（`reportedCircuit`） |
| 4 | 审批前置 + 执行循环 | 740-780 | 否 |
| 5 | `checkpoint.captureAfter` + 结果审卡 | 781-905 | 否 |
| 6 | usage 记账 | 906-908 | 否 |
| 7 | `loopAbort` 判定 | 909-912 | 否 |
| 8 | 收敛判定 | 914-935 | **是**（`convergence`） |
| 9 | 返回 | 936 | — |

## 2 审查：外提方案

### 2.1 外提哪三块，为什么是这三块

**原则：只外提「不持有跨调用可变状态」的块。** 持有状态的（#3 熔断、#8 收敛）
改成「返回判定结果，由主函数执行副作用」——状态仍留在服务里。

| 新函数 | 原行 | 行数 | 依赖 | 副作用处理 |
|---|---|---|---|---|
| `insertAssistantToolCallMessage` | 695-720 | 26 | `deps.messages`、`deps.sessions` | 直接写库（纯写，无读依赖） |
| `collectCircuitFeedback` | 729-739 | 11 | `resolved`、`reportedCircuit` | **返回** `blockedToolName`，`finish` 留主函数 |
| `checkConvergence` | 914-935 | 22 | `deps.runState`、`convergence` | **返回** `{converged, message}`，`finish` 留主函数 |

合计外提 **59 行**。

### 2.2 为什么不外提 #5（checkpoint + 结果审卡，125 行）

它是最大的一块，但依赖面最宽：`deps.checkpoint`、`review`、`sse`、`resolved.items`、
`outcome`、`effect`、`session`、`runId`、`budget`、`createdFiles`、`filesToSnapshot`——
至少 11 个参数，其中 `sse` 是流式写入器、`review` 可能为 undefined。

**外提它需要打包一个 11 字段的上下文对象，而打包本身就是新的出错面。**
在「不破坏既有正确行为」的硬约束下，这一块留到有专项行为快照之后再做。

### 2.3 新模块名

**`agent-tool-round.ts`**

命名对齐既有：`agent-loop.service.ts` 是编排，`agent-tool-round.ts` 是工具轮的可外提片段。
不叫 `agent-loop.helpers.ts`——「helpers」是无边界命名，会变成垃圾桶。

### 2.4 行数预算（事前算，不是事后记）

| 项 | 行数 |
|---|---|
| 删 4 条未使用导入 | **-4** |
| 外提块 1（26 行）→ 调用（2 行） | **-24** |
| 外提块 2（11 行）→ 调用（5 行） | **-6** |
| 外提块 3（22 行）→ 调用（6 行） | **-16** |
| 新增 import 1 行 | **+1** |
| **服务侧净变化** | **-49** |
| 新文件（含 import 块 + 头注释） | **约 110 行**（≤300 ✓） |

预期：1534 → **1485**，余量 5 → **54 行**。
