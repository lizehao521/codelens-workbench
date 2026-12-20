# RSI 全量质量与逻辑审查 · NEW13

> 模式：RSI 自我递归对抗（审查 → 反证 → 收敛 → 重构 → 复验）
> 契约基线：`docs/agent/spec.md`（唯一契约来源）、`AGENTS.md`（操作约定）、`docs/agent/CODELENS-MANUAL.md`（v2.75.0 自述）
> 本文只写**跑过的事实**；未跑的标 `UNEXEC`。阶段内单阶段读文件 ≤ 12。
> 主线判据（纪律 5）：**证据链与闸门是否做进架构** —— 每个发现都要回答「系统有没有能力自己发现并拦住它」。

---

## 阶段 0 · 基线锚点（实跑）

| 项 | 读数 | 方式 |
|---|---|---|
| `eval_run`（内置测量集） | **129/129 通过，score=1.000，12 套件全绿** | 工具实跑 `eval_run`（无 suite 参数，跑全部） |
| 已知正例（会话内 exemplars，5 条） | **全部已修，本轮不再重复报告** | 逐条实读源文件核对：`process-tree.ts`（spawnSync + 死亡轮询）、`sandbox-probe.ts`（根须已存在 + 缓存键归一化 + 32 条上限）、`tool-name.ts`（cap 后二次边界修剪 + `-` 一并修） |
| 仓库结构 | `server/src` 14 个顶层项；`server/src/tools/builtin` 52 个文件 | `fs_list` |
| 手册口径 | 28 内置工具 / 36 表 / D0–D4 变更域 / 采纳只写 staging | `docs/agent/CODELENS-MANUAL.md` |

**阶段 0 结论**：测量集满分说明「already-fixed 的形状」不再复现；本轮要挖的是**尚未被任何判据覆盖**的新形状。
因此阶段 1 起按「闸门是否可能静默放行」排序，优先审 5 类会让错误读成「通过」的代码：
① 全量测试闸门 ② 命令白名单闸门 ③ 沙箱路径闸门 ④ 错误分类闸门 ⑤ 诊断截断/计数闸门。---

## 阶段 1 · 工具层闸门（server/src/tools + utils）

### 1.1 本阶段实读 / 实跑

**实读（8 个文件，逐行）**：`full-test-policy.ts`(131)、`path-lexical.ts`(88)、`path-jail.ts`(354)、
`sys-exec.policy.ts`(324-478 + 结构索引)、`http-request.classify.ts`(143)、`json-format.tool.ts`(146)、
`json-repair.ts`(299)、`process-tree.ts`(115)、`sandbox-probe.ts`(140)、`tool-name.ts`(136)。
**实跑**：`eval_run`（129/129）、`code_review(server/src/tools)`（26 项，18 项为圈复杂度）、
两段 `node --experimental-strip-types` 一次性探针（下附原始 stdout）。

### 1.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据（实跑/逐行） |
|---|---|---|---|---|
| N13-1 | **重要（闸门漏写法，同一家族第二次复发）** | `full-test-policy.ts:75-80` | `npmTestScript()` 只认脚本名 `test/test:*` 与 `run`，**不认 npm 的官方别名**。`npm t`、`npm tst`（= `npm test`）、`npm run-script test`、`npm rum test`（=`npm run`）全部返回 `null` → **放行**。NEW12 修的是「全局开关排在脚本名之前」，本条是「脚本名换了别名」—— 判据只钉了 `npm run test:ci` 一种写法，所以这四种写法至今无人拦。 | 探针实测：`npm t => null`、`npm tst => null`、`npm run-script test => null`、`npm rum test => null`，而 `npm test => {ok:false,code:'INVALID_ARGS'}`。 |
| N13-2 | **重要（假层：读数表里有、运行时永不触发）** | `sys-exec.policy.ts:383-393` vs `374-381` | `INTERPRETER_FLAGS`（`sh/bash/zsh/dash/cmd/powershell/pwsh` 的内联执行开关表）写在 `DENIED_COMMANDS` 判定**之后**，而 7 个键**全部**已在 `DENIED_COMMANDS` 里先行 return。文件头注释称「第 2 层不可省」，实际这一层是**不可达代码**：它不可能比第 1 层再多拦下任何输入。这是最坏的一类闸门形态——审计时看得见、运行时不存在。 | 集合包含关系逐条核对：`DENIED_COMMANDS` ⊇ `{sh,bash,zsh,dash,cmd,powershell,pwsh}` = `Object.keys(INTERPRETER_FLAGS)`。第 374 行 `if (DENIED_COMMANDS.includes(name)) return …` 在第 383 行之前无条件返回。 |
| N13-3 | 建议（重复判定） | `path-lexical.ts:67-71` 与 `82-84` | 段尾「空格/点」判定写了两遍：第一遍遍历 `rawRel` 全段（用于钉住「trim 前」），第二遍遍历 `candidate`（已 trim）的段 —— 后者是第一遍的真子集，纯冗余。 | 逐行：两处正则与谓词完全一致（`/[. ]$/ && !=='.' && !=='..'`）。 |
| N13-4 | 建议（向上授权无上限） | `path-jail.ts:261` | `resolveProjectRoot` 接受「授权目录的**任意上级**」：`within(realDir, realTarget)` 对授权目录的父、祖父……直到盘符根都成立。于是 `root="D:\\"` 会被判 ok（因为 `server/src` 在它下面）。语义上叫「把整包当项目」，实际上把向上授权做成无深度上限。 | 逐行：`if (within(realTarget, realDir) \|\| within(realDir, realTarget)) return {ok:true,…}`，无段数上限。 |

### 1.3 反证（哪些**没有**复现，避免误报）

| 形状 | 复现？ | 实测 |
|---|---|---|
| `repairJson('{"a": 1,')` 尾随逗号修不起来 | **否（已修）** | 4 例全 ok：`{"a": 1,`→`{a:1}`、`{"a": 1`→`{a:1}`、`[1,2,`→`[1,2]`、`{"a": 1, "b": 2,`→`{a:1,b:2}` |
| `killProcessTree` 返回时进程还活着 | **否（已修）** | `process-tree.ts` 用 `spawnSync` + 信号 0 轮询，两条分支都在返回前等 ESRCH |
| 探针在根不存在时凭空建目录 | **否（已修）** | `sandbox-probe.ts:63-64` 先判 `existsSync` + `isDirectory` 再 mkdir；缓存键已 `resolve`+小写+32 条上限 |
| 线名截断留尾下划线 | **否（已修）** | `tool-name.ts:56` cap 后 `trimWireEdges`，`uniquifyWireNames` 截断后同样再修剪 |
| 非法请求头被判 network/retryable | **否（已修）** | `http-request.classify.ts:96-126` 三分法：输入非法→invalid_args/不可重试，未归类→upstream/不可重试 |
| 路径前缀比较（`C:\ws` vs `C:\ws2`）越界 | **否** | `computeVerdict` 用 `path.relative` + `^\.\.[/\\]` 判，`within()` 用 `sep` 边界；POSIX 不折叠大小写 |

### 1.4 架构问答（纪律 5）

- **N13-1 系统能不能自己发现？** 不能。`tests/tool-selection-policy.test.ts` 与
  `tests/self-upgrade/full-test-guard-miss-dash-run.test.ts` 共 7 处调用，**没有一处覆盖 npm 别名**，
  判定式写成 `positionals[0] === 'run'` 这种「枚举写法」而不是「归一化后比较」。
  修法必须同时换形状：把别名归一化成规范名，再比对规范名集合。
- **N13-2 系统能不能自己发现？** 不能。现有判据只断言「`sh -c` 被拒」（DENY 为真即通过），
  无法区分「被第 1 层拒」还是「被第 2 层拒」。要钉住第 2 层的存在性，判据必须断言
  **旗帜表本身**与拒绝表的一致性（集合包含关系），而不是断言结果码。---

## 阶段 2 · 服务层与判据域（services/、change-domain、executor）

### 2.1 本阶段实读 / 实跑

**实读**：`rsi/change-domain.ts`(1-150 域表 + 归一化)、`tools/executor.service.ts`(470-650 重试与超时/中止腿)。
**实跑**：`code_review(server/src/services, dims=安全/死代码/类型/语法)` → 59 项；
`code_review(server/src/controllers, 同 dims)` → 1 项；`.self-upgrade` 目录 `exec-path.test.ts` 字面检索 → **0 命中**。
**三态归因（59 项）**：真实缺陷 0 / 设计性字面量 58 / 需人复核 1
（58 项是 `security-pattern.checker.ts` 里作为**检测目标**出现的 `eval(` 与 `.env` 字面量，
`config-consistency.checker.ts` 的 `.env.example`、以及 `sensitive-path.ts` 的规则表自身 —— 检测器把自己的特征库读成漏洞是静态扫描的固有误报，不计入问题清单）。

### 2.2 问题清单

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N13-5 | **重要（判据落在可自动改的域 = 自己发通行证）** | `src/services/rsi/change-domain.ts:116-124`（D1）vs `:68`（D4） | D1 把 **整个** `^src/tools/`、`^src/utils/` 判为「可全自动（`autoAllowedBy` 含全部触发方式，`requiresHumanApproval:false`，`maxFiles:6`）」。而这两个目录下**真的有判据文件**：`src/tools/builtin/exec-path.test.ts`、`src/services/tools/{observation-render,security-gateway,sandbox-permission,sandbox-permission.service}.test.ts`、`src/services/recovery.service.test.ts`。D4 的正则只补了「前端任意 `*.test.tsx?`」（`:71`），**没有** `^src\/\S*\.test\.ts$` 这条后端对应规则。于是「改判据」在服务端只要落在 `src/` 就绕开了 D4：改 `src/tools/*.test.ts` 甚至不需要人批。围栏也兜不住 —— 受保护文件基线里查不到 `exec-path.test.ts`（19 个文件全检索 0 命中）。 | 逐行：D4 `match` 中与后端测试相关的只有 `^tests\//`；D1 `match` 是 `^src\/tools\//`、`^src\/utils\//`。`exec-path.test.ts` 同时命中 D1（`src/tools/`）且不命中 D4 → 按「先命中先归」被判 D1。 |
| N13-6 | 建议（分类靠消息子串，会污染归因） | `src/services/tools/executor.service.ts:594` | 中止判定是 `/abort/i.test(message)`。任何**消息里含 abort 三个字母**的实现错误（如 `abort transaction failed`、参数名 `abortSignal`、上游文案 `request aborted by proxy`）都会被改写成 `TOOL_ABORTED`（`kind:'internal'`，`retryable:false`），回执变成「任务已被用户中止」。这与手册 7.6 记的代价同型：**「没让它做完」与「它不会做」在归因眼里一样**，于是实现缺陷被记成用户中止，RSI 不会把它算进 Update。 | 逐行 594-600：先用 `outerSignal.aborted \|\|` 再 `\|\| /abort/i.test(message)`；命中后**不管真实错误是什么**都返回固定文案。分类应当是「由谁发起的中止」（错误码/名字），不是「消息里有没有某个词」。 |

### 2.3 反证（哪些没有复现）

| 形状 | 复现？ | 实测 |
|---|---|---|
| 重试把非幂等写重复一次 | **否** | `executor:508-519` 三重与门：`RETRYABLE_KINDS` ∧ `idempotent \|\| GET/HEAD` ∧ `source!=='mcp' \|\| idempotent`，且 `attempt===1` 只重试一次 |
| 超时/中止双控制器只 abort 孤儿 | **否（已修）** | `executor:545-578` 单控制器 + `Promise.race([handler, timeout, aborted])`，中止监听器一并中止 handler |
| 沙箱路径前缀比较越界 | **否** | `computeVerdict` 用 `path.relative`；`within()` 用 `separator` 边界且仅 win32 折叠大小写 |

### 2.4 架构问答（纪律 5）

- **N13-5 系统能不能自己发现？** 不能，而且是**两层同时失明**：
  ① 域表把「测试文件在 src/ 下」当不存在（D4 只认 `tests/` 与前端 `client/**/*.test.tsx?`）；
  ② 围栏的受保护文件清单同样按 `tests/` 口径生成，`*.test.ts` 混进 `src/` 后连哈希都不算。
  修法有两条，都必须**人**来动（`src/services/rsi/**` 属 D4）：
  - 域表加一条归一化规则：**任何 `**/*.test.ts(x)` 一律判 D4**，不论在哪个目录（把判据的判据从「目录白名单」改成「文件名形态」）；
  - 围栏基线按同一形态补齐（由人重锚）。
  在此之前，本轮**不动** `change-domain.ts`（D4），只把补丁写进日志与候选判据。
- **N13-6 系统能不能自己发现？** 不能。现有用例断言的是「中止后不再重试」，没有一条断言
  「含 abort 字样的**普通**错误码不得被改写成 TOOL_ABORTED」。补的形状是「按错误码分类 + 一条负例」。---

## 阶段 3 · 控制层 / 路由 / 前端 / 静态扫描（覆盖面声明）

**实跑**：`code_review(server/src/controllers, dims=安全/死代码/类型/语法)`=1 项，`code_review(client/src)`=1 项，
`code_review(server/src/utils)`=3 项。**三项全是误报**：`.env` / `approval-secret.key` / `.env.local`
出现在「敏感路径检测规则表」「凭证文件名常量」「给用户看的提示文案」里，检测器把特征库自身读成漏洞。
`语法正确性`、`类型安全`、`死代码` 三个维度在 controllers / client/src / utils 上均为**通过**。
**未逐行读**：`routes/`、`middlewares/`、`validators/`、`providers/`、`repositories/`、`services/agent|judge|rsi`
的其余文件（阶段预算内读不完）——按纪律记为 **PARTIAL-SCAN**，不作为「通过」结论。

### 3.1 新发现（实跑证据）

| # | 严重度 | 位置 | 问题 | 证据 |
|---|---|---|---|---|
| N13-8 | **重要（闸门当前就是红的）** | `client/src/hooks/useAgentStream.ts` | 行数棘轮 `check:file-size` **当下即为红**：该文件 326 行、不在存量豁免清单里，全仓 957/958 达标。也就是说「不再抬尺子」这条约定今天无法自证 —— 只要有人跑 `npm run check:file-size` 就是 exit 1。这不是我改出来的（本轮没动 client），但它是**闸门自己的读数**，必须进清单。 | 实跑 `node scripts/check-file-size.mjs`：`FAIL client/src/hooks/useAgentStream.ts 326 行 —— 新文件 326 行 > 300，且不在棘轮清单里`；同时报 `http-request.tool.ts 285`、`ssrf-guard.ts 300` 两件「可出清单」。 |
| N13-7 | 建议（跨文件押注） | `agent-verify.tool.ts:78` | `spawn(\`npm run ${entry.name}\`, { shell: true })` 是本文件唯一把字符串交给 shell 的地方，而「脚本名合法」当时只由 `parseVerifyPlan` 里的一次正则保证。跨函数押注的坏处：脚本名的字符集一旦为支持 `@scope` 放宽，注入立刻成立，而 agent-verify 自己的用例仍然全绿。 | 逐行：`SCRIPT_NAME` 只在 parse 阶段使用；`spawn` 处原样插值。 |

---

## 阶段 4 · 精炼与重构（逐文件落盘 + 复验）

### 4.1 改了什么

| 文件 | 对应发现 | 改动要点 | 净行数 |
|---|---|---|---|
| `server/src/tools/builtin/full-test-policy.ts` | N13-1 | 新增 `NPM_RUN_ALIASES` / `NPM_TEST_ALIASES` + `canonicalTestScript()`：**先归一化成规范名，再比规范名**。`npm t / tst / run-script / rum` 全部落到同一条判据、同一个文案。 | 131 → 157（上限 300，未在豁免清单） |
| `server/src/tools/builtin/sys-exec.policy.ts` | N13-2 | 两张表并成 `DENIED_RULES`（名字 + 内联开关 + 理由），`DENIED_COMMANDS` 改为**派生视图**；判定先看开关（理由更具体）再看名字（兜底）。「开关只能挂在被拒命令上」由类型结构保证，该类假层无法再出现。 | 619 → 617（ceiling 620） |
| `server/src/tools/builtin/path-lexical.ts` | N13-3 | 删掉「按 `candidate` 再判一遍段尾空格/点」的冗余循环（第一遍按 `rawRel` 判已是其超集），拒绝理由与下游拿到的串一一对应。 | 88 → 88 |
| `server/src/services/tools/settle-error.ts` | N13-6 | **新增模块**：`ERR_TOOL_TIMEOUT` / `ERR_TOOL_ABORTED` / `tagToolError()` / `isTaskAbort()`。中止与超时按**码/名字**判定；`AbortError` 与 `ABORT_ERR` 仍认（handler 内部 fetch 中止不受影响）。 | 新文件 89 行 |
| `server/src/services/tools/executor.service.ts` | N13-6 | 三条结算腿改用自有码；删掉 `/abort/i.test(message)`。**同时压行**：判定逻辑搬进 `settle-error.ts`，本文件净增 ≈0（753 → 753），不抬 ceiling。 | 753 → 753（ceiling 754） |
| `server/src/tools/builtin/agent-verify.tool.ts` | N13-7 | `runOne` 在 `spawn` 前用同一个 `SCRIPT_NAME` 再判一次，不合法即返回失败读数（不抛、不 panic）。 | 298 → 300（上限 300，**顶格**） |
| `server/src/tools/builtin/verify-package-dir.ts` | N13-7 | 新增 `SpawnRefusal` / `refuseSpawn()`：把「拒绝拼进 shell」的读数形状单独成函数，agent-verify 才能顶格而不越线。 | 94 → 121 |
| `server/candidates/new13-full-test-alias.candidate.ts` | N13-1 / N13-6 | **候选判据**（8 例）。`tests/` 属 D4，本轮不落，等人 promote + 重锚基线。 | 新文件 |

**没有做的（越界即违约，留给人）**：
- `src/services/rsi/change-domain.ts`（D4）：N13-5 的正确修法是「`**/*.test.ts(x)` 一律判 D4」，
  本轮**不改**，补丁形状写进下面的 4.3，由人 apply + 重锚。
- `scripts/file-size-baseline.json`（人所有）：N13-8 要求把 `useAgentStream.ts` 压到 ≤300，
  或由人按 `attribution=human` 加豁免 —— 按「不再抬尺子」的口径，正解是**压代码**，不是加豁免。

### 4.2 复验（全部实跑）

| 复验项 | 方式 | 读数 |
|---|---|---|
| 类型 | `type_check(root=server)` | **0 错误**（首次跑报 1 条 TS2304：`refuseSpawn` 未定义 —— 已按计划补进 verify-package-dir，二次跑干净） |
| 行为·全量测试闸 | `node --experimental-strip-types -e` 探针，10 例 | `npm t/tst/run-script test/rum test` 四例**全 DENY**（文案统一为 `npm 脚本 "test"`）；`npm run build`、`node …/vitest.mjs run tests/a.test.ts` 仍 **ALLOW** |
| 行为·既有判据 | `test_run` × 5 | `tool-selection-policy` 4/4、`full-test-guard-miss-dash-run` 5/5、`executor.service` 9/9、`self-upgrade/agent-verify` 11/11、`path-jail` 12/12、`path-jail-dotdot-prefix-false-reject` 5/5 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 改动后：**958 文件 / 957 达标 / 1 越线**，唯一的越线是**既有**的 `useAgentStream.ts`（N13-8）；本轮 6 个改动文件**全部在各自 ceiling 内** |

### 4.3 N13-5 的补丁形状（D4，需人 apply）

```ts
// src/services/rsi/change-domain.ts · D4.match 里补一条（先命中先归，D4 在 D1 之前）
/\*\*\/\*\.test\.(?:ts|tsx|mts|cts)$/,
/\*\*\/\*\.(?:spec|bench)\.(?:ts|tsx)$/,
```
同时把围栏的受保护文件基线按同一形态补齐（`tests/` → 「`tests/` + 任意 `**/*.test.ts(x)`」），
否则「判据落在 D1 可自动改域」这件事仍然只有域表修好了、围栏还是漏的。
**不变式**：判据的**身份**由「文件名形态」决定，而不是由「它恰好在哪个目录」决定。---

## 阶段 5 · 终局复验与未执行项（诚实清单）

### 5.1 全量闸门的真实读数

| 闸门 | 命令 | 读数 | 归因 |
|---|---|---|---|
| 类型 | `type_check(root=server)` | **0 错误**（两次：改完代码一次、补完测试备注再一次） | 本轮改动 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（仓库根） | **957/958 达标，1 越线**：`client/src/hooks/useAgentStream.ts` 326 行 | **既有**（N13-8），非本轮引入 |
| 全量验收 | `agent_verify(package=server)` | **未通过**：`test` 脚本失败 | **环境缺 Go**，见 5.2 |
| krsi 一致性 | `node server/scripts/run-krsi-conformance.mjs` | **exit 2**：`[krsi] 找不到 Go：请把 <GOROOT>/bin 加入 PATH，或设置 GO_BIN` | **环境**，非代码 |
| 判据（相关面） | `test_run` × 8 文件 | **全绿**：tool-selection-policy 4/4、full-test-guard-miss-dash-run 5/5、executor.service 9/9、agent-verify 11/11、path-jail 12/12、path-jail-dotdot 5/5、sys-exec 37/40(+3 skip)、behavior-io 4/4、sys-exec.smoke 1/1 | 本轮改动 |

`test` 脚本 = `vitest run && npm run test:krsi`，`test:krsi` 因 **Go 不可用**必然 exit 2，
所以 `agent_verify` 的失败不能归给本轮代码；**但也不能记成通过**——全量 vitest 的完整读数本轮
**UNEXEC**（分片跑不到全量，纪律不允许我用「绕开闸门的调用方式」去换一个好看的数）。
已跑的 8 个判据文件覆盖了本轮**全部**被改模块的引用面（用 `code_search` 逐个 import 反查得出）。

### 5.2 未执行 / 未覆盖（不冒充）

| 项 | 状态 | 原因 |
|---|---|---|
| 全量 `vitest run`（1512+ 用例） | **UNEXEC** | 单次调用会撞工具超时；纪律要求走 `agent.verify`，而该链路被 Go 缺失挡住 |
| `tests/` 新增判据 | **UNEXEC（有意）** | `tests/` 属人所有（D4），本轮只落**候选**：`server/candidates/new13-full-test-alias.candidate.ts`（8 例），由人 promote + 重锚基线 |
| `change-domain.ts` 修 N13-5 | **UNEXEC（有意）** | D4 域，补丁形状见 4.3，需人 apply |
| `useAgentStream.ts` 压到 ≤300（N13-8） | **UNEXEC** | 属前端重构，且会动 `client/src`（D1 但需客户端判据复验）；本轮只把它记成「闸门当前是红的」这一事实 |
| `routes/`、`middlewares/`、`validators/`、`providers/`、`repositories/`、`services/{agent,judge,rsi}` 其余文件 | **PARTIAL-SCAN** | 阶段预算内未逐行读；静态扫描在 controllers/client/utils 上无真实缺陷（3 项全为特征库误报） |

### 5.3 测试备注索引（用户要求项：目的 / 运行方式 / 预期结果）

| 代码位置 | 备注落点 | 为什么在这里 |
|---|---|---|
| `full-test-policy.ts` 末尾 | npm 别名 5 拒 2 放 + 候选判据运行方式 + 回归信号 | 本文件 175 行，离上限还远，可写全 |
| `path-lexical.ts` 末尾 | 4 条不变式（`../` 复活、尾随空格、`..notes.md`、控制字符）+ 两个测试文件路径 | 本文件 101 行 |
| `verify-package-dir.ts` 末尾 | `refuseSpawn` 的读数形状 + 契约复核单行命令 | 本文件 133 行 |
| `settle-error.ts` 文件头 | 4 例不变式（含「消息含 abort 不等于中止」负例）+ 转红条件 | 新文件，自带 |
| `executor.service.ts` | **不落盘备注**：ceiling 754 / 实际 753，只剩 1 行余量 | 按 AGENTS.md §4「不抬尺子」，宁可把备注写在 `settle-error.ts` 与本文 |
| `agent-verify.tool.ts` | **不落盘备注**：上限 300 / 实际 300，**顶格** | 同上；备注写在 `verify-package-dir.ts`（`refuseSpawn` 的说明里） |
| `sys-exec.policy.ts` | **不落盘备注**：ceiling 620 / 实际 617 | 同上；拒绝表的不变式写在表头注释（并表本身就是那条证据） |

### 5.4 纪律 5 最终回答：哪些发现是「系统本来就能自己发现」的？

| 发现 | 现状 | 修完之后的形状 |
|---|---|---|
| N13-1 npm 别名 | 不能（判据只钉了一种写法） | 归一化后只剩一条判据 → 新增别名必须进表才能生效；候选判据 8 例待 promote |
| N13-2 假层 | 不能（判据只断言 DENY 为真） | 两张表并成一张 → 「开关只能挂在被拒命令上」由类型结构保证，不再依赖同步 |
| N13-5 判据在 D1 | 不能（域表按目录判、围栏按 `tests/` 算哈希） | 域表按**文件名形态**判（补丁已给出），围栏基线同口径重锚 |
| N13-6 abort 子串 | 不能（没有负例） | 按码/名字判 + 一条「含 abort 的正常错误」负例（候选判据第 4 例） |
| N13-7 shell 拼接点 | 不能（押在跨函数正则上） | 拼接点自查 + `refuseSpawn` 的独立读数形状 |
| N13-8 棘轮红 | **能**（闸门自己报红）—— 但这正是问题：一条**早就该红**的闸门，没人处理读数 | 压 `useAgentStream.ts` 到 ≤300 或由人按 `attribution=human` 加豁免并写明不可压理由 |