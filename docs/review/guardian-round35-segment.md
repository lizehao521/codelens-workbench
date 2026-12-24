## 轮 35 守护者独立复验确认段（guardian 复验段 · 受管运行时独立复跑 · 结论：通过）

> 守护者（商汤小浣熊）对轮 35 四拍闭环做独立复验：模型数据（504 文件 / 1541 suites / 3988 用例全绿）不作为守护证据，全部以受管 node / 受管 Python 独立复跑（进程与模型分离）。

| # | 复验项 | 命令（受管） | 结果 | 判定 |
|---|---|---|---|---|
| 1 | typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 通过 |
| 2 | build | `tsc`（cwd=server）+ `scripts/build-hash.mjs`（根） | 0 错；buildHash `unknown-1798019054539`（09:44:14.538Z） | 通过 |
| 3 | 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/guardian-round35-vitest.json`（cwd=server） | **504 文件 / 1541 suites / 3988 用例 / failed 0 / pending 0** | 通过 |
| 4 | env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 85=85，独立读取键 1 | 通过 |
| 5 | 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 通过 |
| 6 | 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1236/1236 达标 / 0 越线（存量豁免 91） | 通过 |
| 7 | D4 独立复现 | 受管 Python `docs/review/guardian-d4-r25.py`（snapshotProtected + analyze 同口径独立实现） | baseline 745 / current 749 / drift 0 / missing 0 / added 4（四新判据） | 通过 |
| 8 | check-protected | `node scripts/review/check-protected.mjs`（11 路径 = 本轮改动文件全集） | **0/11 命中 protected**（baseline 745） | 通过 |
| 9 | 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（exports 1170 / dead 3 全 protected / CLI 73 / targets 464 / endpoints 105 unref 36） | 通过 |
| 10 | 源码核对 | 受管 node 读 7 文件关键行 | budget-authority.ts（25-27 常量 / 93 recordVelocity opts / 108 noteTurnTokens / 114 高消耗线 / 169 refundForTool / 19 isValidRequest）+ session-governance.ts（50 probe）+ agent-loop.service.ts（413 三字段补传 / 1181 noteTurnTokens 同行采样 / 1543 行）+ executor.service.ts（94 notExecuted / 203 refund 调用 / 302 revise_failed / 363 skipped / 496 reject）+ context-manager.service.ts（41 bumpCounters? / 282 bumpCounters(1,summaryTokens) / 293 行）+ run-services.ts（92/94/97 透传）+ run-assembly.ts（38 'sessions' / 110 接线）全部命中 | 通过 |
| 11 | 新增判据核对 | 受管 node 读 4 判据文件 + 断言内容逐条核对 | velocity-breaker 9 例（窗口 4 / 高消耗 10% / 样本 <2 / strict > / 滑动窗 / gateway BUDGET_DENIED(circuit_open) / recordVelocity 缺省 0.5·100 / probe 冷却闭合 / ensureSessionBudget 生产调用点 / e2e 熔断拒）+ authority-passthrough 2 例（开关开 e2e hasContract·hasBudget·usage.toolCalls=1 / 关全 false + 静态护栏）+ prereserve-refund 4 例（未签发 null·false 不建账本 / 夹取到 0 / NaN 非法 fail-closed / reject·expired·revise_failed → notExecuted 退 / 真失败不退 / 成功计 1 / 预算拒不重复扣）+ compaction-summary 4 例（bumpCounters(1,summaryTokens) 同口径 / 保真失败不调 / 缺省不抛 / buildContextManager 透传 / run-assembly 静态护栏）= **19 例** | 通过 |
| 12 | 账本验证 | 受管 node 读回 `CAPABILITY-LEDGER.md`（130 行） | §1 治理层行（R35-C2 装配补传 / R35-C1 熔断接线 / R35-C3 未执行退回 + 自用证据 R35 三判据 9+2+4 + 状态「契约面 + 预算面（预扣 + 熔断 + 退款）已启用（默认关）/ 委托面休眠」）+ §4 读数（504 文件 · 3988 用例 / 1236 达标 / check-protected 轮 35 11 路径 0/11（baseline 745）/ reanchor 745→749 added 4）+ §5 轮 35 段（R35-C1..C5）+ §6 维护（消息计数补 R35-C4 / 治理预算启用维护补 R35-C1·C2·C3） | 通过 |

**守护结论**：轮 35 四拍闭环完整；十二项独立复验全绿；D4 drift 0 / missing 0 / added 4（全为新增判据，用户「每期都授权」→ 由 guardian 执行 `--apply`）；check-protected 0/11；模型数据（504 文件 / 1541 suites / 3988 用例，与轮 34 基线 500/3969 相比 +4 文件 / +19 用例）与守护者复跑一致。**轮 35 守护确认通过。**

---

## D4 基线重锚执行记录（轮 35 · 用户「每期都授权」· 守护者执行）

- **执行命令**：`node scripts/reanchor-baseline.mjs --apply --reason="轮 35：新增 4 判据纳入 protected（governance-budget-velocity-breaker / governance-authority-passthrough / governance-budget-prereserve-refund / token-accounting-compaction-summary）"`
- **前置核对**（守护者独立复现 + `--check`）：drift 0 / missing 0 / added 4（全为新增判据文件）→ 满足自动重锚条件。
- **执行结果**：基线 **745 → 749**（added 纳入 4 / drift 重锚 0）；写前备份 `.self-upgrade/baseline.json.bak.2026-12-23T09-50-48-722Z`；审计行追加（`baseline-audit.jsonl`）。
- **重锚后收敛**（`--check` 复跑）：基线 749 / 现扫 749 / drift 0 / missing 0 / added 0。
