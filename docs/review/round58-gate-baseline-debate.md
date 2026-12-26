# 轮 58 · gate 基线「重锚 vs 清债」辩论文档（差距 5 续 · 只读分析 + 立场）

> 触发：`docs/review/gate-debt.json` 常驻 **91 回归 / 16 阻断**（`cross-review --gate` 连续 4 轮 exit 1：R55 / R56 / R57 / R58 读数逐条一致）；偏好 `review-gate-baseline-debate` 要求「刷新 review-baseline.json = 把存量回归合法化 → 必须单独立辩论单」——本文件就是那张辩论单（**只读分析，不改基线、不改 gate 口径**）。
> 判据来源：`docs/review/round58-gate-probe.json` · `docs/review/gate-debt.json`（snapshotAt `2026-12-24T10:20:51.797Z`）· `docs/review/gate-debt-history/`（2 份快照，trend Δ 0/0）· `gate-debt.mjs --coverage`（可盖上限 11/16）。

## 1. 事实（只读读数）

| 读数 | 值 | 出处 |
|---|---|---|
| gate 结果 | **FAIL**（`--gate` exit 1） | `cross-review.mjs --gate` |
| 回归条目 | **91**（rule+file 聚簇） | `gate-debt.json totals.regressions` |
| 阻断（`--fail-on P0,P1`） | **16** | `totals.blocking` |
| 严重级分布 | P1 **16** / P2 20 / P3 55 | `totals.bySeverity` |
| blocking 规则分布 | `L2Q-empty-catch` **11** · `X2L-cross-hotspot` **5** | `byRule` |
| 对账（R57 / R58 vs 台账） | **0/0/0/0** ×2（无漂移：债务稳定，不增不减） | `gate-debt.mjs --reconcile` |
| 纵向历史（2 快照） | 91→91 回归 / 16→16 阻断，trend **Δ 0 / 0** | `gate-debt.mjs --history` |
| 复现判据覆盖 | covered 2 / uncovered 14（ratio 0.125）；**可盖上限 11/16**，可盖覆盖 2/11 = 0.1818；5 条 `X2L-cross-hotspot` 按设计不生成 | `gate-debt.mjs --coverage` |
| 复现判据复检 | 12 条 manifest 全 still-red（复现成立），0 drifted | `repro-test.mjs --verify` |

### 16 条阻断清单（按 rule）

- **`L2Q-empty-catch` × 11**（P1）：`server/src/services/mcp/mcp-capabilities.ts`(3) · `server/src/tools/builtin/path-jail.ts`(2) · `client/src/components/product/ComposerToolbar.tsx`(1) · `client/src/lib/device-store.ts`(5, base 4) · `server/src/merged-entry.ts`(1) · `server/src/services/agent/final-answer-verdict.e2e.test.ts`(1) · `server/src/services/agent/stale-run-sweeper.ts`(1) · `server/src/services/agent/tool-batch-deadline.ts`(1) · `server/src/services/agent/write-occupancy.e2e.test.ts`(1) · `server/src/services/tools/executor.service.ts`(1) · `server/src/tools/builtin/exec-cmd-shim.ts`(1)
- **`X2L-cross-hotspot` × 5**（P1，复合规则：同一函数同时命中「逻辑→质量」与「质量→逻辑」）：`server/src/providers/openai-compatible.adapter.ts`(4) · `server/src/services/agent/tool-batch-deadline.ts`(1) · `server/src/services/memory/memory-consolidation.ts`(1) · `server/src/services/tools/executor.service.ts`(3) · `server/src/tools/builtin/dangling-link-guard.ts`(1)

## 2. 三个选项（收益 / 成本）

### 选项 A：重锚基线（`cross-review.mjs --update-baseline`）

- **收益**：`--gate` 立刻 PASS（91 → 0）；省掉清债工作量。
- **成本**：把 91 条存量回归**合法化**——基线是棘轮（只许下降），重锚等于把棘轮拆掉重新计数；下一轮新增的回归会混进「基线内」而看不见。
- **冲突**：偏好 `review-gate-baseline-debate`（刷新基线 = 把存量回归合法化 → 必须单独立辩论单）；`review-no-silent-green`（不得为降噪丢 findings / 静默洗绿）；五道硬闸「判据先行」。
- **结论**：**拒绝**（除非「baseline 本身是错的」：规则误报 → 先修规则，再单独立「基线重锚单」带 `--reason`，不是「债务多了就重锚」）。

### 选项 B：豁免既有债（DeepSource「baseline = 累积技术债」模式 —— 只 flag 新增）

- **收益**：PR 上只看新引入的问题（降噪）。
- **成本 / 冲突**：已红基线**不再每轮 flag** → 既有债从可见变不可见；CodeLens 的立场是 fail-closed：`--gate` exit 1 是「有阻断未清」的事实陈述，台账 / 对账 / 覆盖度 / 历史都是围绕它做可见化。照抄 = 静默洗绿（对照差距 16 → 立场不变）。
- **结论**：**拒绝（立场不变）**。

### 选项 C：清债（先 blocking 16 条，再谈基线）

- **收益**：`--gate` 真转 PASS（不是重锚出来的 PASS）；棘轮保住；覆盖度可提升（9 条 L2Q-empty-catch 阻断可用 `review:repro` 生成判据，覆盖可从 2/16 → 11/16）。
- **成本**：
  - 11 条 `L2Q-empty-catch`：单点、可机械修（记录上下文 / 重抛 / 返回显式错误态；`server/src` 9 条 + `client/src` 2 条）——**但属行为面改动**（失败语义可能变化）→ 必须逐条补判据 + 全量回归；
  - 5 条 `X2L-cross-hotspot`：复合热点（高圈复杂度 × 逻辑缺陷同函数）→ 需拆函数 / 降嵌套重构（`executor.service.ts` / `openai-compatible.adapter.ts` 等大文件，行数棘轮只看现有上限、重构不影响）→ **风险高于 L2Q**；
  - 75 条非阻断（P2 20 / P3 55）不进 gate 阻断，可留作后续棘轮下降项。
- **结论**：**清债另立单**（分轮：先 L2Q-empty-catch 11 条，再 X2L-cross-hotspot 5 条；每清一项用 `--gate` 复读确认 regressions 下降）。

## 3. 立场（本轮落定，写入偏好注册表）

1. **不重锚**：`review-baseline.json` 不因债务多而刷新（棘轮只许下降；重锚 = 静默洗绿）。
2. **不豁免**：不照抄 DeepSource 的 baseline 豁免（既有债每轮必须可见：`--gate` exit 1 + 台账 + 对账 + 覆盖度 + 历史）。
3. **清债另立单**：blocking 优先（`L2Q-empty-catch` 11 → `X2L-cross-hotspot` 5）；每条修完以 `--gate` 复读 + `--reconcile` 对账确认下降；直到 blocking=0 才谈「基线正常化」（那也是走 `--update-baseline` 的人工动作，不是债务重锚）。
4. **工具边界**：`--reconcile` / `--coverage` / `--snapshot` / `--history` 只记录、不修复、不改 gate 口径（本轮 R58-C2/C3 未触碰 `runGate` 一行）。

## 4. 何时可以重锚（唯一合法触发）

- baseline 生成逻辑错了（规则误报 / 扫描范围错误）→ **先修规则**（带判据），再单独立「基线重锚单」附 `--reason` + 逐条核对；
- 不是「债务多 / 门禁太吵 / 想 PASS」——那三条都不是理由。

## 5. 与 DeepSource 的对照（不照抄）

| 维度 | DeepSource | CodeLens（本轮立场） |
|---|---|---|
| 存量问题 | 首次分析当 **baseline**（累积技术债），之后只 flag 新增 | 不豁免：`--gate` 与基线比（棘轮，只许下降）+ 台账/对账/历史把存量可见化 |
| 增量分析 | PR 只分析 diff 改动行 | `--files` 范围过滤（R58-C5，只读；`--gate` 拒绝）+ `--changed` 无 diff → exit 2（R58-C6） |
| 纵向趋势 | 代码健康仪表盘（issue 密度 / 覆盖率趋势） | `--snapshot`（append-only）+ `--history`（R58-C2） |
| 质量闸 | 按 issue 类别 + coverage 阈值 | `--fail-on P0,P1` + 行数棘轮 + 覆盖率地板（方向一致，R58 差距 18 对照） |
| 报告卡 | 5 维评分（Security/Reliability/Complexity/Hygiene/Coverage） | 不照抄：pass/fail 硬闸（评分卡会弱化 fail-closed，R58 差距 17 立场） |

## 6. 落盘与回滚

- 本文档只读：**不写** `scripts/review/review-baseline.json`、**不写** `docs/review/gate-debt.json`；无代码变更 → 无需回滚（删文件即回滚）。
- 引用口径（不复制事实源）：本文数字来自本轮实跑；下轮若债务变化，以 `gate-debt.mjs --history` / `--coverage` 的新读数为准（本文不自动更新，属轮次快照）。
