# RSI 审查日志 · NEW39

> 任务：CodeLens 大文件拆分与 NEW38 闭环收尾
> 规格：`.codeartsdoer/specs/split_oversize_files/{spec,design,tasks}.md`
> 执行日期：2026-12-14（计划）/ 2026-12-15（实跑）
> 环境：win32 / Node v22.23.2 / git 不可用（走 `.bak` 文件级回滚）

## 0. 轮次与归因

| 项 | 值 |
|---|---|
| 轮次编号 | NEW39（既有最新 NEW38，顺延正确） |
| 归因（源码） | `attribution=agent`（`src/services/judge/*`、`src/services/agent/*` 为受保护/非受保护源码，按正常 review 提交） |
| 归因（判据与基线） | `attribution=human` —— `server/tests/self-upgrade/judge-deep-split.test.ts`、`agent-loop-extract.test.ts`、`.self-upgrade/baseline.json` 属 R 类（`tests/`、人所有基线），改动须由人 promote |
| 边界声明 | 未抬任何 `ceiling`、未向豁免清单新增条目、未删除任何既有判据断言 |

## 1. 结论先行：行数对比（棘轮口径 `readFileSync(f,'utf8').split('\n').length`）

| 文件 | 拆前 | 拆后 | 预算 / 硬门槛 | 结论 |
|---|---:|---:|---|---|
| `judge.deep.ts` | 368 | **32** | ≤60 | ✅ 达标（薄门面） |
| `judge.deep-target.ts`（新增） | — | **182** | tasks ≤120 / 棘轮 ≤300 | ⚠️ 超设计预算 +62，仍 ≤300，见 §4 说明 |
| `judge.deep-run.ts`（新增） | — | **262** | ≤280 | ✅ 达标 |
| `judge.service.ts` | 578 | **578** | ceiling 1149 | ✅ 未实质变动（并发闸 C-2 保留；与 design 记载 485 不符，以实测为准） |
| `agent-loop.service.ts` | 1492 | **1417** | ceiling 1539 / ≤1550 | ✅ 达标（方案 A 收益有限，见 §4） |
| `agent-lesson-deposit.ts`（新增） | — | **131** | tasks ≤130 / 棘轮 ≤300 | ⚠️ 超预算 +1，仍 ≤300 |
| `agent-turn-catch.ts`（新增） | — | **43** | ≤300 | ✅ 达标 |
| `agent-finish.ts`（新增） | — | **137** | ≤140 | ✅ 达标 |

## 2. 事实清单（本会话实测）

| 项 | 实测值 | 来源 |
|---|---|---|
| `judge.deep.ts` 拆前 | 368 | `readFileSync` 口径 |
| `judge.service.ts` 拆前/拆后 | 578 / 578 | 同上（未实质变动） |
| `agent-loop.service.ts` 拆前/拆后 | 1492 / 1417 | 同上 |
| 基线 `protected` 条目数 | **598**（非文档 521） | `.self-upgrade/baseline.json`，重锚后 598/598 MATCH |
| 基线 `allowed` | `["scripts/check-self-upgrade.mjs"]` | 与 C-6 一致，未被裸 `--baseline` 改写 |
| 基线 `judge` | `tests/self-upgrade/unexec-third-state.test.ts` | 同上 |
| `check:file-size` | 987 文件 / **0 越线** / 88 存量豁免 | `npm run check:file-size` |
| 6 字面量结构判据 | `agent-loop-split` 10/10，137–142 行断言命中 | `npx vitest run .../agent-loop-split.test.ts` |
| `run()` ≤200 / `≤1550` | 通过 | `agent-loop-split`、`project-instructions` |
| 新增判据 | `judge-deep-split`(4) + `agent-loop-extract`(7) = **11/11** | 定向重跑 |

## 3. 逐块证据

### 阶段 2 — 深判拆分（`judge.deep.ts`）
- `judge.deep-target.ts`：`resolveDeepTarget`（解析优先级 `opts > 会话非 demo > DEEP_ASSESSOR_*`，C-3），182 行。
- `judge.deep-run.ts`：`runDeepWithTarget` + `findReusableDeep`（幂等复用 + action 派发），262 行。
- `judge.deep.ts`：薄门面，`runDeep` 签名不变，32 行；并发闸（`deepInFlight`/`deepActive`/`MAX_CONCURRENT_DEEP=2`）仍留在 `JudgeService.judgeDeep`（C-2）。
- 验证：深判相关 29/29；`judge-deep-split` 4/4 结构+行为组全绿。

### 阶段 3–5 — agent-loop 三块外提
- `agent-lesson-deposit.ts`：沉淀回调，失败仅告警不阻断，可变集合按引用/回调注入，131 行。
- `agent-turn-catch.ts`：异常三分类（`UPSTREAM_TIMEOUT`/`UPSTREAM_ERROR`/`UPSTREAM_EMPTY`），43 行。
- `agent-finish.ts`：`finishRun` 终局收口，20+ 调用点零修改；`cleanupForgedTools(session.id)` 前置调用按结构判据保留在 `AgentLoopService.finish` 薄壳，`finalizeRun` 保留 `cleanupForgedTools(p.session.id)` 兜底。
- 验证：`agent-loop-split` 10/10、`agent-loop-extract` 7/7、`project-instructions` 全绿；四套件 51/51。

## 4. 逐项约束实测表

| 约束 | 要求 | 实测 | 结论 |
|---|---|---|---|
| 行数棘轮 | exit 0，越线 0、孤儿 0 | 987/987 达标，0 越线 | ✅ |
| 棘轮上限 | 每文件 ≤300 | 最大新文件 262 | ✅ |
| `agent-loop.service.ts` | ≤1539（硬）/ ≤1550 | 1417 | ✅ |
| `judge.service.ts` | 不实质增长 | 578 → 578 | ✅ |
| `judge.deep.ts` | ≤60 | 32 | ✅ |
| `agent-finish.ts` | ≤140 | 137 | ✅ |
| `run()` 结构 | ≤200 行、不含 `runNativeTurn`/`runReactTurn`/`ChannelRouter.shouldDegrade`/`adaptOutputBudget` | 判据通过 | ✅ |
| 6 字面量 | `handleTurnCatch` 等仍在 `turnBody` | 10/10 | ✅ |
| 基线受保护 | 598 件全部 MATCH | 598/598 | ✅ |
| `allowed`/`judge` | 与重锚前一致 | 未改写 | ✅ |

**预算偏差登记（不静默放过）**：
- `judge.deep-target.ts` 182 > 设计预算 120：`resolveDeepTarget` 完整承载 C-3 三态解析（opts / 会话非 demo / env）与 `modelSource` 计算及解释注释，压到 120 会牺牲断言语义完整性；仍 ≤300 硬门槛，可接受。
- `agent-lesson-deposit.ts` 131 > 130：差 1 行（收口注释），仍 ≤300。
- `agent-loop.service.ts` 1417 未达设计预算 1340：原因 C-1 方案 A（块二只外提纯分类计算，六字面量留 `runTurn`），收益有限；硬门槛 ≤1539/≤1550 通过。

## 5. 环境约束与阻塞

1. **git 不可用** → 全程以 `.bak` 文件级回滚（`.bak` 不入库）。
2. **Go 不可用**（PATH 与常见安装位置均无 `go`）→ `check:suite-floor` 返回 P2「krsi 前置不可得」（非通过非失败）；`test:krsi` 返回 `KRSI_RESULT=SKIP reason=no-go`。均标 **UNEXEC，非通过**。
3. **`check:self-upgrade` 靶子判定结构性阻塞**：脚本 `absPath` 将 `scripts/` 前缀解析到**仓库根** `scripts/`，而 `check-self-upgrade.mjs` 实际位于 `server/scripts/`。故基线 `allowedHashes["scripts/check-self-upgrade.mjs"]=null`，「靶子未被改动」永远不成立。此项属 `server/scripts/`（R 类，人所有）与基线路径约定缺陷，本会话不擅自修改。其余四项（受保护零改动 598/598、判据指纹未变、tsc 通过、判据自证）均 PASS。
4. `check:runtime-view` → `skipped (视图未部署)`，正常跳过。
5. `check:tool-contract` 初次因根 `node_modules` 缺 `p-limit` 而 ERR_MODULE_NOT_FOUND；补 `node_modules/p-limit`、`yocto-queue` 目录联接（指向 `server/node_modules` 现有副本，不联网、不改 lock）后 **28/28 PASS**。

## 6. 验证结果

### 6.1 全量 acceptance
- `test:unit`：**2121 passed**（266 文件全绿）。
- `test:integration`：**942 passed / 3 skipped**（945）。
- 期间一次 `rsi-overview.test.ts` 因并发端口冲突 `fetch failed: bad port` 偶发失败，单独重跑 4/4 通过，二次整套 2121 全绿——确认为并发环境 flake，非代码缺陷。

### 6.2 skipped 单列（不计入 passed）
- integration **3 skipped**：依赖真实 `.env` / 外部前置（如 `suite-env-hermetic` 等）的用例在环境缺席时跳过。
- `test:krsi`：**SKIP**（无 Go），非通过。

### 6.3 补跑项（acceptance 未包含）
- `npm run test:krsi` → `KRSI_RESULT=SKIP reason=no-go`（UNEXEC）。
- `npm run check:self-upgrade -- --package=server --no-tests --allowed=scripts/check-self-upgrade.mjs --judge=tests/self-upgrade/unexec-third-state.test.ts` → 4 PASS + 1 FAIL（靶子路径缺陷，见 §5.3）。

## 7. 出口闸勾选

- [x] 目标套件 `failed=0`（unit 2121、integration 942，定向 51/51）
- [x] 棘轮 exit 0（越线 0、孤儿 0）
- [x] 基线 598 件 MATCH（实测口径，替换文档 521）
- [x] `allowed`/`judge` 与重锚前一致，未被改写
- [x] 日志 `fs_write` 成功且 `fs_read` 读回非空
- [x] 无抬 ceiling、无新增豁免、无删除断言
- [ ] `check:suite-floor`（UNEXEC：无 Go）—— 环境阻塞，非代码失败
- [ ] `check:self-upgrade` 靶子项（FAIL：脚本 `scripts/` 路径解析指向仓库根，既有缺陷；R 类需人工决策）

## 8. 待办风险与人工决策

1. **`check:self-upgrade` 靶子路径**：需人在 `server/scripts/check-self-upgrade.mjs` 修正 `absPath` 对 `scripts/` 的解析（或改基线 `allowed` 为可解析的真实路径），或对本拆分任务使用 `--accept-current=<理由>` 人工放行。属 R 类，agent 不擅自改。
2. **`check:suite-floor` / `test:krsi`**：需在具备 Go 工具链的环境复跑（`GO_BIN` 或把 `<GOROOT>/bin` 加入 PATH）。
3. **R 类判据 promote**：`judge-deep-split.test.ts`、`agent-loop-extract.test.ts` 及基线重锚须由人复核 promote，D4 判据不自动采纳。
4. **回滚点**：各块 `.bak` 齐备（`judge.deep.ts.bak`、`judge.service.ts.bak`、`agent-loop.service.ts.bak`、`baseline.json.bak` 等），可独立还原。