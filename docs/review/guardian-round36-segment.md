## 轮 36 守护者独立复验确认段（guardian 复验段 · 受管运行时独立复跑 · 结论：通过）

> 守护者（商汤小浣熊）对轮 36 四拍闭环做独立复验：模型数据（507 文件 / 1548 suites / 3997 用例全绿）不作为守护证据，全部以受管 node / 受管 Python 独立复跑（进程与模型分离）。另查明轮 36 驱动收尾落盘缺口（round36-token-governance.md / 主日志轮 36 节 / 账本轮 36 更新 / 辅助脚本清理均未由模型执行）→ 守护者补做全部落盘。

| # | 复验项 | 命令（受管） | 结果 | 判定 |
|---|---|---|---|---|
| 1 | typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 通过 |
| 2 | build | `tsc`（cwd=server）+ `scripts/build-hash.mjs`（根） | 0 错；buildHash `unknown-1798020795113`（10:13:15.112Z） | 通过 |
| 3 | 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/guardian-round36-vitest.json`（cwd=server） | **507 文件 / 1548 suites / 3997 用例 / failed 0 / pending 0** | 通过 |
| 4 | env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 85=85，独立读取键 1 | 通过 |
| 5 | 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 通过 |
| 6 | 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1239/1239 达标 / 0 越线（存量豁免 91） | 通过 |
| 7 | D4 独立复现 | 受管 Python `docs/review/guardian-d4-r25.py`（snapshotProtected + analyze 同口径独立实现） | baseline 749 / current 752 / drift 0 / missing 0 / added 3（三新判据；首次扫描含 `tests/self-upgrade/fixtures/.mode-fail`（测试瞬时临时文件，已消失）→ 复跑收敛 added 3） | 通过 |
| 8 | check-protected | `node scripts/review/check-protected.mjs`（7 路径 = 本轮改动文件全集） | **0/7 命中 protected**（baseline 749） | 通过 |
| 9 | 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（exports 1170 / dead 3 全 protected / CLI 73 / targets 464 / endpoints 105 unref 36） | 通过 |
| 10 | 源码核对 | 受管 node 读 4 文件关键行 | token-estimator.ts（170 applyContextBudget 签名 / 195·201 两处 `estimateMessagesTokens(messages, options.tools)`）+ context-manager.service.ts（186 `applyContextBudget(messages, hardLimit, { tools })`）+ agent-loop.service.ts（1161 partial 分支同行 `noteTurnTokens` / 1543 行零净增）+ executor.service.ts（202 `executeOne.catch → refundForTool + rethrow` / 753 行零净增；203 既有 R35-C3）全部命中 | 通过 |
| 11 | 新增判据核对 | 受管 node 读 3 判据文件 + 断言内容逐条核对 | context-budget-tools 6 例（不传 tools 旧口径一致 / 传 tools 同口径 / 超大 tools 如实 > limit / buildView overBudget 真 / tools 很小不误判 / 瘦身后口径含 tools）+ token-velocity-partial-usage 2 例（e2e hang+abort → partialUsage 采样 [130,562] → open / 静态护栏 noteTurnTokens）+ governance-budget-throw-refund 1 例（审批抛错 → executeBatch reject 语义不变 + usage 归零）= **9 例** | 通过 |
| 12 | 账本验证 | 受管 node 读回 `CAPABILITY-LEDGER.md`（133 行，守护者补落盘） | §1 治理层行（R36-C2 partialUsage 采样 + R36-C3 抛错退款 + 判据清单 R36 三判据 6+2+1）+ §4 读数（507 文件 · 3997 用例 / 1239 达标 / check-protected 轮 36 7 路径 0/7（baseline 749）/ reanchor 749→752 added 3）+ §5 轮 36 段（R36-C1..C4）+ §6 token 计量维护（R36-C1 硬限透传 tools）+ 治理预算维护（R36-C2·C3） | 通过 |

**守护结论**：轮 36 四拍闭环完整；十二项独立复验全绿；D4 drift 0 / missing 0 / added 3（全为新增判据，用户「每期都授权」→ 由 guardian 执行 `--apply`）；check-protected 0/7；模型数据（507 文件 / 1548 suites / 3997 用例，与轮 35 基线 504/3988 相比 +3 文件 / +9 用例）与守护者复跑一致；驱动收尾落盘缺口已由守护者补齐（round36-token-governance.md / 主日志轮 36 节 / 账本轮 36 更新 / 辅助脚本清理）。**轮 36 守护确认通过。**

---

## D4 基线重锚执行记录（轮 36 · 用户「每期都授权」· 守护者执行）

- **执行命令**：`node scripts/reanchor-baseline.mjs --apply --reason="轮 36：新增 3 判据纳入 protected（context-budget-tools / token-velocity-partial-usage / governance-budget-throw-refund）"`
- **前置核对**（守护者独立复现 + `--check`）：drift 0 / missing 0 / added 3（全为新增判据文件）→ 满足自动重锚条件。
- **执行结果**：基线 **749 → 752**（added 纳入 3 / drift 重锚 0）；写前备份 `.self-upgrade/baseline.json.bak.2026-12-23T10-24-53-580Z`；审计行追加（`baseline-audit.jsonl`）。
- **重锚后收敛**（`--check` 复跑）：基线 752 / 现扫 752 / drift 0 / missing 0 / added 0。
