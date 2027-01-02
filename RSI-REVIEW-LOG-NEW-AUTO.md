
## 自动审查 2026-12-21 · write-guard.ts

- 发现：`server/src/services/agent/write-guard.ts:127-131`（`writeScopeFor` 的路径规范化与前缀比较）
- 现象：`writeScopeFor` 对目标路径只做了 `\` → `/` 的替换，然后直接做「等于前缀或以 `前缀/` 开头」的字符串比较；没有折叠 `..`、没有去掉开头的 `./`、也没有处理重复斜杠。因此 `src/utils/../agent/loop-budget.ts` 这类带回溯段的路径仍以 `src/utils/` 开头，会被判为在声明写范围内而放行；反之 `./src/utils/x.ts` 这种合法写法会被误拒。
- 风险：写范围锁（scope lock）本意是拦住「任务范围偏移」的第三层闸门，但路径回溯段可绕过前缀检查，等于让声明了 `src/utils` 范围的 run 仍能写到范围外的源码；这是「闸门以为拦住了、实际没拦住」的静默失效，比没有闸门更危险。
- 修复方向：在比较前做词法归一化（`path.posix.normalize` 或手写栈折叠 `..`/`.`/重复斜杠），遇到归一化后越出声明前缀的 `..` 直接拒绝并给出 NOT_RUN 原因；同时补单测覆盖 `a/../b`、`./a`、`a//b` 三类输入，把该分支做成可回归判据。
- 三问：
  - 判据有没有：本次限定只读三个文件，未查 tests/ 是否有该分支用例；就函数本身看没有对路径归一化的断言，属于判据缺口，建议按上条补测。
  - 闸门有没有：有（`writeScopeFor` 本身即闸门），但因归一化缺口可被 `..` 静默绕过，等于闸门未闭合。
  - 账本记不记：本文件不写账本；scope 拒绝只返回 verdict 对象、未落 rejection 记录，建议把 scope 越界拒绝计入 `.self-upgrade/rejections.jsonl` 一类账本以便审计。

## 自动审查 2026-12-21 · loop-budget.ts

- 发现：`server/src/services/agent/loop-budget.ts:82-97`（`createBudget`）与 `:147-168`（`checkTermination` 硬闸）
- 现象：`DEFAULT_HARD_MAX_ITERATIONS = 200` 与 `DEFAULT_HARD_WALL_CLOCK_MS = 30min` 定义在 `:74-75`，注释写明「仅建议值，不会自动启用」；`createBudget` 的默认值里没有落 `maxIterations` / `hardWallClockMs`（两者缺省 undefined），`checkTermination` 只在 `>0` 时才启用硬闸。即：开箱即用的 `createBudget()` 仍是「只认 abort」的无上限循环，绝对硬闸是 opt-in。
- 风险：文件头注释自述的失控模式（模型每次只改一个字符绕过收敛检测、审批 deadline 永不触达、run 永久占槽烧 token）在默认配置下完全没有兜底；任何调用方只要忘了显式传这两个字段（旧调用方正是如此），硬闸就静默不存在——闸门写了但默认关闭，等于没闸。
- 修复方向：在 `createBudget` 里把 `maxIterations: DEFAULT_HARD_MAX_ITERATIONS`、`hardWallClockMs: DEFAULT_HARD_WALL_CLOCK_MS` 设为默认（要关需显式传 `0`/`undefined` 并留注释），并补一条「默认 budget 跑满 200 轮必须 stop 且 finishReason=max_iterations」的单测作为判据。
- 三问：
  - 判据有没有：本次限定只读三个文件，未查 tests/；从本文件看默认路径没有任何断言保证硬闸存在，属于判据缺口，建议按上条补测。
  - 闸门有没有：有（`checkTermination` 的两道硬闸代码完整），但默认配置下不生效，闸门未闭合到默认路径。
  - 账本记不记：硬闸触发时会返回含 `budget: BudgetHit` 的 stop 供调用方记账，这条记录链路是通的；但默认关闭时该记录永远不产生，建议启用默认硬闸后确认调用方 `term.budget` 记账分支被真实覆盖。

---

## 人工复核（2026-12-21 18:55）

- **第 1 条（`write-guard.ts:127-131` 的 `..` 绕过）经核验不成立**：`path-lexical.ts:61-62` 对任何 `..` 段直接返回 `PATH_TRAVERSAL`，`path-jail.ts:58-61` 也拒 `..` 段与越界相对路径；`src/utils/../agent/x.ts` 在到达 `writeScopeFor` 之前就被拒。该函数只处理已净化输入，不构成可利用缺口 → **误报，不计入缺陷**。
- 第 2 条（`loop-budget.ts:74-75,82-97` 硬闸 opt-in）与人工清单 R5-L1 一致，**成立**。
- 第 3 节（`convergence-detector.ts`）本次未落盘：补跑 1 次（25.8s，读 3 次后 `finish=stop`、正文 0 字符）仍未调用 `fs_write`，属 `CODELENS-RUN-ISSUES.md` I-7 的同一失败模式，非任务书问题。
- 过程绿灯：首次 `fs.write` 漏传 `path`，工具按 `invalid_args` 正确拒绝并提示，模型补参后成功 —— 参数校验有效。

## 自动审查 2026-12-21 · write-guard.ts

- 发现（server/src/services/agent/write-guard.ts:125-138，writeScopeFor）：范围锁只把反斜杠转正斜杠、去掉前缀尾斜杠，然后按 `norm === np || norm.startsWith(np + '/')` 比较，未对 relPath 做路径规范化（`.`、`..`、重复斜杠）。`writeScopeFor('src/../tests/a.ts', ['src'])` 因以 `src/` 开头被放行，实际落点已逃出声明前缀。
- 风险：声明写范围为 `src` 的 run 可用 `..` 段（或 `src//../`）把写入落到范围外文件，范围锁被绕过，与注释中「防止任务范围偏移」的目标相悖。
- 修复方向：比较前先规范化 relPath（折叠重复斜杠、消解 `.`/`..` 段，拒绝规范化后仍以 `..` 开头或逃出根目录的路径），再与前缀比较；补一条 `src/../x` 必须拒绝的用例。
- 三问：判据——未见针对 `..` 穿越的判据（本次仅读该文件，未核实 tests/ 是否已有覆盖）；闸门——writeScopeFor 本身即闸门但未规范化路径，且本文件内 gateWriteCall 未调用它（引擎侧是否接线未核实）；账本——仅记入本审查日志，未写入 rejections/ledger（本次约束只允许三次 append）。

## 自动审查 2026-12-21 · loop-budget.ts

- 发现（server/src/services/agent/loop-budget.ts:142、172-179，checkTermination）：`usedTokens` 缺省为 0，而 token 硬闸判定是 `usedTokens >= hardTokenBudget`。调用方若启用了 `hardTokenBudget` 却未传 `usedTokens`（或传入 NaN/非有限值），比较恒为 false，token 硬闸静默失效、直接落到 `continue`。
- 风险：这正是注释里要兜底的「失控 run 永久占槽烧 token」场景——硬闸配了但输入缺省即 fail-open，等于闸门可被缺参绕过；且无任何告警或 NOT_RUN 原因。
- 修复方向：`hardTokenBudget > 0` 时要求 `usedTokens` 为有限数，非有限则 fail-closed（按已耗尽返回 `budget_exhausted` 或显式报错），不要用 0 兜底；补一条「启用 hardTokenBudget 且不传 usedTokens 必须停」的用例。
- 三问：判据——未见针对「启用硬闸但 usedTokens 缺省/非有限」的判据（本次仅读该文件，未核实 tests/ 是否已有覆盖）；闸门——闸门存在（172-179 行）但缺参时静默放行，属 fail-open；账本——仅记入本审查日志，未写入 rejections/ledger（本次约束只允许三次 append）。

---

## 人工复核（2026-12-21 20:35，本轮自动运行 15 次工具调用 / 1 次成功 append）

- **运行终局**：`UPSTREAM_NO_ANSWER`（`error`），不再静默 `stop`。此前同一模型在同样「推理非空、正文为空」时会落一条空 assistant 并判成功，本次已按新判据明确失败。
- **第 3 条（`hardTokenBudget` 缺 `usedTokens` 时 fail-open）部分成立**：
  `checkTermination(state, usedTokens = 0, ...)` 的默认值让「启用硬闸但不传累计用量」恒为 `continue`。
  当前唯一生产调用点每轮都传 `usage.promptTokens + usage.completionTokens`，故**未被触发**；但「闸门缺参静默放行」的稳健性问题成立。
  建议：`hardTokenBudget > 0` 且 `usedTokens` 非有限值时 fail-closed（按已耗尽收口），并补一条对应用例。
- 本轮代码侧已修（见 `CODELENS-RUN-ISSUES.md` 第六节）：写闸 occupancy/finishReason 真正接线、写占用含本轮生成、三道绝对硬闸可配置、最终答案空正文分型。

## 自动审查 2026-12-22 · write-guard.ts

- 发现（server/src/services/agent/write-guard.ts:125-138、164-192）：写范围锁 `writeScopeFor` 已实现为纯函数，但引擎入口 `gateWriteCall` 从未调用它，`GateWriteCallInput` 也没有 `allowedPrefixes` / `relPath` 字段——计划准入与 occupancy/finishReason 两道闸都接上了，唯独范围锁悬空。
- 风险：任务范围偏移（如修 file-size 基线时误改无关文件）仍不会被拦，范围锁形同虚设；且 `writeScopeFor` 只做字符串前缀比较、不折叠 `..`，`src/../tests/x.ts` 也能通过 `src` 前缀，即使接上也存在绕过。
- 修复方向：在 `GateWriteCallInput` 增加 `allowedPrefixes` 与 `relPath`，`gateWriteCall` 内调用 `writeScopeFor` 并把拒绝转成 NOT_RUN；`writeScopeFor` 先做路径规范化（消解 `..`/`.`、统一分隔符）再比较；补对应单测。
- 三问：判据——有（`writeScopeFor` 已实现前缀判定）；闸门——没有（`gateWriteCall` 未接入，字段缺失）；账本——不记（本文件内拒绝只回 NOT_RUN outcome，无账本落盘）。

## 自动审查 2026-12-23 · write-guard.ts

- 发现（write-guard.ts:125-132）：`writeScopeFor` 的写范围锁只做字面量前缀比较（`norm === np || norm.startsWith(\`${np}/\`)`），既不折叠 `..` 段也不拒绝绝对路径。`src/../outside/x.ts` 以 `src/` 开头会被判为「在范围内」放行。
- 风险：写范围锁可被 `..` 路径穿越绕过，退化回它要防的「任务范围偏移」误改（注释里提到的 RSI 误改 fence-diag / coverage-floor 场景）；纯词法比较也不处理 `.`、重复斜杠、大小写等变体。
- 修复方向：比较前用 `path.posix.normalize` 归一化，并显式拒绝含 `..` 段或以 `/` 开头的路径（或与沙箱根 resolve 后比对），再按现有「精确等于或前缀+/」判定；补一条 `writeScopeFor('src/../x.ts', ['src'])` 必须 `allowed=false` 的判例。
- 三问：
  - 判据有没有：有规则（注释说明了写范围锁目的），但本次只读该文件、未核对 tests/，`..` 越界形态在文件内未见对应判例。
  - 闸门有没有：闸门本体（`writeScopeFor`）存在，但对 `..` 穿越不拦，属于有闸有缺口。
  - 账本记不记：该文件内未见任何账本（ledger）读写，拒绝只以 `WriteGateVerdict.reason` 回喂模型。

## 自动审查 2026-12-23 · loop-budget.ts

- 发现（loop-budget.ts:150-158）：`checkTermination` 的 token 硬闸只校验上限 `Number.isFinite(hardTokenBudget)`，不校验入参 `usedTokens`；`usedTokens` 缺省为 0 且无 `Number.isFinite` 守卫，传 NaN/undefined 时 `NaN >= limit` 恒为 false，硬闸静默放行，既不报 NOT_RUN 也无告警。
- 风险：全程无其他信号——`usedToolCalls` 也已被注释明确「不参与判定」（第 159 行），调用方若漏传或上游 usage 缺失（NaN），`hardTokenBudget` 这道兜底「失控 run」的绝对闸门等于关闭，与「微小变化绕过收敛检测、run 永久占槽烧 token」（第 115-117 行注释）的失败模式正面相撞。
- 修复方向：对 `usedTokens` 做 `Number.isFinite` 校验（非有限数按最保守语义处理或显式返回 `budget_exhausted`/告警），缺省值改为取 state 累计用量而不是 0；并补 `checkTermination({...hardTokenBudget: 100}, NaN)` 不得返回 `continue` 的判例。
- 三问：
  - 判据有没有：硬闸本身有明确规则与 `BudgetHit` 结构，但本次只读该文件、未核 tests/，`usedTokens` 非法输入的判例在文件内未见。
  - 闸门有没有：有闸门（第 151-158 行），但对 `NaN`/缺省入参 fail-open，属于有闸有缺口。
  - 账本记不记：命中时返回带 `budget` 的 stop 供调用方记账；未命中（含 fail-open）时不产生任何账本信号。

## 自动审查 2026-12-23 · convergence-detector.ts

- 发现（convergence-detector.ts:69-75、49）：`stableStringify` 对对象逐 key 递归时不过滤 `undefined` 值属性（固定输出裸 `undefined`，如 `{"a":1,"b":undefined}`），也不按 `JSON.stringify` 语义忽略缺省键；于是 `digestToolArgs({a:1,b:undefined})` 与 `digestToolArgs({a:1})` digest 不同。而本文件注释（第 44-47 行 A-53）明确要求参数指纹只反映「真实差异」——同一调用的两种等价书写会被算成「有进展」，`changed=true` 反复把 `streakCount` 清零。
- 风险：收敛判据在参数被归一化/补键（如工具 schema 默认值回填 undefined）时永远判不出空转，回到它要治的「空转」失败模式，run 只能靠外部硬闸（loop-budget 的 maxIterations/hardWallClockMs）兜底。
- 修复方向：`stableStringify` 跳过 `undefined` 值属性（与 `JSON.stringify` 同语义），数组里的 undefined 按 `null` 处理；补判例 `digestToolArgs({ a: 1, b: undefined }) === digestToolArgs({ a: 1 })`。
- 三问：
  - 判据有没有：有「参数指纹必须参与 digest」的 A-53 规则（第 46-47 行），但只覆盖了「参数差异要体现」，未覆盖「等价参数快照要相等」；本次只读该文件、未核 tests/。
  - 闸门有没有：有闸门本体（`ConvergenceDetector.record` + `effectiveThreshold`），但对等价参数快照漏判，属于有闸有缺口。
  - 账本记不记：未命中收敛时仅返回 `{ streak, converged }`，文件内未见任何账本写入。

## 自动审查 2026-12-27 · write-guard.ts

来源：只读审查 `server/src/services/agent/write-guard.ts`（212 行）。本节未改任何源码/测试，验证状态 UNEXEC。

### 发现 1：写范围锁 `writeScopeFor` 未接入引擎闸门 `gateWriteCall`

- **文件:行**：`server/src/services/agent/write-guard.ts:177-204`（`gateWriteCall`）；对照 `:134-151`（`writeScopeFor`）、`:153-168`（`GateWriteCallInput`）。
- **现象**：`writeScopeFor` 被实现为写闸的"第三层"（注释 `:119` 自述"与 occupancy / finishReason 并列"），但 `GateWriteCallInput` 没有 `relPath` / `allowedPrefixes` 字段，`gateWriteCall` 体内也完全没有调用 `writeScopeFor`，只做了「工具名过滤 → 操作集合过滤 → 计划条目准入 → occupancy/finishReason」四步。范围锁是否生效，完全取决于调用方是否在别处单独调用它。
- **风险**：若引擎的 fs_write 接入点只调了 `gateWriteCall`（这是文档给出的"引擎接入形态"），那么范围锁在实际写入路径上是空转的——`:117-118` 记录的真实事故（RSI 修基线时误改 fence-diag / coverage-floor）在这条路径上仍可复现。另外 `gateRejectionOutcome`（`:208-211`）把所有拒绝统一标成 `kind: 'circuit_open'`，范围越界与熔断在账本里无法区分。
- **修复方向**：给 `GateWriteCallInput` 增加 `relPath` 与 `allowedPrefixes`（缺省 `undefined` 保持向后兼容），在 `gateWriteCall` 的计划准入之前调用 `writeScopeFor` 并透传其 reason；`gateRejectionOutcome` 增加 `kind` 参数（如 `scope_violation`），由调用方按拒绝来源传入。

### 三问

- **判据有没有**：未见。`writeScopeFor` 的单测（若存在，本次按约束未读 tests）只能证明纯函数自身正确，没有判据证明"`gateWriteCall` 放行的写入必然经过范围锁"这一接线不变式。属于"函数有、闸没接"的典型缺口。
- **闸门有没有**：部分有。纯规则函数存在且 fail-closed（上跳段拒绝、前缀按段比较），但主接入点没调用它，等于闸门装了没合上。
- **账本记不记**：本次只读审查未执行任何写操作，无可追加的账本记录；本条为静态阅读结论，标 UNEXEC。若后续补判据，应新增公开用例：`gateWriteCall({toolName:'fs_write', operation:'overwrite', relPath:'docs/x.md', allowedPrefixes:['server/src']})` 期望 `allowed:false`。


## 自动审查 2026-12-31 · write-guard.ts

- 发现（`server/src/services/agent/write-guard.ts:163-164`）：
  - 现象：`defaultScopeAuditLogPath()` 用 `path.resolve(process.cwd(), '..', 'codelens-run', 'write-scope-reject.jsonl')` 推导默认审计账本路径，硬编码假设进程 cwd 一定是仓库下的 `server/` 子目录。
  - 风险：当服务或测试从仓库根目录（或其它工作目录）启动时，账本会被解析到仓库外的父级目录或错误位置；一旦目录不存在或无写权限，`appendServiceAudit` 内部 catch 静默返回 false（见 167-174 行 `noteScopeReject` 不检查返回值），再次重演注释里担心的「闸还在、账没了」，越界拒绝在观测面上完全不可见。
  - 修复方向：改为基于模块自身位置（如 `import.meta.url` / `__dirname` 向上定位仓库根）解析默认账本路径，或由启动配置显式注入绝对路径；`noteScopeReject` 检查 `appendServiceAudit` 返回的 boolean，为 false 时输出一条 stderr/warn 告警，避免静默丢账。
  - 三问：判据有没有——现有注释提到 R89-C1/R90-C1 修过默认路径，但缺一条「cwd 非 `server/` 时默认路径仍落在仓库内 `codelens-run/` 且 `noteScopeReject` 落账失败可观测」的判据；闸门有没有——有写范围闸（`writeScopeFor`）与 fail-closed 上跳拒绝，但账本写入失败无告警闸门；账本记不记——越界拒绝设计上有记账（`write-scope-reject` 事件），本文件此次审查发现已追加记录，路径漂移导致的丢账风险本身建议登记入账。


## 自动审查 2026-12-31 · loop-budget.ts

- 发现（`server/src/services/agent/loop-budget.ts:179-196`）：
  - 现象：`hardWallClockMs` 硬闸用 `const elapsed = now - state.startedAt` 计算耗时，而 `now` 缺省取 `Date.now()`（非单调墙钟）。代码只对 `!Number.isFinite(elapsed)` 做了 fail-closed（R52-C2），未处理有限但为负的 `elapsed`。
  - 风险：当 `Date.now()` 因 NTP 校时、手动改系统时间或测试注入时间回拨而小于 `state.startedAt` 时，`elapsed` 变成负数且 `elapsed >= wallClockLimit` 恒为 false；失控 run 可借此大幅推迟甚至绕过墙钟绝对硬闸，长期占用槽位与 token。
  - 修复方向：墙钟间隔改用单调时钟（如 `performance.now()` 或注入单调时钟源）；同时在判定前对 `elapsed < 0` 显式钳为 0 并记录时钟回拨告警（或按保守策略立即收口），保证时间回拨不会延长硬闸窗口。
  - 三问：判据有没有——有非有限 `elapsed` fail-closed 的判据（注释标 R52-C2），但未见「`now < startedAt` 时钟回拨时 `hardWallClockMs` 不被绕过」的判据；闸门有没有——有三道绝对硬闸（迭代 / 墙钟 / token）且默认关闭、显式启用，但墙钟闸依赖非单调时钟源；账本记不记——触发硬闸时返回带 `BudgetHit` 的 `stop` 供调用方记账，本次时钟回拨绕过风险属观测盲区，建议登记跟踪并在触发时钟回拨钳制时落一条审计事件。


## 自动审查 2026-12-31 · convergence-detector.ts

- 发现（`server/src/services/agent/convergence-detector.ts:32-34`）：
  - 现象：`isFailedTool` 用 `t.errorCode !== null` 判定「存在 errorCode」，把 `undefined` 也算作有错误码；而同文件第 49 行构造 digest 时写的是 `t.errorCode ?? ''`，说明上游 `RunToolRecord.errorCode` 实际可能是 `undefined`（可选字段缺省），并非只有 `null` 一种「无错误」表示。
  - 风险：若成功工具记录省略 `errorCode`（即为 `undefined`），所有工具都会被判为失败 → `allFailed` 恒为 true → `record()` 中 `reset` 每轮为 true、`streakCount` 永远清零（第 108、115 行），收敛检测彻底失效；反之若上游混用 `null`/`undefined`，同一状态的工具 digest 虽一致，失败判定却与直觉不符，属于隐式契约脆弱点。
  - 修复方向：改为 `t.errorCode != null && t.errorCode !== ''`（或显式 `t.errorCode !== null && t.errorCode !== undefined`），与 `?? ''` 的宽松判空口径对齐，并补一条成功记录 `errorCode: undefined` 时不计入 `allFailed` 的单测。
  - 三问：判据有没有——有参数指纹（A-53）、失败轮不累加、无信号轮不累加等判据设计，但缺一条覆盖 `errorCode: undefined` 成功工具记录的判据；闸门有没有——收敛检测本身就是防空转闸，且对 `threshold<=0` 关闭、`threshold=1` 抬到 2 有保护，唯独失败态判定边界漏了 `undefined`；账本记不记——收敛判停结果由外层 RunState 收尾记录，本文件内不落账（纯内存状态机），本次误将正常轮判失败的隐患建议登记入账跟踪。

## 自动审查 2027-01-02 · write-guard.ts

- **发现（server/src/services/agent/write-guard.ts:114,228）**：`gateWriteCall` 对 `fs_write` 的 operation 采用黑名单式判断——只有命中 `FS_WRITE_OPERATIONS`（create/overwrite/append/replace/purge/delete/rename）才进入写闸，其余值（含未知值、拼写错误、未来新增的写操作）在第 228 行直接 `{ allowed: true }` 放行。
- **现象**：写闸只防「已登记的写操作」；`fs_write` 一旦新增 operation（如 patch/move）或调用方传错 operation，上下文见顶（occupancy ≥ 0.9）或异常收尾（context_full/circuit_open 等）时的写保护会被静默绕过。
- **风险**：安全闸门 fail-open，异常收尾下仍可能落盘半截内容；且绕过无任何记录，观测面查不到。
- **修复方向**：把 `fs_write` 的 operation 判定改为读操作白名单（或未知 operation 默认拒绝并返回 NOT_RUN），新增写操作必须显式登记；补「未知 operation 被拒」的判据测试。
- **三问**：判据——本文件内未见「未知 operation 应被拒」的判据/断言（仅见第 227-228 行默认放行实现）；闸门——有（`gateWriteCall`），但黑名单式默认放行留下缺口；账本——不记，放行路径无落账（本模块仅越界拒绝走 `appendServiceAudit` 记 `write-scope-reject`）。
## 自动审查 2027-01-02 · loop-budget.ts

- **发现（server/src/services/agent/loop-budget.ts:112,92-101）**：`createBudget` 把 `tokenBudgetMax` 默认初始化为 `UNLIMITED_TOKEN_BUDGET`（即 `Number.MAX_SAFE_INTEGER`，有限数）；而 `extendTokenBudget` 的边界口径写的是「max 缺省/非有限 → 不动并返回 false」（第 88-89 行）。经工厂创建的 state 永远拿不到「缺省」，只要调用方只传 `tokenBudget` / `tokenBudgetStep` 而未传 `tokenBudgetMax`，`usedTokens >= tokenBudget` 时就会一路按步长上调，实际软上限是 9e15 级而非「不扩展」。
- **现象**：`max === undefined || !Number.isFinite(max)` 的防线被默认值绕过；「未设上限」被实现成「上限近乎无限」。
- **风险**：自适应软预算 fail-open，`tokenBudget` 作为 meta/done、预算降档比例与 judge `budget.efficiency` 的分母会被反复放大，效率读数失真；注释承诺的「缺省不扩展」与实际行为不一致，调用方容易误判。
- **修复方向**：`createBudget` 默认 `tokenBudgetMax` 改为 `undefined`（或显式哨兵并在 `extendTokenBudget` 视为缺省），只在调用方显式给出有限上限时允许扩展；补「只传 tokenBudgetStep 不传 max 时 extend 返回 false」的判据测试。
- **三问**：判据——本文件内未见「max 缺省不扩展」的对应判据/断言（仅第 88-89 行注释口径）；闸门——有（`extendTokenBudget` 第 91-102 行），但被 `createBudget` 的默认值绕过；账本——不记，扩展只原地改内存 state 的 `tokenBudget`，本文件无落账/事件记录。
## 自动审查 2027-01-02 · convergence-detector.ts

- **发现（server/src/services/agent/convergence-detector.ts:33,51）**：`isFailedTool` 写成 `t.errorCode !== null`。若工具记录的 `errorCode` 为 `undefined`（字段缺省、旧记录或反序列化缺字段；第 49 行自己就用 `t.errorCode ?? ''` 兜了 undefined），`undefined !== null` 为 true，该工具会被判为失败；一轮里所有工具都缺 `errorCode` 时 `allFailed=true`。
- **现象**：`allFailed` 走 `record` 第 108/115 行的 reset 分支，`streakCount` 清零且置 `lastWasReset=true`，下一轮只重建基线不累加；连续正常轮次被误判为失败轮，收敛计数永远起不来。
- **风险**：收敛判据（治空转的闸）被静默失效——真正空转时 `converged` 永不触发，run 持续占槽烧 token；且 `errorCode: ''` 也会被 `!== null` 判成失败，口径与「存在 errorCode」不符。
- **修复方向**：改为 `t.errorCode != null && t.errorCode !== ''`（或 `typeof t.errorCode === 'string' && t.errorCode.length > 0`），补「成功工具缺 errorCode / errorCode 为空串时不判失败」的判据测试。
- **三问**：判据——本文件内未见对 `errorCode` 缺省为 undefined（或空串）的判据/断言，仅第 31 行注释「存在 errorCode」；闸门——有（`isFailedTool` → `allFailed` → `record` 的 reset），但 `!== null` 对 undefined 误判导致闸门错杀正常轮；账本——不记，`ConvergenceDetector` 只维护内存 `last/streakCount`，重置与收敛均无落账。