# BUGFIX2 结果：上下文压缩自检失败不再整体回退 + 80% 预算硬限

会话边界：白名单极小修复，只读 4 个文件（context-manager.service.ts / fidelity-checker.ts /
token-estimator.ts / context-manager.service.test.ts），agent-loop.service.ts 仅按 code.search
定位（588/595/599/602/1010 行）后分段读 575–625 行。未跑 eval.run、未跑 git、未做代码审查。

## 改动清单

### A. 压缩自检失败 → 降级续跑（不再整体回退）

**旧行为**：`compact()` 两次自检失败 → `buildView` 返回 `compactionFailed` → `agent-loop`
在 595 行直接 `finish('context_full', '上下文已满：压缩自检未通过…任务已回退。建议：新建会话')`，
用户已落盘产物（.artifacts / 代码改动）连同会话一起作废。

**新行为**：
- `context-manager.service.ts`：自检失败分支不再只填 `compactionFailed`，而是
  `contextPressure = true` + 生成 `resumeHint`（「当前会话与已落盘产物全部保留，无需重建会话，
  可直接用『继续』续跑；若提示硬限则拆小任务」），SSE `context_notice` 仍沿用
  `reason: 'compaction_failed'`（reason 是封闭字面量联合，新增枚举会动客户端契约），
  降级说明写进 `summaryPreview`。随后视图照常交给下面的 B 硬限瘦身。
- `agent-loop.service.ts`（595–607 行块替换）：中止条件从 `view.compactionFailed`
  改为 `view.overBudget`，文案改为续跑指引（`view.resumeHint` 优先）。`context_full`
  finish reason 保留不变，语义从「任务已回退」变为「本轮中止，产物保留」。
- `ContextView` 新增可选字段：`contextPressure`、`resumeHint`、`overBudget`；
  `compactionFailed` 降级为纯展示字段（注释已改写，不再声称「loop must stop」）。

### B. 上下文预算硬限（窗口 80%）

`token-estimator.ts` 新增：
- `CONTEXT_HARD_LIMIT = 0.8`、`TOOL_OUTPUT_TRUNCATE_TOKENS = 800`；
- `truncateTextToTokens(text, maxTokens)`：头 60% + 尾 40% 保留式截断，标记
  `…[已截断：原约 N token，保留首尾]…`，按「1 字符 ≈ 1 token」保守换算，截断后必不超预算；
- `applyContextBudget(input, limitTokens, {keepTail=8, truncateAt=800})`：返回**新数组**，不动入参，
  先截断超大工具输出（最近 8 条不动），再从最旧开始整组丢弃「assistant tool_calls + 其 tool 结果」，
  配对不变式保持（不产生孤立 tool_calls / 孤立 tool 结果，避免上游 400）；system 与压缩摘要锚点
  （前两条）永不丢；返回 `{messages, estimatedTokens, truncatedOutputs, droppedToolGroups}`。

`context-manager.service.ts` 在 `buildView` 返回前新增硬限块：
`estimated > floor(contextWindow*0.8)` → 先 `applyContextBudget` 瘦身并回报账目
（`truncatedToolOutputs` / `droppedToolGroups`，SSE 通知同 reason 复用）；瘦身后仍越界 →
`overBudget = true` + `resumeHint`（含真实 `estimated/hardLimit` 与占用率，提示拆小任务）。

### C. fidelity 重试反馈的消息拼接

`fidelity-checker.ts` `buildCompactionPrompt(missing)`：原来把 `missing`（段落 + 证据缺口，
如「文件路径证据」）混进同一个「缺失段落」清单下发，模型会照着造一个同名第十段小标题，
真缺的段落反而还缺。现按 `SUMMARY_SECTIONS` 拆成两块下发：
「缺失段落」（补标题）与「缺失证据」（把路径/数字原样抄回对应段落，不新建标题、不编造）。
签名与调用方不变。

## 验证结果

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `tsc --noEmit`（root=`server`，经 type.check 工具） | **PASS**：0 error |
| 单测 | `node node_modules/vitest/vitest.mjs run src/services/agent/context-manager.service.test.ts` | **PASS**：9/9 passed，exit 0 |
| 全量验收 | `cd server && npm run test:acceptance` | **UNEXEC**（本会话禁跑） |
| 端到端 | `bash scripts/e2e.sh` | **UNEXEC**（本会话禁跑） |

单测未改一行仍全绿：旧用例只断言 `compactionFailed` 有值 / `compacted=false` / 未落锚，这三条在新
降级路径下依然成立；新增的 `overBudget` 未被旧用例断言。

## 已知缺口 / 后续

1. `applyContextBudget` 无独立单测（tests/ 归人所有，本会话不越界）。建议补：
   ① 只截断超大 tool 输出不拆配对；② 丢弃最旧工具往返组后 `tool_calls` 与其结果仍同生共死；
   ③ 最近 keepTail 条不被截断；④ 无可丢内容时返回 `overBudget` 而非崩溃。
2. 客户端对 `context_notice.reason` 的渲染未核实（未读前端文件）。若后续要把
   「已降级 / 已瘦身」做成独立 UI 状态，需同时扩 SSE reason 字面量联合类型。
3. 全量验收与 e2e 未跑，合并前必须补跑（AGENTS.md §3）。

## 本会话落盘的其他文件

- `RSI-TASK-PENDING.md`：待修复生效后的新会话执行的全量 RSI 审查任务（本会话只落盘、不执行）。