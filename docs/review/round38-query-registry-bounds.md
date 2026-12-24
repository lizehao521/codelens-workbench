# 轮 38 完整收口总结 · 查询数值边界 + provider 注册表合并收口（v4 第 18 轮）

> 轮次：38（2026-12-23）· 协议 v4 第 18 轮 · 混合模式（诊断 → 2a 修复 / 增强 / 精炼）· 四拍完整闭环。
> 用户指示：**按 v4 协议全文自主执行一整轮完整闭环（每轮四拍）**。D 节悬置项（D-01..D-05）已由轮 21-35 全部结算/维持 → 本轮靶区自主选「尚未被轮 1-20 深度处理的区域」：**HTTP 数值参数边界（sessions / runs 控制器）+ provider 注册表合并层**。
> 主题落点：**3 项修复**（runs 列表非整数 limit → SQLite datatype mismatch 500 / sessions 检索非整数 limit → 被降级 catch 吞成空数组 / registry 合并丢 EOL 探测字段）+ **1 项精炼**（`types/index.ts` 重复 `ProviderInfo` 声明）+ **判据 3 文件 12 例**（首跑红 7 → 绿 12）。
> 落盘：`docs/review/round38-query-registry-bounds.md`（本文件）、`docs/review/round38-vitest.json`（全量 512 文件 / 4018 用例）、`CAPABILITY-LEDGER.md`（轮 38 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 38 节）；临时辅助脚本（`_r38*` ×5）收口自删；未写 `.self-upgrade/`；`check-protected` **0/8**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 37 版）✓ ② 基线 typecheck exit 0 / 全量 **509 文件 / 4006 用例全绿**（既有红 0）③ 轮次 38（靶区自主确定）④ 模式 混合 ⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1170 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **754 / 现扫 754**，drift 0 / missing 0 / added 0。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 处置方向 |
|---|---|---|---|---|---|
| R38-Q1 | 中 | `controllers/runs.controller.ts::list` + `services/agent/run-state.service.ts::list` | `GET /api/v1/runs?sessionId=&limit=` 把 `Number(req.query.limit)` 直接交给 `SELECT ... LIMIT ?`。node:sqlite 的 LIMIT 只收整数：`?limit=2.5` 抛 `datatype mismatch` → 未捕获 → **500**（首跑实测红） | 任一畸形 query 可把只读端点打成 500；service 层无内部防御 | C1：控制器截断夹取 + service 内部防御 + 判据 5 例 |
| R38-Q2 | 中 | `controllers/sessions.controller.ts::search`（`sessions/search`） | `Math.min(20, Math.max(1, Number(req.query.limit ?? 10) || 10))` 不截断：`?limit=2.5` → `searchSessions` 的降级 catch 把 `datatype mismatch` 吞掉 → **200 空数组**（stderr 可见 `[search] 检索失败（降级为空）: datatype mismatch`） | 搜索静默假阴性（用户以为「没命中」）；错误被降级掩盖 | C2：截断夹取 + 判据 4 例 |
| R38-Q3 | 中 | `providers/registry.ts::mergedProvider` | 「静态内置 provider + 同步层同 id」合并时手写 6 字段新对象 → 丢掉 `enableEolDetection` / `probeMethod` / `probeEndpoint` / `eolDetectionRules`；`probeAllProviders` 首行 `if (!provider.enableEolDetection) return;` → EOL 探测静默失效、probeMethod 回落 auto（首跑实测红：`enableEolDetection` undefined） | 同步目录复用内置 id（镜像常态）即静默关掉 EOL 探测 | C3：合并保留 base 静态字段 + 判据 3 例 |
| R38-Q4 | 低 | `types/index.ts` | `export interface ProviderInfo` **重复声明两份**（第一份含 4 个探测字段、第二份只有 6 基础字段；TS declaration merging 把两份并集，所以 typecheck 一直绿） | 「类型 = 两份声明并集」；改一处忘另一处的类型漂移温床 | C4：删重复声明（零行为变化） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 处置方向 |
|---|---|---|---|---|
| R38-B1 | `run-state.service.ts::list` | `LIMIT` 直传、无内部夹取（对照 `checkpoint.repository.list` / `trace.service` / `skill-library` 都有 trunc + clamp）→ 任何内部调用传小数 / NaN / 负数都会炸 SQL | 调用方一改就 500 | C1 |
| R38-B2 | `sessions.controller.ts::search` | 同 B1，且错误被 `searchSessions` 的降级 catch 吞成空数组 → 更隐蔽 | 假阴性 + 无告警 | C2 |
| R38-B3 | `registry.ts::mergedProvider` | 合并字段是「手写白名单」= 漏字段结构：静态表加任何新字段都会在合并视图静默丢 | 新字段假生效 | C3 |
| R38-B4 | `types/index.ts` | 重复 interface 让「类型 = 事实」变成「类型 = 两份声明并集」 | 双份声明漂移 | C4 |

**咬合闭环**：Q1↔B1（C1）；Q2↔B2（C2）；Q3↔B3（C3）；Q4↔B4（C4）。

**闸三问**：
- R38-C1：判据=`tests/runs-list-limit-boundary.test.ts`（5 例）；闸门=全量回归 + `check-file-size` + `check-protected`；账本=§5 轮 38 段 + §6 维护（runs 列表 limit 口径）。
- R38-C2：判据=`tests/sessions-search-limit-boundary.test.ts`（4 例）；闸门=同上；账本=§6 维护（跨会话检索 limit 口径）。
- R38-C3：判据=`tests/providers-registry-merge.test.ts`（3 例）；闸门=同上；账本=§6 维护（registry 合并必须保留 base 静态探测字段）。
- R38-C4：判据=typecheck exit 0 + 全量 512/4018 全绿（零行为变化证据）；闸门=`tsc --noEmit`；账本=§5 轮 38 段。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R38-C1 | 修复 | 空转 Q1 · 裸奔 B1 | `server/src/controllers/runs.controller.ts`（list）+ `server/src/services/agent/run-state.service.ts`（list） | 非整数 limit → SQLite `datatype mismatch` 500 → 控制器 `Math.trunc` 后夹 [1,200]（非正/非有限→默认 50）+ service 内部 `safeLimit` 防御 | `tests/runs-list-limit-boundary.test.ts` 5/5（首跑红 3） | 写前备份 `codelens-run/backups/20261223-195917*-…` | **验收绿**（红 3 → 绿 5） |
| R38-C2 | 修复 | 空转 Q2 · 裸奔 B2 | `server/src/controllers/sessions.controller.ts`（search） | 非整数 limit → 被降级 catch 吞成空数组（200 []）→ `Math.trunc` 后夹 [1,20]（非正/非有限→默认 10）；**行数保持 350/350**（import 两对并一行 + 注释单行化对冲） | `tests/sessions-search-limit-boundary.test.ts` 4/4（首跑红 2） | 写前备份 `codelens-run/backups/20261223-195925*-…` | **验收绿**（红 2 → 绿 4） |
| R38-C3 | 修复 | 空转 Q3 · 裸奔 B3 | `server/src/providers/registry.ts`（mergedProvider） | 合并手写 6 字段丢 `enableEolDetection`/`probeMethod`/`probeEndpoint`/`eolDetectionRules` → `{ ...base, … }` 保留静态探测字段 | `tests/providers-registry-merge.test.ts` 3/3（首跑红 2） | 写前备份 `codelens-run/backups/20261223-195917-864729-…` | **验收绿**（红 2 → 绿 3） |
| R38-C4 | 精炼 | 结构债 Q4 · 裸奔 B4 | `server/src/types/index.ts` | 重复 `export interface ProviderInfo` 两份 → 删第二份（9 行；182→173 行）；**零行为变化** | typecheck 0 + 全量 512/4018 全绿 | 写前备份 `codelens-run/backups/20261223-195939-399978-…` | **验收绿**（tsc 0 + 全量全绿） |

**行为变化声明**：
- R38-C1：修复 —— 非整数 limit 从「500 datatype mismatch」变为「截断后夹取」；非正/非有限/非数字仍回落默认 50（旧口径不变）。
- R38-C2：修复 —— 非整数 limit 从「静默空数组」变为「截断后夹取」；**非正值统一回落默认 10**（旧实现 `-3` 夹 1 属无判据依赖的边缘输入，与 runs/judge 列表口径对齐）。
- R38-C3：修复 —— 合并视图恢复静态探测字段（EOL 自动探测重新生效）。
- R38-C4：精炼 —— 零行为变化（TS declaration merging 后类型逐字段相同）。

---

## ③ 执行（逐张单红 → 绿）

### R38-C1 · runs 列表 limit 边界（修复 · 5 例）

- **落盘** `server/tests/runs-list-limit-boundary.test.ts`（5 例）：
  1. `limit=2.5` → 200 且截断为 2（此前抛 `datatype mismatch`）；
  2. `limit=0.5` → 下界夹取 1；
  3. `limit=abc / 0 / -5 / Infinity` → 回落默认 50（200 全量返回）；
  4. `limit=999` 夹上限 200 / 缺省走默认 50；
  5. `RunStateService.list` 内部防御：直传 2.5 → 截断 2；NaN → 50；-1 → 1。
- **红 → 绿**：首跑 **3 failed / 2 passed**（`limit=2.5`、`limit=0.5`、service 直传 2.5 均抛 `Error: datatype mismatch` 于 `src/repositories/db.ts:77`）→ 改控制器（`Math.trunc` + `Math.max(1, …)` + `Math.min(…,200)`）+ service `safeLimit` → **5/5 绿**。
- **行数**：`run-state.service.ts` 354→356（上限 357，余 1）；`runs.controller.ts` 139→141（无豁免，≤300 新文件上限）。

### R38-C2 · sessions 检索 limit 边界（修复 · 4 例）

- **落盘** `server/tests/sessions-search-limit-boundary.test.ts`（4 例）：
  1. `limit=2.5` → 截断 2，返回 2 条会话命中；
  2. `limit=1.9` → 截断 1，返回 1 条；
  3. `limit=abc / Infinity / 0` → 回落默认 10（返回 2 条）；
  4. `limit=-3` → 非正值回落默认 10（与 runs/judge 同口径）。
- **红 → 绿**：首跑 **2 failed / 2 passed**（stderr：`[search] 检索失败（降级为空）: datatype mismatch` ×2）→ 改 controller 截断 → **4/4 绿**。
- **行数**：`sessions.controller.ts` **350/350** 保持（零余量：新增 2 行代码 + 1 行注释，由 2 对 type import 并一行对冲）。

### R38-C3 · provider registry 合并保留探测字段（修复 · 3 例）

- **落盘** `server/tests/providers-registry-merge.test.ts`（3 例）：
  1. 同 id 合并（同步层 `deepseek` 镜像）→ 保留 `enableEolDetection=true` / `probeMethod='models'`；
  2. `listProviders` 同口径 + models 按 id 合并（静态保留、同步优先）；
  3. 同步层独有 provider（`openai-compatible`）保持原样、不虚填内置字段（反向护栏）。
- **红 → 绿**：首跑 **2 failed / 1 passed**（`expected undefined to be true`）→ `mergedProvider` 改 `{ ...base, name: synced.name || base.name, … }` → **3/3 绿**。

### R38-C4 · 重复 ProviderInfo 声明（精炼 · 零行为变化）

- **改动**：删 `server/src/types/index.ts` 第二份 `export interface ProviderInfo`（9 行 + 空行；182→173 行）。第一份（含 probe 四字段）保留。
- **等价证据**：TS declaration merging 前后字段并集逐字段相同；`tsc --noEmit` exit 0；全量 **512 文件 / 4018 用例全绿**（与基线 509/4006 相比 = +3 文件 / +12 用例，全部来自 C1/C2/C3 新判据）。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/runs-list-limit-boundary.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/runs-list-limit-boundary.test.ts` | runs 列表 limit 非整数 → 不再 500；夹取口径；service 内部防御 | 5/5 绿 |
| `server/tests/sessions-search-limit-boundary.test.ts` | 同上（替换文件名） | 跨会话检索 limit 非整数 → 不再静默空数组；夹取口径 | 4/4 绿 |
| `server/tests/providers-registry-merge.test.ts` | 同上（替换文件名） | 合并层保留静态 EOL 探测字段；models 合并；独有 provider 不受影响 | 3/3 绿 |
| 既有 sessions / runs / model-sync / registry 相关判据 | 全量 `vitest run` | 无回归（含 C4 精炼等价） | 全绿 |

- 新增判据 3 文件 / **+12 用例**；全量 **509 文件 4006 用例 → 512 文件 4018 用例**（failed 0 / pending 0）。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R38-C1 | 38 | 修复 | 空转 Q1 · 裸奔 B1 | runs 列表 limit 截断夹取 + service 内部防御（2 src + 1 判据文件） | 自用中（验用）：判据 5 例 | 验收绿（红 3 → 绿 5） |
| R38-C2 | 38 | 修复 | 空转 Q2 · 裸奔 B2 | sessions 检索 limit 截断夹取（1 src + 1 判据文件；行数 350/350 保持） | 自用中（验用）：判据 4 例 | 验收绿（红 2 → 绿 4） |
| R38-C3 | 38 | 修复 | 空转 Q3 · 裸奔 B3 | registry 合并保留 base 静态探测字段（1 src + 1 判据文件） | 自用中（验用）：判据 3 例 | 验收绿（红 2 → 绿 3） |
| R38-C4 | 38 | 精炼 | 结构债 Q4 · 裸奔 B4 | 删重复 ProviderInfo 声明（1 src；零行为变化） | — | 验收绿（tsc 0 + 全量 512/4018） |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1798027237796`（2026-12-23T12:00:37.795Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round38-vitest.json`（cwd=server） | **512 文件 / 1558 suites / 4018 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | **1244/1244 达标 / 0 越线**（豁免 91；sessions.controller 350/350 保持、run-state 356/357 余 1） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（cli=73; targets=464; exports=1170; dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（8 路径 = 本轮改动文件全集） | **0/8 命中 protected**（baseline 754） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 754 / 现扫 757；drift 0 / missing 0 / **added 3** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 38：新增 3 判据纳入 protected（runs-list-limit-boundary / sessions-search-limit-boundary / providers-registry-merge）"
```

> 前置 `--check`：drift 0 / missing 0 / added 3（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 38（全量 512 文件 / 4018 用例）。
- §4 扫描器 / protected 核对器 / 汇总 / 棘轮 / 重锚读数 → 轮 38（check-protected 0/8；reanchor 754/757 added 3；1244/1244）。
- §5 新增「轮 38 · 查询边界 + 注册表合并（R38-C1..C4）」段。
- §6 新增 3 条维护口径（runs 列表 limit / 检索 limit / registry 合并）+ 精炼记录。

---

## 收口总结

轮 38（**查询数值边界 + provider 注册表合并收口**）四拍闭环：**修复 runs 列表非整数 limit → 500**（控制器 `Math.trunc` 夹取 + service 内部防御；R38-C1，红 3 → 绿 5）；**修复 sessions 检索非整数 limit → 静默空数组**（截断夹取，行数 350/350 保持；R38-C2，红 2 → 绿 4）；**修复 provider registry 合并丢 EOL 探测字段**（`{ ...base, … }` 保留静态探测字段；R38-C3，红 2 → 绿 3）；**精炼重复 `ProviderInfo` 声明**（零行为变化；R38-C4）。判据 3 文件 / 12 例（首跑红 7 → 绿 12）；全量 **512 文件 / 4018 用例全绿**（+3 文件 / +12 用例）；9 项门禁全绿 exit 0；D4 drift 0 / missing 0 / added 3（只提案）；`check-protected` 0/8；账本已同步。

## 剩余风险（入册）

1. **行数零余量**：`sessions.controller.ts` 350/350（本轮靠 import 合并对冲）、`model-sync.service.ts` 673/673（未动）、`executor.service.ts` 753/754（余 1）、`run-state.service.ts` 356/357（余 1）→ 后续改这些文件需同步腾行。
2. **sessions 检索 limit 负值语义**：本轮统一为「非正回落默认 10」（旧实现 -3 夹 1）；无消费方/判据依赖旧语义（已登记）。
3. **`rsi.controller.iterations` 的 limit 未截断**（`slice(0, 2.5)` 由 `Array#slice` 自行 ToInteger → 实际 trunc；无 bug 证据 → 未改，记观察）。
4. **承接轮 37 入册 12 项**（委托预算休眠 / 熔断即终止 run / D-03 红线 / 3 protected 死导出 / plan 多 done / 人格注入 / apiConsumers 近似 / Q5 / Q6 / 行数 / D4 added）：本轮复核无新证据，维持。
5. **D4 added 3**（本轮 3 份新判据）：待 guardian `--apply`（每期授权已覆盖）。
6. **本轮改动未改 protected**：5 src + 3 tests，`check-protected` 0/8；`reanchor --check` drift 0 / missing 0。

---

## 守护确认（guardian 独立复验 · 2026-12-23）

> 守护者（商汤小浣熊）在轮 38 驱动退出后独立复验；模型数据不作为守护证据（受管 node / 受管 Python 复跑）。

- **typecheck** `tsc --noEmit`（cd server）：0 错 PASS。
- **build** `tsc`（cd server）+ `scripts/build-hash.mjs`：tsc 0 错；buildHash unknown-1798028076299（2026-12-23T12:14:36.297Z）PASS。
- **全量测试** `vitest run --reporter=json --outputFile=../docs/review/guardian-round38-vitest.json`（cd server；守护者独立复跑）：**512 文件 / 1558 suites / 4018 用例全绿**（numPassedTests=4018 / failed 0 / pending 0 / success=true）PASS。
- **env 文档闸** `assert-env-docs.mjs`：85=85，独立读取键 1 PASS。｜ **架构漂移** `check-arch-drift.mjs`：PASS（2.78.0）。｜ **行数棘轮** `check-file-size.mjs`：1244/1244 达标 / 0 越线（sessions.controller 350/350、run-state 356/357 余 1）PASS。
- **扫描器自证** `scan-capabilities.mjs --selfcheck`：10/10（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170·dead=3）PASS。
- **D4 独立复现** 受管 Python `docs/review/guardian-d4-r25.py`：baseline 754 / current 757；drift 0 / missing 0 / added 3（runs-list-limit-boundary + sessions-search-limit-boundary + providers-registry-merge）PASS。
- **check-protected** `check-protected.mjs`（8 路径 = 本轮改动文件全集）：0/8 命中 protected（baseline 754）PASS。
- **源码核对**：runs.controller 141、run-state 356、sessions 350、registry 240、types/index 173；判据 5 + 4 + 3 例内容与收口记录一致 PASS。
- **账本验证**：文首轮 38 扫描 / §4 读数 / §5 轮 38 段 / §6 3 条维护口径已同步；§1 无需补（R38 判据不属 §1 列判据能力行）PASS。
- **守护结论**：11 项门禁全绿；D4 独立复现与驱动提案一致 → 已按「每期都授权」执行 `--apply`。

### D4 重锚（guardian 执行 · 每期都授权）

- `node scripts/reanchor-baseline.mjs --apply --reason="轮 38：新增 3 判据纳入 protected（runs-list-limit-boundary / sessions-search-limit-boundary / providers-registry-merge）"` → 基线 **754 → 757**（drift 0 / added 3）；备份 `.self-upgrade/baseline.json.bak.2026-12-23T12-21-31-252Z`；审计 `reanchor-my03qn09-r2vt`（before 754 / after 757；anomaly=false）。
- 复跑 `--check` 收敛：基线 757 / 现扫 757；drift 0 / missing 0 / added 0。
