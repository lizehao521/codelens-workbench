# 需求侧账本回灌建议（只读派生 · 待人工确认）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/demand-refresh.mjs --check` · attribution=human。
> 本文件**不自动改写** `.self-upgrade/gaps.jsonl` 与 `CAPABILITY-LEDGER.md`（人所有 / append-only）；所有条目仅为待人工核销或待人工确认的建议。

## ① 核销候选（open gap 已有判据覆盖）

| gap_id | area | 证据 | 动作 |
|---|---|---|---|
| GAP-02 | policy | 判据文件 server/tests/policy-empty-spin-gate.test.ts 覆盖 area=policy | 待人工核销 |
| GAP-04 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration | 待人工核销 |
| GAP-05 | judge | 判据文件 server/tests/scripts/check-target-preflight.test.ts 覆盖 area=judge | 待人工核销 |
| GAP-07 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability | 待人工核销 |
| GAP-08 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability | 待人工核销 |
| GAP-10 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability | 待人工核销 |
| GAP-11 | observability | 判据文件 server/tests/rsi-reflection-controller.test.ts 覆盖 area=observability | 待人工核销 |
| GAP-13 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration | 待人工核销 |
| GAP-14 | iteration | 判据文件 server/tests/scripts/deferred-queue.test.ts 覆盖 area=iteration | 待人工核销 |

## ② 新增候选草案（≤3 条，待人工确认）

| 草案 id | 证据 | 复检命令 | 动作 |
|---|---|---|---|
| BLK-01 | blocked-register 已有阻塞 BLK-01（permission） | `node scripts/check-blocked-register.mjs --check` | 待人工确认 |
| BLK-02 | blocked-register 已有阻塞 BLK-02（target_missing） | `node scripts/check-blocked-register.mjs --check` | 待人工确认 |
| LEDGER-DRIFT | CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 9 天 | `npm run ledger:scan -- --json` | 待人工确认 |

## ③ 账本漂移读数

- CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 **9 天**；复检命令 `npm run ledger:scan -- --json`（未跑，不伪造新扫描）。
- 代码量热点（来自 demand-snapshot）：server/src 594 86170 / server/tests 615 82396 / client/src 149 22830；blocked 6 条 / deferred 44 条。
