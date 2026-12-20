# RSI 精炼重构结果（完整代码落盘清单）

> 依据 `RSI-REVIEW-LOG.md` 阶段 E 的缺陷清单，对 `eval/` 12 个评测套件逐文件重构。
> 所有文件保持 CommonJS（`module.exports`），完整代码即下列已落盘文件；本文件只列改动要点与验证结果。

| 文件 | 重构要点 |
|---|---|
| `eval/slugify/impl.cjs` | 小写化 + 非字母数字连续段折叠 + 首尾 `-` 清理 |
| `eval/chunk/impl.cjs` | 余数保留；`size` 非正整数抛含 `positive` 的错误 |
| `eval/parse_kv/impl.cjs` | 空段跳过、键值 trim、首个 `=` 切分、无 `=` 空值 |
| `eval/interval_merge/impl.cjs` | 按起点排序 + 重叠/相接（`<=`）合并 + 不改入参 |
| `eval/parse_query/impl.cjs` | 剥 `?`、`+`→空格、decodeURIComponent 容错、首个 `=` 切分 |
| `eval/to_roman/impl.cjs` | 1..3999 整数校验（含 `range`）+ 减法记法表 |
| `eval/inventory_rollup/impl.cjs` | SKU 分组聚合、qty 相加、金额相加、按 SKU 升序、total round2 |
| `eval/inventory_rollup/lib/parse.cjs` | 字段 trim + sku/qty/unitPrice/discount 全量校验 |
| `eval/inventory_rollup/lib/pricing.cjs` | 折扣率公式、`qty>=10` 门槛、两位小数 round2 |
| `eval/job_queue/lib/queue.cjs` | add 去重保位、优先级更新、同优先级 FIFO、cancel 实现、快照稳定排序 |
| `eval/csv_import/impl.cjs` | 字符级状态机：引号/转义/跨行、BOM、换行归一、空行、列数错误、物理行号 |
| `eval/json_patch/impl.cjs` | RFC 6901 转义与非法转义、路径存在性、数组 add 插入/`-` 追加/越界、remove/replace/test、深拷贝 |
| `eval/bank_ledger/impl.cjs` | 流水号→日期→金额→账户校验顺序、幂等消费（拒绝也消耗） |
| `eval/bank_ledger/lib/ledger.cjs` | 余额、按日 net/count/interest、转账双边抵销、同账户拦截、`Math.floor` 结息、重复结息、日期升序 |
| `eval/rsi_report_parse/impl.cjs` | 全角/半角冒号、指标名非贪婪边界、尾巴忽略、Number/boolean 映射 |

## 验证

- `eval_run`（全量）：**129/129（100%）**，12 个套件全部 `ok: true`、`hiddenFailures: 0`。
- `type_check(server)`：0 错误。
- `type_check(client)`：0 错误。
- `agent_verify(client)`：typecheck + test 2/2 通过（57 文件 / 291 用例）。

## 说明

- 重构前基线：43/129（33%）；重构后 129/129（100%）。
- 评测用例定义在服务端，未改写任何用例；只改 `eval/` 下实现文件。

## 附带：行数棘轮修复（纯注释压缩，无行为变更）

按 AGENTS.md「不再抬尺子」原则，对 3 个越线文件压缩冗余注释、不改任何代码逻辑：

| 文件 | 修复前 | 修复后 | 结果 |
|---|---|---|---|
| `client/src/components/agent/AgentWorkbench.tsx` | 347 行（上限 345） | 345 行 | 达标 |
| `server/src/services/agent/agent-loop.service.ts` | 1544 行（上限 1539） | 1537 行 | 达标 |
| `server/src/services/agent/context-manager.service.ts` | 334 行（新文件上限 300） | 293 行 | 达标 |

验证：`node scripts/check-file-size.mjs` → 942/942 达标、0 越线；`type_check(server)` / `type_check(client)` 0 错误；`context-manager.test.ts` 12/12、`context-compaction-retry.test.ts` 4/4、`agent-workbench.mount.test.ts` 3/3。
