# 轮 59 · gate 债务清债执行单（L2Q-empty-catch 11 → X2L-cross-hotspot 5 · P1 阻断 16 清零）

> **来源**：用户指令「把 gate 债务 91/16（L2Q-empty-catch 11 → X2L-cross-hotspot 5）立清债执行单，交给 CodeLens 处理」。
> **台账**：`docs/review/gate-debt.json`（R56-C2 建立；R58-C2 历史快照 `gate-debt-history/` 2 份 · trend Δ0/0，R55-58 四轮读数一致 91/16）。
> **复检**：`node scripts/review/gate-debt.mjs --reconcile --report <本轮 probe>`（0/0/0/0 = 未降；有漂移 exit 1）。
> **完成定义**：P1 blocking **16 → 0**（至少 P1 清零；若按 v4 诊断合理分步，须 `--gate` 复读 delta 明确下降）；全量测试绿；不遗留任务。
> **边界**：CodeLens 是执行 Agent（可改码），但 v4「诊断/修复分离」对复现判据保留——**本执行单只清 gate 债务**（改 `server/src` / `client/src` 修复 L2Q-empty-catch / X2L-cross-hotspot），不改已收口治理口径（R56-R58 台账/对账/覆盖度/历史快照口径不动）。

## 1. 事实（`gate-debt.json` · schema codelens-gate-debt/v1）

| 项 | 读数 |
|---|---|
| totals | **91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55） |
| blocking 组成 | **L2Q-empty-catch 11** + **X2L-cross-hotspot 5** = 16 |
| P1 根因 | L2Q-empty-catch：**空 catch 块**（异常被静默吞）· X2L-cross-hotspot：**跨文件热点**（同一文件多规则聚集） |
| 已立判据 | 复现判据 12 条（全 `L2Q-empty-catch` · still-red 12 / drifted 0）· 覆盖度 coverable 11/16 · 可盖覆盖 2/11 |

## 2. 执行单（16 条 P1 阻断 · 逐条）

### 2.1 L2Q-empty-catch（11 条 · P1 · 空 catch 补处理，不静默吞）

| # | 文件 | base | now | delta |
|---|---|---|---|---|
| 1 | `client/src/components/product/ComposerToolbar.tsx` | 0 | 1 | +1 |
| 2 | `client/src/lib/device-store.ts` | 4 | 5 | +1 |
| 3 | `server/src/merged-entry.ts` | 0 | 1 | +1 |
| 4 | `server/src/services/agent/final-answer-verdict.e2e.test.ts` | 0 | 1 | +1 |
| 5 | `server/src/services/agent/stale-run-sweeper.ts` | 0 | 1 | +1 |
| 6 | `server/src/services/agent/tool-batch-deadline.ts` | 0 | 1 | +1 |
| 7 | `server/src/services/agent/write-occupancy.e2e.test.ts` | 0 | 1 | +1 |
| 8 | `server/src/services/mcp/mcp-capabilities.ts` | 0 | 3 | +3 |
| 9 | `server/src/services/tools/executor.service.ts` | 0 | 1 | +1 |
| 10 | `server/src/tools/builtin/exec-cmd-shim.ts` | 0 | 1 | +1 |
| 11 | `server/src/tools/builtin/path-jail.ts` | 0 | 2 | +2 |

**修复方向**：catch 块补处理（至少记录日志/错误上下文/注释，明确不静默吞；若确属可忽略错误，须留可审计痕迹，不得空 `catch {}`）。修复后复跑 `cross-review --gate`（L2Q-empty-catch 计数应下降）。

### 2.2 X2L-cross-hotspot（5 条 · P1 · 跨文件热点解耦/分拆）

| # | 文件 | base | now | delta |
|---|---|---|---|---|
| 1 | `server/src/providers/openai-compatible.adapter.ts` | 3 | 4 | +1 |
| 2 | `server/src/services/agent/tool-batch-deadline.ts` | 0 | 1 | +1 |
| 3 | `server/src/services/memory/memory-consolidation.ts` | 0 | 1 | +1 |
| 4 | `server/src/services/tools/executor.service.ts` | 2 | 3 | +1 |
| 5 | `server/src/tools/builtin/dangling-link-guard.ts` | 0 | 1 | +1 |

**修复方向**：跨热点 = 同一文件多规则聚集（复杂度/长行/布尔链/深嵌套等并发）→ 解耦/分拆（抽函数/模块化/降复杂度），降低热点集中。修复后复跑 `cross-review --gate`（X2L-cross-hotspot 计数应下降）。

## 3. 复检与验收

1. **判据复跑**：`node scripts/review/repro-test.mjs --verify`（12 条 still-red → 修复后应出现 `fixed`；`drifted` 不销账，须人工确认）。
2. **gate 复读**：`node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round59-gate-probe.json`（P1 阻断 16 → 0 或明确下降；`--gate` exit 1 → 0 或下降）。
3. **对账**：`node scripts/review/gate-debt.mjs --reconcile --report docs/review/round59-gate-probe.json`（对照 R56 台账 91/16：delta 下降即清债生效）。
4. **历史快照**：`node scripts/review/gate-debt.mjs --snapshot --report docs/review/round59-gate-probe.json`（追加第 3 份快照，趋势应显示下降）。
5. **全量**：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round59-vitest.json`（cwd=server）—— 修复不得引入新红。
6. **完成判定**：P1 blocking 16 → 0；`--reconcile` 确认 delta 下降；全量绿；**不遗留**（16 条逐条有处置结论）。

## 4. 守护者复核（商汤小浣熊 · 独立复跑）

CodeLens 完成后，由守护者独立复跑：全量 vitest → typecheck/build → 静态门禁链（env/arch/棘轮/selfcheck）→ D4 体检 → check-protected → D4 重锚（若新增判据）→ 判据复跑 → 账本轮 59 段核对 → 主日志补录。守护者**不信模型读数**，全部独立复跑并逐字比对。

---

> 本执行单由商汤小浣熊立单（2026-12-24），交 CodeLens 执行。CodeLens 按 v4 协议诊断→立项→执行→验收完整闭环一轮（轮 59），执行单为靶区主输入；执行中若发现 gate 债务口径本身有误（如误报），可诊断登记但不豁免（不照抄 DeepSource baseline 模式，R58 差距 16 立场）。
