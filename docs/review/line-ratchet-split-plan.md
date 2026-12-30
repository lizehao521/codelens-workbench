# 行数豁免文件全量拆分清单与组合形态棘轮说明（批次 2.5）

> 生成时点：批次 2.5 M2 集成期（基于工作树现场实测生成；`agent-loop.service.ts` 等并发在途文件的行数以落地时 `git diff` 为准）。
> 行数口径统一为仓库棘轮 checker 口径：`readFileSync(p, 'utf8').split('\n').length`（带尾换行文件 = `wc -l` + 1）。

## 1. 批次 2.5 交付概览与读数

### 1.1 两道棘轮的关系

本批把「行数不增长」升级为**双层棘轮**：

1. **第一层（既有）：物理行数棘轮** `scripts/check-file-size.mjs` + `scripts/file-size-baseline.json`
   - 新文件/非豁免文件 checker 行数 `≤ 300`；存量豁免文件按 `ceiling` 封顶只缩不涨；缩到 `≤300` 的文件毕业移出清单。
   - 本批变动（仅改这 2 条，未做全局 `--tighten`，避免误改并发流在动文件的刻度）：
     - `server/src/repositories/schema.ts`：HEAD ceiling 800（原 checker 800 行）→ 拆后实测 **35** 行，已毕业移出清单；
     - `server/src/services/tx/checkpoint.service.ts`：ceiling **1437 → 915**（精确封顶到拆后实测 checker 行数，零余量）。
   - 清单规模：HEAD **96** 条 → 当前 **95** 条（减少 1 条），其中当前实际 >300 行的文件 95 个（`check-file-size.mjs` 退出码 0）。

2. **第二层（本批新增）：代码形态组合棘轮** `scripts/check-code-shape.mjs` + `scripts/lib/code-shape-scan.mjs` + `scripts/code-shape-baseline.json`
   - 根 npm 入口：`npm run check:code-shape`；CI 接线：`.github/workflows/ci.yml` 棘轮步骤中紧跟 `check-file-size.mjs` 执行。
   - 扫描范围：`server/src`、`client/src` 下的 `.ts`/`.tsx`（排除 `*.test.ts`、`*.test.tsx`、`*.d.ts`、隐藏目录、`node_modules`）。测试与 `.mjs` 脚本由第一层 300 行棘轮及各自专项闸约束，不纳入本门以避免测试 `describe` 大回调与并发 `.mjs` 噪音。
   - AST 引擎：TypeScript `createSourceFile`（经 `createRequire` 从脚本所在仓库的 `server/package.json` 解析 `typescript`，因此 `--root=<tmpdir>` 夹具测试无需在夹具目录安装依赖）。语法解析错误直接报 exit 2，绝不静默按 0 违规放行。
   - 三项指标（阈值常量 `RULES` 冻结：`maxLineLength=180`、`maxStatementsPerLine=1`、`maxFunctionLines=60`）：
     - `longLines`：去掉行尾 `\r` 后 `line.length > 180`（UTF-16 code units）的**行数**。
     - `multiStatementLines`：**语句列表直属语句**（仅取具有 `.statements` 数组的 AST 容器节点之 `statements` 元素，如 SourceFile/Block/ModuleBlock/CaseClause）在同一行出现 ≥2 条的**行数**。因此 `if (x) return 1;` 只计 1 条不误判，字符串字面量里的分号不计，`a(); b();` 计 1 个违规行。
     - `longFunctions`：函数声明/函数表达式/箭头函数/类方法/getter/setter/constructor 且具有 Block body，从 `getStart` 到 `body.end - 1` 跨度 >60 行的**函数个数**（嵌套函数各自独立计算）。无 Block 的表达式体箭头（如 `const f = () => 1`）不计。

### 1.2 代码形态门当前读数（生成时实测）

- 实时扫描目标文件 **654** 个；基线条目 **217** 条（仅收录至少一项指标 >0 的文件；三项全 0 不入基线，避免「未豁免文件」语义歧义）。
- 基线封顶计数之和（存量债务天花板）：`longLines` **171**、`multiStatementLines` **230**、`longFunctions` **203**。
- 当前工作树实时计数之和：`longLines` **171**、`multiStatementLines` **230**、`longFunctions` **203**（实时值 ≤ 基线封顶值即允许，多余收紧可经 `--tighten` 固化）。
- 当前判定：`evaluate` 违规数 **0**（应为 0）。

### 1.3 CLI 参数、退出码与防刷设计

| 参数 | 语义 | 退出码 |
|---|---|---|
| 无参数（默认检查） | 扫描 `server/src`+`client/src` 并按基线逐项判定；PASS 打印 `[PASS] 代码形态棘轮通过`；孤儿条目/已全 0 可毕业条目给提示不判红 | 通过 `0`；超基线或未入基线有违规 `1`；UNEXEC/用法错 `2` |
| `--root=<dir>` | 显式指定被扫根（测试夹具用）；目录不存在或扫到 0 个目标文件即拒绝，不回落真实仓库 | 异常 `2` |
| `--init` | **仅当基线文件不存在时**创建一次；基线已存在则拒绝覆盖且保持原字节不变 | 创建成功 `0`；已存在冲突 `1` |
| `--tighten --reason=<text>` | 必须带非空 `--reason`（缺则 `2`）；只下调/清全 0 与孤儿条目，**绝不新增条目、绝不抬高任何一项计数、不改 rules**；写前 `.bak`，追加 `scripts/code-shape-audit.jsonl`（`attribution:'human'`、`reason`、前后计数）；**审计写入失败时原子恢复原基线字节**，原子写临时文件 `finally` 清理 | 成功 `0`；缺 reason/IO 失败 `2` |
| `--self-test` | 完全 hermetic（临时目录造夹具并 spawn 真实 CLI 子进程验证 exit 0/1/2），不读写真实仓库基线；通过打印 `[PASS] 代码形态棘轮自证` | 通过 `0` / 失败 `1` |
| 未知参数 / 位置参数 / `--init`+`--tighten` | 参数白名单校验，拼错参数不允许静默跑默认逻辑 | `2` |

其它防假绿硬约束：
- `typescript` 加载失败、TS 语法解析失败、基线 JSON 语法错、基线 schema 非法（负数/浮点/字符串计数等）、**基线 JSON 任意层级重复 key**（严格解析器拒绝 `JSON.parse` 的静默覆盖）一律 exit `2`。
- 默认根（未传 `--root`）强制 `server/src` 与 `client/src` 两个目录同时存在；根解析取脚本位置 `rootFromHere(import.meta.url, 1)` 而非 cwd，故 `cd server && node ../scripts/check-code-shape.mjs` 不会误把 `server/` 当仓库根。
- 只有 `scripts/check-code-shape.mjs` 含字面量 `--self-test`；`scripts/lib/code-shape-scan.mjs` 全文不含该子串。自证已接入受保护的 `server/tests/scripts/gate-self-tests.test.ts` 的 `SELF_TEST_GATES`（项 `id: 'code-shape'`）。
- 测试（`server/tests/scripts/code-shape-ratchet.test.ts`）只用 `--root=<tmpdir>` 夹具，不在测试中硬断言「任意时刻全仓一定 0 违规」，防止并发工作流在测试瞬间新增一行长代码造成假红；全仓合规性由 CI 棘轮步骤独立把关。

### 1.4 两层指标的交叉读数（为什么需要两层门）

对当前剩余 95 个行数豁免条目：
- **46** 个文件同时也在代码形态基线中（既有行数堆叠，也有长行/单行多语句/长函数）。
- **7** 个 `src` 下文件不在代码形态基线里（行数 >300 但单行长度、单行语句数、函数长度全部合规——典型是纯类型表、长接口、多个短方法堆叠），它们拆分时主要是「按域分模块 + 聚合 re-export」，而不必先拆函数。
- **42** 个行数豁免文件位于 `scripts/`、`server/scripts/`、`server/tests/`、`client/tests/`（代码形态门扫描范围之外），仍由第一层 300 行棘轮约束。
- 当前行数小于基线 ceiling ≥20 行的「历史虚高余量」条目共 **6** 条（如 `judge.service.ts` 实测 582/ceiling 1149）。本批刻意不做全局 `--tighten`；建议在对应文件拆分时顺手用带理由的方式把 ceiling 压到实测值，消除「已缩小的文件还能再胖回去」的窗口。

## 2. 豁免文件处置优先级与通用规则

### 2.1 优先级波次定义

- **Wave A1（本批已毕业，1 条）**与 **Wave A2（本批已降顶，1 条）**：`schema.ts` 毕业移出清单；`checkpoint.service.ts` 封顶降到 915 并在下一刀继续拆向 ≤300。
- **Wave B（常规优先批，共 41 条）**：不在受保护前缀、当前未被并发流修改的 `server/src`/`client/src` 文件。按 AGENTS.md 自动采纳范围（D1：`src/tools/`、`src/utils/`、`client/src/components/` 等）与人工归因边界分别执行；每个文件拆完必须：① checker ≤300（毕业出清单）或下降 ceiling；② 若新建在 `server/src`/`client/src` 下，新模块必须满足代码形态三项 **0 违规**（函数 ≤60 行、行长 ≤180、单行 ≤1 语句）。
- **Wave C（受保护前缀批，共 50 条）**：路径落在基线保护范围（`server/tests/`、`client/tests/`、`server/scripts/`、`server/src/services/judge/`、`server/src/services/rsi/`、`server/src/services/eval/`）。改这些文件本身即改受保护基线，**必须显式 `attribution=human`、重锚 `.self-upgrade/baseline.json`、按 D4 由人 promote**，不能走自动采纳。
- **Wave D（并发在途/专项批，共 3 条）**：当前正被并发产品线工作流修改的文件（`agent-loop.service.ts`、`client/src/types/index.ts`、`AuditView.tsx`）。等并发批次合并落盘后再动，严禁本批强切造成冲突或覆盖。

### 2.2 拆前必查的两条隐性契约

1. **源码文本静态钉住（钉住线索列）**：仓内大量判据用 `readFileSync('.../xxx.service.ts')` 后直接断言方法签名或方法体里包含某段代码字面量（例如 `api-retired-endpoints.test.ts` 断言 `checkpoint.service.ts` 含 `pin(id: string, pinned: boolean)`）。下表「钉住线索」是**启发式预警而非定罪**（有的测试只读别的文件顺带提名字），但每次外搬前都必须打开命中的测试确认它钉的是导出行为还是源文件文本。若钉了方法体文本，原文件必须保留薄壳与钉住字面量（或按 Wave C/D4 由人改判据）。
2. **函数长度与文件行数联动**：外搬进**新模块**的代码受代码形态门 0 违规约束——**不能把 70/92/129/221 行的大方法原封不动搬进新文件**（那会立刻触发 `longFunctions` 违规 exit 1）。必须先在语义边界上拆成 ≤60 行的小函数再入新模块；原类里保留的委托方法本身也要短。类型 `interface`/`type` 不计入函数长度，纯类型外移最容易。

## 3. `agent-loop.service.ts` 专项拆分蓝图（当前 1543 checker 行，ceiling 1543）

### 3.1 为什么不能按普通 300 行大文件硬拆

1. **并发冲突**：并发产品线工作流正在持续修改 `agent-loop.service.ts`（以及 `agent-finish.ts`、`agent-tool-round.ts`、`call-resolver-stages.ts`、`runs.controller.ts` 等），它当前贴着 ceiling 1543 顶格运行。现在硬切必然与并发批次同文件冲突。
2. **受保护结构判据静态钉死方法位置与内部字面量**：`server/tests/self-upgrade/agent-loop-split.test.ts` 与 `agent-loop-extract.test.ts`（均在 `tests/` 受保护前缀内）直接读 `src/services/agent/agent-loop.service.ts` 源码文本，按「从签名行到下一个 `  private ` 行」切片取方法体做 `toContain` / `not.toContain` 断言。
   - 由此推出**两条机械纪律**：① 被切片断言钉住的方法不能挪出本文件；② **方法排列顺序与相邻方法间的 `private` 修饰符关系不能乱插**——若在两个被断言的 `private` 方法之间插入一个 `public` 方法，前一个方法的切片体会把这段 `public` 方法包进去，一旦含被 `not.toContain` 禁掉的字面量（如 `checkTermination(`、`runNativeTurn(`）就会误红。拆分时保持原有方法相对顺序和 `private` 相邻关系。

### 3.2 已完成的外提（严禁重复造同名/同职模块）

前序轮次（S6/C3/NEW39 等）已完成的外提单元，`agent-loop.service.ts` 已通过薄壳或 re-export 接线：
- `src/services/agent/run-assembly.ts`（131 行）：`prepareRun(`（含 `buildToolExecutor(`、`buildContextManager(`）；`run()` 必须含 `prepareRun(` 且不含 `new CallResolver`/`new CircuitBreaker`/`new ConvergenceDetector`。
- `src/services/agent/agent-lesson-deposit.ts`（220 行）：类内 `private maybeDepositLesson(` 薄壳（体内须含 `maybeDepositLesson({`）委托给它；`loopSrc` 必须含 `from './agent-lesson-deposit.js'`。
- `src/services/agent/agent-finish.ts`（191 行）：类内 `finish` 薄壳含 `finishRun(`；`loopSrc` 必须含 `from './agent-finish.js'`。
- `src/services/agent/agent-turn-catch.ts`：`handleTurnCatch(`（类内 `runTurn` 体内必须含它且不含 `ETIMEDOUT`/`UND_ERR_`）；`loopSrc` 必须含 `from './agent-turn-catch.js'`。
- `src/services/agent/agent-loop.helpers.ts`：`TrialLock`/`resolveTrialTarget`/`selectFilesToSnapshot`/`selectCreatedFiles` 已由 `agent-loop.service.ts` re-export。
- `src/services/agent/agent-tool-round.ts`（已存在，144 行）：**命名已占用**，后续给工具轮新模块起名时不得覆盖它，也不要把 221 行的 `executeToolRound` 直接塞进去（144+221 远超 300 行上限）。

### 3.3 当前类内方法清单与被钉住情况（AST 实测）

类 `AgentLoopService` 当前跨度：行 224–1542。方法长度/行段如下（`钉住` 指 `agent-loop-split.test.ts` / `agent-loop-extract.test.ts` 对本文件方法体源码有字面量断言）：

| 方法 | 当前行段 | 行数 | 结构判据钉住要求摘要 |
|---|---|---|---|
| `router` | 263–265 | 3 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `prepareSession` | 270–359 | 90 | 钉住：必须存在 `private async prepareSession(`，体内含 `sse.beginRunStage()`/`fallbackBudget.reserve`/`sessions.create(`/`runState?.start(`/`startTrace(`/`abortRegistry.register(`/`new RunCancellation()`/`createBudget(`。 |
| `run` | 361–489 | 129 | 钉住：`run` 切片 ≤200 行，含 `prepareRun(`/`this.prepareSession({`/`this.runLoop(`/`this.finalizeRun({`，禁直接内联 runTurn/工具轮/终止判定等字面量。 |
| `runLoop` | 492–498 | 7 | 钉住：含 `this.runTurnLoop(`，禁含 `checkTermination(`/`contextManager.buildView(`/`this.runTurn({`/`this.finishWithFinalAnswer(`/`this.executeToolRound({`。 |
| `resolveThinkingLevel` | 501–512 | 12 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `runPreludeSlots` | 515–575 | 61 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `buildLoopState` | 578–636 | 59 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `emitMeta` | 639–657 | 19 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `runTurnLoop` | 660–666 | 7 | 钉住：体内含 `this.prepareTurn(` 与 `this.dispatchTurn(`。 |
| `prepareTurn` | 669–714 | 46 | 钉住：体内含 `checkTermination(`/`contextManager.buildView(`/`view.compactionFailed`/`view.overBudget`。 |
| `adaptThinkingDowngrade` | 717–745 | 29 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `dispatchTurn` | 748–784 | 37 | 钉住：体内含 `this.runTurn({`/`this.finishWithFinalAnswer(`/`this.executeToolRound({`，禁含 `runNativeTurn(`/`runReactTurn(`/`ChannelRouter.shouldDegrade`/`adaptOutputBudget`。 |
| `finalizeRun` | 787–815 | 29 | 钉住：`private finalizeRun(` 体内含 `runCancel?.dispose()`/`abortRegistry.release`/`endTrace`/`fallbackBudget.recordUsage`。 |
| `executeToolRound` | 821–1041 | 221 | 钉住：含 `private async executeToolRound(`、`this.finish(sse, session, 'aborted'`、`this.finish(\n`（多行调用形态），`return { terminated: true };` **恰好 4 次**，且含 `return { terminated: false };`。 |
| `finishWithFinalAnswer` | 1044–1092 | 49 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `runTurn` | 1102–1198 | 97 | 钉住：含 `runNativeTurn({`/`runReactTurn({`/`ChannelRouter.shouldDegrade(err)`/`adaptOutputBudget(maxTokens)`/`kind: 'degraded'`/`kind: 'retry'` 及 `handleTurnCatch(`，不含 `ETIMEDOUT`/`UND_ERR_`。 |
| `recordSpan` | 1209–1225 | 17 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `sessionExists` | 1228–1230 | 3 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `withWorkspace` | 1239–1242 | 4 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `selectTools` | 1244–1248 | 5 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `reExecuteStep` | 1251–1321 | 71 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `insertResumeToolFailure` | 1329–1337 | 9 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `closeFailedRun` | 1340–1350 | 11 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |
| `finish` | 1352–1398 | 47 | 钉住：薄壳体内含 `finishRun(`（委托到 `agent-finish.js`）。 |
| `maybeDepositLesson` | 1407–1437 | 31 | 钉住：薄壳体内含 `maybeDepositLesson({`（委托到 `agent-lesson-deposit.js`）。 |
| `runRsiBridge` | 1450–1541 | 92 | 未被上述两个静态结构判据直接钉方法体（外移前仍需 grep 全仓测试确认无其它字面量断言） |

### 3.4 路径 1：不改受保护判据的可执行外提方案（待并发批次落盘后做）

只外移**未被静态钉住**的类型接口与方法，并在被钉方法内只抽「不含钉住/禁用字面量、不含 `return { terminated: ... }` 语句」的内部段落：

1. **接口类型外置** → 新建 `agent-loop.types.ts`（规划名，预计 ~175 行）：把 `AgentRunRequest`（约 38 行）、`AgentLoopDeps`（约 103 行）、`RunLoopParams`（约 27 行）及内部 `TurnView`/`ProviderTools`/`PreludeSections`/`TurnPrep`/`LoopState` 移入；`agent-loop.service.ts` 用 `export type { ... }` re-export，保证所有 `import type { ... } from '.../agent-loop.service.js'` 不变。**类型不占函数长度配额**。
2. **恢复/断点续跑辅助外置** → 新建 `agent-loop-resume.ts`（规划名，预计 ~130 行）：承接 `reExecuteStep`（71 行）、`insertResumeToolFailure`（9 行）、`recordSpan`（17 行）、`sessionExists`（3 行）。注意 `reExecuteStep` 本身 >60 行，必须拆成 ≤2 个 ≤60 行纯步骤函数再导出，类内留短委托壳。
3. **RSI 桥接外置** → 新建 `agent-loop-rsi-bridge.ts`（规划名，预计 ~120 行）：承接 `runRsiBridge`（92 行）。同样须把内部桥接循环拆成 ≤60 行子函数（`runRsiBridge` 在 `knowledge-base-writer.test.ts` 中以 `runRsiBridge: vi.fn()` mock 形态出现在宿主依赖里，外移后保持类上 `private runRsiBridge` 委托壳或按测试 mock 点核查再动）。
4. **循环前状态构建与小工具方法外置** → 新建 `agent-loop-state.ts`（规划名，预计 ~150 行）：承接 `buildLoopState`（59 行）、`resolveThinkingLevel`（12 行）、`adaptThinkingDowngrade`（29 行）、`emitMeta`（19 行）、`withWorkspace`、`selectTools` 中未被其它测试钉字面量的部分（`buildLoopState` 内部拼接段拆成纯函数以免超 60 行函数线）。**铁律**：**保持原有方法在文件中的相对行序与 `private` 相邻关系**，只在原位置替换成一行薄委托 `return xxxState(...)`，委托函数定义在新模块，原文件物理行数自然减少，也不会因插入 `public` 方法把前一个被钉方法的切片撑大。
5. **`executeToolRound` 内部非 return 段落抽函数（文件内原位减行）**：`executeToolRound` 共 221 行，其中工具执行前后的「工作区自动快照捕获 + 执行后 before/after diff 回填证据链」段落（当前约行 847–905 一带，行号以落地时为准）可抽成 `captureBeforeToolRound(...)` / `collectAfterToolEvidence(...)` 放到新模块 `agent-tool-round-evidence.ts`；**必须原样留在方法体内**的是：`this.finish(sse, session, 'aborted'`、`this.finish(\n`、4 处 `return { terminated: true };`、1 处 `return { terminated: false };`。抽取后用 `agent-loop-split.test.ts` 实测计数仍为 4。

预期收益（估算，非承诺值）：以上纯原位委托 + 类型外置可净减约 380–480 行，使 `agent-loop.service.ts` 从当前 ~1543 行降到 **~1060–1160 行**区间。届时：
- 它仍 >300 行，**保留在 `file-size-baseline.json` 中但把 ceiling 同步降到新的精确实测行数**（只缩不涨）；
- 新建模块若在 `server/src` 下，必须满足代码形态三项 **0 违规**（上述拆分已按函数 ≤60 行设计）；
- 不触碰任何受保护测试，无需人 D4 改判据，只需常规验证（`agent-loop.service.ts` 本身不在受保护前缀内，但同包测试与行为回归必须跑全）。

### 3.5 路径 2：彻底拆到 ≤300 毕业（须人 D4 promote 改判据）

若要把 `agent-loop.service.ts` 压到 ≤300 行从豁免清单毕业，仅靠路径 1 不够——因为 3.3 表里被钉在文件内的 `run` + `prepareSession` + `runLoop` + `runTurnLoop` + `prepareTurn` + `dispatchTurn` + `executeToolRound` + `runTurn` + `finalizeRun` 本体合计就有 **663 行**（不含 `finish`/`maybeDepositLesson` 壳），物理上不可能在保留这些源码字面量的前提下 ≤300 行。

因此彻底毕业必须走 **D4 人工判据演进**（AGENTS.md：改 `tests/` 判据须 `attribution=human` + 重锚 `.self-upgrade/baseline.json` + 由人 promote）：
1. 由人修改 `agent-loop-split.test.ts` / `agent-loop-extract.test.ts`：把「要求 `prepareSession`/`runTurn`/`executeToolRound` 的内部实现字面量出现在 `agent-loop.service.ts` 方法切片里」改为复用现有 `maybeDepositLesson`/`finish` 的**「类内薄壳含一行委托调用 + 真实行为单测断言新模块函数」**模式（判据的防回退意图——不许建了模块不接——完全保留，甚至更强，因为行为测试防假接线而纯文本不防注释巧合）。此步属于改判据，必须人审人合，**AI 代理不得自行改这两个测试文件放水**。
2. 判据升级后，按下表把大方法拆成 ≤60 行函数链外搬（新模块须满足代码形态 0 违规）：
   - `agent-prepare-session.ts`（规划名）：`prepareSession`（90 行体拆 2 段：会话/预算创建段、轨迹/RunState/中止注册段）；
   - `agent-turn-orchestrator.ts`（规划名）：`runLoop`/`runTurnLoop`/`prepareTurn`/`dispatchTurn`（合计 97 行，单函数均 ≤46 行）；
   - `agent-tool-round-run.ts`（规划名，避免占用已存在的 `agent-tool-round.ts` 144 行文件）：`executeToolRound`（221 行必须拆成捕获/执行/早停判定/证据回填 3–4 个 ≤60 行函数）；
   - `agent-run-turn.ts`（规划名）：`runTurn`（97 行拆主流程 + 降级/重试子函数两个 ≤60 行函数）；
   - `agent-loop.service.ts` 最终只保留：`AgentLoopService` 字段声明与构造器、re-export 类型、各编排方法的薄壳调用，可稳定压到 **≤300 checker 行** 并毕业出 `file-size-baseline.json`。

## 4. 原 96 个豁免文件全量逐项清单

> 列说明：
> - `原上限` = HEAD `git show HEAD:scripts/file-size-baseline.json` 中的 ceiling；`现行上限` = 当前工作树清单 ceiling（「已移除」表示本批毕业出清单）。
> - `受保护`：`是` 表示在 `.self-upgrade` 基线受保护前缀内（改动须 `attribution=human` + 重锚基线 + 按 D4 由人 promote）。
> - `形态 l/m/f`：代码形态基线中该文件的 `longLines / multiStatementLines / longFunctions` 封顶计数（`—` 表示不在基线，即三项为 0 或不在扫描范围）。
> - 建议目标模块名均为**规划名**（若名字与现有模块冲突已在文字中说明规避）。

### Wave A1 · 本批已完成毕业（1 项）

| # | 文件 | 当前行 | 原上限 | 现行上限 | 受保护 | 并发在途 | 形态 l/m/f | 拆分方向与契约提醒 |
|---|---|---:|---:|---:|---|---|---|---|
| 1 | `server/src/repositories/schema.ts` | 35 | 800 | 已移除（毕业） | 否 | 否 | — | 按职责边界抽纯函数/数据表子模块，原文件保留聚合 re-export 与薄委托，拆后同步下调 ceiling。 |

### Wave A2 · 本批已降顶（后续继续拆向 ≤300）（1 项）

| # | 文件 | 当前行 | 原上限 | 现行上限 | 受保护 | 并发在途 | 形态 l/m/f | 拆分方向与契约提醒 |
|---|---|---:|---:|---:|---|---|---|---|
| 2 | `server/src/services/tx/checkpoint.service.ts` | 915 | 1437 | 915 | 否 | 否 | 0/2/1 | 【本批已降顶 1437→915】错误类与 17 个底部纯函数已外置；下一刀拆 `CheckpointService` 类主体：capture/工作区遍历捕获段 → `checkpoint-capture-flow.ts`（配合既有 `checkpoint-capture.ts`），restore/diff 编排段 → `checkpoint-restore-flow.ts`，prune/list/evidence 查询 → `checkpoint-query.ts`，类内留薄委托（注意 `pin(id: string, pinned: boolean)` 与 `api-retired-endpoints.test.ts` 钉住的签名字面量必须留原文件）。（预警：basename 见于 2 个含 readFileSync 的测试，如 `server/tests/api-retired-endpoints.test.ts`，拆前先核实是否钉源码） |

### Wave B · 非并发占用的常规 src 豁免文件（优先推进）（41 项）

| # | 文件 | 当前行 | 原上限 | 现行上限 | 受保护 | 并发在途 | 形态 l/m/f | 拆分方向与契约提醒 |
|---|---|---:|---:|---:|---|---|---|---|
| 3 | `scripts/lib/mutations.mjs` | 870 | 870 | 870 | 否 | 否 | — | 变异算子定义表与变异执行/打分循环拆成 `mutations/` 下纯 ESM 模块；被测试 import 的导出在 `mutations.mjs` re-export。 |
| 4 | `client/src/components/kernel/RsiDashboardModal.tsx` | 765 | 765 | 765 | 否 | 否 | 1/0/3 | 按 tab/面板拆 `RsiDashboard*` 子组件文件，指标卡片格式化函数独立；同步消 1 处长行。 |
| 5 | `scripts/review/scan-capabilities.mjs` | 754 | 754 | 754 | 否 | 否 | — | 导出扫描 / 类方法级零引用 / HTTP 端点消费方 / 客户端导出扫描四块已各自有测试文件，按这四个域拆到 `scripts/review/capabilities/` 子模块，`scan-capabilities.mjs` 聚合导出并保留 `--json`/`--selfcheck` 契约输出字段。（预警：basename 见于 3 个含 readFileSync 的测试，如 `server/tests/rsi-apply-patch-false-green.test.ts`，拆前先核实是否钉源码） |
| 6 | `server/src/services/tools/executor.service.ts` | 754 | 754 | 754 | 否 | 否 | 8/8/2 | 754 行工具执行器：按参数校验 / 审批与预算预扣（budget prereserve 链路，受既有判据钉住调用点）/ 沙箱执行 / 结果截断与退款（refund）拆执行阶段模块；先读 `token-accounting-*`、`governance-budget-*` 判据确认钉住的调用字面量，外移保留类内薄壳，消 8 行超长行。（预警：basename 见于 4 个含 readFileSync 的测试，如 `server/tests/governance-budget-batch-failfast.test.ts`，拆前先核实是否钉源码） |
| 7 | `client/src/components/kernel/JudgePanelModal.tsx` | 647 | 648 | 648 | 否 | 否 | 0/0/5 | 拆判决表单区 / 证据区子组件 + `useJudgePanelState` 自定义 hook；纯渲染 helper 外移，5 个 >60 行组件函数优先拆到 ≤60 行。（预警：basename 见于 2 个含 readFileSync 的测试，如 `server/tests/file-size-ratchet-exempt-shrink.test.ts`，拆前先核实是否钉源码） |
| 8 | `server/src/providers/openai-compatible.adapter.ts` | 635 | 710 | 710 | 否 | 否 | 0/2/0 | 实测 635、ceiling 710（基线余量 75 行）：先拆请求体构造 / 响应与 tool_calls 归一化 / SSE chunk 解析为独立纯函数模块；后续收紧 ceiling 消除历史虚高余量。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/self-upgrade/file-size-ratchet.test.ts`，拆前先核实是否钉源码） |
| 9 | `server/src/services/model-sync/model-sync.service.ts` | 624 | 673 | 673 | 否 | 否 | 0/3/2 | 模型同步拉取 / 差异合并 / 落库三段拆开（实测 624、ceiling 673 余量 49 行），拆后降 ceiling。 |
| 10 | `server/src/tools/builtin/sys-exec.policy.ts` | 617 | 620 | 620 | 否 | 否 | 0/1/2 | 命令白/黑名单策略表与匹配判定器拆模块（策略表纯数据单独文件，判定函数 ≤60 行）；改前先跑 `sys-exec.test.ts` 确认策略语义不变。 |
| 11 | `scripts/review/cross-review.mjs` | 561 | 562 | 562 | 否 | 否 | — | 评审规则加载 / SARIF 输出格式化 / git diff 采集三块拆到 `scripts/review/lib/`；跑通 CI 中 `cross-review.mjs --gate` 调用方式。（预警：basename 见于 7 个含 readFileSync 的测试，如 `server/tests/scripts/cross-review-changed-guard.test.ts`，拆前先核实是否钉源码） |
| 12 | `client/src/components/settings/ModelMarket.tsx` | 528 | 528 | 528 | 否 | 否 | 0/0/5 | 按供应商分组卡片、筛选工具栏、详情抽屉拆子组件 + `useModelMarketFilter`（5 个 >60 行函数）。 |
| 13 | `server/src/services/skills/skill-library.service.ts` | 520 | 520 | 520 | 否 | 否 | — | 技能加载 / 解析 frontmatter / 检索过滤拆纯函数模块（当前 0 长函数，主要是多方法堆叠）。 |
| 14 | `client/src/services/api-rsi.ts` | 495 | 519 | 519 | 否 | 否 | 1/0/1 | 按 RSI 子资源（策略/代际/账本/探针）拆 API 函数模块并桶式 re-export；注意保留既有导出函数名。 |
| 15 | `server/src/runtime.ts` | 493 | 534 | 534 | 否 | 否 | 4/46/1 | 拆服务容器装配段（repositories/services/controllers 分组构造器）为 `runtime/` 下装配函数，消 46 行单行多语句（基线 `multiStatementLines:46` 是全仓最高项）。（预警：basename 见于 7 个含 readFileSync 的测试，如 `server/tests/api-retired-endpoints.test.ts`，拆前先核实是否钉源码） |
| 16 | `client/src/lib/rsi-rules.ts` | 492 | 492 | 492 | 否 | 否 | 2/0/0 | 纯规则/文案/校验映射按域拆成 2–3 个纯数据模块，`rsi-rules.ts` 聚合 re-export（当前 0 个长函数，主要是数据/规则表堆叠）。 |
| 17 | `scripts/review/rules/logic-to-quality.mjs` | 490 | 490 | 490 | 否 | 否 | — | 审查规则按规则族拆表文件并汇总（`.mjs` 规则数据表拆纯数据最安全）。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/scripts/cross-review-silence-justification.test.ts`，拆前先核实是否钉源码） |
| 18 | `server/src/services/agent/approval.service.ts` | 478 | 488 | 488 | 否 | 否 | 1/3/1 | 按审批策略求值 / 持久化流转 / 查询列表拆纯函数模块，类内保留委托壳；同步收紧 ceiling 至落地实测值。 |
| 19 | `server/src/config/env.ts` | 469 | 469 | 469 | 否 | 否 | 0/0/1 | 按 envSchema 字段族拆 schema 片段模块（server 侧校验仍汇总为一个 zod schema），导出 `envSchema` 引用保持唯一；内层 parse 函数控制在 ≤60 行。（预警：basename 见于 9 个含 readFileSync 的测试，如 `server/tests/checkpoint-default-on.test.ts`，拆前先核实是否钉源码） |
| 20 | `client/src/components/layout/ToolSkillModal.tsx` | 446 | 446 | 446 | 否 | 否 | 1/0/4 | 拆工具列表区与技能编辑区子组件 + 表单状态 hook（当前 4 个 >60 行函数）。 |
| 21 | `client/src/components/settings/ProviderZone.tsx` | 422 | 422 | 422 | 否 | 否 | 2/3/3 | provider 列表项、配置表单、测试连接按钮组拆子组件（同时消 2 长行、3 行多语句、3 个长函数）。 |
| 22 | `client/src/components/settings/McpZone.tsx` | 414 | 414 | 414 | 否 | 否 | 3/0/2 | MCP server 卡片、添加/编辑表单拆子组件 + 连接状态 hook（消 3 长行）。 |
| 23 | `client/src/components/product/ToolApprovalBar.tsx` | 408 | 410 | 410 | 否 | 否 | 0/0/1 | 审批按钮组与参数摘要区拆子组件 + 键盘快捷键 hook，消 1 个长函数。 |
| 24 | `scripts/assert-tool-registry-contract.mjs` | 405 | 405 | 405 | 否 | 否 | — | 工具 schema 校验规则与遍历断言分离（`.mjs` 不纳入 code-shape，但须守 ≤300 行数闸；自证接线判据禁出现未登记的 `--self-test`）。 |
| 25 | `server/src/repositories/judge.repository.ts` | 392 | 399 | 399 | 否 | 否 | — | judge_runs 与 judge_verdicts 查询 SQL 构造拆到 `judge-query-sql.ts` 纯函数模块，仓储类只留绑定参数执行（392 行，减 93 行即毕业）。 |
| 26 | `server/src/services/agent/update.service.ts` | 392 | 392 | 392 | 否 | 否 | 0/1/0 | 版本/发布信息解析纯函数与远端拉取 IO 分离，拆 2 个模块（当前 0 长函数，仅 1 行多语句）。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/kernel-centricity.test.ts`，拆前先核实是否钉源码） |
| 27 | `server/src/controllers/judge.controller.ts` | 379 | 379 | 379 | 否 | 否 | 0/3/2 | 按 3.2 controller 减脂：校验/参数解析下沉 schema，业务编排下沉 service，本文件只留 HTTP 适配与路由 handler；消 3 行多语句。 |
| 28 | `client/src/components/layout/SessionSidebar.tsx` | 374 | 384 | 384 | 否 | 否 | 2/2/1 | 拆会话分组列表 / 搜索过滤栏 / 操作菜单子组件 + `useSessionFilter` hook；顺手消 2 行 `multiStatementLines`。 |
| 29 | `server/src/services/agent/react-parser.ts` | 366 | 366 | 366 | 否 | 否 | 0/1/2 | 词法扫描状态机拆 token 化与块/工具调用解析两段纯函数，各自 ≤60 行；解析器公开入口签名不变。 |
| 30 | `scripts/review/rules/quality-to-logic.mjs` | 364 | 364 | 364 | 否 | 否 | — | 同规则数据表按族拆并聚合，保持默认导出结构不变。（预警：basename 见于 2 个含 readFileSync 的测试，如 `server/tests/scripts/executor-cross-hotspot-longline.test.ts`，拆前先核实是否钉源码） |
| 31 | `server/src/services/agent/run-state.service.ts` | 357 | 357 | 357 | 否 | 否 | 1/3/0 | 状态投影与查询过滤 helper 外移（此前轮次已多轮压行，ceiling 357 余量仅 0）；先消 3 行多语句。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/run-state-finish-duration-finite.test.ts`，拆前先核实是否钉源码） |
| 32 | `server/src/services/mcp/mcp-manager.service.ts` | 355 | 358 | 358 | 否 | 否 | 0/10/1 | 连接生命周期与工具/资源调用路由拆开；优先消 10 行 `multiStatementLines`（一行多语句压行重灾区）。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/mcp-spawn-entry.test.ts`，拆前先核实是否钉源码） |
| 33 | `server/src/tools/builtin/path-jail.ts` | 355 | 357 | 357 | 否 | 否 | 2/3/0 | 路径归一与 realpath 越界判定纯函数已较集中，把规则常量表与检查器拆两模块并消多语句行。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts`，拆前先核实是否钉源码） |
| 34 | `client/src/components/settings/ModelCapabilityPanel.tsx` | 352 | 352 | 352 | 否 | 否 | 0/0/1 | 能力标签矩阵与详情说明区拆子组件（352 行，减 53 行即毕业）。 |
| 35 | `client/src/services/api-judge.ts` | 348 | 349 | 349 | 否 | 否 | — | 348 行纯 API 封装：按 judge 资源子域拆请求函数模块，`api-judge.ts` 桶式 re-export 保持导入面不变。 |
| 36 | `server/src/services/capability/capability-registry.service.ts` | 345 | 345 | 345 | 否 | 否 | 0/0/1 | 能力元数据注册表与能力匹配/查询逻辑拆分（1 个长函数先拆到 ≤60 行）。 |
| 37 | `server/src/tools/builtin/fs-write.tool.ts` | 345 | 352 | 352 | 否 | 否 | 5/0/1 | 写前快照 / 原子写 / 结果回执纯函数拆出（注意 write-guard 与沙箱探针字面量判据，先 grep 测试再拆），顺手消 5 处长行。（预警：basename 见于 7 个含 readFileSync 的测试，如 `server/tests/agent-exemplar.test.ts`，拆前先核实是否钉源码） |
| 38 | `client/src/components/product/AgentMessageItem.tsx` | 343 | 349 | 349 | 否 | 否 | 0/0/1 | 消息气泡头部、正文 Markdown 渲染、附件/工具引用条拆子组件（1 个 >60 行函数拆小）。 |
| 39 | `server/src/controllers/sessions.controller.ts` | 342 | 350 | 350 | 否 | 否 | 0/2/1 | 同 3.2 controller 减脂：列表/搜索/详情/会话操作拆 handler 函数或抽参数解析 helper（当前 ceiling 350、实测 342）。 |
| 40 | `server/src/tools/builtin/expression-parser.ts` | 327 | 333 | 333 | 否 | 否 | 1/0/1 | 表达式 tokenizer 与递归下降/Pratt parser 拆两文件，公开 parse 入口不变。 |
| 41 | `scripts/reanchor-baseline.mjs` | 324 | 327 | 327 | 否 | 否 | — | 拆 `analyze`/`snapshotProtected`（扫描与哈希计算）到 `scripts/lib/` 纯模块，`reanchor-baseline.mjs` 保留 CLI 与 `applyReanchor` re-export（它自身在 `SELF_TEST_GATES` 且有 `--self-test`，搬迁时保留导出函数引用一致与自证输出文本不变）。（预警：basename 见于 5 个含 readFileSync 的测试，如 `server/tests/file-size-tighten-reason.test.ts`，拆前先核实是否钉源码） |
| 42 | `client/src/stores/toolCallStore.ts` | 322 | 326 | 326 | 否 | 否 | 0/1/0 | zustand store 拆 state 切片 reducer 纯函数与异步 action 两段（优先消 1 行多语句并压到 ≤300）。 |
| 43 | `client/src/components/product/ToolCallCard.tsx` | 314 | 314 | 314 | 否 | 否 | 0/0/1 | 工具入参/出参折叠视图拆纯展示子组件（314 行，只需减 15 行即可毕业出清单）。 |

### Wave C · 受保护前缀（tests/scripts/judge/rsi/eval），须 human 归因 + 重锚 + D4（50 项）

| # | 文件 | 当前行 | 原上限 | 现行上限 | 受保护 | 并发在途 | 形态 l/m/f | 拆分方向与契约提醒 |
|---|---|---:|---:|---:|---|---|---|---|
| 44 | `server/src/services/eval/suites.ts` | 1039 | 1039 | 1039 | 是 | 否 | — | 【受保护前缀 `src/services/eval/`】1039 行主要是评测用例数据表：按 suite 域拆成多个 `suites-*.ts` 数据模块，`suites.ts` 聚合导出；改受保护文件须 `attribution=human` + 重锚基线 + D4 promote。 |
| 45 | `server/scripts/self-upgrade-loop.ts` | 1011 | 1011 | 1011 | 是 | 否 | — | 【受保护前缀 `server/scripts/`】1011 行：按循环阶段（任务领取 / 沙箱验证 / 评审编排 / 采纳落盘 / 账本写入）拆阶段模块，`attribution=human` + 重锚基线，严禁破坏后台循环在途状态格式。（预警：basename 见于 3 个含 readFileSync 的测试，如 `server/tests/self-upgrade/budget-ceiling-attribution.test.ts`，拆前先核实是否钉源码） |
| 46 | `server/scripts/task-self-upgrade.ts` | 937 | 937 | 937 | 是 | 否 | — | 【受保护前缀】CLI 参数解析、单任务执行、队列调度拆模块，`attribution=human` + 重锚。 |
| 47 | `server/scripts/author-task.ts` | 853 | 853 | 853 | 是 | 否 | — | 【受保护前缀】任务书模板生成与字段校验拆纯函数模块，`attribution=human` + 重锚。 |
| 48 | `server/tests/eval-suite.test.ts` | 835 | 835 | 835 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 49 | `server/src/services/rsi/rsi-bridge.service.ts` | 833 | 833 | 833 | 是 | 否 | 1/2/2 | 【受保护前缀 `src/services/rsi/`】833 行：按桥接职责（候选读取 / 提案构建 / 结果回写 / 状态同步）拆纯函数服务模块，类保留入口委托；`attribution=human` + 重锚基线。 |
| 50 | `server/tests/sys-exec.test.ts` | 724 | 724 | 724 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 51 | `server/scripts/propose-gaps.ts` | 662 | 662 | 662 | 是 | 否 | — | 【受保护前缀】缺口探针采集与提案格式化拆模块，`attribution=human` + 重锚。 |
| 52 | `server/scripts/auto-adopt.ts` | 629 | 629 | 629 | 是 | 否 | — | 【受保护前缀】采纳条件谓词纯函数与 git 写操作副作用分离，`attribution=human` + 重锚。 |
| 53 | `server/scripts/check-self-upgrade.mjs` | 626 | 626 | 626 | 是 | 否 | — | 【受保护前缀】D4 保护清单/指纹核对接口本身受测试钉住，先把纯计算拆 `server/scripts/lib/` 模块再 re-export，`attribution=human` + 重锚。 |
| 54 | `server/scripts/failure-attribution.ts` | 586 | 586 | 586 | 是 | 否 | — | 【受保护前缀】失败归因规则表与归因纯函数分文件，`attribution=human` + 重锚。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/self-upgrade/dispatch-timeout-coupling.test.ts`，拆前先核实是否钉源码） |
| 55 | `server/src/services/judge/judge.service.ts` | 582 | 1149 | 1149 | 是 | 否 | 0/0/2 | 【受保护前缀 `src/services/judge/`】实测 582 但 ceiling 仍为 1149（历史虚高余量 567 行）：先把粗评/深评编排、结果落库、prompt 组装拆出；触及 judge 源码必须 `attribution=human` + 重锚基线 + 人 promote，并同步把 ceiling 从 1149 收紧到落地实测值。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/kernel-centricity.test.ts`，拆前先核实是否钉源码） |
| 56 | `server/tests/checkpoint.service.test.ts` | 573 | 573 | 573 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 57 | `server/tests/post-sync-verify.unit.test.ts` | 567 | 574 | 574 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 58 | `client/tests/rsi-dashboard.test.ts` | 538 | 539 | 539 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 59 | `server/tests/lesson-budget.test.ts` | 500 | 508 | 508 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 60 | `server/tests/agent-loop-e2e.test.ts` | 485 | 485 | 485 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 61 | `server/src/services/judge/deep-assessor.ts` | 481 | 481 | 481 | 是 | 否 | 1/0/2 | 【受保护前缀】深判 prompt 构造 / 调用重试 / 输出解析拆纯函数模块，`attribution=human` + 重锚。 |
| 62 | `server/tests/mcp-connector.test.ts` | 475 | 475 | 475 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 63 | `server/src/services/eval/runner.ts` | 451 | 451 | 451 | 是 | 否 | 0/0/1 | 【受保护前缀】评测 runner 的夹具准备 / 执行编排 / 指标汇总拆纯函数模块，须 `attribution=human` + 重锚。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/schema-split-equivalence.test.ts`，拆前先核实是否钉源码） |
| 64 | `server/src/services/judge/tool-discipline.ts` | 427 | 428 | 428 | 是 | 否 | — | 【受保护前缀】工具纪律检查规则拆规则数组子模块聚合，`attribution=human` + 重锚。 |
| 65 | `server/tests/judge-semantic.test.ts` | 421 | 422 | 422 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 66 | `server/scripts/rsi/state.ts` | 415 | 415 | 415 | 是 | 否 | — | 【受保护前缀】状态读写 schema 与迁移归一拆模块，`attribution=human` + 重锚。 |
| 67 | `server/src/services/judge/replay.ts` | 411 | 411 | 411 | 是 | 否 | 0/0/1 | 【受保护前缀】回放样本装载 / 逐条比对 / 汇总报告拆模块，`attribution=human` + 重锚。 |
| 68 | `server/tests/context-manager.test.ts` | 410 | 410 | 410 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 69 | `server/tests/capability-registry.test.ts` | 400 | 400 | 400 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 70 | `server/src/services/rsi/ledger-verify.ts` | 399 | 404 | 404 | 是 | 否 | 0/0/2 | 【受保护前缀】账本逐条校验规则拆 validator 列表模块，`attribution=human` + 重锚。 |
| 71 | `server/tests/skill-library.service.test.ts` | 399 | 399 | 399 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 72 | `server/src/services/judge/semantic.ts` | 385 | 385 | 385 | 是 | 否 | 2/0/1 | 【受保护前缀】语义评估规则表与评分纯函数拆模块，`attribution=human` + 重锚。 |
| 73 | `server/tests/self-upgrade/project-instructions.test.ts` | 385 | 385 | 385 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 74 | `server/tests/approval-service.test.ts` | 380 | 380 | 380 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 75 | `server/scripts/loop-service.ts` | 371 | 371 | 371 | 是 | 否 | — | 【受保护前缀】后台服务启停编排拆纯函数与进程管理两段，`attribution=human` + 重锚。 |
| 76 | `server/src/services/rsi/change-domain.ts` | 370 | 370 | 370 | 是 | 否 | 0/2/0 | 【受保护前缀】变更域枚举映射与分类函数分文件，`attribution=human` + 重锚。 |
| 77 | `server/tests/trial-resilience.test.ts` | 369 | 369 | 369 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 78 | `server/tests/executor.service.test.ts` | 368 | 368 | 368 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。（预警：basename 见于 2 个含 readFileSync 的测试，如 `server/tests/mark-finished-stub-mapping.test.ts`，拆前先核实是否钉源码） |
| 79 | `server/tests/trace.service.test.ts` | 363 | 363 | 363 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 80 | `server/tests/cancel-signal.test.ts` | 356 | 356 | 356 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 81 | `server/src/services/rsi/manifest-builder.ts` | 354 | 393 | 393 | 是 | 否 | — | 【受保护前缀】manifest 各段构造器拆纯函数（实测 354 低于 ceiling 393），`attribution=human` + 重锚。 |
| 82 | `server/tests/accounting-integrity.test.ts` | 353 | 353 | 353 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 83 | `server/tests/judge-replay.test.ts` | 346 | 346 | 346 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 84 | `server/tests/slot-reasoner.test.ts` | 337 | 348 | 348 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 85 | `server/src/services/rsi/scheduler.service.ts` | 334 | 334 | 334 | 是 | 否 | 0/2/1 | 【受保护前缀】调度 tick 纯计算与定时器/锁副作用分离，`attribution=human` + 重锚。 |
| 86 | `server/tests/review-facts-projection.test.ts` | 334 | 334 | 334 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 87 | `server/src/services/rsi/rules-contract.ts` | 333 | 333 | 333 | 是 | 否 | 2/0/1 | 【受保护前缀】规则契约常量表与校验函数拆开，`attribution=human` + 重锚。 |
| 88 | `server/tests/self-upgrade/dispatch-channel-fidelity.test.ts` | 331 | 331 | 331 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 89 | `client/tests/layout-states.test.ts` | 327 | 327 | 327 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 90 | `server/tests/output-governance.test.ts` | 317 | 317 | 317 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 91 | `server/src/services/judge/canary.ts` | 313 | 313 | 313 | 是 | 否 | 1/0/1 | 【受保护前缀】灰度抽样与对照判定拆纯函数，先消 1 长行并拆长函数（313 行，减 14 行即毕业）。 |
| 92 | `server/tests/tool-forge.test.ts` | 306 | 306 | 306 | 是 | 否 | — | 【受保护测试】按 `describe` 业务主题拆成 2 个 ≤300 行测试文件（共享夹具抽同目录非 test 辅助文件或提取 factory，避免重复造大段夹具）；受保护文件改动须 `attribution=human` + 重锚基线。 |
| 93 | `server/src/services/rsi/baseline-audit.ts` | 301 | 301 | 301 | 是 | 否 | — | 【受保护前缀】当前 301 checker 行（仅超 1 行即可毕业！）—— 最便宜的下一个毕业项：抽出一个审计格式化纯函数即可 ≤300 并从清单移除，改时须 `attribution=human` + 重锚。（预警：basename 见于 1 个含 readFileSync 的测试，如 `server/tests/scripts/scan-capabilities.test.ts`，拆前先核实是否钉源码） |

### Wave D · 并发在途/高风险专项，待并发落盘后执行（3 项）

| # | 文件 | 当前行 | 原上限 | 现行上限 | 受保护 | 并发在途 | 形态 l/m/f | 拆分方向与契约提醒 |
|---|---|---:|---:|---:|---|---|---|---|
| 94 | `server/src/services/agent/agent-loop.service.ts` | 1543 | 1543 | 1543 | 否 | 是 | 19/37/8 | 见 §3 专项双路径蓝图（并发在途 + 受保护结构判据钉住多个方法体）；本批不硬拆，避免与并发批次撞车。（预警：basename 见于 13 个含 readFileSync 的测试，如 `server/tests/checkpoint-default-on.test.ts`，拆前先核实是否钉源码） |
| 95 | `client/src/types/index.ts` | 800 | 800 | 800 | 否 | 是 | 1/0/0 | 【并发在途·纯类型易拆】等并发批次落盘后按域拆 `types/` 下 `agent.ts`/`tool.ts`/`session.ts` 等类型文件，`index.ts` 改为 `export type { ... } from ...` 聚合；运行时零影响。 |
| 96 | `client/src/components/product/AuditView.tsx` | 617 | 617 | 617 | 否 | 是 | 8/2/2 | 【并发在途·暂缓硬拆】并发批次落盘后：把审计过滤器栏、统计摘要卡、表格行渲染拆成子组件，先消 8 行超长行与 2 行多语句。 |

## 5. 验收与复算命令

全部在仓库根执行（避免 `resolveGateRoot` 在 cwd=`server/` 时把 `server/` 当根的预存坑）：

```bash
# 第一层：物理行数棘轮（含存量豁免 95 件，schema.ts 已毕业）
node scripts/check-file-size.mjs

# 第二层：代码形态组合棘轮（默认仓库根、两项目录同时存在检查）
npm run check:code-shape
node scripts/check-code-shape.mjs --self-test
cd server && node ../scripts/check-code-shape.mjs --self-test

# 本批判据与受影响判据（回到仓库根后 cd server）
cd server && npx vitest run \
  tests/scripts/code-shape-ratchet.test.ts \
  tests/scripts/gate-self-tests.test.ts \
  tests/schema-split-equivalence.test.ts \
  tests/checkpoint-split-wiring.test.ts \
  tests/file-size-ratchet-exempt-growth.test.ts \
  tests/file-size-ratchet-exempt-shrink.test.ts \
  tests/file-size-ratchet-exempt-shrink-legal.test.ts \
  tests/api-retired-endpoints.test.ts
```

注意 `file-size-ratchet-exempt-shrink.test.ts`（R94-C1）以 `git show HEAD:scripts/file-size-baseline.json` 为锚点断言「HEAD 有的条目当前清单一条不少」。因此删除 `schema.ts` 毕业条目后，**在包含该清单改动的提交落盘之前**本地跑它会因 HEAD 锚点尚未更新而红；一旦清单随工程提交入库，HEAD 锚点即含新清单，提交后与 CI 中均恢复全绿（批次 2.3 移除已删测试豁免条目时同款时序）。CI 永远跑在已提交 HEAD 上，故无此窗口。

## 6. 本批拆分等价性证据摘要

- **V5 迁移单一 head 闸跟随分片扫描**：`scripts/check-version-ssot.mjs` 的 V5 原先只读 `server/src/repositories/schema.ts` 匹配 `VALUES (N, 'NNN-name')`。`applyMigrations` 外提后 V5 一度因只扫入口文件而报 `扫描非空=false`（被 lead 全量集成测试捕获并当场修复，未带病提交）。现 V5 合并读取 `schema.ts` 与排序去重后的 `schema-ddl-*.ts`、`schema-migration-steps-*.ts` 分片跑同一正则与 `nonEmpty && dup.length === 0 && ascending` 判定，保持只读（脚本内不含写盘 API 字面量）。实测合并集合与 HEAD 原版 15 条 `VALUES` 迁移记录集合完全一致，`check-version-ssot.mjs` 6/6 PASS（其余 3 条 `sync-version` C′② 失败为工作树 CRLF 触发 `REFUSE_ROUNDTRIP` 的预存环境问题）。

- **`SCHEMA_SQL` 字节不变**：sha256 `a7a611753abebb32c0948d76230ed3842f161dfb77021c56c1b21661827d508e`、UTF-16 长度 `27156`、`EXPECTED_TABLE_COUNT = 35` 与拆前逐项一致（判据 `server/tests/schema-split-equivalence.test.ts` 钉死）。
- **`applyMigrations` 同一函数引用 + 调用序列等价**：`schema.ts` re-export 的就是 `schema-migration-runner.ts` 导出的同一 `applyMigrations` 引用。lead 额外用 `HEAD` 原版与拆分版在 6 组不同 mock `db` 分支返回模式下对比全部 `db.exec/run/get/all` 调用序列与返回的 `applied` 版本数组（掩码 `Date.now()` 毫秒差后），6/6 完全一致（包括原版固有的 `14` 早于 `5`、`22` 位于 `11` 与 `12` 之间的 push 顺序）。全库真实迁移幂等（第二次 `applyMigrations` 返回 `[]`）亦由判据覆盖。
- **`checkpoint.service.ts` 公开面与 `instanceof` 不变**：4 个错误类移至 `checkpoint-errors.ts` 并由 `checkpoint.service.ts` 同时 import + re-export，全链路抛错与外部导入指向同一类对象；17 个底部纯函数拆入 `checkpoint-path-utils.ts` 与 `checkpoint-diff-utils.ts`（类型用 `import type` 回引 `checkpoint.service.js`，无运行时循环依赖）；`CheckpointService` 公开类型与 `pin(id: string, pinned: boolean)` 原签名保留（`api-retired-endpoints.test.ts` 继续绿）。新判据额外覆盖了 `createdFiles` 新建文件回滚删除（真实走 `deleteCreatedFiles`）与坏 `manifest_json` 抛 `CheckpointManifestError` 两条拆出模块核心路径。
