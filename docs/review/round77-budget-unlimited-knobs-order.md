# 轮 77 执行单：预算无上限决策落盘 + §15.5 旋钮清单落地

> 来源：用户指令「给codelens开发权限，预算就算了吧，无上限」（2026-12-27）。
> 性质：**决策落盘 + §15.5 开发落地**。不改协议版本号（仍在 v5.3 上做决策注记），不新增章。

## 一、背景与依据

1. **用户决策**：预算无上限。取消 §14.3 总预算上限（6 周 42 天 / 60 轮）作为硬停条件；§14.4 第二选项「继续进化（新预算）」按「无上限」签字。**保留 H1–H5 硬门槛与 L2/L3/L4 日窗、硬闸。**
2. **用户授权**：给 CodeLens 开发权限。本轮先落地 §15.5 旋钮清单（把四层预算常量集中到一处可发现清单）——这是「开发授权」的第一项可交付成果。
3. 依据文件（守护方已核基线，常量值与行号已实测）：

### 四层预算常量基线（守护方实测）

**L1 治理账本** `server/src/services/governance/budget-authority.ts`：
- `MAX_DEPTH = 5`（:24）委托深度上限
- `TOKEN_VELOCITY_WINDOW = 4`（:26）采样窗
- `TOKEN_VELOCITY_HIGH_RATIO = 0.1`（:27）高消耗线（会话 token 预算 10%）
- `TOKEN_VELOCITY_MIN_SAMPLES = 2`（:28）最少样本数
- 熔断冷却窗 `coolMs = 1000`（:86）
- 单次调用 token 估算上限 `4096`（:227）
- 调用耗时估算：web/http/mcp `2000ms`（:229）、exec/test/eval `5000ms`（:232）、普通 `500ms`（:234）

**L2 兜底日窗** `server/src/services/agent/fallback-budget.service.ts`：
- `DAY_MS = 86_400_000`（:58）
- `GLOBAL_KEY = 'global'`（:59）
- 配置项（`FallbackBudgetConfig`，来自环境）：`trialEnabled` / `trialDailyLimit` / `globalDailyTokenLimit` / `perIpDailyTokenLimit` / `perTaskTokenLimit` / `serverKeyConfigured`

**L3 主动日窗** `server/src/services/proactive/budget.service.ts`：
- `DAILY_TOKEN_BUDGET_ENV = 'ROUTINE_DAILY_TOKEN_BUDGET'`（:17）
- `DEFAULT_DAILY_TOKEN_BUDGET = 50_000`（:18）
- 语义：`0 = 不限`

**L4 任务硬闸** `server/src/services/governance/budget-gate.ts`：
- 拒绝码 `BUDGET_DENIED` / `circuit_open`（:26）
- fail-closed：熔断 open 或 preflight block → 拒绝

## 二、交付物（3 个）

### 交付物 A：决策落盘
**A1** `docs/evolution/EVOLUTION-BUDGET.md`：
- 总预算表：「时间 6 周 / 轮次 60」→「**无上限**（用户决策 2026-12-27，signed_by=user）」
- 已用/剩余：「超支 −14 轮」→「已用 74 轮（实测），**无上限**」
- §14.4 第二选项：标注「**已签字**：继续进化（无上限），signed_by=user, 2026-12-27」
- 超支说明改为决策记录。

**A2** `docs/evolution/EVOLUTION-STATUS.md`：
- `budget_state: EXHAUSTED` → `budget_state: UNLIMITED（用户决策 2026-12-27）`
- note 改为「预算无上限，进化继续；§14.3 硬停条款不再适用（保留 H1–H5 硬门槛）」

### 交付物 B：§15.5 旋钮清单
**B1** 新建 `docs/evolution/BUDGET-KNOBS.md`：
- 四层预算常量在一处集中列出，每项标注：层 / 常量 / 当前值 / 是否可调 / 调整依据
- 必须覆盖上述 L1–L4 全部常量；常量值必须与代码文件读回一致（**不许编造**）
- 顶部加「30 秒定位指南」：新人按此清单 30 秒内找到所有预算常量
- 表格用 §15.5 的格式（层 / 常量 / 当前值 / 是否可调 / 调整依据）

### 交付物 C：协议同步
**C1** `docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v5.3.md`：
- §14.3 总预算上限（行 514）：`6 周（42 天）或 60 轮` → `**无上限（用户决策 2026-12-27 取消硬停；保留 H1–H5 硬门槛）**`
- §14.4 步骤 2 第二选项：标注「**已签（2026-12-27，无上限）**」
- 其余逐字保留（不改其他条款，不加新章）
- 变更说明 `docs/prompt-book/v5.3-变更说明.md` 追加一行决策记录（可选）

## 三、铁律

1. **不许删除预算治理**：只有「总预算上限」取消为无上限；L1–L4 各层日窗/硬闸/熔断全部保留，H1–H5 硬门槛不动。
2. **不许编造常量值**：BUDGET-KNOBS.md 每个当前值必须与代码读回一致；读不到的标「代码读取失败（禁止估算）」。
3. **零代码改动**：只动 docs/（≤5 个文件），不碰 server/ client/ scripts/ 既有文件；BUDGET-KNOBS.md 是文档，不新建 .ts 文件。
4. **行数棘轮**：每个文件 ≤ 300 行；超则分节精简。
5. **不改协议版本号**：仍在 v5.3 上做决策注记；不新增 §16、不改版本号为 v5.4。

## 四、验收标准

1. EVOLUTION-BUDGET.md / EVOLUTION-STATUS.md 显示 UNLIMITED + signed_by=user + 2026-12-27。
2. BUDGET-KNOBS.md 覆盖 L1–L4 全部常量，值经守护方逐项读代码核对一致。
3. 协议 §14.3 总预算上限已改无上限；§14.4 第二选项已标签；H1–H5 未动。
4. 零代码改动（git diff 确认 server/client/scripts 未动）。
5. 行数棘轮全绿（≤ 300 行/文件）。

## 五、收口正文（5 段 + token 账行）

① 三个交付物路径 + 行数/字符数 ② 决策落盘要点（UNLIMITED + 签字） ③ BUDGET-KNOBS 覆盖层数与常量数 ④ 协议同步要点 ⑤ 自检读数
另加一行：`token 账：本轮 prompt=X / completion=Y（来源：session_r77.jsonl summary）`
最后一句写「剩余风险」。
