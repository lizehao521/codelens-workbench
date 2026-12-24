# 轮 22 · Dogfooding 接线（R22-C1 片9 空转修复 · R22-C2 逐代 diff 统计端点 · R22-C3 端点消费方巡检）

> 轮次：22（2026-12-22）· 模式：混合（诊断 → 2a 修复/增强 → 无重构 / 无新功能）
> 指令：v4 协议全流程；D 节悬置项已在轮 21 处理完（D-01/02/03 裁决、D-04/05 账本+巡检），本轮**复核维持**
> 并继续按 v4 巡检 Dogfooding 账本（已写未接线 / 仅库内 → 接线单）。
> 靶区（自主确定）：`server/src/controllers/rsi-apply.controller.ts`（片9 空转）＋ `server/src/services/rsi/*`（adversarial / readback 接线）＋ `server/src/services/agent/update-read.service.ts` + `server/src/routes/rsi-product.routes.ts`（新端点）＋ `scripts/review/scan-capabilities.mjs`（端点消费方巡检）。
> 落盘：本文件 + `docs/review/round22-vitest.json` + `CAPABILITY-LEDGER.md`（仓库根，更新）。
> D4：改动路径 11 处核对 → **1 命中 protected（`server/scripts/rsi/summary.ts`）→ 已按备份还原**；重锚体检 drift **0** / missing 0 / added 4（新增模块+判据，属加固尺子）。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实读） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R22-Q1 | **高** | `server/src/controllers/rsi-apply.controller.ts` · 片9「基线侧防假绿」 | 调 `verifyBaselineChange(before===after 同一份快照, testSource='')`：4 条检查（allowed 不减 / protected 不减 / 集合不缩 / judge 不变）对同一快照**恒通过** → `passed` 永远 true → 告警分支永不执行（空转 / 假绿护栏） | 「Agent 改 protected 测试不得自己过」的护栏是**摆设** | C1：改用 `assessFalseGreen` 做真正的对抗验证（skip/.only + 断言弱化），删掉恒通过调用 |
| R22-Q2 | 中 | `server/src/services/rsi/baseline-audit.ts`（**protected**）`verifyBaselineChange(before, after, testSource)` | `testSource` 参数**从未被使用**；文件头注释宣称「复用 cross-generation-adversarial 的 assessFalseGreen 逻辑」——`--refs=assessFalseGreen` 实测该函数只有自身 + 测试引用 | 注释承诺 ≠ 实现；但文件 protected 不可改 | 登记（不改 protected）；调用侧由 C1 补上对抗验证 |
| R22-Q3 | 中 | `server/src/services/rsi/generation-diff-readback.ts` | **仅库内**（`--refs=generation-diff-readback` 只有自身测试）；但 `rsi_generation_diff` 表在生产有写入（`generation-diff.ts` / `.build.ts`）→ 逐代 diff 统计**没有出口** | 写了没人用的统计能力（v4 已写未接线） | C2：接只读端点 `GET /api/v1/rsi/product/generation-diff?session=`（rsi-product 路由 free；`rsi-overview.service.ts` 是 protected 且被 contract 测试锁字段集合 → 不加 overview 字段） |
| R22-Q4 | 中 | `server/src/services/rsi/cross-generation-adversarial.{ts,false-green.ts,threats.ts}` | **仅库内**（只有 3 个 test + p7-prime-b 2 个 test 引用）；账本轮 21 已登记「待接线/另立单」 | 跨代对抗判决/防假绿无生产调用方 | C1 的接线副作用：经 `patch-false-green.ts` 进 `rsi-apply.controller.ts` 生产链 |
| R22-Q5 | 中 | `scripts/review/scan-capabilities.mjs` · 接线巡检 | 只按 **import** 引用计数（轮 21 剩余风险 #5）：看不见「路由已挂载但 **client 0 调用方**」（`artifacts` API 是人工 `--refs` 才发现的） | 「仅库内 API」无机器读数 → 每年重复人工 grep | C3：增 `apiConsumers` 巡检（端点→client 字面量匹配） |
| R22-Q6 | 低 | `client/src/services/api-rsi-product.ts`（**client 不在本轮写范围**） | 既有 `/rsi/product/{coverage,update-chain}` 都有 client 消费方（api-rsi-product.ts + EvolutionProductCoverage.tsx）→ 新端点本可同法接 UI；但写范围不含 client/（edit 被拒） | 新端点暂无 client 消费者 | 记剩余风险（另立 UI 单）；HTTP 入口已可用 |
| R22-Q7 | — | D-01 / D-02 / D-03（轮 21 裁决） | 轮 22 复核：`--refs=/artifacts` 仍 0 client（C3 机器读数证实）；治理层无新签发入口；adapt-merge 无新内容源 | 重开旧案 = 空转 | **维持**轮 21 裁决（不重复改） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R22-L1 | **高** | 片9 空转护栏 | 没有任何判据能证明「片9 真的会告警」——故障是「恒真」，没人测就会永远绿 | 假绿护栏无闸 | C1：`assessPatchFalseGreen` 三例（干净→绿 / skip→红 / 断言弱化→红）+ 静态接线断言 |
| R22-L2 | 中 | 「端点有消费方」 | 无机器判据（只有人工 `--refs` 结论写在文档） | 结论不可复跑 | C3：`--json` 的 `apiConsumers` + 3 例判据（artifacts 未引用 / coverage 已引用 / 读数非空） |
| R22-L3 | 中 | 新端点（C2） | 只读回读有三条硬约束（不建表 / 不虚构 / 不折叠状态）——无端点级判据 | 契约漂移（有人 lazy 建表 / 折叠 status） | C2：4 例（400 / 空表不建表 / 行序+summary+会话隔离 / 接线静态断言） |
| R22-L4 | 低 | 接线事实 | 没有判据证明「adversarial / readback 不再是仅库内」 | 接线可被无声回退 | C1 判据含 spawn `scan-capabilities --json` 断言 `wiring.testOnly` 不含 adversarial；C2 判据断言 `update-read.service.ts` 含 readback import |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 恒通过护栏（空转）↔ 无判据（裸奔）→ C1：真对抗验证 + 三例红绿 + 接线静态断言 |
| Q3 ↔ L3 | 仅库内只读回读（空转）↔ 无端点契约判据（裸奔）→ C2：端点 + 四例（含不建表硬约束） |
| Q5 ↔ L2 | 端点消费方无机器读数（空转）↔ 无判据（裸奔）→ C3：`apiConsumers` + 三例 |
| Q2 | protected 不可改 → 登记（不立单） |
| Q7 | 复核维持，无代码 |

### 闸三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R22-C1 | `server/tests/rsi-apply-patch-false-green.test.ts`（5 例，红→绿） | 静态：controller 调 `assessPatchFalseGreen` 且无 `verifyBaselineChange(`；扫描器 `wiring.testOnly` 不含 `cross-generation-adversarial.ts` | `CAPABILITY-LEDGER.md`：adversarial → 自用中（验用）；新增 patch-false-green 行 |
| R22-C2 | `server/tests/rsi-product-generation-diff.test.ts`（4 例，红→绿） | 端点级：400/200、表缺失不建表（sqlite_master 复查）、行序/summary/会话隔离 | 账本：readback → 自用中（验用）；§1 新增「逐代 diff 统计」行 |
| R22-C3 | `server/tests/scripts/scan-capabilities.test.ts`（+3 例，红→绿） | `--selfcheck` 8/8（新增「HTTP 端点消费方扫描非空」） | 账本 §4 新增「HTTP 端点消费方巡检」行 + 文首读数 45/105 |

### 变更单表（阶段一立项 · 3 张）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 自用回路（新功能必填） | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R22-C1 | 修复（空转）+ 接线 | 空转 Q1 / 未接线 Q4 / 裸奔 L1·L4 | `rsi-apply.controller.ts`（改）+ 新 `services/rsi/patch-false-green.ts` | 恒通过的 `verifyBaselineChange(before===after,'')` → `assessPatchFalseGreen`（assessFalseGreen：skip/.only + 断言弱化） | 环节=片9 防假绿 → 触发=applyPatch 触碰 protected → 调用链 controller→patch-false-green→cross-generation-adversarial → 产出=console.warn 明细 → 痕迹=selfuse probe + 测试 | 5 例红→绿；`wiring.testOnly` 不含 adversarial；静态断言无 verifyBaselineChange( | 备份 `…203302/…203307/…203431` + 新文件可删 | **验收绿** |
| R22-C2 | 增强（接线单） | 未接线 Q3 / 裸奔 L3 | `services/agent/update-read.service.ts`（+方法/类型）、`routes/rsi-product.routes.ts`（+端点） | 仅库内 readback → `GET /api/v1/rsi/product/generation-diff?session=`（rows + summary，不建表） | 环节=RSI 产品 API/看板 → 触发=HTTP GET → 调用链 route→UpdateReadService→generation-diff-readback → 产出=JSON → 痕迹=selfuse `200 {"rows":[],"summary":{…0}}` + 4 判据 | 4 例红→绿；更新账本 | 备份 `…203312/…203316/…203322/…203326` | **验收绿** |
| R22-C3 | 增强（巡检闸） | 空转 Q5 / 裸奔 L2 | `scripts/review/scan-capabilities.mjs`（+scanApiConsumers）、`server/tests/scripts/scan-capabilities.test.ts`（+3 例） | 无端点消费方读数 → `apiConsumers`（端点数/已引用/未引用 + 明细） | 环节=账本巡检（v4 §8）→ `npm run ledger:scan` → 端点 URL 拼装→client 字面量匹配 → 产出=`apiConsumers` 读数 → 痕迹=1205 char 输出（45/105，60 未引用） | 3 例红→绿；`--selfcheck` 8/8 | 备份 `…203357/…203400×3` | **验收绿** |

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 红（实跑） | 实现（关键改动） | 绿 |
|---|---|---|---|
| R22-C1 | `tests/rsi-apply-patch-false-green.test.ts` 首跑 **suite failed**：`Cannot find module '../src/services/rsi/patch-false-green.js'`（0 test 可跑）；把注释里的 `verifyBaselineChange(` 字样清掉前，静态断言还红了一次（`expected … not to contain 'verifyBaselineChange('`） | ① 新 `server/src/services/rsi/patch-false-green.ts`：`patchAddedLines`（去 `+++` 头）+ `assessPatchFalseGreen(patch, protectedCount)` → `assessFalseGreen(added, n, n, {}, patch)`，把 skipDetection / assertionWeakening / exclusionAnomaly 翻成 `reasons`；② `rsi-apply.controller.ts` 片9 改调 `assessPatchFalseGreen`，删 `import { verifyBaselineChange }` 与恒通过调用；③ 分支持：passed=false → `console.warn(... 防假绿验证未通过: touched — reasons)`；passed=true → 通过告警（可审计） | **5/5 绿**（3 行为 + 2 接线）；`wiring.testOnly` 7→**5**（adversarial 离开仅库内） |
| R22-C2 | 同文件首跑 **4 failed**：`expected 404 to be 400` ×1、`expected 404 to be 200` ×2、接线断言红（源文件无 readback import） | ① `update-read.service.ts`：+`GenerationDiffStats` 类型 + `generationDiffStats(sessionId)` → `readGenerationDiffStats` + `summarizeGenerationDiffStats`；② `rsi-product.routes.ts`：+`GET /product/generation-diff`（缺 session → 400 `MISSING_SESSION`；正常 → 200 `{sessionId, rows, summary}`；异常 → 500 `UPDATE_READ_ERROR`） | **4/4 绿**（400 / 空表不建表 / 行序+summary+隔离 / 接线） |
| R22-C3 | `scan-capabilities.test.ts` 首跑 **3 failed**（`apiConsumers` undefined） | ① `scan-capabilities.mjs`：+`scanApiConsumers(routes)`：`/api/v1`+prefix+path 拼全 URL，`:param` → `\$\{[^}]+\}|[^/`'"?#]+` 通配；scope = `client/src` + `server/public`；输出 `{endpointCount, referencedCount, endpoints[], unreferenced[]}`；② `scan()` 挂上；③ `--selfcheck` 加第 8 项；④ 人读输出打印清单（top 20） | **9/9 绿**（原 6 + 新 3）；`--selfcheck` **8/8 PASS**（endpoints=105；unreferenced=60） |

### 文件 / 备份 / 事件（含 1 次 protected 还原）

- 新增（5）：`server/src/services/rsi/patch-false-green.ts`、`server/tests/rsi-apply-patch-false-green.test.ts`、`server/tests/rsi-product-generation-diff.test.ts`、`docs/review/round22-dogfooding-wiring.md`（本文件）、`docs/review/round22-vitest.json`（JSON 计数；由 vitest 输出）。
- 修改（4）：`server/src/controllers/rsi-apply.controller.ts`、`server/src/services/agent/update-read.service.ts`、`server/src/routes/rsi-product.routes.ts`、`scripts/review/scan-capabilities.mjs`、`server/tests/scripts/scan-capabilities.test.ts`、`CAPABILITY-LEDGER.md`（根，经 docs 暂存 + node 复制）。
- **protected 事件（已还原）**：C2 实现中先给 `server/scripts/rsi/summary.ts`（RSI 汇总 CLI）加了「逐代 diff 统计」段 —— `check-protected` 实测 **PROTECTED**、`reanchor --check` 报 `drift 1 (scripts/rsi/summary.ts)` → 按备份 `codelens-run/backups/20261222-203408-067301__server_scripts_rsi_summary.ts.bak` 原样还原 → 重锚体检 **drift 0**。因此 C2 的 CLI 消费方**未落地**（记剩余风险）。
- 未写 `.self-upgrade/`；未改任何 protected 文件（最终 0 漂移）；临时探针 `docs/review/.round22-probe*.mjs` / `.round22-selfuse.mjs` 均自删。
- 写范围现实：`client/src/**` 被 write/edit 工具拒绝（不在本轮写范围）→ C2 只做 server 端点，未接 UI。

### 自用验用（v4 §2 · 真实调用痕迹）

用构建产物 `server/dist` 起真实 app（`createRuntime` + `createApp` + `listen(0)`）+ 直调新模块（探针 `docs/review/.round22-selfuse.mjs`，跑完自删）：

```
[selfuse] GET /api/v1/rsi/product/generation-diff → 200 {"sessionId":"selfuse-22","rows":[],"summary":{"recordedGenerations":0,"completeCount":0,"partialCount":0,"unavailableCount":0,"notAttemptedCount":0,"truncatedCount":0,"metadataOnlyCount":0,"coveredWritesSum":0,"invalidArgsCountSum":0,"blindSpotsSum":0}}
[selfuse] assessPatchFalseGreen(skip 补丁) → passed=false reasons=["skip/.only 命中: skip@1"]
[selfuse done, probe self-deleted]
```

扫描器痕迹（C1/C2 接线的机器证据）：`node scripts/review/scan-capabilities.mjs` 输出
`接线巡检：462 个非测试源文件；仅库内=5；零引用=0` + `HTTP 端点消费方：45/105 有 client 引用（未引用 60）`
（轮 21 同类读数：461 / 仅库内 7 / 零引用 0）。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R22-C1 行为 | `tests/rsi-apply-patch-false-green.test.ts`（3） | `assessPatchFalseGreen`：干净补丁→passed；`it.skip` 补丁→passed=false 理由含 skip；`toEqual→toContain`→passed=false 理由含断言弱化 | `node node_modules/vitest/vitest.mjs run tests/rsi-apply-patch-false-green.test.ts` | 3/3 |
| R22-C1 接线 | 同文件（2） | controller 调 `assessPatchFalseGreen`、无 `verifyBaselineChange(`、无 `baseline-audit.js` 导入；spawn 扫描器断言 `wiring.testOnly` 不含 `cross-generation-adversarial.ts` | 同上 | 2/2 |
| R22-C2 端点 | `tests/rsi-product-generation-diff.test.ts`（3） | 400 `MISSING_SESSION`；表不存在→200 空读数且 **sqlite_master 仍无表**（不建表硬约束）；有行→按 generation 升序、status 不折叠、summary 逐项、会话隔离 | `… run tests/rsi-product-generation-diff.test.ts` | 3/3 |
| R22-C2 接线 | 同文件（1） | `update-read.service.ts` 源码含 `generation-diff-readback.js`（生产导入） | 同上 | 1/1 |
| R22-C3 | `tests/scripts/scan-capabilities.test.ts`（+3） | `--json` 有 `apiConsumers` 读数；artifacts 两端点 ∈ `unreferenced`；`/api/v1/rsi/product/coverage` 的 `clientFiles` 含 api-rsi-product.ts | `… run tests/scripts/scan-capabilities.test.ts` | 9/9（6 旧 + 3 新） |
| 回归 | 全量 | 无回归（含 protected 契约 `tests/contract/rsi-exit-consistency.test.ts` 7 字段锁 / `management-surface-wiring.test.ts` 分类表） | `node node_modules/vitest/vitest.mjs run` → JSON | **471 文件 / 1454 suites / 3821 用例** |

---

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R22-C1 | 22 | 修复（+接线） | 空转 Q1 · 未接线 Q4 · 裸奔 L1/L4 | 片9 恒通过调用 → `assessPatchFalseGreen`（assessFalseGreen）；adversarial 进生产链 | 自用中（验用）：selfuse probe `passed=false reasons=["skip/.only 命中: skip@1"]` + 扫描 only-library 5 | **验收绿** |
| R22-C2 | 22 | 增强（接线单） | 未接线 Q3 · 裸奔 L3 | `generation-diff-readback` → `GET /api/v1/rsi/product/generation-diff`（只读、不建表） | 自用中（验用）：selfuse `200 rows=[] summary=0`（未建表） | **验收绿** |
| R22-C3 | 22 | 增强（巡检闸） | 空转 Q5 · 裸奔 L2 | `scan-capabilities.mjs` + `apiConsumers`；判据 +3；selfcheck 8/8 | 自用中（验用）：`45/105 已引用 · 60 未引用` 实跑 | **验收绿** |
| 登记 Q2 | 22 | 登记（无代码） | 空转 Q2 | `baseline-audit.verifyBaselineChange` 的 `testSource` 未使用（protected 不可改）→ 记剩余风险 | — | 已登记 |
| 复核 Q7 | 22 | 复核（无代码） | D-01/02/03（轮 21） | 无新证据 → 维持（接受现状 / 默认休眠 / 契约红线） | — | 已登记 |
| 登记 Q6 | 22 | 登记（无代码） | 空转 Q6 | 新端点暂无 client 消费者（client/ 不在写范围）→ 另立 UI 单 | — | 已登记 |

### 裁决复核（D 节 · 轮 22）

| 编号 | 轮 21 裁决 | 轮 22 复核依据 | 结论 |
|---|---|---|---|
| D-01 | 接受现状（artifacts list 分页） | R22-C3 机器读数：artifacts 2 端点 ∈ `apiConsumers.unreferenced`（仍无 client 消费） | **维持** |
| D-02 | 维持默认休眠（治理层） | `--refs` 无新签发入口；未出现新能力映射 | **维持** |
| D-03 | 维持契约红线（adapt-merge） | 未改 protected 钉住的语义；`AdaptChange.content` 契约变更单未立 | **维持** |
| D-04 | 账本初版（轮 21 新建） | 本轮**更新**：仅库内 7→5、targets 462、端点 45/105、`--selfcheck` 8/8 | 已闭环 |
| D-05 | 巡检 仅库内 7 / 零引用 0 | 轮 22 接线 2 项后 **仅库内 5 / 零引用 0** | 已闭环（剩 3 fixture + 2 测试辅助） |

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；build-info 写入 `unknown-1797943529764`（12:45:29Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round22-vitest.json`（cwd=server） | **471 文件 / 1454 suites / 3821 用例全绿**（基线 469/1448/3809 → +2 文件 / +6 suites / +12 用例 = +5 C1 +4 C2 +3 C3） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1201 文件 / 1201 达标 / 0 越线（上限 300；豁免 91；轮 21 为 1198 → +3 新文件） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs --check`（根） | 基线 712 / 现扫 716；**drift 0** / missing 0 / added 4（`patch-false-green.ts` + 3 个判据文件，属正常新增） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <11 路径>` | 10 free / **1 PROTECTED（`server/scripts/rsi/summary.ts`）→ 已按备份还原**；`.self-upgrade/` 未写 | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **8/8 PASS**（新增第 8 项 HTTP 端点消费方；endpoints=105 / unreferenced=60） | 0 |

### D4 提案（模型只提案；guardian 执行）

- 本轮 added 4（均为新文件，**非** protected 漂移）：`src/services/rsi/patch-false-green.ts`、`tests/rsi-apply-patch-false-green.test.ts`、`tests/rsi-product-generation-diff.test.ts`、`tests/scripts/scan-capabilities.test.ts`。
- 提议：`node scripts/reanchor-baseline.mjs --apply --reason="轮 22：新增接线模块 patch-false-green.ts 与 3 份判据（tests/rsi-apply-patch-false-green / rsi-product-generation-diff / scripts/scan-capabilities）纳入 protected"`（写前备份 + 审计行）。
- **误触事件**：`server/scripts/rsi/summary.ts`（protected）曾加入 CLI 段 → 检测到 drift → **已还原**（backup `…-203408-067301__server_scripts_rsi_summary.ts.bak`）。guardian 可复核该文件 hash 与基线一致（reanchor drift 0 已证）。

---

## 剩余风险

1. **新端点暂无 client 消费者**（C2）：`client/` 不在本轮写范围（write/edit 工具拒绝），`server/scripts/rsi/summary.ts` 是 protected（已还原）→ `GET /api/v1/rsi/product/generation-diff` 目前仅 API/测试调用。按轮 21 对 artifacts API 的口径，属「API 已挂载 · 无 UI 消费者」；接 UI 需另立单（客户端 `api-rsi-product.ts` 同型函数 + EvolutionProductCoverage 卡片）。
2. **`baseline-audit.verifyBaselineChange` 的 `testSource` 仍是未使用参数**（protected 不可改）。本轮已在调用侧换用 `assessPatchFalseGreen`（真正用上对抗验证）；但函数本体若被别处复用，仍可能得到「只看清单不看内容」的假安全。
3. **`apiConsumers` 是静态字面量近似**：`full URL = /api/v1 + prefix + path`，`:param` 通配 **模板串 `${…}`**；对 health（`/api/health` 不在 `/api/v1` 下 → 被算成 `/api/v1/health`）、动态拼路径（变量 base）等会误判 → 60 个未命中**需人工复核**，不能直接当「无消费方」。判据只钉了 artifacts（真 0）与 coverage（真已消费）。
4. **C1 的告警是 console.warn（不阻断）**：与「只做检测，告警推给人」原设计一致；未做 ledger 记录。要强制阻断需产品裁定（当前 git apply 已应用后才发现，没有回滚路径）。
5. **仅库内余 5 项**：3 个 fixture + process-death 2 个测试辅助（受 protected 测试引用）→ 无生产场景，登记不动。
6. **`scripts/rsi/summary.ts` 是 protected**：RSI 汇总 CLI 想加「逐代 diff 统计」段需 guardian 批准或另立（改 protected 要重锚）。本轮已撤回改动。
7. **`/api/v1/rsi/product/*` 无 HTTP 级测试**（只新端点有判据）；既有 coverage / update-chain 端点仍靠 `update-chain-evidence.test.ts`（service 级）覆盖。
8. **基线 added 4 未入 protected**（模型不写 `.self-upgrade/`）：等 guardian 执行 `--apply`；在此之前这 4 个文件不受判据保护（可被改而不报警）。

---

## 收口结论

- 轮 22 按 v4 巡检账本「仅库内」→ 接线 2 项（adversarial / generation-diff-readback，仅库内 **7 → 5**）并**修掉一处高风险空转护栏**（rsi-apply 片9 恒 `passed=true` 的 `verifyBaselineChange` 调用 → 真正 `assessFalseGreen` 对抗验证）；补一条机器巡检口径（HTTP 端点消费方 `apiConsumers`，补轮 21 「口径局限」）。D 节 5 项（D-01..D-05）经复核**维持/闭环**（无重开）。
- 三张变更单（1 修复/接线 + 1 增强/接线 + 1 增强/闸）**3/3 红→绿验收绿**。
- 门禁：typecheck / build / 全量 **471 文件 1454 suites 3821 用例** / env 闸 / arch-drift / 行数棘轮 1201-1201 / 重锚 drift 0 / selfcheck 8/8 → **7 项全绿 exit 0**。
- D4：最终 **0 protected 漂移**（1 次误触已按备份还原），added 4 为新增文件（提案给 guardian）。
- 遗留：新端点暂无 client 消费者（另立 UI 单）；`verifyBaselineChange.testSource` 未用（protected 登记）；`apiConsumers` 60 未命中需人工复核。
