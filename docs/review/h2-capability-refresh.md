# H2 能力账本真扫与核销候选证据复核（只读派生）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/h2-capability-refresh.mjs --check` · attribution=human。
> 只读派生：**不自动改写 `CAPABILITY-LEDGER.md` 与 `.self-upgrade/gaps.jsonl`**；所有核销建议均标「待人工确认」，未跑项写 UNEXEC，不伪造。
> R148-T2：账本已按真扫刷新（2027-01-02 段追加于文末，2026-12-24 历史段保留）；本报告 ③ 复核对象为 R148-T1 已落账的核销追加行。

## ① H2 能力账本真扫读数（实跑 `node scripts/review/scan-capabilities.mjs --json`）

CAPABILITY-LEDGER 最近扫描 2027-01-02，距 2027-01-02 漂移 **0 天**；复检命令 `npm run ledger:scan -- --json`。
H2 判定（按真扫读数，不伪造达标）：**未达**（仅库内 5 / 零引用 1 / 未引用端点 22 / 死导出 3+0 未清零）。

| 维度 | 真实读数 |
|---|---|
| 工具 | 注册 30 / 文件 29 / 未注册 0 |
| 路由 | 挂载 24/24 |
| 调度器 | timer 文件 8 |
| CLI | 127 个 / 引用 46 |
| 接线巡检 | 目标 543 / 仅测试 5 / 零引用 1 |
| HTTP 端点消费 | 94 端点 / 引用 72 / 未引用 22 |
| 死导出 | 扫描 1386 / 死导出 3 |
| 类方法级零引用 | 方法 129 / 零引用 0 |
| 客户端死导出 | 扫描 342 / 死导出 0 |

## ② 账本对照（CAPABILITY-LEDGER 历史段 → 真扫）

历史段 2026-12-24 读数（文首保留，不改写）与本次真扫（2027-01-02）对照；差异须与 `CAPABILITY-LEDGER.md` 文末 2027-01-02 真扫刷新段一致。

| 维度 | 历史段 | 真扫 | 差异 |
|---|---|---|---|
| 工具 | 注册 30 / 文件 29 / 未注册 0 | 注册 30 / 文件 29 / 未注册 0 | 注册 30 → 30 (+0)；文件 29 → 29 (+0) |
| 路由 | 挂载 24/24 | 挂载 24/24 | 挂载 24 → 24 (+0) |
| 调度器 | timer 文件 8 | timer 文件 8 | timer 8 → 8 (+0) |
| CLI | 74 个 / 引用 27 | 127 个 / 引用 46 | CLI 74 → 127 (+53)；引用 27 → 46 (+19) |
| 接线巡检 | 目标 467 / 仅测试 5 / 零引用 0 | 目标 543 / 仅测试 5 / 零引用 1 | 目标 467 → 543 (+76)；零引用 0 → 1 (+1) |
| HTTP 端点消费 | 94 端点 / 引用 74 / 未引用 20 | 94 端点 / 引用 72 / 未引用 22 | 端点 94 → 94 (+0)；未引用 20 → 22 (+2) |
| 死导出 | 扫描 1173 / 死导出 3 | 扫描 1386 / 死导出 3 | 扫描 1173 → 1386 (+213)；死导出 3 → 3 (+0) |
| 类方法级零引用 | 方法 77 / 零引用 0 | 方法 129 / 零引用 0 | 方法 77 → 129 (+52) |
| 客户端死导出 | 扫描 320 / 死导出 25 | 扫描 342 / 死导出 0 | 导出 320 → 342 (+22)；死导出 25 → 0 (-25) |

## ③ R144 核销候选逐条证据复核（已落账 9 条）

判据文件存在 4/4；定向 vitest 27/27。

| gap_id | area | 复核结论 |
|---|---|---|
| GAP-02 | policy | 判据文件 server/tests/policy-empty-spin-gate.test.ts 覆盖 area=policy（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/policy-empty-spin-gate.test.ts --reporter=json；读数 定向 vitest 6/6 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-04 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 4/4 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-05 | judge | 判据文件 server/tests/scripts/check-target-preflight.test.ts 覆盖 area=judge（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/check-target-preflight.test.ts --reporter=json；读数 定向 vitest 10/10 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-07 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 7/7 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-08 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 7/7 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-10 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 7/7 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-11 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 7/7 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-13 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 4/4 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |
| GAP-14 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 4/4 绿，4 判据文件合计 27/27 绿（2027-01-02 实跑）；判据文件存在、定向 27/27 绿 → 证据成立（已落账 · R148-T1） |

汇总：证据成立 9 条 / 证据不足 0 条（R148-T1 已人工确认并 append-only 写入 gaps.jsonl · status=resolved）。
