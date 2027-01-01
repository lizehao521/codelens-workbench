# 代码量棘轮与结构债收敛读数（只读派生）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/code-debt-snapshot.mjs --check` · attribution=human。
> 纪律：本文件只读派生，**不抬 ceiling、不重构存量、不修改 `scripts/file-size-baseline.json`**；棘轮口径「只保证行数不增长，非无文件超限」。

## ① 全仓代码量对齐（来自 demand-snapshot）

代码文件 2063 / **264835 行**；server/src 86170 行；测试 103892 行；测试/源码行数比 1.21。

| 目录 | 文件 | 行数 | 占比 |
|---|---:|---:|---:|
| server/src | 594 | 86170 | 32.5% |
| server/tests | 617 | 82511 | 31.2% |
| client/src | 149 | 22830 | 8.6% |
| server/scripts | 70 | 12498 | 4.7% |
| server/candidates | 118 | 9722 | 3.7% |
| client/tests | 87 | 9623 | 3.6% |
| scripts/review | 16 | 4067 | 1.5% |
| scripts/lib | 26 | 3932 | 1.5% |
| docs/review | 77 | 3855 | 1.5% |
| server/eval-state | 23 | 1357 | 0.5% |

## ② 超 300 行存量清单与棘轮对照

limit=300；SCAN_ROOTS 内超 300 行文件 **93 个**（存量 baseline 94 条）；**0 个新增越线**；最大单文件 1542 行。

| 路径 | 行数 | baseline ceiling | 状态 |
|---|---:|---:|---|
| server/src/services/agent/agent-loop.service.ts | 1542 | 1543 | 存量封顶 |
| server/src/services/eval/suites.ts | 1038 | 1039 | 存量封顶 |
| server/scripts/self-upgrade-loop.ts | 1010 | 1011 | 存量封顶 |
| server/scripts/task-self-upgrade.ts | 936 | 937 | 存量封顶 |
| server/src/services/tx/checkpoint.service.ts | 914 | 915 | 存量封顶 |
| scripts/lib/mutations.mjs | 869 | 870 | 存量封顶 |
| server/scripts/author-task.ts | 852 | 853 | 存量封顶 |
| server/tests/eval-suite.test.ts | 834 | 835 | 存量封顶 |
| server/src/services/rsi/rsi-bridge.service.ts | 832 | 833 | 存量封顶 |
| client/src/types/index.ts | 799 | 800 | 存量封顶 |
| client/src/components/kernel/RsiDashboardModal.tsx | 764 | 765 | 存量封顶 |
| scripts/review/scan-capabilities.mjs | 753 | 754 | 存量封顶 |
| server/src/services/tools/executor.service.ts | 753 | 754 | 存量封顶 |
| server/tests/sys-exec.test.ts | 723 | 724 | 存量封顶 |
| server/scripts/propose-gaps.ts | 661 | 662 | 存量封顶 |
| client/src/components/kernel/JudgePanelModal.tsx | 646 | 648 | 存量封顶 |
| server/src/providers/openai-compatible.adapter.ts | 634 | 710 | 存量封顶 |
| server/scripts/auto-adopt.ts | 628 | 629 | 存量封顶 |
| server/scripts/check-self-upgrade.mjs | 625 | 626 | 存量封顶 |
| server/src/services/model-sync/model-sync.service.ts | 623 | 673 | 存量封顶 |
| server/src/tools/builtin/sys-exec.policy.ts | 616 | 620 | 存量封顶 |
| client/src/components/product/AuditView.tsx | 611 | 617 | 存量封顶 |
| server/scripts/failure-attribution.ts | 585 | 586 | 存量封顶 |
| server/src/services/judge/judge.service.ts | 581 | 1149 | 存量封顶 |
| server/tests/checkpoint.service.test.ts | 572 | 573 | 存量封顶 |
| server/tests/post-sync-verify.unit.test.ts | 566 | 574 | 存量封顶 |
| scripts/review/cross-review.mjs | 560 | 562 | 存量封顶 |
| client/tests/rsi-dashboard.test.ts | 537 | 539 | 存量封顶 |
| client/src/components/settings/ModelMarket.tsx | 527 | 528 | 存量封顶 |
| server/src/services/skills/skill-library.service.ts | 519 | 520 | 存量封顶 |
| server/src/runtime.ts | 499 | 534 | 存量封顶 |
| server/tests/lesson-budget.test.ts | 499 | 508 | 存量封顶 |
| client/src/services/api-rsi.ts | 494 | 519 | 存量封顶 |
| client/src/lib/rsi-rules.ts | 491 | 492 | 存量封顶 |
| scripts/review/rules/logic-to-quality.mjs | 489 | 490 | 存量封顶 |
| server/tests/agent-loop-e2e.test.ts | 484 | 485 | 存量封顶 |
| server/src/services/judge/deep-assessor.ts | 480 | 481 | 存量封顶 |
| server/src/services/agent/approval.service.ts | 477 | 488 | 存量封顶 |
| server/tests/mcp-connector.test.ts | 474 | 475 | 存量封顶 |
| server/src/config/env.ts | 468 | 469 | 存量封顶 |
| server/src/services/eval/runner.ts | 450 | 451 | 存量封顶 |
| client/src/components/layout/ToolSkillModal.tsx | 445 | 446 | 存量封顶 |
| server/src/services/judge/tool-discipline.ts | 426 | 428 | 存量封顶 |
| client/src/components/settings/ProviderZone.tsx | 421 | 422 | 存量封顶 |
| server/tests/judge-semantic.test.ts | 420 | 422 | 存量封顶 |
| server/scripts/rsi/state.ts | 414 | 415 | 存量封顶 |
| client/src/components/settings/McpZone.tsx | 413 | 414 | 存量封顶 |
| server/src/services/judge/replay.ts | 410 | 411 | 存量封顶 |
| server/tests/context-manager.test.ts | 409 | 410 | 存量封顶 |
| client/src/components/product/ToolApprovalBar.tsx | 407 | 410 | 存量封顶 |
| scripts/assert-tool-registry-contract.mjs | 404 | 405 | 存量封顶 |
| server/tests/capability-registry.test.ts | 399 | 400 | 存量封顶 |
| server/src/services/rsi/ledger-verify.ts | 398 | 404 | 存量封顶 |
| server/tests/skill-library.service.test.ts | 398 | 399 | 存量封顶 |
| server/src/repositories/judge.repository.ts | 391 | 399 | 存量封顶 |
| server/src/services/agent/update.service.ts | 391 | 392 | 存量封顶 |
| server/src/services/judge/semantic.ts | 384 | 385 | 存量封顶 |
| server/tests/self-upgrade/project-instructions.test.ts | 384 | 385 | 存量封顶 |
| server/tests/approval-service.test.ts | 379 | 380 | 存量封顶 |
| server/src/controllers/judge.controller.ts | 378 | 379 | 存量封顶 |
| client/src/components/layout/SessionSidebar.tsx | 373 | 384 | 存量封顶 |
| server/scripts/loop-service.ts | 370 | 371 | 存量封顶 |
| server/src/services/rsi/change-domain.ts | 369 | 370 | 存量封顶 |
| server/tests/trial-resilience.test.ts | 368 | 369 | 存量封顶 |
| server/tests/executor.service.test.ts | 367 | 368 | 存量封顶 |
| server/src/services/agent/react-parser.ts | 365 | 366 | 存量封顶 |
| scripts/review/rules/quality-to-logic.mjs | 363 | 364 | 存量封顶 |
| server/tests/trace.service.test.ts | 362 | 363 | 存量封顶 |
| server/src/services/agent/run-state.service.ts | 356 | 357 | 存量封顶 |
| server/src/services/mcp/mcp-manager.service.ts | 355 | 358 | 存量封顶 |
| server/tests/cancel-signal.test.ts | 355 | 356 | 存量封顶 |
| server/src/tools/builtin/path-jail.ts | 354 | 357 | 存量封顶 |
| server/src/services/rsi/manifest-builder.ts | 353 | 393 | 存量封顶 |
| server/tests/accounting-integrity.test.ts | 352 | 353 | 存量封顶 |
| client/src/components/settings/ModelCapabilityPanel.tsx | 351 | 352 | 存量封顶 |
| client/src/services/api-judge.ts | 347 | 349 | 存量封顶 |
| server/tests/judge-replay.test.ts | 345 | 346 | 存量封顶 |
| server/src/services/capability/capability-registry.service.ts | 344 | 345 | 存量封顶 |
| server/src/tools/builtin/fs-write.tool.ts | 344 | 352 | 存量封顶 |
| client/src/components/product/AgentMessageItem.tsx | 342 | 349 | 存量封顶 |
| server/tests/slot-reasoner.test.ts | 336 | 348 | 存量封顶 |
| server/src/services/rsi/scheduler.service.ts | 333 | 334 | 存量封顶 |
| server/tests/review-facts-projection.test.ts | 333 | 334 | 存量封顶 |
| server/src/services/rsi/rules-contract.ts | 332 | 333 | 存量封顶 |
| server/tests/self-upgrade/dispatch-channel-fidelity.test.ts | 330 | 331 | 存量封顶 |
| client/tests/layout-states.test.ts | 326 | 327 | 存量封顶 |
| server/src/tools/builtin/expression-parser.ts | 326 | 333 | 存量封顶 |
| scripts/reanchor-baseline.mjs | 323 | 327 | 存量封顶 |
| client/src/stores/toolCallStore.ts | 321 | 326 | 存量封顶 |
| server/tests/output-governance.test.ts | 316 | 317 | 存量封顶 |
| client/src/components/product/ToolCallCard.tsx | 313 | 314 | 存量封顶 |
| server/src/services/judge/canary.ts | 312 | 313 | 存量封顶 |
| server/tests/tool-forge.test.ts | 305 | 306 | 存量封顶 |

## ③ 收敛触发条件（只读复检）

- 行数棘轮保持：`node scripts/check-file-size.mjs`（0 越线 = 无增长，非「无超 300 行文件」）。
- 结构债压缩：按上表行数降序择项拆分，不抬 `scripts/file-size-baseline.json`；压缩后重跑本脚本 `--check` 与四闸。
- 能力账本刷新（配合需求侧闭环②）：`npm run ledger:scan -- --json`。
- 需求侧缺口核销（配合 R143/R144）：`node scripts/check-demand-necessity.mjs --candidate=<json>`。
