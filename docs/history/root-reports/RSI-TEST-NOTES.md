# RSI 测试运行备注说明

> 关联任务：RSI-TASK-PENDING.md「全量质量与逻辑审查 + 精炼重构」。
> 本说明覆盖本轮重构所涉及的 `eval/` 12 个评测套件，以及仓库级类型检查。
> 重构前基线：`eval_run` = 43/129（33%）；重构后：**129/129（100%）**。

## 1. 运行方式（统一入口）

- 全部套件：调用 CodeLens 的 `eval_run`（不带 suite），读取 `data.passed / data.total / data.score`。
- 单个套件：调用 `eval_run` 并传 `suite: "<套件 id>"`。
- 说明：用例定义在服务端（`publicCases` + `hiddenCases`），沙箱内不可改写；每个套件均为 CommonJS，`module.exports` 形态不变。
- 预期结果：所有套件 `ok: true`、`hiddenFailures: 0`、`score: 1`。

## 2. 逐套件测试备注

| 套件 | 测试目的（覆盖点） | 运行方式 | 预期结果 |
|---|---|---|---|
| `slugify` | 标题转 slug：小写、非字母数字连续段折叠、首尾 `-` 清理、空/特殊字符边界 | `eval_run(suite="slugify")` | 7/7 通过 |
| `chunk` | 数组分块：保留余数、空数组、`size` 非正/非整数必须抛含 `positive` 的错误 | `eval_run(suite="chunk")` | 6/6 通过 |
| `parse_kv` | `k=v;k2=v2` 解析：空段跳过、键值 trim、首个 `=` 切分、无 `=` 视为空值、重复键后者覆盖 | `eval_run(suite="parse_kv")` | 8/8 通过 |
| `interval_merge` | 区间合并：任意顺序排序、重叠/相接合并、非法区间忽略、不修改入参 | `eval_run(suite="interval_merge")` | 7/7 通过 |
| `parse_query` | URL 查询串：剥 `?`、`&` 分段、首个 `=` 切分、`+`→空格、decodeURIComponent 失败保留原样、重复键覆盖 | `eval_run(suite="parse_query")` | 8/8 通过 |
| `to_roman` | 整数转罗马数字：1..3999 校验（错误含 `range`）、减法记法 4/9/40/90/400/900 | `eval_run(suite="to_roman")` | 9/9 通过 |
| `inventory_rollup` | CSV 行汇总：字段 trim、非法行计入 skipped、折扣率计算、同 SKU 合并、qty≥10 打 95 折、两位小数、按 SKU 升序、total 汇总 | `eval_run(suite="inventory_rollup")` | 13/13 通过 |
| `job_queue` | 有状态任务队列：add 去重保位、优先级更新、run 最高优先且同优先 FIFO、cancel、重加排队尾、snapshot 顺序 | `eval_run(suite="job_queue")` | 12/12 通过 |
| `csv_import` | CSV 解析：BOM、`\n`/`\r\n`/`\r`、引号内逗号/换行/`""` 转义、未引用字段 trim、空行跳过、列数不一致错误、引号未闭合/闭合后多余字符、物理行号 | `eval_run(suite="csv_import")` | 17/17 通过 |
| `json_patch` | RFC 6901 指针（`~0/~1`、非法转义）+ RFC 6902 子集：add/remove/replace/test、数组下标与 `-`、存在性校验、输入不可变 | `eval_run(suite="json_patch")` | 16/16 通过 |
| `bank_ledger` | 整数分记账：金额/日期/账户校验、幂等流水（拒绝也消耗）、余额不足、同账户转账拦截、按日汇总（含转入/利息）、向下取整结息、重复结息、日期升序 | `eval_run(suite="bank_ledger")` | 16/16 通过 |
| `rsi_report_parse` | RSI 报告指标行：全角/半角冒号、`·` 行首、指标名边界、before/after Number、better 布尔、尾巴忽略、非字符串返回 `[]` | `eval_run(suite="rsi_report_parse")` | 10/10 通过 |

## 3. 仓库级检查

- `type_check(root="server")`：预期 `total: 0`（tsc --noEmit 无错误）—— 实测通过。
- `type_check(root="client")`：预期 `total: 0`（tsc --noEmit 无错误）—— 实测通过。
- `agent_verify(package="client")`：预期 `typecheck` + `test` 均通过 —— **实测通过 2/2**（typecheck 18.6s、vitest 59.1s；57 个测试文件 / 291 条用例全部通过）。
- `node scripts/check-file-size.mjs`（server 目录）：预期 0 越线 —— **实测 PASS**：942 个文件 / 942 达标 / 0 越线（修复前 3 越线：AgentWorkbench 347>345、agent-loop 1544>1539、context-manager 334>300）。
- 针对性回归：`server/tests/context-manager.test.ts` 12/12 通过；`server/tests/self-upgrade/context-compaction-retry.test.ts` 4/4 通过；`client/tests/agent-workbench.mount.test.ts` 3/3 通过。
- `npm run check:config`（根目录）：当前基线为**失败**（配置漂移：`server/.env` 的 `DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1` vs 源码 `http://1.92.150.5:8787/v1`），属审查发现的配置问题，不在本轮 eval 重构范围；合并前需环境负责人对齐或改为环境变量注入。
- `agent_verify(package="server")` / `(package="root")`：被上述 check:config 前置门禁拦截（`internal: 以下脚本未通过：check:config`），因此未能进入 vitest；建议修复配置漂移后重跑（server 的 `tsc --noEmit` 已单独验证为 0 错误）。

## 4. 重构文件清单（15 个）

- 单文件：`eval/slugify/impl.cjs`、`eval/chunk/impl.cjs`、`eval/parse_kv/impl.cjs`、`eval/interval_merge/impl.cjs`、`eval/parse_query/impl.cjs`、`eval/to_roman/impl.cjs`、`eval/rsi_report_parse/impl.cjs`、`eval/csv_import/impl.cjs`、`eval/json_patch/impl.cjs`
- 多文件：`eval/inventory_rollup/impl.cjs` + `eval/inventory_rollup/lib/parse.cjs` + `eval/inventory_rollup/lib/pricing.cjs`；`eval/job_queue/lib/queue.cjs`；`eval/bank_ledger/impl.cjs` + `eval/bank_ledger/lib/ledger.cjs`
- 约束保持：全部保持 CommonJS `module.exports = { ... }`；未修改任何用例定义。
