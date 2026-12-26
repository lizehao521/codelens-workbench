# 轮 62 · gate 债务清债执行单（存量 X2L-cross-hotspot 27 → 8 · 在范围内 19 处 → 0 · P1 非阻断）

> 主输入（靶区）：`docs/review/round61-gate-probe.json`（轮 61 终态：gate **70 回归 / 0 阻断** · X2L-cross-hotspot **27**）。
> 立单：商汤小浣熊（辅助方，2026-12-26）· 依据轮 61 收口剩余风险①「27 条 X2L 未清：protected 7 + desktop 1 + 在范围内 19（需 2b 重构级）」。
> 口径：X2L 判据（`scripts/review/cross-review.mjs:235-279`）——同函数区间同时命中 A（logic→quality）与 B（quality→logic）即热点（P1）；**消 A 或消 B 任一即不再是热点**；行号按函数区间首个命中。
> 用户指令：继续交给 codelens 下一轮：清剩余 19 条在范围内 X2L（checkpoint/model-sync/agent-loop 等，需 2b 重构级）（每期都授权 · 不遗留任务）。
> 本轮性质：**2b 重构级**（拆分/抽 helper/降复杂度），不再是轮 61 的最小等价改动；要求语义逐字不变 + 全量测试 + scoped 复扫 0 新回归。

## 靶区明细（19 处 · 19 文件 · 全部 P1）

| # | file:line | symbol | 复杂度 | A 侧 | B 侧 | 修复方向（消 A 或消 B 任一即不再是热点） |
|---|---|---|---|---|---|---|
| 1 | client/src/components/settings/DataZone.tsx:13 | DataZone | cyc=6 depth=1 lines=106 | L2Q-await-in-loop | Q2L-long-function | 消B:按阶段拆分（106 行 → <80） |
| 2 | client/src/stores/serverSessionStore.ts:68 | <anonymous> | cyc=1 depth=0 lines=193 | L2Q-await-in-loop | Q2L-long-function | 消B:按阶段拆分（193 行 IIFE → 拆 helper） |
| 3 | server/src/services/agent/agent-loop.service.ts:484 | runLoop | cyc=32 depth=4 lines=256 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function,Q2L-non-null-assertion,Q2L-long-line | 消B:抽 helper 降 cyc（32→<16）;提前 return 消嵌套;按阶段拆分;守卫替代 `!`;长行拆分 |
| 4 | server/src/services/agent/call-resolver.ts:60 | resolve | cyc=29 depth=5 lines=330 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function,Q2L-long-line | 消B:抽 helper 降 cyc（29→<16）;提前 return 消嵌套;按阶段拆分;长行拆分 |
| 5 | server/src/services/agent/native-channel.ts:34 | runNativeTurn | cyc=17 depth=5 lines=91 | L2Q-async-without-await | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function | 消A:去 async（无 await）;消B:抽 helper 降 cyc;提前 return 消嵌套 |
| 6 | server/src/services/agent/react-channel.ts:89 | runReactTurn | cyc=10 depth=4 lines=96 | L2Q-async-without-await | Q2L-deep-nesting,Q2L-long-function | 消A:去 async（无 await）;消B:提前 return 消嵌套;按阶段拆分 |
| 7 | server/src/services/fullstack-adapt/adapt-merge.service.ts:84 | merge | cyc=24 depth=2 lines=89 | L2Q-empty-catch,L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-duplicate-block | 消A:空 catch 补可审计留痕;消B:抽 helper 降 cyc;抽公共块 |
| 8 | server/src/services/governance/heldout-service.ts:209 | evaluateInner | cyc=22 depth=2 lines=60 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-boolean-chain | 消B:抽 helper 降 cyc（22→<16）;布尔链拆具名谓词 |
| 9 | server/src/services/model-sync/model-sync.service.ts:75 | fetchOnce | cyc=23 depth=4 lines=95 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function | 消B:抽 helper 降 cyc;提前 return 消嵌套;按阶段拆分 |
| 10 | server/src/services/model-sync/model-sync.service.ts:337 | probeProviderModels | cyc=16 depth=4 lines=55 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-deep-nesting | 消B:抽 helper 降 cyc（16→<16）;提前 return 消嵌套 |
| 11 | server/src/services/tx/checkpoint.service.ts:391 | capture | cyc=26 depth=2 lines=143 | L2Q-empty-catch,L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-long-function | 消A:空 catch 补可审计留痕;消B:抽 helper 降 cyc;按阶段拆分 |
| 12 | server/src/services/tx/checkpoint.service.ts:569 | restore | cyc=27 depth=3 lines=89 | L2Q-await-in-loop | Q2L-high-cyclomatic | 消B:抽 helper 降 cyc（27→<16） |
| 13 | server/src/services/tx/checkpoint.service.ts:703 | captureAfter | cyc=40 depth=3 lines=179 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-long-function,Q2L-boolean-chain | 消B:抽 helper 降 cyc（40→<16）;按阶段拆分;布尔链拆具名谓词 |
| 14 | server/src/services/tx/checkpoint.service.ts:1086 | walk | cyc=13 depth=5 lines=50 | L2Q-await-in-loop | Q2L-deep-nesting | 消B:提前 return / 抽 helper 消嵌套（depth 5→<4） |
| 15 | server/src/tools/builtin/agent-verify.tool.ts:183 | handler | cyc=21 depth=2 lines=106 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-long-function | 消B:抽 helper 降 cyc;按阶段拆分 |
| 16 | server/src/tools/builtin/fs-list.tool.ts:29 | handler | cyc=28 depth=4 lines=116 | L2Q-await-in-loop,L2Q-promise-catch-swallow | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function,Q2L-non-null-assertion | 消A:promise-catch 具名留痕;消B:抽 helper 降 cyc;提前 return 消嵌套;按阶段拆分;守卫替代 `!` |
| 17 | server/src/tools/builtin/http-request.tool.ts:64 | handler | cyc=53 depth=3 lines=180 | L2Q-empty-catch,L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-long-function,Q2L-non-null-assertion | 消A:空 catch 补可审计留痕;消B:抽 helper 降 cyc（53→<16，最大头）;按阶段拆分;守卫替代 `!` |
| 18 | server/src/tools/builtin/sandbox-walk.ts:142 | walkFiles | cyc=3 depth=1 lines=131 | L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-deep-nesting,Q2L-long-function | 消B:按阶段拆分（131 行）;抽 helper 消嵌套 |
| 19 | server/src/tools/builtin/tool-forge.tool.ts:210 | handler | cyc=27 depth=3 lines=153 | L2Q-empty-catch,L2Q-await-in-loop | Q2L-high-cyclomatic,Q2L-long-function | 消A:空 catch 补可审计留痕;消B:抽 helper 降 cyc;按阶段拆分 |

## 不可改边界（排除 8 条 · 不豁免只登记）

| # | file:line | symbol | 排除原因 |
|---|---|---|---|
| E1 | server/src/services/eval/suites.ts:1011 | promotedSuites | protected（D4 尺子，不可改） |
| E2 | server/src/services/judge/judge.deep-target.ts:73 | resolveDeepTarget | protected |
| E3 | server/src/services/judge/judge.deep.ts:20 | runDeep | protected |
| E4 | server/src/services/judge/judge.service.ts:325 | judgeDeep | protected |
| E5 | server/src/services/rsi/generation-evidence.test.ts:82 | <anonymous> | protected（判据文件） |
| E6 | server/src/services/rsi/rsi-bridge.service.ts:111 | compare | protected |
| E7 | server/src/services/rsi/rsi-bridge.service.ts:125 | _compare | protected |
| E8 | desktop/main.cjs:328 | createMainWindow | 写范围外（`desktop/` 不在写范围） |

**可达上限**：27 − 7（protected）− 1（desktop）= **19 可达**；本轮目标 = 19 → 0（X2L 全量 27 → 8）。

## 修复方向总则（2b 重构级）

1. **A 侧多为 `L2Q-await-in-loop`（语义必须）**：流式逐块读 / 重试 / 串行落盘，**不改并发语义**（不 Promise.all 化，避免行为变化）；主攻 **消 B**。
2. **消 B 手法**（逐函数选定，语义逐字不变）：
   - `Q2L-high-cyclomatic`（阈值 16）→ 抽 helper 降 cyc；`http-request.handler` cyc=53 是最大头（按 HTTP 方法/响应处理阶段拆 3-4 helper）。
   - `Q2L-long-function`（阈值 80 行）→ 按阶段拆分（prepare/execute/finalize），helper 命名语义化。
   - `Q2L-deep-nesting`（阈值 4）→ 提前 return / 抽 helper 消嵌套。
   - `Q2L-non-null-assertion` → 守卫替代 `!`（`?? ''` / `?.` / 去冗余 `!`）。
   - `Q2L-boolean-chain`（≥6 项）→ 拆具名谓词。
   - `Q2L-duplicate-block` → 抽公共块。
   - `Q2L-long-line`（>220）→ 拆行。
3. **消 A 可行处优先消 A**（更小改动）：
   - `L2Q-async-without-await`（native-channel:34 · react-channel:89）→ 去 `async`（返回类型保持 Promise 契约；若调用方依赖 Promise，改 `Promise.resolve().then`）。
   - `L2Q-empty-catch`（adapt-merge:84 · checkpoint:391 · http-request:64 · tool-forge:210）→ 补 `console.warn/debug` 摘要（不打印敏感值）。
   - `L2Q-promise-catch-swallow`（fs-list:29）→ 具名留痕，返回语义逐字保持。
4. **行数天花板是硬约束**（先跑 `node scripts/check-file-size.mjs` 看现状）：
   - `checkpoint.service.ts` 1434/1437（余 3）· `model-sync.service.ts` 670/673（余 3）· `agent-loop.service.ts` 1511/1543（余 32）· `mcp-manager` 357/358 · `path-jail` 355/357 · `context-manager.service` 299/300。
   - **拆分只能"减"不能"增"**：抽 helper 时新 helper 尽量留在同文件内（若越线则拆新模块并同步 import）；client 文件先查 slack。
5. **零新增判据文件**（本轮 0 新增判据；判据 = 既有全量 + scoped 复扫）；`scripts/` / `review-baseline.json` / `gate-debt.json` / `repro/manifest.json` / `.self-upgrade/` / `desktop/` 全部 0 改动。

## 闸三问（逐项）

- **每条单** → 判据 = scoped `--files` 复扫（该文件 X2L 1 → 0 + 对应规则下降）+ 全量 `--gate` 复读（回归不增 / 阻断 0）；闸门 = `cross-review --gate`（failOn P0/P1）+ 守护门禁链；账本 = `CAPABILITY-LEDGER.md` 轮 62 行 + `docs/review/round62-gate-probe.json`。
- **E1–E8** → 判据 = `check-protected` 0/19 命中（证明未触碰 protected/desktop）+ `reanchor --check` drift 0；闸门 = D4 体检；账本 = 本文件排除表 + 账本口径边界行。

## 验收判据（可测 · 全量）

| 项 | 判据 | 通过线 |
|---|---|---|
| scoped X2L | 19 文件 `--files` 复扫 | X2L **19 → 0**；逐文件 0 新回归 |
| 规则下降 | 对应规则计数 | Q2L-high-cyclomatic（相关函数）· Q2L-long-function · Q2L-deep-nesting · Q2L-non-null-assertion · Q2L-boolean-chain · Q2L-duplicate-block · Q2L-long-line · L2Q-empty-catch（4 处）· L2Q-promise-catch-swallow（1 处）· L2Q-async-without-await（2 处）逐项下降 |
| gate 全量 | `cross-review --gate` | **≤70 回归（新增 0）· 0 阻断** · exit 0 · X2L 27 → 8 |
| 全量测试 | server + client vitest | 4258 + 360 全绿（0 failed） |
| typecheck/build | server + client | exit 0 |
| 行数棘轮 | `check-file-size.mjs` | 1292/1292 达标 / 0 越线 |
| D4 | `reanchor-baseline.mjs --check` | 801/801；drift 0 / missing 0 / added 0 |
| protected | `check-protected.mjs <19 文件>` | 0/19 命中 |
| 账本 | `CAPABILITY-LEDGER.md` | 轮 62 段（头部 / 全量行 / §4 R62 行 / §6 段） |
| 主日志 | `RSI-REVIEW-LOG-NEW.md` | 轮 62 收口节 + 守护确认段 |

## 交付物

- 收口正文：`docs/review/round62-gate-debt-clearing.md`（或同义名）
- 探针/测试：`docs/review/round62-gate-probe.json` · `round62-vitest.json` · `round62-client-vitest.json`
- 账本：`CAPABILITY-LEDGER.md` 轮 62 段
- 备份：`codelens-run/backups/` 时间戳 `.bak`（每文件写前）
