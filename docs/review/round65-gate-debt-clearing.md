# 轮 65 · gate 债务清债收口（剩余 6 条 X2L 全清 · 全量验收跑齐）· 混合（互审诊断 → 2b 重构级拆 helper）

> **状态横幅（先看这里）**：**R65-R1 达成**（剩余 6 条 X2L 全部归 0：`call-resolver.resolve` · `model-sync.fetchOnce` · `model-sync.probeProviderModels` · `checkpoint.restore` · `checkpoint.captureAfter` · `http-request.handler`）；**R65-R2 全量验收已跑齐并落盘**（typecheck server/client · build · server vitest 4258/4258 · client vitest 360/360 · env 86=86 · arch 2.78.0 · 行数棘轮 1301/1301 · scan 12/12 · D4 801/801 · protected 0/9 · cross-review --gate PASS 74 回归 / 0 阻断 / X2L 14 → 8）。**未完成（如实标注）**：**R65-R3 的账本 / 主日志两处未落盘**（`CAPABILITY-LEDGER.md` 轮 65 段、`RSI-REVIEW-LOG-NEW.md` 轮 65 节）——本文件即收口正文；续跑单见文末。未写：`.self-upgrade/`、`.env*`、`desktop/`、`scripts/review/review-baseline.json`、`docs/review/gate-debt.json`、`docs/review/repro/manifest.json`（0 改动）。

开工输入：`docs/review/round62-gate-debt-clear.md`（19 条立单）· `docs/review/_r65_scoped_before.json`（4 文件 70 findings · X2L 6）· `docs/review/_r65_gate_before.json`（全量 74 回归 / 0 阻断 / X2L 14）。

本轮实改源文件（8 个 server 源文件 + 1 个 scripts 尺子文件）：
`server/src/services/agent/call-resolver.ts`（445 → 128 行）· `call-resolver-stages.ts`（新 · 241 行）· `call-resolver-gateway.ts`（新 · 261 行）· `server/src/services/model-sync/model-sync.service.ts`（670 → 624 行）· `model-sync-parse.ts`（新 · 96 行）· `server/src/services/tx/checkpoint.service.ts`（1237 → 1298 行 · ceiling 1437）· `server/src/tools/builtin/http-request.tool.ts`（287 → 189 行）· `http-request.outcome.ts`（新 · 237 行）· `scripts/file-size-baseline.json`（移除 call-resolver.ts 豁免条目：豁免 90 → 89 件，棘轮收紧）。

本轮新增审查/落盘脚本与读数（docs 写范围）：`_r65_probe.mjs` · `_r65_filegrep.mjs` · `_r65_gate_sum.mjs` · `_r65_added.mjs` · `_r65_wc.mjs` · `_r65_outline.mjs` · `_r65_scoped_before.json` · `_r65_scoped_c17.json` · `_r65_scoped_c4.json` · `_r65_scoped_c9c10.json` · `_r65_scoped_c12c13.json` · `_r65_scoped_after.json` · `_r65_gate_before.json` · `round65-vitest.json` · `round65-client-vitest.json` · `round65-gate-probe.json` · `round65-gate-debt-clearing.md`（本文件）。

写前备份：`codelens-run/backups/` 逐文件 `.bak`（时间戳 `20261226-020044…` ~ `20261226-021942…`；每次 edit_file/write_file 均留 `.bak`）。

---

## ① 诊断（开工基线 + 双清单 + 闸三问）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 / exit |
|---|---|---|
| scoped 复扫（4 目标文件 · 开工） | **70 findings · X2L 6**：call-resolver:60 resolve（cyc=29 depth=5 lines=330）· model-sync:75 fetchOnce（cyc=23 depth=4 lines=95）· model-sync:337 probeProviderModels（cyc=16 depth=4 lines=55）· checkpoint:431 restore（cyc=27 lines=89）· checkpoint:565 captureAfter（cyc=40 lines=179 chain=7）· http-request:64 handler（cyc=53 lines=180 `!`×19） | `node scripts/review/cross-review.mjs --files <4 文件> --json docs/review/_r65_scoped_before.json --quiet` → exit 0 |
| 全量 gate 探针（开工） | **PASS exit 0：74 回归 / 0 阻断 · X2L 14**（= protected 7 + desktop 1 + 在范围 6）· 674 文件 / 1289 finding（P1 77 / P2 236 / P3 976） | `node scripts/review/cross-review.mjs --gate --json docs/review/_r65_gate_before.json --quiet` → exit 0 |
| 目标区测试基线（开工） | **15 文件 / 93 tests 全绿**（checkpoint ×6 · run-resume ×2 · runs-audit · model-sync ×2 · call-resolver · governance-denial-mapping · http-request ×3 · checkpoint-disabled-noise） | `cd server && node node_modules/vitest/vitest.mjs run <15 文件> --reporter=dot` → exit 0 |
| 行数（开工） | call-resolver 445/450 · model-sync 670/673 · checkpoint 1237/1437 · http-request 287/300 | `docs/review/_r65_probe.mjs` / `_r65_wc.mjs` |

### 1. 双清单（方向一 · 质量空转 / 方向二 · 逻辑裸奔）

**方向一（逻辑 → 质量：空转/假绿）**

| # | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| A1 | http-request.tool.ts:219 | `catch {}`（JSON.parse 失败）空 catch 吞异常 | 解析失败无留痕，结果形状不可审计 | 补 `console.debug` 摘要（不打印敏感值） |
| A2 | http-request.tool.ts:25 | `DEFAULT_TIMEOUT_MS` 顶层常量零引用（死代码） | 读者误以为超时缺省 30s（实际 10s） | 删除死常量 |
| A3 | checkpoint.service.ts:722 prune | 仍是空 catch（轮 61 未覆盖到的 1 处） | 正文清理失败不可见 | 本轮不在 6 条靶区 → 仅登记（baseline 3 内） |
| A4 | 六条靶区共同 | 单体函数（180~330 行）承载 4~5 个阶段职责，单测只能端到端覆盖 | 假绿高危：分支组合覆盖不到 | 按阶段拆 helper（2b 重构级） |

**方向二（质量 → 逻辑：裸奔/不可验证）**

| # | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| B1 | call-resolver.ts:60 resolve | cyc=29 · depth=5 · lines=330 · 长行 107（255 列） | 5 类拒绝分支（参数 JSON / 幻觉工具名 / 不可用 / 禁用 / 网关 / 熔断）挤在一个循环体里，改一处易伤另一处 | 拆阶段函数 + 长行拆行 + 新模块防 import-cycle（slack 仅 5 行） |
| B2 | model-sync.service.ts:75 fetchOnce | cyc=23 · depth=4 · lines=95 | 重试 / fetch / 解析 / 二次探测 / 落盘五阶段耦合 | 抽 attemptFetchWithRetries / attemptFetch / parseSourcePayload |
| B3 | model-sync.service.ts:337 probeProviderModels | cyc=16 · depth=4 | 方法 1（/v1/models）失败回退与 catch 嵌套 4 层 | 抽 probeViaModelsEndpoint（返回 `{results, done}`） |
| B4 | checkpoint.service.ts:431 restore | cyc=27 · lines=89 | 删除 create + 写回 manifest 两段循环同体 | 抽 deleteCreatedFiles / restoreManifestEntries / buildFileFilter |
| B5 | checkpoint.service.ts:565 captureAfter | cyc=40 · lines=179 · boolean-chain 7 | 二进制判定 4 项 `||` 链 + `??` 交织 | 抽 buildAfterDiffForEntry / buildCreatedDiff / insertCreateOnlyRow；具名谓词 isBinaryOrLarge / renderEntryDiff |
| B6 | http-request.tool.ts:64 handler | cyc=53 · lines=180 · `!`×19 | 入参校验 / 重定向循环 / 响应整形同体；`last!` 靠「循环里必赋值」的隐式契约 | 拆 parseRequestArgs / followRedirects / buildHttpOutcome；去 `!`（循环返回完整结构） |

### 2. 闸三问（逐项）

- **B1–B6（6 条 X2L）** → 判据 = scoped `--files` 复扫该组文件 X2L **1 → 0** + 逐规则计数不高于 baseline；闸门 = `cross-review --gate`（failOn P0/P1）+ 全量 server/client vitest + typecheck + 行数棘轮；账本 = 本文件 + `round65-gate-probe.json` + `CAPABILITY-LEDGER.md` 轮 65 段（**未落盘**）。
- **A1/A2（http-request 的 2 条空转）** → 判据 = scoped `L2Q-empty-catch` 1 → 0 · `Q2L-dead-top-level` 1 → 0；闸门 = 同上（`http-invalid-header-kind` / `http-request-*` 判据 41 tests）；账本 = 本文件。
- **A3（prune 空 catch）** → 不适用 · 理由：不在本轮 6 条靶区，且 baseline 允许（3 内），留作后续轮次；仅登记。
- **protected 7 + desktop 1（不可改边界）** → 判据 = `check-protected` 0 命中 + `reanchor-baseline --check` drift 0；闸门 = D4 体检；账本 = 本文件 + gate 探针 X2L 8 列表（如实列出）。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 处理（现状 → 目标） | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R65-C17 | 重构 / 精修 | 结构债 B6 + 空转 A1/A2 | `server/src/tools/builtin/http-request.tool.ts` | handler（cyc 53 / 180 行 / `!`×19）→ 拆 `http-request.outcome.ts`（新，237 行）+ 本文件只留 followRedirects + 工具定义；空 catch 补留痕；删死常量 | scoped X2L 0；`!` 19→0；high-cyclo/long-function/long-line/empty-catch/dead-top-level 全 0；文件 189 ≤ 300 | `.bak` 20261226-020044 / 020215 | **验收绿** |
| R65-C4 | 重构 | 结构债 B1 | `server/src/services/agent/call-resolver.ts` | resolve（cyc 29 / depth 5 / 330 行 / 长行 255 列）→ 拆 `call-resolver-stages.ts`（新，241 行）+ `call-resolver-gateway.ts`（新，261 行），单向依赖无环；长行拆行 | scoped X2L 0；cyc 29→（5 / 7）；depth 5→1；文件 128 行（棘轮豁免移除） | `.bak` 20261226-020503 / 020628 / 020656 / 020656 | **验收绿** |
| R65-C9 | 重构 | 结构债 B2 | `server/src/services/model-sync/model-sync.service.ts` | fetchOnce（cyc 23 / depth 4 / 95 行）→ fetchOnce + attemptFetchWithRetries + attemptFetch；解析纯函数搬 `model-sync-parse.ts`（新，96 行） | scoped X2L 0；cyc 23→（4/6/7）；depth 4→3；文件 624 ≤ 673 | `.bak` 20261226-020902 / 020921 / 020940 / 020959 | **验收绿** |
| R65-C10 | 重构 | 结构债 B3 | 同上 | probeProviderModels（cyc 16 / depth 4）→ 抽 probeViaModelsEndpoint（返回 `{results, done}`） | scoped X2L 0；cyc 16→（10/8）；depth 4→3 | 同上 | **验收绿** |
| R65-C12 | 重构 | 结构债 B4 | `server/src/services/tx/checkpoint.service.ts` | restore（cyc 27 / 89 行）→ 抽 deleteCreatedFiles（cyc 9）/ restoreManifestEntries（cyc 5）/ buildFileFilter | scoped X2L 0；cyc 27→11；行数 89→~34；await-in-loop 计数不变（2） | `.bak` 20261226-021144 / 021208 | **验收绿** |
| R65-C13 | 重构 | 结构债 B5 | 同上 | captureAfter（cyc 40 / 179 行 / chain 7）→ 抽 buildAfterDiffForEntry / buildCreatedDiff / insertCreateOnlyRow；具名谓词 isBinaryOrLarge / renderEntryDiff | scoped X2L 0；cyc 40→13；179→~60 行；chain 7→0 | 同上 | **验收绿** |
| R65-C18 | 精炼（尺子收紧） | file-size-ratchet 红 | `scripts/file-size-baseline.json` | 移除 call-resolver.ts 豁免条目（128 ≤ 300）→ 豁免 90 → 89 件 | `check-file-size` PASS；`file-size-ratchet.test.ts` 33/33 绿 | `.bak` 20261226-021942 | **验收绿** |

---

## ③ 执行（逐张单 红 → 绿）

> 口径：每条改完 = scoped `--files` 复扫 + `tsc --noEmit`（server）+ 相关测试 + 行数检查；全量验收统一在 ④。

### R65-C17 · http-request（先做 · 最大头）
- 改动：`http-request.tool.ts` 287 → 189 行；新 `http-request.outcome.ts` 237 行（入参校验 / 失败形状 / 响应整形纯函数层，零 I/O）；`followRedirects` 保留在工具文件（循环内 `await singleRequest` 语义必须，`L2Q-await-in-loop` 仍 1 = baseline 1）。
- 去 `!`：`last!` ×19 → 0（`followRedirects` 返回 `{ok:true, response, method, hostname, credentialsDropped} | {ok:false, outcome}`，编译期保证 response 已定义）。
- 空 catch：JSON.parse 失败 → `console.debug('[http-request] 响应体不是合法 JSON，保留原始文本:', String(err))`。
- 死常量：删 `DEFAULT_TIMEOUT_MS`（30s，零引用；实际缺省 10000 未动）。
- 红 → 绿：改后 scoped `_r65_scoped_c17.json` = **1 finding**（`L2Q-await-in-loop followRedirects`，= baseline 1）；**X2L 0**；typecheck exit 0；`http-request-auth / truncate / smoke / http-invalid-header-kind / behavior-io / ssrf-guard / redirect-headers` **7 文件 / 41 tests 绿**。

### R65-C4 · call-resolver（slack 5 → 必须拆新模块）
- 改动：`call-resolver.ts` 445 → 128 行；新 `call-resolver-stages.ts` 241 行（拒绝分支：参数 JSON / 幻觉名 / 不可用 / 禁用 + 合成失败行 insertSynthetic）；新 `call-resolver-gateway.ts` 261 行（grantTarget / evaluateGateway / 网关拒绝 / 熔断 / 放行）。依赖单向 `call-resolver → gateway → stages`，无 import cycle。
- 语义保持：记录字段、SSE 帧形状（tool_call/tool_result/sandbox_grant_required）、错误码（TOOL_ARGS_INVALID/TOOL_NOT_FOUND/TOOL_DISABLED/TOOL_INVALID_ARGS/TOOL_BUDGET_DENIED/TOOL_CONTRACT_DENIED/TOOL_CIRCUIT_OPEN）、观察语文案逐字不变；参数 JSON 失败观察语原长行（255 列）拆为 4 段字符串拼接（内容逐字等价）。
- 红 → 绿：改后 scoped `_r65_scoped_c4.json` = **1 finding**（`L2Q-await-in-loop resolve`，= baseline 1）；**X2L 0**；两个新模块 **0 findings**；typecheck exit 0；`call-resolver-live-exempt / governance-denial-mapping / governance-contract / governance-budget / sandbox-grants / security-gateway` **6 文件 / 52 tests 绿**。

### R65-C9 / C10 · model-sync
- 改动：`model-sync.service.ts` 670 → 624 行；新 `model-sync-parse.ts` 96 行（normalizeOpenAiModels 搬出 + parseSourcePayload + describeParseFailure）；`fetchOnce` → `fetchOnce`（4）+ `attemptFetchWithRetries`（6）+ `attemptFetch`（7）；`probeProviderModels` → 本函数（10）+ `probeViaModelsEndpoint`（8，返回 `{results, done}` 保持「成功/非 auto 失败即止，auto 失败回退 chat」原语义）。
- 红 → 绿：改后 scoped `_r65_scoped_c9c10.json` = **10 findings**（was 17）；**X2L 0**；await-in-loop 2 = baseline 2；high-cyclo 2 ≤ 4；deep-nesting 2 ≤ 4；many-params 2 = 2；boolean-chain 2 = 2；long-function 0 ≤ 1；新模块 **0 findings**；typecheck exit 0；`model-sync.service / model-sync.integration / providers-registry-merge` **3 文件 / 16 tests 绿**。

### R65-C12 / C13 · checkpoint
- 改动：`checkpoint.service.ts` 1237 → 1298 行（≤ ceiling 1437）；restore cyc 27 → 11；captureAfter cyc 40 → 13、179 → ~60 行、boolean-chain 7 → 0（`isBinaryOrLarge(buf)` + `renderEntryDiff(before, after)`）；新增 helper 全部 ≤4 参数（baseline many-params 0 不破）。
- 语义保持：删除 create 的 sha 闸 / kept 语义、写回后 sha256 校验、`[二进制或大文件：未做行级 diff]` 占位、diff 截断 8000、`create` 记录 before=null、`insertCreateOnlyRow` 的 VALIDATION_ERROR 文案与字段逐字不变。
- 红 → 绿：改后 scoped `_r65_scoped_c12c13.json` = **14 findings**（was 20）；**X2L 0**；await-in-loop 11 ≤ 13；high-cyclo 1 ≤ 4；long-function 0 ≤ 2；boolean-chain 0 ≤ 1；empty-catch 1 ≤ 3；typecheck exit 0；`checkpoint ×6 + run-resume ×2 + runs-audit + checkpoint-trigger + checkpoint-disabled-noise` **11 文件 / 81 tests 绿**。

### 合扫（8 文件）
`docs/review/_r65_scoped_after.json`：**26 findings · X2L 0**（开工 70 findings · X2L 6）；4 个新模块均 **0 findings**（不产生新回归）。

### 中途抓到的 1 个红 → 已修
- 全量 server vitest 首跑 **4257/4258**：唯一红 `tests/self-upgrade/file-size-ratchet.test.ts`（「清单里不得混进已达标文件」——`call-resolver.ts` 已缩到 128 行 ≤300 但仍在豁免清单）。→ 按尺子规则移除 `scripts/file-size-baseline.json` 该条目（豁免 90 → 89 件，棘轮收紧）→ 复跑该判据 **33/33 绿**、`check-file-size` PASS、全量 vitest 复跑 **4258/4258 绿**。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R65-C17 | 65 | 重构 / 精修 | 结构债 B6 + 空转 A1/A2 | http-request handler 拆 3 阶段 + 纯函数模块；去 `!`×19；空 catch 留痕；删死常量 | — | **验收绿** |
| R65-C4 | 65 | 重构 | 结构债 B1 | call-resolver 拆 2 新模块（单向无环）+ 长行拆行 | — | **验收绿** |
| R65-C9 | 65 | 重构 | 结构债 B2 | fetchOnce 拆 3 阶段 + 解析纯函数模块 | — | **验收绿** |
| R65-C10 | 65 | 重构 | 结构债 B3 | probeProviderModels 抽 probeViaModelsEndpoint | — | **验收绿** |
| R65-C12 | 65 | 重构 | 结构债 B4 | restore 抽 3 helper（cyc 27 → 11） | — | **验收绿** |
| R65-C13 | 65 | 重构 | 结构债 B5 | captureAfter 抽 3 helper + 具名谓词（cyc 40 → 13） | — | **验收绿** |
| R65-C18 | 65 | 精炼 | file-size-ratchet 红 | 豁免清单移除 call-resolver.ts（棘轮收紧 90 → 89） | — | **验收绿** |
| 既有 | 62–64 | — | — | 前轮清掉的 13 条 X2L（19 条立单内） | — | 保持 0 |

**对账读数（改前 → 改后）**：scoped 4 文件 **70 → 26** findings（-44）· X2L **6 → 0**；全量 **1289 → 1245**（-44）· P1 **77 → 70**（-7）· P2 **236 → 230**（-6）· P3 **976 → 945**（-31）· X2L **14 → 8**（= protected 7 + desktop 1）· gate 回归 **74 → 74**（新增 0 / 阻断 0）。

### 守护门禁表（R65-R2 · 全部实跑）

| 项 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck server | `cd server && node node_modules/typescript/bin/tsc --noEmit` | 0 error | **0** |
| typecheck client | `cd client && node node_modules/typescript/bin/tsc --noEmit` | 0 error | **0** |
| build server | `cd server && node node_modules/typescript/bin/tsc` + `node scripts/build-hash.mjs` | dist 产出 + `build-info.json` 写入 | **0** |
| server vitest（全量） | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round65-vitest.json` | `success:true` · **556 文件 / 1673 suites / 4258 passed / 0 failed** | **0** |
| client vitest（全量） | `cd client && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round65-client-vitest.json` | `success:true` · **70 文件 / 184 suites / 360 passed / 0 failed** | **0** |
| env 文档 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 · 独立读取键 1 已登记 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1301 / 1301 达标 / 0 越线**（豁免 89 件） | **0** |
| 能力扫描自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（tools=30 · routes 27/27 · timers=8 · cli=76 · targets=477） | **0** |
| D4 基线 | `node scripts/reanchor-baseline.mjs --check` | **801 / 801 · drift 0 / missing 0 / added 0** | **0** |
| protected | `node scripts/review/check-protected.mjs <本轮 9 文件>` | **0 / 9 命中**（baseline 801 条） | **0** |
| gate 全量 | `node scripts/review/cross-review.mjs --gate --json docs/review/round65-gate-probe.json --quiet` | **PASS：74 回归 / 0 阻断（新增 0）· X2L 8** | **0** |
| scoped 合扫 | `node scripts/review/cross-review.mjs --files <8 文件> --json docs/review/_r65_scoped_after.json --quiet` | 26 findings · **X2L 0** · 新模块 0 findings | **0** |

**gate 回归口径说明**：开工 74 / 收口 74（`added(base=0) 61` + `increased(base>0) 13` 与开工逐项一致）→ 本轮**新增 0**、阻断 0；「≤70 回归」目标未达（差 4：`checkpoint-util` / `checkpoint-capture` / `tool-forge-ops` / `tool-forge-spec` 为轮 64 新模块引入，基线 `review-baseline.json` 未重锚，按立场不重锚）。X2L 目标 **27 → 8** 达成（当前 8 = protected 7 + desktop 1，均为不可改边界，只登记不豁免）。

### 能力账本更新
- 本轮**未落盘** `CAPABILITY-LEDGER.md` 轮 65 段（头部 / 全量行 / §4 R65 行 / §6 段）与 `RSI-REVIEW-LOG-NEW.md` 轮 65 节（见续跑单）。本轮无新功能 / 无接线单，自用状态栏均为「—」。

---

## 收口总结

1. **R65-R1 达成**：剩余 6 条在范围 X2L 全部归 0（scoped 复扫 X2L 6 → 0；全量 gate X2L 14 → 8 = protected 7 + desktop 1）；每条均经 scoped 复扫 + typecheck + 相关测试 + 行数检查。
2. **主攻消 B**（2b 重构级、语义逐字保持）：cyc 53→6 / 29→5+7 / 23→4+6+7 / 16→10+8 / 27→11 / 40→13；`!`×19→0；boolean-chain 7→0；long-line 0；dead-top-level 0；empty-catch 0（http-request）；文件净变化：call-resolver 445→128、model-sync 670→624、http-request 287→189、checkpoint 1237→1298（≤1437）。
3. **消 A 可行处**：http-request 空 catch 补留痕 + 删死常量；其余 A（await-in-loop）语义必须、计数不增（call-resolver 1、model-sync 2、checkpoint 11、http-request 1 均 ≤ baseline）。
4. **新模块 0 findings**：`call-resolver-stages.ts` · `call-resolver-gateway.ts` · `model-sync-parse.ts` · `http-request.outcome.ts` 均不产生任何规则命中 → **新增回归 0**。
5. **R65-R2 全量验收跑齐**（12 项全 exit 0）：typecheck ×2 · build · server 4258/4258 · client 360/360 · env 86=86 · arch 2.78.0 · 行数 1301/1301 · scan 12/12 · D4 801/801 drift 0 · protected 0/9 · gate PASS 74/0 · scoped X2L 0。
6. **尺子收紧**：`file-size-baseline.json` 移除 call-resolver.ts 豁免（90 → 89 件），`file-size-ratchet.test.ts` 33/33 绿（这是本轮唯一一次红 → 绿）。

## 剩余风险与续跑单

1. **R65-R3 账本 / 主日志未落盘（续跑必做）**：`CAPABILITY-LEDGER.md` 轮 65 段（头部扫描行 / 全量测试行 / §4 R65 行 / §6 段）· `RSI-REVIEW-LOG-NEW.md` 轮 65 节（按 §10 模板）。收口正文已落盘（本文件）。
2. **gate 回归 74（未达 ≤70）**：4 条差值为轮 64 新模块（`checkpoint-util.ts` L2Q-await-in-loop · `checkpoint-capture.ts` Q2L-many-params · `tool-forge-ops.ts` L2Q-await-in-loop · `tool-forge-spec.ts` Q2L-high-cyclomatic）；`review-baseline.json` 未重锚（立场不变），建议后续轮次清这 4 条或由 guardian 决定重锚。
3. **在范围剩余非 X2L 存量**（不阻断，按清债单排队）：`checkpoint.resolveSafeSource` cyc=16（high-cyclomatic P2）· `checkpoint.prune` 空 catch（P1 提示，baseline 内）· `model-sync.processModelsListResponse` cyc=27 / depth=4 / params=7 · `model-sync` boolean-chain ×2 · `model-sync` 匿名回调 cyc=18。
4. **protected 7 + desktop 1**：本轮只登记未触碰（check-protected 0/9、D4 drift 0）。
5. **未写范围 0 改动**：`.self-upgrade/` · `.env*` · `desktop/` · `scripts/review/review-baseline.json` · `docs/review/gate-debt.json` · `docs/review/repro/manifest.json`。
6. **回滚**：仓库无 `.git`，回滚以 `codelens-run/backups/` 的 `.bak` 为准（本文件开头已列时间戳）。
