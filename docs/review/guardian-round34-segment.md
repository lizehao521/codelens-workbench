
---

## 轮 34 守护者独立复验确认段（guardian · 2026-12-23）

> 守护者（商汤小浣熊）独立复验轮 34 闭环，全部使用受管 node / 受管 Python 复跑；模型数据不作为守护证据。

| # | 独立复验项 | 守护者实跑 | 结果 |
|---|---|---|---|
| 1 | typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | PASS（0 错） |
| 2 | build | `node node_modules/typescript/bin/tsc` + `node ../scripts/build-hash.mjs`（cwd=server） | PASS（exit 0；buildHash `unknown-1798014396020` @08:26:36Z） |
| 3 | 全量测试（独立复跑，cwd=server） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/guardian-round34-vitest.json` | **500 文件 / 1530 suites / 3969 用例全绿**（failed 0 / pending 0） |
| 4 | env 文档闸 | `node scripts/assert-env-docs.mjs` | PASS（**85=85**，独立读取键 1） |
| 5 | 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） |
| 6 | 行数棘轮 | `node scripts/check-file-size.mjs` | 1232/1232 达标 / 0 越线（豁免 91） |
| 7 | 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; endpoints=105;unref=36; exports=1167;dead=3） |
| 8 | D4 独立复现 | 受管 Python `docs/review/guardian-d4-r25.py`（复现 snapshotProtected + analyze） | baseline 742 / 现扫 745；drift 0 / missing 0 / **added 3**（ledger-eviction / prereserve / denial-mapping） |
| 9 | check-protected | `node scripts/review/check-protected.mjs`（**9 路径** = 本轮改动文件全集） | **0/9 命中 protected**（baseline 742） |
| 10 | 源码核对 | 读回 6 个改动文件 | `touchedAt` 七处续期 + `pruneIdle`（budget-authority.ts）/ `BUDGET_LEDGER_IDLE_TTL_MS`（session-governance.ts）/ `reserveForTool` + `budgetDeniedOutcome` 预扣被拒不执行（executor.service.ts）/ `kind`/`code` 映射 + 四分支观察语（call-resolver.ts:239-240/276-278）/ `deniedKind`/`deniedCode`（approval.service.ts）/ `GatewayVerdict` 补 `CONTRACT_DENIED`（security-gateway.ts）/ 删 `isExhausted`/`usageRatio`/`DEGRADE_RATIO` 未用导入 全部命中 |
| 11 | 新增判据核对 | 读回 3 判据文件 | ledger-eviction **5 例** + prereserve **4 例** + denial-mapping **3 例**（= 12 用例） |
| 12 | 账本验证 | 读回 `CAPABILITY-LEDGER.md`（129 行） | §1 治理层行「契约面 + 预算面（执行前原子预扣）已启用（默认关）/ 账本空闲 TTL 24h 淘汰 / 策略拒绝统一 security / 熔断、委托面休眠」+ §4 读数（1167 导出 / check-protected 轮 34 9 路径 0/9 / 500·3969 / 1232 / 重锚 742→745 added 3）+ §5 轮 34 段（治理预算面收口 R34-C1..C5）+ §6 唯一结算点（不得回退到执行后 reserve）+ 裁决登记（轮 22-34 复核维持）全部命中 |

**守护结论**：轮 34 四拍闭环完整；十二项独立复验全绿；D4 drift 0 / added 3（全为新增判据）；check-protected 0/9；模型数据（500 文件 / 1530 suites / 3969 用例，与轮 33 基线 497/3957 相比 +3 文件 / +12 用例）与守护者复跑一致。**轮 34 守护确认通过。**

> 备注：守护者首两次全量复跑因命令环境（根级发现 client/tests 混入、`--root server` 未改进程 cwd）出现 238/37 例环境性失败；改用 `cd server`（进程 cwd=server，与模型同环境）后 500/1530/3969 全绿，与模型一致。结论以 `cd server` 复跑为准。

---

## D4 基线重锚执行记录（轮 34 · 用户「每期都授权」· 守护者执行）

- **执行命令**：`node scripts/reanchor-baseline.mjs --apply --reason="轮 34：新增 3 判据纳入 protected（governance-budget-ledger-eviction / governance-budget-prereserve / governance-denial-mapping）"`
- **前置核对**（守护者独立复现 + `--check`）：drift 0 / missing 0 / added 3（全为新增判据文件）→ 满足自动重锚条件。
- **执行结果**：基线 **742 → 745**（added 纳入 3 / drift 重锚 0）；写前备份 `.self-upgrade/baseline.json.bak.2026-12-23T08-44-17-096Z`；审计行 `reanchor-mxzvz9sc-jrnc`（before 742 / after 745，protectedDelta 3，hashDelta 3，anomaly false）。
- **重锚后收敛**（`--check` 复跑）：基线 745 / 现扫 745 / drift 0 / missing 0 / added 0。
