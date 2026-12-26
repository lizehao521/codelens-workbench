# 轮 60 · gate 债务清债执行单（存量 X2L-cross-hotspot 热点：adapter 3 + executor 2 = 5 函数）

> **来源**：用户指令「基于当前结果，生成下一张 gate 债务清债执行单（X2L-cross-hotspot 5 中剩余的 2 处热点：adapter/executor =base）并交给 CodeLens 处理」。
> **基线**：轮 59 清债后 `--gate` exit 0（73 回归 / 0 阻断）；剩余风险①「存量 X2L 热点 2 处未清（adapter 3=base、executor 2=base：`parseUpstreamSSE`/`post`/`postOnce`/`executeOne`/`runAndRecord`）」。
> **复检**：`node scripts/review/gate-debt.mjs --reconcile --report <本轮 probe>` + `--snapshot`/`--history`。
> **完成定义**：adapter X2L 热点 3→**0**、executor 2→**0**（或按 v4 诊断合理分步，须 `--gate` 复读 X2L 计数明确下降）；全量绿；不遗留任务。
> **边界**：只清存量 X2L 热点（2 文件 5 函数）；未改已收口治理口径（R56-R59 台账/对账/覆盖度/历史快照/范围过滤/清债口径不动）；写范围含 `server/src` + `client/src`（轮 59 已扩展，client 走写前备份 + 唯一命中断言脚本口径）。

## 1. 事实（`round59-gate-probe.json` · X2L-cross-hotspot 全量 73 处 · 存量非阻断 P1）

| 文件 | 函数 | line | cyclomatic | lines | A（逻辑→质量） | B（质量→逻辑） |
|---|---|---|---|---|---|---|
| `server/src/providers/openai-compatible.adapter.ts` | `parseUpstreamSSE` | 271 | 15 | 114 | L2Q-empty-catch · L2Q-await-in-loop | Q2L-high-cyclomatic · Q2L-long-function |
| `server/src/providers/openai-compatible.adapter.ts` | `post` | 510 | 12 | 48 | L2Q-await-in-loop · L2Q-promise-catch-swallow | Q2L-non-null-assertion |
| `server/src/providers/openai-compatible.adapter.ts` | `postOnce` | 580 | 15 | 54 | L2Q-promise-catch-swallow | Q2L-long-line |
| `server/src/services/tools/executor.service.ts` | `executeOne` | 214 | 51 | 233 | L2Q-await-in-loop | Q2L-high-cyclomatic · Q2L-deep-nesting · Q2L-long-function · Q2L-boolean-chain · Q2L-long-line |
| `server/src/services/tools/executor.service.ts` | `runAndRecord` | 507 | 16 | 51 | L2Q-await-in-loop | Q2L-high-cyclomatic · Q2L-many-params · Q2L-boolean-chain · Q2L-long-line |

## 2. 执行单（5 函数 · 逐条）

### 2.1 adapter（3 函数 · 存量热点）
| # | 函数 | 修复方向 | 验收 |
|---|---|---|---|
| 1 | `parseUpstreamSSE`（114 行 · cyclomatic 15） | 消 B：长函数拆分 + 降 cyclomatic（抽解析子函数）；消 A：空 catch 补处理（若本轮 L2Q 已清则不重复） | `--gate` adapter hotspot 3→2 或 0 |
| 2 | `post`（48 行 · cyclomatic 12） | 消 A：await-in-loop / promise-catch-swallow 处理；消 B：non-null-assertion 收紧 | `--gate` adapter 计数下降 |
| 3 | `postOnce`（54 行 · cyclomatic 15） | 消 A：promise-catch-swallow 处理；消 B：长行拆分 | `--gate` adapter 计数下降 |

### 2.2 executor（2 函数 · 存量热点）
| # | 函数 | 修复方向 | 验收 |
|---|---|---|---|
| 4 | `executeOne`（233 行 · cyclomatic 51） | 消 B：降 cyclomatic（抽分支/状态机）+ 长函数拆分 + 深嵌套/布尔链/长行清理；消 A：await-in-loop 解耦 | `--gate` executor hotspot 2→1 或 0 |
| 5 | `runAndRecord`（51 行 · cyclomatic 16） | 消 A：await-in-loop；消 B：many-params 解耦 + 布尔链 + 长行 | `--gate` executor 计数下降 |

## 3. 复检与验收

1. **gate 复读**：`node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round60-gate-probe.json`（X2L 计数应下降；adapter/executor 热点 5→0 或明确下降）。
2. **对账**：`node scripts/review/gate-debt.mjs --reconcile --report docs/review/round60-gate-probe.json`（对照轮 59 73/0）。
3. **历史快照**：`node scripts/review/gate-debt.mjs --snapshot --report docs/review/round60-gate-probe.json`（追加第 4 份快照，趋势应继续下降或持平）。
4. **全量**：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round60-vitest.json`（cwd=server）+ client（`round60-client-vitest.json`）—— 修复不得引入新红。
5. **完成判定**：adapter 3→0 / executor 2→0（或 `--gate` 复读明确下降）；全量绿；**不遗留**（5 函数逐条有处置结论）。

## 4. 守护者复核（商汤小浣熊 · 独立复跑）

CodeLens 完成后，由守护者独立复跑：全量 vitest（server+client）→ typecheck/build → 静态门禁链（env/arch/棘轮/selfcheck）→ D4 体检 → check-protected → D4 重锚（若新增判据）→ 判据复跑 → 账本轮 60 段核对 → 主日志补录。守护者**不信模型读数**，全部独立复跑并逐字比对。

---

> 本执行单由商汤小浣熊立单（2026-12-25），交 CodeLens 执行（轮 60）。CodeLens 按 v4 协议诊断→立项→执行→验收完整闭环一轮；执行单为靶区主输入；修复是动作、复检是证据——每条修复须有复跑读数佐证。存量热点 = base 级（轮 59 已降到 base），本轮清的是**存量**（非新增），按「不豁免既有债」立场（R58 差距 16）仍需清，不照抄 DeepSource baseline 豁免模式。
