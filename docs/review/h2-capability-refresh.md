# H2 能力账本真扫与核销候选证据复核（只读派生）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/h2-capability-refresh.mjs --check` · attribution=human。
> 只读派生：**不自动改写 `CAPABILITY-LEDGER.md` 与 `.self-upgrade/gaps.jsonl`**；所有核销建议均标「待人工确认」，未跑项写 UNEXEC，不伪造。

## ① H2 能力账本真扫读数（实跑 `node scripts/review/scan-capabilities.mjs --json`）

CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 **9 天**；复检命令 `npm run ledger:scan -- --json`。

| 维度 | 真实读数 |
|---|---|
| 工具 | 注册 30 / 文件 29 / 未注册 0 |
| 路由 | 挂载 24/24 |
| 调度器 | timer 文件 8 |
| CLI | 122 个 / 引用 46 |
| 接线巡检 | 目标 534 / 仅测试 5 / 零引用 1 |
| HTTP 端点消费 | 94 端点 / 引用 74 / 未引用 20 |
| 死导出 | 扫描 1364 / 死导出 3 |
| 类方法级零引用 | 方法 129 / 零引用 0 |
| 客户端死导出 | 扫描 339 / 死导出 8 |

## ② R144 核销候选逐条证据复核

判据文件存在 4/4；定向 vitest 27/27。

| gap_id | area | 复核结论 |
|---|---|---|
| GAP-02 | policy | 判据文件 server/tests/policy-empty-spin-gate.test.ts 覆盖 area=policy；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-04 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-05 | judge | 判据文件 server/tests/scripts/check-target-preflight.test.ts 覆盖 area=judge；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-07 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-08 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-10 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-11 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-13 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |
| GAP-14 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration；判据文件存在、定向 27/27 绿 → 证据成立（待人工确认） |

汇总：证据成立 9 条 / 证据不足 0 条（待人工确认后写入 gaps.jsonl）。
