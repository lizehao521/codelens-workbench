# 需求侧快照（全代码量驱动 · 只读派生）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/demand-snapshot.mjs --check` · attribution=human。
> 数据源：`git ls-files` 全仓代码行统计 + `.self-upgrade/gaps.jsonl` + `docs/review/blocked-register.md` + `docs/review/defects.jsonl` + `CAPABILITY-LEDGER.md` + 五轮总账 H1–H5。

## ① 全仓代码量基线

代码文件 2060；**总行数 264624**；server/src 86170 行；测试 103829 行；**测试/源码行数比 1.20**。（只统计代码文件，不统计非代码文件总数，避免文档提交造成派生漂移）

| 目录 | 文件 | 行数 |
|---|---:|---:|
| server/src | 594 | 86170 |
| server/tests | 616 | 82448 |
| client/src | 149 | 22830 |
| server/scripts | 70 | 12498 |
| server/candidates | 118 | 9722 |
| client/tests | 87 | 9623 |
| scripts/review | 16 | 4067 |
| scripts/lib | 25 | 3866 |
| docs/review | 77 | 3855 |
| server/eval-state | 23 | 1357 |

## ② 需求侧账本读数

gaps 共 15 条 / open 12 条 / 停滞 13 天；能力账本最近扫描 2026-12-24；blocked 6 条 / deferred 44 条。

open gap 分布：observability 4 / iteration 3 / baseline 1 / policy 1 / rsi-live 1 / judge 1 / infra 1。

## ③ 哪里需要 / 哪里不需要（机械读数）

- **需要**：open gap 集中的 area（observability / iteration / baseline）且未被 blocked/deferred 拦住的候选，先过 `node scripts/check-demand-necessity.mjs --candidate=<json>`，再过 R141-C1 `check-target-preflight`。
- **暂不需要**：已有判据覆盖（测试/源码行数比 1.20，2060 个代码文件）、或已入 `blocked-register` 未到恢复条件、或已入 `deferred-queue` 未到期的候选一律 `NO_NEED`，不得重复立项。
- **需刷新而非立新单**：gaps 停滞与能力账本停更本身是需求侧信号断流，应先按第三刀刷新账本读数，再决定是否立项。

## ④ H1–H5 门态与收敛触发条件

| 门 | 当前状态 | 变绿条件 | 复检命令 |
|---|---|---|---|
| H1 | UNEXEC | 跑通 spec §12 八步命令并落读数 | `bash scripts/e2e.sh` + §12 命令序列 |
| H2 | 未达 | `CAPABILITY-LEDGER.md` 重新扫描并核销仅库内/未引用项 | `npm run ledger:scan -- --json` |
| H3 | 未达 | `.self-upgrade/gaps.jsonl` open 项逐条核销或转 deferred | `node scripts/check-demand-necessity.mjs` |
| H4 | 达标 | 轮末 12 片全量 0 failed（已达标，保持） | `node .tmp-r136/runner.cjs shards <tag> 12 3` |
| H5 | UNEXEC | 判据塔覆盖率 ≥95% 可复算读数 | 覆盖率脚本（待立，当前 UNEXEC） |

> 硬门槛未全绿 → 不进入 §14.2 软收敛，也不触发停机确认；本快照只给可复算读数，不伪造达标。
