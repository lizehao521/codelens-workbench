
---

## 轮 33 守护者独立复验确认段（guardian · 2026-12-23）

> 守护者（商汤小浣熊）独立复验轮 33 闭环，全部使用受管 node / 受管 Python 复跑；模型数据不作为守护证据。

| # | 独立复验项 | 守护者实跑 | 结果 |
|---|---|---|---|
| 1 | typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | PASS（0 错） |
| 2 | build | `node node_modules/typescript/bin/tsc` + `node ../scripts/build-hash.mjs`（cwd=server） | PASS（exit 0；buildHash `unknown-1798011646095` @07:40:46Z） |
| 3 | 全量测试（独立复跑） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/guardian-round33-vitest.json` | **497 文件 / 1522 suites / 3957 用例全绿**（failed 0 / pending 0） |
| 4 | env 文档闸 | `node scripts/assert-env-docs.mjs` | PASS（**85=85**，独立读取键 1） |
| 5 | 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） |
| 6 | 行数棘轮 | `node scripts/check-file-size.mjs` | 1229/1229 达标 / 0 越线（豁免 91） |
| 7 | 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; endpoints=105;unref=36; exports=1166;dead=3; codeRefs=1） |
| 8 | D4 独立复现 | 受管 Python `docs/review/guardian-d4-r25.py`（复现 snapshotProtected + analyze） | baseline 740 / 现扫 742；drift 0 / missing 0 / **added 2**（governance-budget-enablement / token-accounting-rewind） |
| 9 | check-protected | `node scripts/review/check-protected.mjs`（**11 路径** = 本轮改动文件全集） | **0/11 命中 protected**（baseline 740） |
| 10 | 源码核对 | 读回 9 个改动文件 | `GOVERNANCE_BUDGET_ENABLED`（env.ts:127/266/437 + README.md:106）/ `DEFAULT_SESSION_BUDGET`+`ensureSessionBudget`（session-governance.ts:22/34/41，幂等 issueBudget）/ `prepareRun` 接线（run-assembly.ts:74/84/122）/ `ExecutorBase` Pick（run-services.ts:23）/ `ExecutorDeps.budgetAuthority` + `executeBatch` 每 outcome 后 `reserve`（executor.service.ts:27/82/198）/ `deleteAfter` → `{removed,tokens}`（message.repository.ts:211）/ `bumpCounters` 夹取（session.repository.ts:164）/ 回退点同行（agent-loop.service.ts:451 `bumpCounters(-rewound.removed,-rewound.tokens)`）全部命中 |
| 11 | 新增判据核对 | 读回 2 判据文件 | governance-budget-enablement **5 例**（开关默认 / ensureSessionBudget 三态+幂等 / prepareRun on-off / 执行后 usage 累加 / 耗尽 BUDGET_DENIED）+ token-accounting-rewind **2 例**（`{removed,tokens}`+夹取 / e2e resume 对账 7≠5→5） |
| 12 | 账本验证 | 读回 `CAPABILITY-LEDGER.md`（127 行） | §1 治理层行「契约面 + 预算面（执行结算）已启用（默认关）/ 熔断、委托面休眠」+ §4 读数（1166 导出 / check-protected 轮 33 11 路径 0/11 / 497·3957 / 1229 / 重锚 740→742 added 2）+ §5 轮 33 段 + §6 消息计数维护（回退亦回落）+ 治理预算启用维护 + 裁决登记（D-02 契约面+预算面执行结算均已启用）全部命中 |

**守护结论**：轮 33 四拍闭环完整；十二项独立复验全绿；D4 drift 0 / added 2（全为新增判据）；check-protected 0/11；模型数据（497 文件 / 1522 suites / 3957 用例，与轮 32 基线 495/3950 相比 +2 文件 / +7 用例）与守护者复跑一致。**轮 33 守护确认通过。**

---

## D4 基线重锚执行记录（轮 33 · 用户「每期都授权」· 守护者执行）

- **执行命令**：`node scripts/reanchor-baseline.mjs --apply --reason="轮 33：新增 2 判据纳入 protected（governance-budget-enablement / token-accounting-rewind）"`
- **前置核对**（守护者独立复现 + `--check`）：drift 0 / missing 0 / added 2（全为新增判据文件 `tests/governance-budget-enablement.test.ts`、`tests/token-accounting-rewind.test.ts`）→ 满足自动重锚条件。
- **执行结果**：基线 **740 → 742**（added 纳入 2 / drift 重锚 0）；写前备份 `.self-upgrade/baseline.json.bak.2026-12-23T07-51-25-985Z`；审计行 `reanchor-mxzu3axy-36fi`（before 740 / after 742，protectedDelta 2，hashDelta 2，anomaly false）。
- **重锚后收敛**（`--check` 复跑）：基线 742 / 现扫 742 / drift 0 / missing 0 / added 0。
