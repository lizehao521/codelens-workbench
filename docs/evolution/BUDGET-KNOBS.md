# 预算旋钮清单（BUDGET-KNOBS.md）

> 按 v5.3 §15.5 建立。首次创建于轮 77。
> **目的**：一个新接手的人能在 30 秒内找到所有预算常量在哪。

---

## 30 秒定位指南

| 层 | 文件 | 用途 |
|---|---|---|
| L1 治理账本 | `server/src/services/governance/budget-authority.ts` | 会话预算签发 / 委托深度 / token-velocity 熔断 |
| L2 兜底日窗 | `server/src/services/agent/fallback-budget.service.ts` | 匿名用户试用 + 全局/IP 日 token 限额 |
| L3 主动日窗 | `server/src/services/proactive/budget.service.ts` | 例行任务每日 token 上限 |
| L4 任务硬闸 | `server/src/services/governance/budget-gate.ts` | Gateway 预算叠加校验 / 拒绝码 |

---

## L1 治理账本（budget-authority.ts）

| 层 | 常量 | 当前值 | 是否可调 | 调整依据 |
|---|---|---|---|---|
| L1 | `MAX_DEPTH` | `5` | 否（代码常量） | 委托深度上限，防指数级放大 |
| L1 | `TOKEN_VELOCITY_WINDOW` | `4` | 否（代码常量） | token-velocity 采样窗（最近 N 轮） |
| L1 | `TOKEN_VELOCITY_HIGH_RATIO` | `0.1` | 否（代码常量） | 高消耗线（单轮 ≥ 会话 token 预算的 10%） |
| L1 | `TOKEN_VELOCITY_MIN_SAMPLES` | `2` | 否（代码常量） | 最少样本数（不足不判定） |
| L1 | 熔断冷却窗 `coolMs` | `1000` | 否（代码常量） | 熔断 open → closed 探测冷却（ms） |
| L1 | 单次调用 token 估算上限 | `4096` | 否（代码常量） | 单次调用不得一口吃光预算 |
| L1 | 调用耗时估算（web/http/mcp） | `2000` | 否（代码常量） | 毫秒 |
| L1 | 调用耗时估算（exec/test/eval） | `5000` | 否（代码常量） | 毫秒 |
| L1 | 调用耗时估算（普通） | `500` | 否（代码常量） | 毫秒 |

**代码读回**（行号以实际文件为准）：
- `MAX_DEPTH = 5`（:23）
- `TOKEN_VELOCITY_WINDOW = 4`（:26）
- `TOKEN_VELOCITY_HIGH_RATIO = 0.1`（:27）
- `TOKEN_VELOCITY_MIN_SAMPLES = 2`（:28）
- `coolMs = 1000`（:86，probe 方法内）
- `tokens 上限 = 4096`（:227，budgetToSpend 函数内）
- `elapsedMs = 2000`（:229，web/http/mcp 分支）
- `elapsedMs = 5000`（:232，exec/test/eval 分支）
- `elapsedMs = 500`（:234，默认分支）

---

## L2 兜底日窗（fallback-budget.service.ts）

| 层 | 常量 | 当前值 | 是否可调 | 调整依据 |
|---|---|---|---|---|
| L2 | `DAY_MS` | `86_400_000` | 否（代码常量） | 一天的毫秒数 |
| L2 | `GLOBAL_KEY` | `'global'` | 否（代码常量） | 全局日 token 记账 scope |
| L2 | `trialEnabled` | 环境变量 | 是（env） | `TRIAL_MODE_ENABLED` |
| L2 | `trialDailyLimit` | 环境变量 | 是（env） | `TRIAL_DAILY_LIMIT`，每 IP 每日试用次数 |
| L2 | `globalDailyTokenLimit` | 环境变量 | 是（env） | 全局日 token 上限，0 = 不限 |
| L2 | `perIpDailyTokenLimit` | 环境变量 | 是（env） | 每 IP 日 token 上限，0 = 不限 |
| L2 | `perTaskTokenLimit` | 环境变量 | 是（env） | 单任务 token 上限 |
| L2 | `serverKeyConfigured` | 运行时检测 | 是（配置） | 是否配置了兜底 Key |

**代码读回**（行号以实际文件为准）：
- `DAY_MS = 86_400_000`（:58）
- `GLOBAL_KEY = 'global'`（:59）
- 配置项接口 `FallbackBudgetConfig`（:11-18）

---

## L3 主动日窗（budget.service.ts）

| 层 | 常量 | 当前值 | 是否可调 | 调整依据 |
|---|---|---|---|---|
| L3 | `DAILY_TOKEN_BUDGET_ENV` | `'ROUTINE_DAILY_TOKEN_BUDGET'` | 否（代码常量） | 环境变量名 |
| L3 | `DEFAULT_DAILY_TOKEN_BUDGET` | `50_000` | 是（env） | 默认每日 token 上限 |
| L3 | 每日上限语义 | `0 = 不限` | — | 设为 0 则无上限 |

**代码读回**（行号以实际文件为准）：
- `DAILY_TOKEN_BUDGET_ENV = 'ROUTINE_DAILY_TOKEN_BUDGET'`（:17）
- `DEFAULT_DAILY_TOKEN_BUDGET = 50_000`（:18）

---

## L4 任务硬闸（budget-gate.ts）

| 层 | 常量 | 当前值 | 是否可调 | 调整依据 |
|---|---|---|---|---|
| L4 | 拒绝码 `BUDGET_DENIED` | `'BUDGET_DENIED'` | 否（代码常量） | Gateway 预算拒绝码 |
| L4 | 拒绝原因 `circuit_open` | `'circuit_open'` | 否（代码常量） | 熔断 open 时的 reason |
| L4 | fail-closed 语义 | 熔断 open 或 preflight block → 拒绝 | — | 无 ctx 时原样返回 base（向后兼容） |

**代码读回**（行号以实际文件为准）：
- `BudgetGateResult` 类型定义（:15）
- `applyBudgetGate` 函数（:18-26）
- `circuit === 'open'` → `deny('预算守卫熔断中', 'circuit_open')`（:22）

---

## 备注

1. **所有值均从代码文件读回**，无编造。
2. L1/L4 的常量是代码硬编码，改需改代码；L2/L3 的限额可通过环境变量调整。
3. 本清单按 §15.5 要求建立，后续轮次如常量有变需同步更新。
4. **总预算上限已取消**（用户决策 2026-12-27），但 L1–L4 各层日窗/硬闸/熔断全部保留。

---

*文件创建于轮 77，首次建立预算旋钮清单。*
