# 到期日队列（只读派生，勿手改）

> 派生源：`docs/review/defects.jsonl`（仅 `status=deferred` 行）。口径单一来源：`scripts/lib/defect-liability.mjs` 的 `computeLiability`。
> 复算：`node scripts/deferred-queue.mjs --write`；核验：`node scripts/deferred-queue.mjs --check`（不一致即 FAIL）。
> 本文件是只读派生：不含任何复核结论、不预填复核记录；`defects.jsonl` 历史行序未改动。
> C 阶段（N-C4 延伸）· attribution=human。

共 44 条 / 7 个到期日；最早 2027-01-08；最晚 2027-01-28。

| 到期日 | 条数 | 缺陷 id（稳定排序） |
|---|---|---|
| 2027-01-08 | 8 | K-03, K-04, K-05, K-06, K-07, K-08, R12-B-C1, R14-M-C1 |
| 2027-01-13 | 8 | R12-B-C10, R12-B-C2, R12-B-C3, R12-B-C4, R12-B-C5, R12-B-C6, R12-B-C7, R14-M-C2 |
| 2027-01-18 | 8 | R12-B-C8, R12-B-C9, R13-M-C1, R13-M-C10, R13-M-C2, R13-M-C3, R13-M-C4, R14-M-C3 |
| 2027-01-22 | 8 | R13-M-C6, R13-M-C9, R14-M-C4, R6-C4, R9-RA-C5, R9-RA-C7, R9-RB-C1, R9-RB-C11 |
| 2027-01-25 | 8 | R68-C1, R9-RB-C12, R9-RB-C14, R9-RB-C2, R9-RB-C4, R9-RB-C7, R9-RB-C9, R9-RC-C1 |
| 2027-01-27 | 1 | R69-C1 |
| 2027-01-28 | 3 | R58-M-C14, R58-M-C15, R69-C2 |

