# 轮 61 · gate 债务清债执行单（存量 X2L-cross-hotspot 68 处 → 0 · P1 非阻断）

> 主输入（靶区）：`docs/review/round60-gate-probe.json`（轮 60 终态：gate 71 回归 / 0 阻断 · X2L-cross-hotspot **68**）。
> 立单：商汤小浣熊（辅助方，2026-12-25）· 依据轮 60 收口剩余风险①「存量 X2L 68 处（散 56 文件）—— 清债另立单继续排队，不豁免」。
> 口径：X2L 判据（cross-review.mjs:235-279）——同函数区间同时命中 A（logic→quality）与 B（quality→logic）即热点（P1）；**消 A 或消 B 任一即不再是热点**；行号按函数区间首个命中。
> 用户指令：剩余交给 codelens（每期都授权 · 不遗留任务）。

## 靶区明细（68 处 · 56 文件）

| # | file:line | symbol | 复杂度 | 修复方向（消 A 或消 B 任一即不再是热点） |
|---|---|---|---|---|
| 1 | client/src/components/layout/AppShell.tsx:27 | AppShell | cyc=6 depth=1 lines=131 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:按阶段拆分 |
| 2 | client/src/components/product/AgentWorkbench.tsx:76 | AgentWorkbench | cyc=9 depth=2 lines=212 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:按阶段拆分 |
| 3 | client/src/components/product/ToolApprovalBar.tsx:46 | ToolApprovalBar | cyc=41 depth=1 lines=326 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 4 | client/src/components/settings/DataZone.tsx:13 | DataZone | cyc=6 depth=1 lines=106 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:按阶段拆分 |
| 5 | client/src/components/settings/ModelMarket.tsx:203 | FilterPanel | cyc=15 depth=1 lines=150 | 消A:parseInt 补 radix ／ 消B:按阶段拆分;布尔链拆具名谓词 |
| 6 | client/src/components/settings/ProviderZone.tsx:95 | ProviderZone | cyc=29 depth=3 lines=327 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 7 | client/src/services/api-rsi.ts:476 | planRsiDomain | cyc=9 depth=1 lines=18 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:布尔链拆具名谓词;长行拆分 |
| 8 | client/src/stores/serverSessionStore.ts:68 | <anonymous> | cyc=1 depth=0 lines=193 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:按阶段拆分 |
| 9 | desktop/main.cjs:328 | createMainWindow | cyc=3 depth=1 lines=99 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:按阶段拆分 |
| 10 | server/src/controllers/rsi-apply.controller.ts:156 | applyPatch | cyc=14 depth=3 lines=110 | 消A:空 catch 补可审计留痕 ／ 消B:按阶段拆分 |
| 11 | server/src/controllers/rsi-reflection.controller.ts:80 | getFailedRuns | cyc=4 depth=2 lines=39 | 消A:去 async 或补 await ／ 消B:抽公共块 |
| 12 | server/src/providers/probe-tool-support.ts:71 | runToolSupportProbe | cyc=17 depth=3 lines=77 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度 |
| 13 | server/src/providers/rate-limit.ts:118 | withLock | cyc=12 depth=4 lines=51 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:提前 return / 抽 helper 消嵌套 |
| 14 | server/src/services/agent/agent-finish.ts:65 | finishRun | cyc=23 depth=3 lines=114 | 消A:去 async 或补 await;.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 15 | server/src/services/agent/agent-loop.service.ts:484 | runLoop | cyc=32 depth=4 lines=256 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分;守卫替代 `!`;长行拆分 |
| 16 | server/src/services/agent/agent-loop.service.ts:776 | executeToolRound | cyc=35 depth=3 lines=234 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分 |
| 17 | server/src/services/agent/call-resolver.ts:60 | resolve | cyc=29 depth=5 lines=330 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分;长行拆分 |
| 18 | server/src/services/agent/context-manager.service.test.ts:89 | <anonymous> | cyc=1 depth=0 lines=26 | 消A:去 async 或补 await ／ 消B:补类型/断言;守卫替代 `!` |
| 19 | server/src/services/agent/context-manager.service.test.ts:116 | <anonymous> | cyc=1 depth=0 lines=24 | 消A:去 async 或补 await ／ 消B:补类型/断言 |
| 20 | server/src/services/agent/context-manager.service.test.ts:141 | <anonymous> | cyc=1 depth=0 lines=15 | 消A:去 async 或补 await ／ 消B:补类型/断言 |
| 21 | server/src/services/agent/context-manager.service.ts:224 | compact | cyc=13 depth=2 lines=68 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:守卫替代 `!`;长行拆分 |
| 22 | server/src/services/agent/native-channel.ts:34 | runNativeTurn | cyc=17 depth=5 lines=91 | 消A:去 async 或补 await ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 23 | server/src/services/agent/policy-diff.ts:29 | diffPolicyVersions | cyc=9 depth=2 lines=19 | 消A:sort 补 comparator ／ 消B:守卫替代 `!` |
| 24 | server/src/services/agent/react-channel.ts:89 | runReactTurn | cyc=10 depth=4 lines=96 | 消A:去 async 或补 await ／ 消B:提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 25 | server/src/services/code-review/dimension-checkers/security-pattern.checker.ts:61 | checkSecurityPattern | cyc=9 depth=3 lines=26 | 消A:去 async 或补 await ／ 消B:守卫替代 `!` |
| 26 | server/src/services/code-review/review.service.ts:71 | review | cyc=15 depth=4 lines=60 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:提前 return / 抽 helper 消嵌套;守卫替代 `!` |
| 27 | server/src/services/eval/suites.ts:1011 | promotedSuites | cyc=10 depth=2 lines=23 | 消A:空 catch 补可审计留痕 ／ 消B:布尔链拆具名谓词 |
| 28 | server/src/services/fullstack-adapt/adapt-merge.service.ts:84 | merge | cyc=24 depth=2 lines=89 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;抽公共块 |
| 29 | server/src/services/governance/heldout-service.ts:209 | evaluateInner | cyc=22 depth=2 lines=60 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;布尔链拆具名谓词 |
| 30 | server/src/services/governance/monotonic-gate.ts:205 | createMonotonicApplyHookFromJudgeRepo | cyc=5 depth=1 lines=79 | 消A:空 catch 补可审计留痕 ／ 消B:守卫替代 `!`;布尔链拆具名谓词 |
| 31 | server/src/services/governance/permission-contract.ts:226 | delegate | cyc=18 depth=1 lines=34 | 消A:sort 补 comparator ／ 消B:抽 helper 降圈复杂度 |
| 32 | server/src/services/judge/judge.deep-target.ts:73 | resolveDeepTarget | cyc=38 depth=2 lines=115 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 33 | server/src/services/judge/judge.deep.ts:20 | runDeep | cyc=2 depth=1 lines=12 | 消A:去 async 或补 await ／ 消B:入参对象化 |
| 34 | server/src/services/judge/judge.service.ts:325 | judgeDeep | cyc=24 depth=4 lines=102 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 35 | server/src/services/mcp/mcp-manager.service.ts:119 | #connectOnce | cyc=12 depth=3 lines=77 | 消A:空 catch 补可审计留痕 ／ 消B:守卫替代 `!` |
| 36 | server/src/services/model-sync/model-sync.service.ts:75 | fetchOnce | cyc=23 depth=4 lines=95 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 37 | server/src/services/model-sync/model-sync.service.ts:336 | probeProviderModels | cyc=16 depth=4 lines=55 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套 |
| 38 | server/src/services/model-sync/model-sync.service.ts:395 | processModelsListResponse | cyc=27 depth=4 lines=81 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;入参对象化;布尔链拆具名谓词 |
| 39 | server/src/services/model-sync/model-sync.service.ts:590 | probeModelAvailability | cyc=2 depth=1 lines=57 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;布尔链拆具名谓词 |
| 40 | server/src/services/observability/shadow-verdict.parser.ts:65 | parseShadowVerdict | cyc=26 depth=2 lines=81 | 消A:reduce 补初值（逐值等价） ／ 消B:抽 helper 降圈复杂度;布尔链拆具名谓词 |
| 41 | server/src/services/post-sync-verify/baseline-verifier.ts:113 | checkTypecheck | cyc=12 depth=4 lines=31 | 消A:空 catch 补可审计留痕 ／ 消B:提前 return / 抽 helper 消嵌套 |
| 42 | server/src/services/post-sync-verify/redline-verifier.ts:16 | checkRedline | cyc=20 depth=4 lines=73 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套 |
| 43 | server/src/services/post-sync-verify/workbench-verifier.ts:132 | checkBackend | cyc=13 depth=4 lines=38 | 消A:空 catch 补可审计留痕 ／ 消B:提前 return / 抽 helper 消嵌套 |
| 44 | server/src/services/rsi/generation-evidence.test.ts:82 | <anonymous> | cyc=1 depth=0 lines=38 | 消A:sort 补 comparator ／ 消B:守卫替代 `!` |
| 45 | server/src/services/rsi/rsi-bridge.service.ts:111 | compare | cyc=1 depth=0 lines=13 | 消A:去 async 或补 await ／ 消B:入参对象化 |
| 46 | server/src/services/rsi/rsi-bridge.service.ts:125 | _compare | cyc=19 depth=2 lines=228 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;入参对象化 |
| 47 | server/src/services/tools/effect-preview.ts:104 | buildEffectPreview | cyc=55 depth=11 lines=178 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 48 | server/src/services/tx/checkpoint.service.ts:391 | capture | cyc=26 depth=2 lines=143 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;按阶段拆分 |
| 49 | server/src/services/tx/checkpoint.service.ts:569 | restore | cyc=27 depth=3 lines=89 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度 |
| 50 | server/src/services/tx/checkpoint.service.ts:703 | captureAfter | cyc=40 depth=3 lines=179 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 51 | server/src/services/tx/checkpoint.service.ts:978 | prune | cyc=9 depth=3 lines=34 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:守卫替代 `!` |
| 52 | server/src/services/tx/checkpoint.service.ts:1086 | walk | cyc=13 depth=5 lines=50 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:提前 return / 抽 helper 消嵌套 |
| 53 | server/src/services/tx/checkpoint.service.ts:1147 | resolveSafeSource | cyc=16 depth=3 lines=72 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度 |
| 54 | server/src/tools/builtin/agent-verify.tool.ts:183 | handler | cyc=21 depth=2 lines=106 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;按阶段拆分 |
| 55 | server/src/tools/builtin/eval-propose.tool.ts:129 | handler | cyc=8 depth=1 lines=56 | 消A:空 catch 补可审计留痕;去 async 或补 await ／ 消B:守卫替代 `!` |
| 56 | server/src/tools/builtin/fs-glob.tool.ts:33 | handler | cyc=26 depth=4 lines=112 | 消A:sort 补 comparator ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 57 | server/src/tools/builtin/fs-list.tool.ts:29 | handler | cyc=28 depth=4 lines=116 | 消A:循环内 await 改递归/批处理（语义允许时）;.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分;守卫替代 `!` |
| 58 | server/src/tools/builtin/fs-read.tool.ts:83 | handler | cyc=68 depth=3 lines=204 | 消A:.catch(()=>{}) 改具名 handler/discard 留痕 ／ 消B:抽 helper 降圈复杂度;按阶段拆分;布尔链拆具名谓词 |
| 59 | server/src/tools/builtin/http-request.tool.ts:64 | handler | cyc=53 depth=3 lines=180 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;按阶段拆分;守卫替代 `!` |
| 60 | server/src/tools/builtin/json-format.tool.ts:72 | handler | cyc=16 depth=2 lines=56 | 消A:去 async 或补 await ／ 消B:抽 helper 降圈复杂度 |
| 61 | server/src/tools/builtin/path-jail.ts:346 | nearestExistingAncestorAsync | cyc=6 depth=3 lines=11 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽公共块 |
| 62 | server/src/tools/builtin/rsi-exec.tool.ts:34 | handler | cyc=6 depth=1 lines=31 | 消A:去 async 或补 await ／ 消B:守卫替代 `!` |
| 63 | server/src/tools/builtin/sandbox-walk.ts:142 | walkFiles | cyc=3 depth=1 lines=131 | 消A:循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分 |
| 64 | server/src/tools/builtin/test-run.tool.ts:96 | handler | cyc=36 depth=4 lines=200 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度;提前 return / 抽 helper 消嵌套;按阶段拆分;补类型/断言;守卫替代 `!` |
| 65 | server/src/tools/builtin/time-now.tool.ts:31 | handler | cyc=25 depth=2 lines=85 | 消A:去 async 或补 await ／ 消B:抽 helper 降圈复杂度;守卫替代 `!` |
| 66 | server/src/tools/builtin/tool-forge.tool.ts:210 | handler | cyc=27 depth=3 lines=153 | 消A:空 catch 补可审计留痕;循环内 await 改递归/批处理（语义允许时） ／ 消B:抽 helper 降圈复杂度;按阶段拆分 |
| 67 | server/src/utils/build-info.ts:37 | loadBuildInfo | cyc=10 depth=4 lines=22 | 消A:空 catch 补可审计留痕 ／ 消B:提前 return / 抽 helper 消嵌套 |
| 68 | server/src/utils/json-repair.ts:28 | repairJson | cyc=23 depth=3 lines=86 | 消A:空 catch 补可审计留痕 ／ 消B:抽 helper 降圈复杂度 |

## 验收判据（可测）

1. **X2L 计数**：`cross-review --gate --quiet --json docs/review/round61-gate-probe.json` → X2L **68 → 0**（或明确下降，逐条核对）；gate exit 0（0 新回归）。
2. **全量绿**：server 全量 vitest（556 文件 / 4258 例基线）+ client（70 / 360）全绿；typecheck server/client + build exit 0。
3. **行数棘轮**：`scripts/check-file-size.mjs` → 全部达标（上限 300 / 存量豁免表）。
4. **scoped 复扫**：`cross-review --files <改动文件…>` → 改动文件 hotspots 0、0 新回归。
5. **D4**：`reanchor-baseline --check` → drift 0 / missing 0；新增判据（如有）由 guardian `--apply` 重锚。
6. **治理零侵入**：`scripts/` / `review-baseline.json` / `gate-debt.json` / `repro/manifest.json` / 偏好注册表 0 改动。

## 回滚点

逐文件写前 `.bak`（`codelens-run/backups/`）；无 `.git`（git status exit 128 已知），按时间戳 `.bak` 逐文件还原；新文件直接删。
