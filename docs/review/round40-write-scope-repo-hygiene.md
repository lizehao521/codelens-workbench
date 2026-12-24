# 轮 40 完整收口总结 · 写范围锁词法自归一 + 仓储必填面收口（v4 第 20 轮 · 承接轮 39 UNEXEC）

> 轮次：40（2026-12-23）· 协议 v4 第 20 轮 · 混合模式（诊断 → 2a 修复 / 增强 / 精炼）· 四拍完整闭环。
> 用户指示：**按 v4 协议全文自主执行一整轮完整闭环（每轮四拍）**。
> **承接关系**：轮 39 在 ① 诊断 / ② 变更单草拟之后、③ 执行落盘之前收到收口请求 → ③④ 如实记 **UNEXEC**（轮 39 未验收绿）。按 v4 轮间铁律「上一轮未验收绿不开下一轮」→ **轮 40 从 R39-C1 起续跑**，并把轮 39 的 4 张单（R39-C1..C4）原样承接为 R40-C1..C4，另把本轮 ① 诊断新发现（`plan.repository` 两个零引用方法）另立 R40-C5。
> 主题落点：**2 项增强**（`writeScopeFor` 词法自归一：`./` 假阴性 + `..` 假阳性 / `CheckpointRepository.list` NaN → `LIMIT NaN` datatype mismatch）+ **3 项精炼**（删 4 个零引用仓储方法 + redirect-headers 尾注校正）+ **判据 2 文件 13 例**（首跑红 8 → 绿 13）。
> 落盘：`docs/review/round40-write-scope-repo-hygiene.md`（本文件）、`docs/review/round40-vitest.json`（全量 514 文件 / 4031 用例）、`docs/review/round40-baseline-vitest.json`（开工基线 512 文件 / 4018 用例）、`CAPABILITY-LEDGER.md`（轮 40 更新）、`RSI-REVIEW-LOG-NEW.md`（轮 40 节）；临时辅助脚本（`codelens-evolution-workbench/*.mjs` ×8）收口自删；未写 `.self-upgrade/`；`check-protected` **0/6**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 38 版 + 轮 39 状态记录）✓ ② 基线 typecheck exit 0 / 全量 **512 文件 / 1558 suites / 4018 用例全绿**（既有红 0）③ 轮次 40（承接轮 39 未收口单，靶区：写范围锁 + 仓储 LIMIT / 死方法面）④ 模式 混合（2a 修复·精炼·增强；本轮无 2b / 2c）⑤ 四拍 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **10/10**（工具 30 / 未注册 0；路由 27/27；调度器 8；CLI 73；接线 464；端点 105 / 未引用 36；导出 1170 → 死导出 **3**，全 protected）→ 无新「已写未接线 / 零引用」可立接线单（导出级）；但**类方法级**零引用 4 个（见 R40-C3 / C5，`scan-capabilities` 扫的是导出面，扫不到类方法 → 本轮补了手工扫描）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **757 / 现扫 757**，drift 0 / missing 0 / added 0。
**残留物核对（开工）**：轮 39 记的 `scripts/_r39-*.mjs` ×7 + `server/scripts/.r39-vitest-report.json` 已不存在（全仓 grep `_r39` = 0）→ 无需清理。

---

## ① 诊断（双循环互审 → 双清单 + 咬合闭环 + 闸三问）

> 轮 40 的诊断由轮 39 已实跑的互审结果（R39-Q1..Q4）+ 本轮开工复核（新增 R40-Q5）组成：轮 39 未动一行代码 → 诊断仍然有效，本轮逐条复现确认后再动刀。

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假通过）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 处置方向 |
|---|---|---|---|---|---|
| R40-Q1（= R39-Q1） | 中 | `services/agent/write-guard.ts::writeScopeFor` + `tests/self-upgrade/write-scope.test.ts` | 写范围锁只做字符串前缀比较、**不做词法归一**，两个方向都错：`writeScopeFor('./src/x.ts', ['src'])` → `{allowed:false}`（**假阴性**）；`writeScopeFor('src/../../etc/passwd', ['src'])` → `{allowed:true}`（**假阳性**）。既有判据 7 例只覆盖「已归一的相对路径 + 反斜杠 + 相似名前缀」，`./` `..` 形态 **0 用例** → 判据面假绿。旧候选 `server/candidates/n14-human-promote.md §2`（N14-10）已给补丁，从未落地 | 今天唯一调用方 `fs-write.tool.ts` 传 path-jail 的 `sandboxRelative`（`path.relative` 结果，天然不含 `..` / `./`）→ 不可利用；但这是「闸门靠调用方自觉」的形状：第二个调用方（merge / 批量替换 / 子路径写入）传用户原串，锁立刻失效 | C1：纯函数内部自归一（posix normalize 折叠 `.`/`..` + 前缀同样归一 + `..` 段 fail-closed）+ 判据 8 例（首跑红 6） |
| R40-Q2（= R39-Q2） | 低 | `repositories/checkpoint.repository.ts::list` | `Math.min(Math.max(Math.trunc(limit), 1), 200)` 链在 NaN 上传播：`Math.trunc(NaN)=NaN` → `Math.max(NaN,1)=NaN` → `Math.min(NaN,200)=NaN` → 把 NaN 绑给 SQLite `LIMIT ?` → **`datatype mismatch` 抛错**（本轮首跑实测：`Error: datatype mismatch` at `src/repositories/db.ts:77`） | 当前生产调用方 `CheckpointService.list` 不传 limit → 潜在不可达；但仓储是「内部防御」面（对照 R38-C1 `RunStateService.list` 的 `safeLimit`）→ 第二个调用方（分页端点 / 批量清理）传一个 NaN 就把只读面打成 500 | C2：非有限 limit 回落默认 200（NaN-safe）+ 判据 5 例（首跑红 2） |
| R40-Q3（= R39-Q3） | 低 | `repositories/checkpoint.repository.ts::listPruned` / `listOldRuns` | 两个公有方法**全仓 0 引用**（`server/src` / `server/tests` / `scripts` / `client` / `server/scripts` / `docs` 代码面全 0；仅 `docs/audit` 历史判决文里提及旧名）→ 死方法候选。`listOldRuns` 还带一处不实注释「保留策略：先到先淘汰」（真实保留策略在 `checkpoint.service.prune`，走 `listActiveRunsOldest` / `markPruned`） | 死方法「看起来像有分页/保留能力」= 能力账本假活；后续接手者会误用 `.slice(Math.max(limitRuns, 0))` 这个「切片不是限制」的实现 | C3：删除两方法（精炼 · 零行为变化） |
| R40-Q4（= R39-Q4） | 观察 | `utils/redirect-headers.ts` 尾注 | 文件尾测试备注写「（该用例目前**不在** tests/ 里 —— tests/ 属人所有，需人工 promote）」；实况：`server/tests/redirect-headers.test.ts` **存在**（14 例，含 R16-C2 的裸 `*-key` 三头用例）→ 文档漂移 | 读注释的人以为判据缺失 → 重复补判据 / 不敢改 | C4：尾注校正（精炼 · 只改注释） |
| R40-Q5（本轮新发现） | 低 | `repositories/plan.repository.ts::getActiveBySession` / `setRunId` | 本轮用「仓储类方法零引用扫描」扫出同形的另两个死方法：`getActiveBySession(sessionId)`（`SELECT … LIMIT 1`）与 `setRunId(id, runId, updatedAt)`（UPDATE）全仓 0 引用（`server/src` / `server/tests` / `scripts` / `client`；docs 仅历史判决文提及） | 同 Q3：能力面假活 + `run_id` 写入路径看起来存在其实没有调用方（`agent_plans.run_id` 只能靠 insert 时写） | C5：删除两方法（精炼 · 零行为变化） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 位置 | 现象 | 风险 | 处置方向 |
|---|---|---|---|---|
| R40-B1 | `write-guard.ts::writeScopeFor` | 词法不变式（「归一后才比较」）没有闸：锁的正确性依赖调用方先归一 —— 判据只测了已归一形态 → **裸奔**（不可验证） | 第二个调用方一改就破防 | C1 |
| R40-B2 | `checkpoint.repository.ts::list` | `LIMIT` 参数没有「非有限值」闸（只做了 trunc + clamp，NaN 穿透） | 只读面 500 | C2 |
| R40-B3 | `checkpoint.repository.ts` | 仓储类方法没有「零引用即红」的闸（导出级扫描器扫不到类方法）→ 死方法只能靠手工发现 | 死方法堆积 | C3（本轮实测扫描：修复后 0 个零引用仓储方法） |
| R40-B4 | `redirect-headers.ts` 尾注 | 注释与 tests 实况不符（文档面裸奔） | 误导后人 | C4 |
| R40-B5 | `plan.repository.ts` | 同 B3 | 死方法堆积 | C5 |

**咬合闭环**：Q1↔B1（C1）；Q2↔B2（C2）；Q3↔B3（C3）；Q4↔B4（C4）；Q5↔B5（C5）。

**闸三问**：
- R40-C1：判据=`tests/write-scope-lexical.test.ts`（8 例）+ 既有 `tests/self-upgrade/write-scope.test.ts`（7 例不回归）；闸门=全量回归 + `check-file-size` + `check-protected`；账本=§6 维护（写范围锁必须自归一）。
- R40-C2：判据=`tests/checkpoint-list-limit-boundary.test.ts`（5 例）；闸门=同上；账本=§6 维护（checkpoint list limit 非有限回落 200）。
- R40-C3：判据=typecheck exit 0 + 全量 514/4031 全绿（零行为变化证据）+ 仓储类方法零引用扫描归 0；闸门=`tsc --noEmit`；账本=§5 轮 40 段 + §6 维护（零引用仓储方法已删）。
- R40-C4：判据=typecheck exit 0 + 全量全绿（只改注释）；闸门=`tsc --noEmit`；账本=§5 轮 40 段。
- R40-C5：判据=同 C3；闸门=`tsc --noEmit`；账本=§5 轮 40 段。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R40-C1 | 增强 | 空转 Q1 · 裸奔 B1（承接 R39-C1） | `server/src/services/agent/write-guard.ts`（writeScopeFor） | 词法不自洽（`./` 假阴性 / `..` 假阳性）→ `normalizeRelPath`（`posix.normalize` + 去尾斜杠）+ 归一后 `..` 开头 fail-closed + 前缀同样归一 | `tests/write-scope-lexical.test.ts` 8/8（首跑红 6） | 写前备份 `codelens-run/backups/20261223-220741-730353__…write-guard.ts.bak` | **验收绿**（红 6 → 绿 8） |
| R40-C2 | 增强 | 空转 Q2 · 裸奔 B2（承接 R39-C2） | `server/src/repositories/checkpoint.repository.ts`（list） | `Math.trunc(NaN)` 链把 NaN 绑进 `LIMIT ?` → `datatype mismatch` → `Number.isFinite(limit) ? Math.trunc(limit) : DEFAULT_LIST_LIMIT` 后再夹 [1,200] | `tests/checkpoint-list-limit-boundary.test.ts` 5/5（首跑红 2） | 写前备份 `…20261223-220750-536993__…checkpoint.repository.ts.bak` | **验收绿**（红 2 → 绿 5） |
| R40-C3 | 精炼 | 结构债 Q3 · 裸奔 B3（承接 R39-C3） | `server/src/repositories/checkpoint.repository.ts` | 删 `listPruned` / `listOldRuns` 两个零引用方法（185→188→170 行，净 −15） | typecheck 0 + 全量 514/4031 全绿 + 零引用仓储方法扫描 0 | 写前备份 `…220806-646520__…checkpoint.repository.ts.bak` | **验收绿**（零行为变化） |
| R40-C4 | 精炼 | 观察 Q4 · 裸奔 B4（承接 R39-C4） | `server/src/utils/redirect-headers.ts` | 尾注「用例不在 tests/ 里」与实况不符 → 改为指向 `tests/redirect-headers.test.ts`（100→101 行） | typecheck 0 + 全量全绿（只改注释） | 写前备份 `…20261223-220818-433664__…redirect-headers.ts.bak` | **验收绿** |
| R40-C5 | 精炼 | 结构债 Q5（本轮新）· 裸奔 B5 | `server/src/repositories/plan.repository.ts` | 删 `getActiveBySession` / `setRunId` 两个零引用方法（117→100 行，净 −17） | typecheck 0 + 全量 514/4031 全绿 + 零引用仓储方法扫描 0 | 写前备份 `…20261223-220810-960694__…plan.repository.ts.bak` | **验收绿**（零行为变化） |

**行为变化声明**：
- R40-C1：增强 —— `writeScopeFor` 的**已归一合法路径**行为逐字不变（既有 7 例全绿）；新增 `./` 折叠（假阴性修复）与 `..` 上跳段 fail-closed（假阳性修复）；未声明前缀（空 / null）时仍直接放行（自由对话行为不变）。
- R40-C2：增强 —— 有限 limit 的 trunc + 夹取 [1,200] 不变（2.5→2、-1→1、Infinity→200 均与旧口径一致）；仅 NaN（旧：抛 `datatype mismatch`）改为回落默认 200。
- R40-C3 / C5：精炼 —— 删 4 个零引用方法，零行为变化（无调用方；`tsc` 0 + 全量全绿）。
- R40-C4：精炼 —— 只改注释，零行为变化。

---

## ③ 执行（逐张单红 → 绿）

### R40-C1 · 写范围锁词法自归一（增强 · 8 例）

- **先写判据** `server/tests/write-scope-lexical.test.ts`（8 例）：
  1. `'./src/x.ts'` + `['src']` → allowed（假阴性修复）；
  2. `'src/../../etc/passwd'` + `['src']` → 拒绝，reason 含原路径（假阳性修复）；
  3. `'src/./utils/../utils/a.ts'` + `['src/utils']` → 放行（归一后仍在范围内）；
  4. `'src/../etc/x'` + `['src']` → 拒绝（归一后落到范围外）；
  5. 前缀 `'./src/'` 与 `'src'` 等价；
  6. 反斜杠 + 相似名前缀边界不回退（`src\\x.ts` → 放行；`src/utilss/a.ts` vs `src/utils` → 拒绝）；
  7. leading `..` 一律拒绝（`../src/x.ts` / `src/..` / `..`）；
  8. 未声明前缀（null / []）行为不变（放行）。
- **首跑红**：**6 failed / 2 passed**（失败例：`./src/x.ts` expected false→true；`src/../../etc/passwd` expected true→false；3、4、5、7 同型）。
- **实现**（`write-guard.ts`）：
  - 新增 `normalizeRelPath(p)`：`path.posix.normalize(p.replace(/\\/g, '/')).replace(/\/+$/, '')`（纯词法折叠，无 IO）。
  - `writeScopeFor`：先归一 `relPath`；`norm === '..' || norm.startsWith('../')` → fail-closed 拒绝（reason：`NOT_RUN：写入路径 … 含上跳段（..），不接受`）；前缀同样归一（`''` / `'.'` / `'..'` / `'../…'` 视为无效前缀跳过）；比较改成「归一后精确相等或前缀 + `/`」。
  - `import path from 'node:path'`（新 import；`write-guard.ts` 198→211 行，≤300 默认上限）。
- **复跑**：`tests/write-scope-lexical.test.ts` 8/8 ✓ + 既有 `tests/self-upgrade/write-scope.test.ts` 7/7 ✓（既有判据零回归）→ 两文件 15/15 绿。

### R40-C2 · CheckpointRepository.list NaN 边界（增强 · 5 例）

- **先写判据** `server/tests/checkpoint-list-limit-boundary.test.ts`（5 例；`createDb(':memory:')` + `SCHEMA_SQL` + 直接 `CheckpointRepository`，插 3 条 se_limit_a + 1 条 se_limit_b）：
  1. `list(undefined, NaN)` → 不抛错 + 4 条；
  2. `list('se_limit_a', NaN)` → 3 条；
  3. `list(undefined, Infinity)` → 4 条（旧口径一致）；
  4. `list(undefined, 2.5)` → 2 条（截断）；
  5. `list(undefined, -1)` → 1 条（下界夹取）。
- **首跑红**：**2 failed / 3 passed**（1、2 抛 `Error: datatype mismatch` at `src/repositories/db.ts:77` via `checkpoint.repository.ts:164`）。
- **实现**：`const safe = Number.isFinite(limit) ? Math.trunc(limit) : DEFAULT_LIST_LIMIT; const capped = Math.min(Math.max(safe, 1), DEFAULT_LIST_LIMIT);`（3、4、5 旧口径保持）。
- **复跑**：5/5 绿。

### R40-C3 · 删 checkpoint.repository 两个零引用方法（精炼 · 零行为变化）

- **改动**：删 `listOldRuns(limitRuns)`（含不实注释「保留策略：先到先淘汰」）与 `listPruned(limit = 500)`；185 → 170 行（期间 C2 +3 行 → 188 → 177 → 170）。
- **等价证据**：全仓 grep（`server/src` / `server/tests` / `scripts` / `client` / `server/scripts`）两方法名 0 引用；`tsc --noEmit` exit 0；全量 514/4031 全绿。

### R40-C4 · redirect-headers 尾注校正（精炼 · 只改注释）

- **改动**：尾注「（该用例目前**不在** tests/ 里 …）」→「（用例已 promote 到 `server/tests/redirect-headers.test.ts`；R40-C4 校正旧注记——那句是 R16 之前的状态）」。100 → 101 行。
- **等价证据**：只动注释块；`tsc` 0；`tests/redirect-headers.test.ts` 14/14 绿。

### R40-C5 · 删 plan.repository 两个零引用方法（精炼 · 零行为变化）

- **改动**：删 `getActiveBySession(sessionId)` 与 `setRunId(id, runId, updatedAt)`；117 → 100 行（净 −17）。
- **等价证据**：全仓 grep 0 引用；`tsc --noEmit` exit 0；`tests/plan.service.test.ts` 6/6、`plan-mode` 13/13、`plan-controller-http` 7/7 全绿；全量全绿。
- **顺带核对**：`plan.controller.list` 的 `query.data.limit` 由 `PlanListQuerySchema`（`z.coerce.number().int().min(1).max(100).default(50)`）校验 → 整数且夹界，无 R38 同型问题（本轮未改）。

### 仓储类方法零引用扫描（本轮新增的自证口径）

- 手工扫描（`codelens-evolution-workbench/deadmethods.mjs`，收口自删）：遍历 `server/src/repositories/*.ts` 的类方法名，在全 `server/src` 文本计引用数；初扫得 4 个 `refs=1`（只有定义）：`checkpoint.listOldRuns` / `checkpoint.listPruned` / `plan.getActiveBySession` / `plan.setRunId`；修后复扫 **0 个**。
- 说明：`scan-capabilities.mjs` 的 `deadExports` 是**导出级**（`export` 声明），类方法级零引用不在其口径内 → 本轮用一次性扫描补上，结论记入账本 §6（后续轮可考虑把「类方法级」纳入常设口径，另立单）。

### 测试备注（阶段三）

| 判据文件 | 运行方式 | 目的 | 预期 |
|---|---|---|---|
| `server/tests/write-scope-lexical.test.ts` | `cd server && node node_modules/vitest/vitest.mjs run tests/write-scope-lexical.test.ts` | 写范围锁词法自归一（`./` 折叠 / `..` fail-closed / 前缀归一） | 8/8 绿 |
| `server/tests/checkpoint-list-limit-boundary.test.ts` | 同上（替换文件名） | `CheckpointRepository.list` NaN / Infinity / 小数 / 负值 边界 | 5/5 绿 |
| 既有 `tests/self-upgrade/write-scope.test.ts`（7 例） | 同上 | 已归一合法路径零回归 | 7/7 绿 |
| 既有 checkpoint / plan / redirect-headers 判据（11 文件 105 例） | 同上（本轮定向复跑） | C3/C4/C5 零行为变化证据 | 全绿 |
| 全量 `vitest run` | `cd server && node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round40-vitest.json` | 无回归 | 514 文件 / 4031 用例全绿 |

- 新增判据 2 文件 / **+13 用例**；全量 **512 文件 4018 用例 → 514 文件 4031 用例**（failed 0 / pending 0）。

---

## ④ 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R40-C1 | 40（承接 39-C1） | 增强 | 空转 Q1 · 裸奔 B1 | `writeScopeFor` 词法自归一 + `..` fail-closed（1 src + 1 判据文件） | 自用中（验用）：判据 8 例 | 验收绿（红 6 → 绿 8） |
| R40-C2 | 40（承接 39-C2） | 增强 | 空转 Q2 · 裸奔 B2 | `CheckpointRepository.list` 非有限 limit 回落 200（1 src + 1 判据文件） | 自用中（验用）：判据 5 例 | 验收绿（红 2 → 绿 5） |
| R40-C3 | 40（承接 39-C3） | 精炼 | 结构债 Q3 · 裸奔 B3 | 删 checkpoint.repository 两零引用方法（1 src；净 −15 行） | — | 验收绿（tsc 0 + 全量 514/4031） |
| R40-C4 | 40（承接 39-C4） | 精炼 | 观察 Q4 · 裸奔 B4 | redirect-headers 尾注校正（1 src；只改注释） | — | 验收绿（tsc 0 + 全量全绿） |
| R40-C5 | 40（本轮新） | 精炼 | 结构债 Q5 · 裸奔 B5 | 删 plan.repository 两零引用方法（1 src；净 −17 行） | — | 验收绿（tsc 0 + 全量 514/4031） |

### 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；buildHash `unknown-1798035303573`（2026-12-23T14:15:03.571Z） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round40-vitest.json`（cwd=server） | **514 文件 / 1562 suites / 4031 用例全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | **1246/1246 达标 / 0 越线**（豁免 91；write-guard 211/300、checkpoint.repository 170/300、plan.repository 100/300、redirect-headers 101/300） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 10/10 PASS（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs`（6 路径 = 本轮改动文件全集） | **0/6 命中 protected**（baseline 757） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 757 / 现扫 759；drift 0 / missing 0 / **added 2** | 0 |

### D4 重锚提案（模型只提案；guardian 执行 · 用户「每期都授权」已覆盖）

```
node scripts/reanchor-baseline.mjs --apply --reason="轮 40：新增 2 判据纳入 protected（write-scope-lexical / checkpoint-list-limit-boundary）"
```

> 前置 `--check`：drift 0 / missing 0 / added 2（全为新增判据文件）。

### 能力账本更新（CAPABILITY-LEDGER.md）

- 文首「最近扫描」→ 轮 40（全量 514 文件 / 4031 用例）。
- §4 汇总 / protected 核对器 / 棘轮 / 重锚读数 → 轮 40（check-protected 0/6；reanchor 757→759 added 2；1246/1246）。
- §5 新增「轮 40 · 写范围锁词法自归一 + 仓储必填面收口（R40-C1..C5）」段（并记轮 39 UNEXEC → 轮 40 承接）。
- §6 新增 4 条维护口径（写范围锁自归一 / checkpoint list limit 非有限 / 零引用仓储方法已删 / redirect-headers 尾注）。

---

## 收口总结

轮 40（**写范围锁词法自归一 + 仓储必填面收口**，承接轮 39 UNEXEC 的 4 张单 + 新增 1 张）四拍闭环：**增强 `writeScopeFor` 词法自归一**（`./src/x.ts` 假阴性 + `src/../../etc/passwd` 假阳性两个方向同时修，前缀同样归一，`..` fail-closed；R40-C1，红 6 → 绿 8）；**增强 `CheckpointRepository.list` NaN 边界**（NaN 曾被绑进 `LIMIT ?` → `datatype mismatch`；非有限回落默认 200；R40-C2，红 2 → 绿 5）；**精炼删 4 个零引用仓储方法**（checkpoint.repository 2 + plan.repository 2，净 −32 行，零行为变化；R40-C3/C5）；**精炼校正 redirect-headers 尾注**（R40-C4）。判据 2 文件 / 13 例（首跑红 8 → 绿 13）；全量 **514 文件 / 4031 用例全绿**（+2 文件 / +13 用例）；9 项门禁全绿 exit 0；D4 drift 0 / missing 0 / added 2（只提案）；`check-protected` 0/6；账本已同步。

## 剩余风险（入册）

1. **写范围锁的「词法 vs 物理」差异**：`writeScopeFor` 只做词法归一（不解析符号链接）；物理边界仍由 `path-jail` 的 `resolveInSandboxAsync` 负责 —— 两个闸各管一段，后续若新增调用方必须仍然先过 path-jail 再进 writeScopeFor（建议后续轮在 `fs-write.tool.ts` 写一条静态护栏判据）。
2. **类方法级零引用不在 `scan-capabilities` 常设口径内**（本轮用一次性扫描补，结论已入账本）→ 是否把「类方法级」纳入扫描器另立单。
3. **`listOldRuns` 的 `.slice(Math.max(limitRuns, 0))`「切片≠限制」实现已随方法删除**（无调用方）；若未来要「按 run 保留策略」请直接复用 `checkpoint.service.prune`（`listActiveRunsOldest` + `markPruned`）。
4. **`plan.repository.setRunId` 删除后** `agent_plans.run_id` 只能靠 `insert` 时写（现状本来如此；无调用方依赖）→ 若未来需要「执行开始绑定 run」，按 `updateStatus` 同款补一个带判据的方法，不直接复活。
5. **承接轮 37/38 入册项**（行数零余量：executor 753/754、run-state 356/357、sessions.controller 350/350、model-sync 673/673 / 委托预算休眠 / 熔断即终止 run / D-03 红线 / 3 protected 死导出 / plan 多 done / 人格注入 / apiConsumers 105·36 近似 / Q5 / Q6 / rsi.iterations limit 观察 / sessions 检索 limit 负值语义）：本轮复核无新证据，维持。
6. **D4 added 2**（本轮 2 份新判据）：待 guardian `--apply`（每期授权已覆盖）。
7. **本轮改动未改 protected**：4 src + 2 tests，`check-protected` 0/6；`reanchor --check` drift 0 / missing 0。
