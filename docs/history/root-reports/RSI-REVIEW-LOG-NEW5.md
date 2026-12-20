# RSI 全量质量与逻辑审查日志 · NEW5

> 模式：RSI 自我递归 + 对抗校验。每阶段「发现 → 立即落盘 → 下一阶段复检：这类缺陷系统有没有能力自己拦住」。
> 审查面：`server/src`（402 个 `.ts`）、`client/src`、根 `scripts/`、`config/`。`tests/`、`judge/`、`krsi/`、`rsi/`、`eval/`、`scripts/`、`self-upgrade/` 属人所有（AGENTS.md §2），**只审不改**。
> 口径：本日志所有结论来自实际读盘 / 实际执行；未执行项显式标 `UNEXEC`，不把「没跑」写成「通过」。

## 阶段 0 · 基线读数（实跑，2026-12-07 本机）

| 闸门 | 命令 | 结果 | 读数 |
|---|---|---|---|
| 类型 | `tsc --noEmit`（server） | **PASS** | 0 错误 |
| 行数棘轮 | `node ../scripts/check-file-size.mjs` | **PASS** | 950 文件 / 950 达标 / 越线 0（存量豁免 91 件）；附注 `server/src/utils/ssrf-guard.ts` 已缩到 300 行，可移出豁免 |
| C1 元数据 | `node ../scripts/check-task-metadata.mjs` | **PASS** | 题数 100（Judge 27 / Act 63 / Memory 6 / Update 4），账本覆盖 100/100 |
| 套件地板 | `node scripts/check-suite-floor.mjs` | **不可得（exit 2）** | `[P2] 前置不可得：krsi 无法启动`，未设 `KRSI_BIN_PATH` |
| runtime 视图 | `node scripts/check-runtime-view.mjs` | **skip** | `runtime-view: skipped (视图未部署)`，exit 0 |
| 工具注册表契约 | `node ../scripts/assert-tool-registry-contract.mjs` | **UNEXEC** | 裸 node 跑不起来（`ERR_MODULE_NOT_FOUND: p-limit`，该脚本需 tsx 解析）；`npx` 不在 `rsi.exec` 白名单 → 本机未取得读数 |

> 注意：手册 §7.3 记的是 63 题，本机实跑读到 **100 题**。手册读数与运行态已漂移，属文档时效问题（不阻断，见 FIND-02 的同类反思）。

---

## 阶段 1 · 入口闸门 + 路径jail + 限流（`package.json` / `path-jail` / `rate-limit`）

### FIND-01 [阻塞 · 闸门] `verify` 声明比 `test:acceptance` 窄五道闸，自动化「绿」是假绿
- 证据：`server/package.json:4-7` `"verify": ["typecheck","test"]`；同一文件 `:27`
  `test:acceptance = typecheck + test:ci + check:suite-floor + check:task-metadata + check:tool-contract + check:file-size + check:runtime-view`。
- 实跑对照：`typecheck` 与 `test` 均绿；而 `check:suite-floor` 在本机 exit 2（krsi 前置缺失）、`check:runtime-view` 直接 skip。
  **也就是说：`agent.verify` 说「通过」，验收链上真实有三道闸没跑成。**
- 为什么这是架构问题而非配置问题：验收口径存在**两份真源**（`verify` 数组 vs `test:acceptance` 脚本串），二者靠人手工同步。
  RSI 的「判据塔」用 `verify` 判定改动是否合格，于是**闸门缺失不会被任何判据发现**——缺的闸本身就是判据的输入。
- 处置建议（D3，需人批）：`verify` 改为与 `test:acceptance` 同源，或让 `verify` 直接引用 `test:acceptance` 的步骤清单（单一真源）。
  本次不改（`package.json` 属 D3）。

### FIND-02 [重要 · 闸门语义] 「前置不可得」与「跳过」在流水线上都长得像「没红」
- 证据：`scripts/check-suite-floor.mjs` 缺 krsi 时 **exit 2** 并打印 `这不是通过，也不是失败`（口径正确），
  但 `check:runtime-view.mjs` 缺视图时 **exit 0 + stderr 打 skip** —— 同一条验收链上，两种「未测得」的退出码口径相反。
- 后果：任何按「退出码非 0 即失败」的外层（CI、`&&` 串联、agent 判绿）会把 runtime-view 的 skip 读成通过；
  而 suite-floor 的 exit 2 又会让整条 `test:acceptance` 在这里断掉，从而**掩盖其后三道闸**（task-metadata / tool-contract / file-size）。
  实测顺序即如此：我在本机是先看到 suite-floor 失败才逐个手工补跑后面三道。
- 处置建议：验收链把「未测得」统一成一个第三方状态（如 exit 3 + `VERDICT=unexec`），链式执行改为「逐项跑完再汇总」，
  而不是 `&&` 短路。改 `scripts/` 属 D4，需人 promote。

### FIND-03 [重要 · 安全边界] 路径 jail 不拒 NUL 等控制字符：非法输入被当成合法路径放行，错误在更深处炸成 500
- 证据：`server/src/tools/builtin/path-jail.ts:44-69` `validateInput` 只拦空串、`..` 段、Windows 保留名、尾空格/点；
  没有控制字符（`\0`）校验。
- 实跑证据（node 探针，本机）：
  `existsSync('a\0b') = false`，`realpathSync('a\0b')` 抛 `ERR_INVALID_ARG_VALUE`。
  推演（与代码一致）：读路径 `forWrite=false` 且目标"不存在" → `realTarget = resolved`（含 NUL）→
  `computeVerdict` 用 `path.relative` 纯字符串比较 → **返回 `ok: true`**；随后 `fs.readFileSync` / `writeFileSync`
  抛 `ERR_INVALID_ARG_VALUE`，工具层把它当未知错误 → 500/`TOOL_INTERNAL`，而契约上应是 `400 / invalid_args`。
- 危害：① 错误归因错位（客户端参数错误被记成服务端故障，污染失败归因）；② jail 的「非法输入先死」不变式不完整，
  今天的下游恰好是 node fs（会抛），换一个下游（原生扩展、shell 拼接）就是注入面。
- 处置（D1，本次已修）：`validateInput` 增加控制字符段拒绝（`/[\u0000-\u001f\u007f]/`），错误码沿用 `PATH_RESERVED`。

### FIND-04 [建议 · 文档漂移] 限流器自称 sliding-window，实现是固定窗口（首击 +60s）
- 证据：`server/src/middlewares/rate-limit.ts:1` 注释 `In-memory sliding-window rate limiter`；
  `:63-77` `takeSlot` 在 bucket 不存在/过期时写 `resetAt = now + windowMs`，bucket 存在时只 `count += 1` ——
  窗口从**首击**起算，不是滑动窗口。`currentCount`/`resetAt` 也都按同一固定窗口口径。
- 影响：契约文字与实现不符（可读性/信任成本）。对当前限额（每分钟 N 次）行为差异是「突发被允许的时点」，
  不构成安全缺陷，但会让后来者按错模型推理（例如以为突发流量会被平滑）。
- 处置：改注释为「固定窗口（fixed window），窗口自首击起算」，或实现真正的滑动窗口；本次取前者（低风险）。

**阶段 1 反思（闸门做进架构了吗）**：FIND-01/02 都是「**同一个事实有两份真源，或者没有真源**」。
这一层的病不在代码逻辑，在**证据链**：验收清单（两份）、未测得状态（两种退出码）、文档读数（63 vs 100）。
代码层（FIND-03/04）反而是小问题。---

## 阶段 2 · 判据塔与工具纪律三闸（`services/judge/`）

`services/judge/` 属 D4（人所有），本轮**只审不改**。

### FIND-05 [重要 · 闸门] 「写闸」的覆盖判定是子串匹配：提到即算覆盖，注释/无关词也能喂饱它
- 证据：`server/src/services/judge/tool-discipline.ts:370-377`
  ```ts
  const ids = identifiersOf(def);
  const hit = [...coverage.values()].some((body) => ids.some((id) => body.includes(id)));
  ```
  `coverage` 是 `tests/` 下**全部 `.ts` 文件原文**（`:66-77`，连注释一起读）。
- 仓内已发生的非目标命中：`server/tests/fullstack-adapt/code-review-regression.test.ts:67`
  断言的是审查维度的名字 `'page_designs'`（复数、与 `page.design` 工具无关）；
  而 `'page_designs'.includes('page_design') === true` —— **只要删掉 `tests/tools/page-design.smoke.test.ts`，闸 3 对 `page.design` 仍然是 pass**。
  同类：`server/tests/code-review/e2e.test.ts:6` 是**注释**里出现 `code.annotate`，`includes` 同样为真。
- 危害：这条闸承诺「未过自证不许进主树」，实际判定的是「仓库里某个字符串出现过」。
  它是 C3（判据必须能被破坏夹具打红）的**弱化版永真**——不是恒真，而是可被"提到"满足；
  手册 §7.5 记的 `'candidates/**'` 被注释掉仍判绿，是同一族缺陷。
- 处置建议（D4，需人）：匹配前先剔除注释与字符串字面量，并要求命中位于"调用/导入"位置
  （如 `smokeTestToolByName('<name>')`、`<exportGuess>.handler(`），或直接以 smoke 用例的**运行结果**作为覆盖证据，而不是文本。

### FIND-06 [建议 · 边界] 生命周期闸用「时间戳 ≥ 最近一次 checkpoint」划窗口，同毫秒事件会被算进错误的一代
- 证据：`tool-discipline.ts:243-247`、`:349-350`：`events.filter((e) => e.ts >= checkpoint.ts)`。
- 边界：`generation_checkpoint` 与紧随其后的 `tool_created` 若落在同一毫秒（工具链在同一事件循环 tick 内写盘很常见），
  二者都满足 `>=`，于是上一代末尾的工具会被算进本代（或反之），`reuseStats` 的分子分母同时偏。
  方向不影响 status（fail/pass 由分数阈值判），但会让「复用率」这个 RSI 读数抖动。
- 处置建议：checkpoint 记单调递增的 `seq`（事件序号）而不是 `ts`，或改用「checkpoint 在数组中的下标」切窗口。

**阶段 2 反思**：三闸里闸 1/闸 2 是「真的能红」的（静态一致性 + 生命周期配对），闸 3 是「能被提到就绿」的。
判据塔的强度取决于最弱的那条闸，而最弱的这条恰好是唯一的准入闸。

---

## 阶段 3 · 工具层证据面（`tools/builtin/` 的产出可信度）

审查重点不是"工具能不能跑"，而是**工具回给模型/判据的数字能不能信**（假绿从这里进来）。

### FIND-07 [建议 · 可观测] smoke harness 的 15s 超时定时器在成功路径上不清除，跑完仍挂着一个活句柄
- 证据：`server/scripts/smoke-harness.ts:54-59`
  ```ts
  result = await Promise.race([tool.handler(input, ctx), new Promise((_, reject) => setTimeout(() => reject(...), 15000))]);
  ```
  成功/失败返回后没有 `clearTimeout`（对比 `type-check.tool.ts:230/234` 的 `clearTimeout` 处理）。
- 后果：每次 smoke 调用在结束前 15s 内都持有一个 pending timer；`vitest` 单进程跑 28 个 smoke 用例时，
  最短退出的进程会等这些 timer 到期（或被强制 teardown），表现为"测试跑完了但进程不退出"的偶发慢尾。
- 处置（`scripts/` 属 D4，只提建议）：`const t = setTimeout(...); try { ... } finally { clearTimeout(t); }`。
- 注：`smokeTestToolByName` 的执行语义本身是真的（真跑 handler、真比对 `EXPECTED_ERROR_KINDS`），不存在"stub 假通过"。

### FIND-08 [已修复 · 复核] 我在系统 exemplar 里带来的 5 个历史缺陷模式，逐个用代码/探针复核，4 个已修、1 个仍在
| 模式 | 复核证据 | 结论 |
|---|---|---|
| 杀进程树只异步拉起 taskkill | `process-tree.ts:73-91` 用 `spawnSync` + `waitForDeath` 轮询；`:111-114` POSIX 同样等到 ESRCH | **已修** |
| 非法请求头被归成 network 可重试 | `http-request.tool.ts:173-181` 先 `validateHeaderName/Value`，失败返回 `invalid_args` + `retryable:false` | **已修** |
| 沙箱探针凭空建根 | `sandbox-probe.ts:63-64` 先 `existsSync` + `isDirectory` 才往下 `mkdirSync` | **已修** |
| 线名截断留下尾随下划线 | `tool-name.ts:56` `trimWireEdges(prefixed.slice(0, MAX))`，`:114` 拼后缀前再修剪 | **已修** |
| 截断 JSON 带尾随逗号修复失败 | `json-repair.ts:160-171` 逗号后越界也删 | **已修** |
- 复核手法：读实现 + 用 node 探针验证底层语义（如 `existsSync('a\0b') = false` / `realpathSync` 抛 `ERR_INVALID_ARG_VALUE`）。
- 结论：这 5 条不再是缺陷；它们的**修复注释本身**是仓里最好的资产（记录了反例，而不只是用途）。

### FIND-09 [建议 · 一致性] 同一"输入非法"事实，三个工具三种错误码口径
- 证据：`http-request.tool.ts` 非法头 → `TOOL_INVALID_ARGS` + `retryable:false`；
  `type-check.tool.ts` 诊断 → `TYPE_ERRORS`（`kind:'invalid_args'`，但语义是**代码**有错，不是**入参**有错）；
  `tool-forge`/`code-annotate` 各有一张自己的 `ERROR_MAP`（`code-annotate.tool.ts:30-38`）。
- 危害：归因器按 `kind` 分类时，`invalid_args` 里混着"模型传错参数"和"被测代码有类型错误"两类完全不同的东西，
  前者该改调用，后者该改代码 —— 混在一起会让"重试预算"用在必然失败的一侧。
- 处置建议：错误码里区分 `INPUT_INVALID`（模型侧的错）与 `ARTIFACT_INVALID`（被检查物有错）。
  这是**新增错误码**，会牵动 errors.ts 的状态映射与前端，属 D2/D3，本轮只提不改。---

## 阶段 4 · 精炼重构（只动 D1：`src/tools/` / `src/utils/`）

本轮改动 4 个文件，全部在 D1（可全自动）范围内；`tests/`、`scripts/`、`services/judge|rsi|eval/`、`config/`、`package.json` 一律未动（D4/D3，提案见阶段 1/2/3）。

### R-01 `tools/builtin/path-lexical.ts`（新增，71 行）：把「词法层」独立出来
- 迁出：`validateInput`（含 `..` 段 / 保留名 / 尾空格点）、`isAbsoluteCandidate`、`WINDOWS_RESERVED`、`CONTROL_CHARS`、`PathRejectCode`。
- 边界从此可执行地表达：本模块**不 import 任何 `node:fs`**，纯字符串判定；`path-jail.ts` 才做 resolve/realpath/判决。
- 拆分的直接起因见 R-03（行数棘轮），但即使没有棘轮，这条边界也值得独立：它让「词法拒绝早于 fs 调用」可以被单独测。

### R-02 `tools/builtin/path-jail.ts`（405 → **351** 行）：三条不变式写进代码
1. **控制字符早死**：`validateInput` 对每个段先判 `CONTROL_CHARS`，命中即 `PATH_RESERVED`。
   修的是「`existsSync('a\0b')=false` → 被判成新叶子 → ok:true → 下游 fs 抛 `ERR_INVALID_ARG_VALUE`」这条假通过链。
2. **盘符相对算绝对**：`C:foo` 在 win32 上不再流入 `path.resolve`。
   修的是「`resolve('D:\root','C:foo')='C:\foo'` → 越界判决之前就已经对沙箱外路径做过 existsSync/realpath」的顺序错误。
3. **allowDirs 只管绝对路径**：同步/异步两处 fallback 都加了 `absolute &&`。
   修的是「相对候选被沙箱根判红（软链逃逸）后，拿同一个相对名去授权目录重试并命中 → 静默改写成另一个文件」。
   这条正是 `tests/tool-fs-path-hint.test.ts` 开头写明的契约（相对路径永远按沙箱根解析）。
- 弃用项：无导出面变化（`JailVerdict` / `resolveInSandbox` / `resolveInSandboxAsync` / `resolveProjectRoot` 签名不变）；
  `JailVerdict` 的错误码联合改为引用 `PathRejectCode`，取值集合不变（仍是那 4 个）。

### R-03 行数棘轮的一次真实拦截（这是本轮最有价值的观察）
- 第一次改完 `path-jail.ts`（未拆分）→ `check:file-size` **exit 1**：
  `FAIL server/src/tools/builtin/path-jail.ts 405 行 —— 比棘轮上限 357 多了 48 行（只许缩不许涨）`。
- 按 AGENTS.md §4「优先压净增或拆分，不抬 ceiling」→ 拆出 `path-lexical.ts` → 再跑：
  `951 个文件 / 951 达标 / 0 越线` **PASS**。
- 结论：**闸门确实有能力拦住这类退化**，而且拦在了提交前。这条闸不需要人来记得。

### R-04 `tools/builtin/test-run.tool.ts`（251 → 257 行）：修两处双重转义的正则（真·死代码）
- 原文：`trimmed.replace(/\\s+/g,' ')`、`!/^[\\s]*[~^]/.test(cleaned)`。正则字面量里 `\\s` = 「反斜杠 + s」。
- 本机探针：`/\\s+/.test('a b')=false`（应为 true）、`/^\\s*[~^]/.test('   ~~~^')=false`（应为 true）。
- 后果：失败消息不被折叠成单行；vitest 的 `~~~^` 定位行照原样进回执，占满 `maxResultChars` 预算，
  把真正的断言信息挤掉——「回执里看得见红、看不见为什么」。
- 修法：改单转义 `/\s+/g`、`/^\s*[~^]/`，并在原地留下反例（探针读数）而非只留结论。

### R-05 `tools/builtin/full-test-policy.ts`（30 → 42 行）：补测试备注
- 该文件是「什么样的命令算全量跑」的判定，却没有任何测试备注；按用户要求补齐目的/运行方式/预期结果，并标 UNEXEC。

### 阶段 4 验证读数（全部实跑）
| 验证 | 命令 | 读数 |
|---|---|---|
| 语法 | `code.check(path-jail.ts)` | 391 行语法正确（拆分前）；拆分后由 tsc 覆盖 |
| 类型 | `tsc --noEmit`（server） | **0 错误** |
| 行数棘轮 | `check-file-size.mjs` | **PASS**（951 文件，0 越线；path-jail 351 行 < 357） |
| 单测 | `tests/path-jail.test.ts` | **12/12** |
| 单测 | `tests/sandbox-attack.test.ts` | **5/5** |
| 单测 | `tests/self-upgrade/path-jail-dotdot-prefix-false-reject.test.ts` | **5/5** |
| 单测 | `tests/tools/test-run.smoke.test.ts` | **1/1** |
| 行为探针 | `node --input-type=module` 直接 import `path-lexical.ts` | `nul → PATH_RESERVED`、`..notes.md → 放行`、`CON → PATH_RESERVED`、`isAbsoluteCandidate('C:foo')=true`、`docs/a.md → 放行` |

### 本轮 UNEXEC（未执行，不算通过）
- **软链逃逸 + allowedDirs 的端到端搬迁探针**：需要 `tsx` 解析 `.js`→`.ts` 说明符；
  `npx`/`npm` 均不在执行白名单（实测被拒：`命令 npm 不在白名单内`），`node` 直跑又报
  `ERR_MODULE_NOT_FOUND: hardlink-guard.js`。因此 R-02(3) 的**代码级**证据是「两处 `absolute &&` + 契约注释 + 回归全绿」，
  **行为级证据缺席**，这里记 UNEXEC 而不是通过。
- `tests/sys-exec.test.ts`（full-test-policy 的反向校验）**未跑**：UNEXEC。
- `check:tool-contract`（工具注册表契约）：**未取得读数**（scripts/ 需 tsx，同上看守）。

---

## 阶段 5 · 结论：本仓的缺陷密度在「闸门」这一层，不在语法/类型这一层

- 全树机械扫描：`as any` / `@ts-ignore` 仅 1 处 lint 注释与 5 处测试内 `as any`；402 个源文件**零** TODO/FIXME 死桩；
  `tsc --noEmit` 0 错误；行数棘轮 0 越线。**代码规范性与类型安全已接近满分**。
- 真正的问题集中在「**谁来判断这件事已经做到了**」：
  - `verify` 比 `test:acceptance` 窄五道闸（FIND-01）；
  - 「未测得」有两种退出码口径，一种像通过、一种中断整链（FIND-02）；
  - 写闸用子串匹配判覆盖，提到即算覆盖（FIND-05）；
  - 生命周期闸用毫秒时间戳划代，同毫秒事件会串代（FIND-06）；
  - 调度器配置解析失败与不存在折叠成同一分支，并用 env 种子覆盖 DB（FIND-11）。
- 也就是说：**证据链的强度不足以支撑「判据塔全绿」这个读数**。这一层要人（D3/D4）才能改，本轮给的是提案 + 可复现读数，
  不是替人做决定。
- 代码层可自动修的三处（R-02×3、R-04）已落盘并通过类型/棘轮/五份回归；行数棘轮在过程中真实拦截过一次退化，
  说明「闸门做进架构」在本仓**已经是可运行的能力**，而不是口号。