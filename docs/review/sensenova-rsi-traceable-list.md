# SenseNova-6.9-Flash 自主 RSI 可追溯清单（轮 83-117，35 轮）

> 生成：2026-12-28 · 记录助手汇总 · 运行主链 group/group-2（SenseNova-6.9-Flash）

> 说明：每轮从 backlog 择优一张判据单做红→绿闭环。`判据`=该轮新立/引用的测试文件；`提交`=单本体提交号（记录提交另计）；`实现文件`=主要改动（含探针/诊断脚本，前 3 个）。

| 轮次 | 判据单 | 判据（测试） | 提交 | 关键实现文件 |
|---|---|---|---|---|
| 83 | R83-C3 | config-prop-wiring.test.ts, model-source-slice.test.ts | （未提交/轮118承接） | scripts/build-hash.mjs, server/dist/build-info.json |
| 84 | R82-C2 | gate-rejection-kind.test.ts, server/tests/self-upgrade/gate-rejection-kind.test.ts | 2aeca8a | — |
| 85 | R84-C2 | executor-scope-kind.test.ts, executor-scope-marker.test.ts | （未提交/轮118承接） | — |
| 86 | R85-C1 | executor-scope-refund.test.ts, server/tests/executor-scope-refund.test.ts | 97cc276 | server/src/services/tools/executor.service.ts |
| 87 | R87-C1 | assert-env-docs.test.ts, server/tests/env-docs-model-source-key.test.ts | d72f19a | scripts/assert-env-docs.mjs, server/scripts/_r87_dogfood.mjs |
| 88 | R88-C1 | gate-write-call-scope-integration.test.ts, server/tests/gate-write-call-dead-scope-fields.test.ts | b086927 | server/scripts/_r88_facts.mjs, server/src/services/agent/write-guard.ts |
| 89 | R89-C1 | server/tests/write-scope-rejection-ledger.test.ts | cd9ff41 | server/scripts/_r89_facts.mjs, server/src/services/agent/write-guard.ts, server/src/services/rsi/service-audit-log.ts |
| 90 | R90-C1 | server/tests/write-scope-callers-wired.test.ts | ea9ddab | server/scripts/_r90_sum.mjs |
| 91 | R91-C1 | mark-finished-stub-mapping.test.ts, server/tests/mark-finished-stub-mapping.test.ts | 9c9442a | server/scripts/_r91_*.mjs, server/tests/fixtures/mark-finished-camel-snake.ts |
| 92 | R92-C1 | phase-criteria-h5.test.ts, server/tests/phase-criteria-h5.test.ts | 674fd96 | server/scripts/_r92_*.mjs, server/src/services/judge/phase-criteria.ts |
| 93 | R93-C1 | server/tests/file-size-ratchet-exempt-growth.test.ts | 5c74d04 | scripts/file-size-baseline.json, server/scripts/_r93_{facts,redgreen,dogfood,sum}.mjs |
| 94 | R94-C1 | server/tests/file-size-ratchet-exempt-shrink.test.ts | 5c74d04 | scripts/file-size-baseline.json, server/scripts/_r94_{facts,facts2,probe_gap,probe_chain,redgreen,harm,dogfood,sum,reconcile}.mjs |
| 95 | R95-C1 | file-size-ratchet-exempt-shrink.test.ts, server/tests/file-size-ratchet-exempt-shrink-legal.test.ts | 97f49cb | scripts/file-size-baseline.json, server/scripts/_r95_{facts,facts2,probe_gap,redgreen,judge_discrim,dogfood,reconcile}.mjs |
| 96 | R96-C1 | file-size-ratchet-exempt-shrink.test.ts, phase-criteria-h5.test.ts | 3a9cc49 | scripts/file-size-baseline.json, server/scripts/_r96_{facts,facts2,probe_b,probe_gap,probe_gap4,probe_gap5,probe_gap6,redgreen,redgreen2,dogfood,facts_summary,reconcile,commit_scope,cleanup}.mjs |
| 97 | R97-C1 | server/tests/write-scope-formal-param-names.test.ts | c3d0821 | server/scripts/_r97_{facts,facts_dump,dogfood,reconcile,cleanup}.mjs, server/src/services/agent/write-guard.ts |
| 98 | R98-C1 | server/tests/service-write-points-studio.test.ts | cba5ea5 | server/scripts/_r98_{facts,probe_g1,dogfood,reconcile,facts_dump}.mjs, server/src/services/studio/studio.pipeline.ts |
| 99 | R99-C1 | server/tests/scripts/check-review-independence-crlf.test.ts | 12d39d2 | scripts/check-review-independence.mjs, server/scripts/_r99_*.mjs |
| 100 | R100-C1 | server/tests/scripts/check-value-metrics-ci.test.ts | 244d7e1 | server/scripts/_r100_*.mjs |
| 101 | R101-C1 | server/tests/scripts/cross-review-silence-justification.test.ts | 244d7e1 | scripts/review/cross-review.mjs, scripts/review/rules/logic-to-quality.mjs, server/scripts/_r101_{facts,probe_cr,probe_cr2,probe_p1,probe_facts,probe_gate_after,dogfood,probe_dogfood,probe_reconcile,probe_selfcheck,reconcile}.mjs |
| 102 | R101-C2 | executor-cross-hotspot-longline.test.ts, server/tests/scripts/executor-cross-hotspot-longline.test.ts | 244d7e1 | scripts/review/cross-review.mjs, scripts/review/rules/logic-to-quality.mjs, server/src/services/tools/executor.service.ts |
| 103 | R100-C3 | check-value-metrics.test.ts, server/tests/scripts/check-value-active-use-consistency.test.ts | 08ea6ec | scripts/check-value.mjs, scripts/lib/value-metrics.mjs |
| 104 | R101-C3 | server/tests/scripts/gate-debt-r101c3-adjudication.test.ts | 39768f2 | server/scripts/_r104_{probe,probe2,dogfood,vsum,adjudicate}.mjs |
| 105 | R105-C1 | gate-debt-history.test.ts, server/tests/scripts/gate-debt-history-tracked.test.ts | 93f691f | server/scripts/_r105_dogfood.mjs |
| 106 | R106-C1 | server/tests/scripts/repro-silenced.test.ts | 852d2b3 | server/scripts/_r106_dogfood.mjs |
| 107 | R107-C1 | server/tests/scripts/repro-manifest-closed.test.ts | ad7ddb5 | server/scripts/_r107_dogfood.mjs |
| 108 | R107-C2 | server/tests/scripts/repro-dir-tracked.test.ts | b39291c | server/scripts/_r108_probe.mjs |
| 109 | R108-C2 | server/tests/scripts/repro-orphan-adjudicated.test.ts | f283cc8 | server/scripts/_r109_probe.mjs |
| 110 | R109-C2 | server/tests/scripts/debt-coverage-all-scope.test.ts | 976a198 | scripts/review/lib/gate-debt.mjs, server/scripts/_r110_probe.mjs |
| 111 | R110-C1 | debt-coverage-all-scope.test.ts, gate-debt.test.ts | 0c25fa7 | scripts/governance/review-preferences.json, scripts/review/gate-debt.mjs, scripts/review/lib/gate-debt.mjs |
| 112 | R111-C1 | server/tests/scripts/gate-debt-selfcheck-probe.test.ts | 71b37e9 | scripts/review/gate-debt.mjs, scripts/review/lib/gate-debt-selfcheck.mjs, server/scripts/_r112_probe.mjs |
| 113 | R113-C1 | backlog-promote-lock.test.ts, server/src/services/rsi/backlog-promote-lock.test.ts | 7f48930 | server/scripts/_r113_probe{,2,3}.mjs, server/scripts/_r113_{probe,probe2,probe3,dogfood,vsum,lines,move}.mjs, server/src/services/rsi/defect-registrar.ts |
| 114 | R114-C1 | finish-promote-wiring.test.ts, server/src/services/agent/finish-promote-wiring.test.ts | e990c92 | server/scripts/_r114_{probe,probe2,probe3,probe4,probe5,probe6,redprobe,dogfood,vsum,vdiff}.mjs, server/self-upgrade/backlog.json |
| 115 | R115-C1 | finish-promote-wiring.test.ts, promote-invariant.test.ts | 180f040 | server/scripts/_r115_{probe,probe2…probe13,redprobe,dogfood,vsum,vdiff}.mjs, server/src/services/rsi/defect-registrar.ts |
| 116 | R116-C1 | defect-registrar.test.ts, promote-invariant.test.ts | 458a1f1 | server/scripts/_r116_{probe,probe2,redprobe,dogfood,vsum,vdiff}.mjs, server/src/services/rsi/defect-registrar.ts |
| 117 | R117-C1 | backlog-lock-timeout.test.ts, backlog-promote-lock.test.ts | （未提交/轮118承接） | server/scripts/_r117_{probe,probe2,probe3,probe4,probe5,probe6,probe7,probe8,probe9,probe10,probe11,probe12,probe13,dogfood,redprobe,cleanup,lines,vsum,vdiff}.mjs, server/src/services/rsi/backlog-store.ts, server/src/services/rsi/defect-registrar.ts |

## 说明
- 轮 101 判据塔 UNEXEC + 引入红 2 已修未重跑（未闭环），由轮 102 收口 R101-C1/C2，R101-C3 由轮 104 承接。
- 轮 117 判据绿但未提交（H4 行数棘轮 1 越线），由轮 118 承接修复。
- 轮 108-112 单名/提交号按 git log 补全（b39291c/f283cc8/976a198/0c25fa7/71b37e9）。