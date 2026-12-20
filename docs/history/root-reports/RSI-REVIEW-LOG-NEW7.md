# RSI 全量审查日志 · NEW7

> 规则：阶段化推进，每阶段发现即追加落盘；单阶段读文件 ≤ 12；全部阶段完成后再进入精炼重构。
> 审查对象：`server/src`（408 文件）+ `client/src`（121 文件），共 529 个源文件。
> 目标：「证据链与闸门做进架构」——重点验证**问题是否被系统自身有能力发现并拦住**。

---

## 阶段 0 · 全量清单（目录 → 文件）

### server/src · 14 项顶层（408 文件）

| 目录 | 文件数 | 文件列表 |
|---|---|---|
| `server/src/`（根） | 3 | app.ts, plan-wiring.ts, runtime.ts |
| `config/` | 5 | admin-token.ts, default-sandbox-root.ts, env.ts, scheduler-config.ts, version.ts |
| `controllers/` | 26 | agent, anchor, approval, artifacts, capabilities, checkpoints, health, judge, mcp, plan, plugins, policy, providers, rsi-apply, rsi-proposals, rsi-reflection, rsi-verify, rsi, runs, sandbox-grants, sandbox-permissions.controller(.test).ts, sandbox-permissions, sessions, skills, tools, traces（*.controller.ts） |
| `middlewares/` | 6 | agent-concurrency.ts, error-handler.ts, management-guard.ts, not-found.ts, rate-limit.ts, request-log.ts |
| `providers/` | 7 | capabilities.ts, openai-compatible.adapter.ts, probe-tool-support.ts, rate-limit.ts, registry.ts, stream-idle-watchdog.ts, tool-call-normalizer.ts |
| `repositories/` | 12 | checkpoint, db, judge, plan-schema, plan, policy, provider-model, sandbox-grant, sandbox-permission, schema(.ts 40KB), skill, trace |
| `routes/` | 25 | agent, anchors, artifacts, capabilities, checkpoints, health, index, judge, mcp, plan, plugins, policy, providers, rsi-apply, rsi-product, rsi-proposals, rsi-scheduler, rsi, runs, sandbox-grants, sandbox-permissions, sessions, skills, tools, traces |
| `types/` | 5 | agent-events.ts, error-kind.ts, index.ts, run-state.ts, tool.ts |
| `utils/` | 15 | approval-secret, async-handler, build-info, digest, errors, fatal-stats, hash, hmac, json-repair, redirect-headers, regex-safety, sandbox-probe, sse, ssrf-guard, tool-name |
| `validators/` | 10 | agent.schema, approval.schema, artifact.schema, mcp-command, mcp.schema, model-source.schema, plan.schema, sandbox-permission.schema, session.schema, tools.schema |
| `tools/builtin/` | 50 | agent-verify, calc-evaluate, code-annotate, code-check, code-merge, code-review, code-search(+scan), eval-propose, eval-run, exec-path(+test), expression-parser, fs-glob, fs-list, fs-read, fs-replace-scan, fs-write, full-test-policy, fullstack-adapt, glob, hardlink-guard, http-request(+transport), index, json-format, merge-adapt, page-design, path-jail, path-lexical, post-sync-verify, process-death-config, process-death-verdict, process-tree, rsi-exec, sandbox-walk, spawn-env, sys-exec(+policy), test-run, text-diff, time-now, tool-forge(+sandbox.mjs/shared/test-gen), type-check, uuid-generate, verify-package-dir, web-search |

### `server/src/services/` · 23 项（246 文件）

| 目录 | 文件数 | 说明/代表文件 |
|---|---|---|
| 根 | 3 | model-detector.service.ts, recovery.service.ts, recovery.service.test.ts |
| `agent/` | 50 | agent-loop.service.ts(**75.7KB**), approval.service.ts(20KB), update.service.ts, call-resolver, channel-router, context-manager, token-estimator, sse-writer, write-guard, lesson-budget, react-parser, fidelity-checker(+test), loop-budget(+test), stale-run-reaper(+test)… |
| `artifacts/` | 1 | artifact.service.ts |
| `capability/` | 1 | capability-registry.service.ts(18.7KB) |
| `code-review/` | 19 | adversary, annotate, assembly, challenger-creds, config, file-scanner, merge, migration, report.repository, review, types + `dimension-checkers/`(complexity, dead-code, security-pattern, style, syntax, type-safety) |
| `eval/` | 4 | propose.ts, runner.ts, suites.ts(**36.6KB**), task-picker.ts |
| `export/` | 1 | markdown-export.service.ts |
| `fullstack-adapt/` | 15 | adapt-*, config, fullstack-adversary(16KB), migration, page-design, types + `dimension-checkers/`(config-consistency, dependency-alignment, directory-structure, interface-contract, route-mapping) |
| `governance/` | 18 | budget-authority, budget-gate, budget-guard, contract-authority, contract-gate, crossgen-reconcile, decision-audit, heldout-executor, heldout-probe-tasks, heldout-service, monotonic-accept, monotonic-gate(+scoring), orchestration-gate, orchestration, permission-contract, resource-memory, revocation-registry |
| `judge/` | 17 | judge.service.ts(**45.4KB**), criteria, deep-assessor, eval-rate, insight, plan-admission-*, probe-rubric, red-team, replay, semantic, snapshot-codec, stats, summarize, tool-discipline, types |
| `maintenance/` | 1 | db-maintenance.service.ts |
| `mcp/` | 3 | mcp-config.store, mcp-manager.service, mcp-tool-adapter |
| `memory/` | 11 | anchor.repository/service, approval.repository, message.repository, provider-capability.repository, retention-policy(+test), session-access, session.repository, tool-call.repository, tool-result.repository |
| `model-sync/` | 1 | model-sync.service.ts(26KB) |
| `observability/` | 3 | shadow-verdict.parser(+test), trace.service |
| `plan/` | 4 | plan-admission, plan-write-context, plan.service, task-decomposer |
| `post-sync-verify/` | 12 | baseline-verifier, config, decision-log-checker, deliverable-checker, document-renderer, migration, report-parser, report.repository, tracker, types, verify.service, workbench-verifier |
| `rsi/` | 62 | change-domain, controlled-release, cross-generation-*(35: adapter/adversarial/consistency/contract/oscillation/stall/verdict/bridge), generation-diff-*(9), generation-evidence-*(5), iteration-gate, iteration-store, ledger-migrate, ledger-verify, manifest-builder, rsi-attributor, rsi-bridge.service, rsi-overview.service, rules-contract, scheduler-verdict(+test), scheduler.service |
| `skills/` | 3 | builtin-strategy-skills, seed-strategy-skills, skill-library.service.ts(20KB) |
| `tools/` | 16 | effect-preview, executor.service(**32.2KB**), file-batch, forged-tool-lifecycle, observation-render(+test), registry.service, sandbox-grant.service, sandbox-permission(+service/test), schema-validator, security-gateway(+test), sensitive-path |
| `tx/` | 1 | checkpoint.service.ts(**57.3KB**) |

### client/src · 12 项顶层（121 文件）

| 目录 | 文件数 | 文件列表 |
|---|---|---|
| 根 | 3 | App.tsx, main.tsx, vite-env.d.ts |
| `components/agent/` | 27 | AgentInput, AgentMessageItem/List, AgentWorkbench, audit-window, AuditView(25.6KB), AutoRecoveryModal, ContextOccupancyBar, EvolutionProductCoverage/Panel, ExecutionModeSelector, judge-run-badges, JudgePanelModal(29.9KB), JudgeTrendView, PolicyVersionsModal, RecoveryCodeModal, ResumeConflictCard, RsiDashboardModal(**34.2KB**), RsiIterationGate, RsiSelfIterationDashboard, RunInspector, RunReportCard, RunStageBanner, SandboxGrantBar, ToolApprovalBar, ToolCallCard, ToolCallDiff |
| `components/common/` | 6 | IconButton, Modal, Spinner, StatusBadge, Toast, WarningToast |
| `components/layout/` | 9 | AppShell, CapabilityHost, MobileTabBar, RightDock, SessionSidebar, SideRail, StatusBar, ToolSkillModal(18.4KB), TopBar |
| `components/result/` | 2 | CodeBlock, MarkdownContent |
| `components/session/` | 1 | SessionItem |
| `components/settings/` | 11 | DataZone, FormControls, McpZone(18.2KB), ModelCapabilityPanel(15.4KB), ModelMarket(19.9KB), PluginsZone, ProviderZone(18.4KB), SandboxPermissionModal, SecurityZone, SettingsModal, ToolsZone |
| `components/ui/data-display/` | 3 | EChart, EChartPassRate, EChartTrend |
| `components/ui/form/` | 1 | MonacoEditor |
| `hooks/` | 5 | useAgentStream(11.5KB), useAsyncData, useChartData, useModelMarket, useTheme |
| `lib/` | 23 | agent-request, approval-receipt, base-url, chart-option, cn, device-store, echarts-register, error-kind, format, iteration-gate-view, judge-trend, next-step, policy-heldout, relay, rsi-live, rsi-rules(**19.3KB**), rsi-series, run-report-view, storage, tool-category, tool-format, tool-grouping, tool-preview |
| `services/` | 14 | api-agent, api-http, api-judge, api-mcp, api-observability, api-policy, api-providers, api-rsi-product, api-rsi(**19.4KB**), api-sandbox, api-sessions, api-tools, api, stream |
| `stores/` | 8 | approvalStore, composerStore, runStore, serverSessionStore, settingsStore, toolCallStore(12.6KB), uiStore, warningStore |
| `types/` | 1 | index.ts(21.9KB) |
| `plugins/` | 4 | builtin.ts, PluginDock.tsx, store.ts, types.ts |
| `styles/` | 2 | app.css, design-tokens.css |
| `workers/` | 1 | chart-compute.worker.ts |

### 体量热点（候选重构目标）
1. `server/src/services/agent/agent-loop.service.ts` 75,699 B — 单类承担循环/工具编排/事件发射。
2. `server/src/services/tx/checkpoint.service.ts` 57,275 B — 事务+快照+回放混杂。
3. `server/src/services/judge/judge.service.ts` 45,414 B。
4. `server/src/repositories/schema.ts` 40,491 B — 迁移 DDL 单文件。
5. `server/src/services/eval/suites.ts` 36,562 B — 用例与断言混排。
6. `server/src/services/tools/executor.service.ts` 32,241 B。
7. `server/src/providers/openai-compatible.adapter.ts` 31,116 B。
8. `server/src/runtime.ts` 28,701 B、`server/src/tools/builtin/sys-exec.policy.ts` 26,391 B。
9. `client/src/components/agent/RsiDashboardModal.tsx` 34,175 B、`JudgePanelModal.tsx` 29,938 B。

> 阶段 0 结论：目录分层清晰（controller/route/service/repository 四层 + governance 横切），
> 但存在「巨型单文件」与「测试夹在生产目录中」两类结构债；后者影响可发现性（测试与实现同名混杂）。---

## 阶段 2 · 全仓静态信号（广度扫描，595 文件）

| 探针 | 范围 | 结果 | 判定 |
|---|---|---|---|
| `catch {}` 空吞异常 | server/src（407 文件） | **0 处** | 优 |
| `console.log` 直写 | server/src | **0 处** | 优（日志走 logger） |
| `as any` 绕过类型 | server/src | 6 处，**全部在 *.test.ts** | 优 |
| `dangerouslySetInnerHTML` | client/src（119 文件） | **0 处** | 优（Markdown 渲染未开洞） |
| `TODO/FIXME/HACK` | server/src | 24 处命中，**逐条看均为 `xxx` 占位符/文档示例**，无真实待办 | 优 |
| 行数棘轮 `scripts/check-file-size.mjs` | 955 文件 | **exit 0**：955 达标 / 0 越线 / 存量豁免 **91 件** | 见 F-7 |

**F-7（P2·结构性技术债）**：行数棘轮绿灯，但有 **91 个文件处于「存量豁免」**（允许 >300 行）。
棘轮规则「不再抬尺子」是对的，但它只防**新增**，不驱动**存量收敛**；
`agent-loop.service.ts`（1550 行）、`checkpoint.service.ts`（1557 行）、`judge.service.ts`、`eval/suites.ts`、
`repositories/schema.ts` 这些真正的巨石都在豁免名单里。`check-file-size.mjs` 自己已给出「可出清单」机制
（本次提示 `http-request.tool.ts` 281 行、`ssrf-guard.ts` 300 行可移出豁免），说明**收敛路径已存在但无人消费**。
建议：把「可出清单」接进 CI 摘要，每轮至少移出 1 件（零风险、可验证）。

---

## 阶段 3 · 闸门（security / path / ssrf / hmac / 错误面）抽样审查

已读 12 文件：`security-gateway`(部分)、`path-jail`(部分)、`ssrf-guard`(部分)、`errors`、`error-kind`、
`error-handler`、`health.controller`、`redirect-headers`、`hmac`、`approval-secret`、`digest`、`regex-safety`、
`async-handler`、`sse`、`fatal-stats`。

**正面结论（可复用的架构事实）**：
- 「单一策略决策点」成立：`security-gateway.ts` 头注释即声明所有工具调用先过 schema → 沙箱路径 → SSRF → 风险升级，
  风险升级表是**表驱动**（`Runtime risk upgrade table`）+ `FS_PURGE_OPERATIONS` 集合，扩面只加表项。
- 凭据面：`hmac.ts` 用 `safeEqualHex(sha256Hex(expected), sha256Hex(actual))` 做**等长后再比**，
  规避了 `timingSafeEqual` 长度不等抛错；`approval-secret.ts` 密钥文件复用后**仍收紧一次权限**（writeFileSync mode 只在创建时生效，已注释）。
- 摘要是**规范化**的：`digest.ts` 用 `ancestors` 集合 + `finally { ancestors.delete(value) }`，
  DAG 共享对象不会被误判成环；环 → `"[circular]"`、超深 → `"[depth-limit]"`（确定性标记，不抛 RangeError）。
- 错误面：`errors.ts` 用 `Record<ErrorCodeValue, number>` 让「加码忘配状态」编译失败；`error-handler.ts` 把
  `entity.parse.failed` 翻译成统一 JSON 壳，不泄上游 body。
- 错误语义枚举是**锁定的 10 值**，且三张表（UI 可渲染 / 不耗重试预算 / 可重试一次）互相独立，
  这正是「错误分类不靠字符串匹配」的正确做法。

**F-8（P2·安全清单是黑名单）**：`utils/redirect-headers.ts` 用**固定头名黑名单**剥离跨源凭据。
黑名单必然滞后：自定义 `x-*-token` / `x-*-key` / `x-amz-security-token` 类头名跨源时仍会被 VERBATIM 送出。
建议补一条**名称模式网**（`/^(?:x-)?.*(?:key|token|secret|auth|credential|password|session)$/i`）与黑名单取并集，
并用「同源保留 / 跨源剥离」两条既有不变式钉住（默认端口归一化逻辑不能动）。

**F-9（P3）**：`utils/sse.ts` 的 `sendSSEEvent` 把一帧拆成两次 `res.write`（`event:` 与 `data:`）。
单线程下同步两次写不会被别的帧插入，**不构成实际错帧**；但若第二次 write 抛错，半帧已经出网。
改成**先拼帧再单次 write** 可把「半帧」从可能性里删掉，成本为零。

---

## 阶段 4 · 文件检索面（实锤缺陷）

### F-10（P1·静默假阴性，已被本会话实测钉住）

**现象（真实调用证据）**：本会话用 `fs.glob` 枚举 `server/src/services/rsi` 时，
`pattern="[d-l]*"` 返回 `{"matches":[],"total":0}`，`pattern="[u-z]*"` 同样 0；
而 `pattern="c*"` 返回 36、`"g*.ts"` 返回 14、`"s*"` 返回 3。
若支持字符类，`[d-l]*` 至少应命中 `generation-*`(14)、`iteration-*`(2)、`ledger-*`(2)。

**根因**：`tools/builtin/glob.ts::globToRegExp` 把 `[` `]` `{` `}` 归入「正则元字符 → `\\` 转义」，
于是 `[d-l]*` 被编译成**字面量** `\[d-l\]...`，匹配不到任何文件；`fs-glob.tool.ts` 第 116-125 行
无论命中数多少都返回 `ok: true`，`summary` 写「命中 0 个文件」。

**为什么这是架构级问题（而非小 bug）**：
1. 「0 命中」在证据链里代表「**不存在**」。同一份回执既可能是「真的没有」，也可能是「你的语法我不认识」，
   下游（模型/人）无法区分，会把假阴性当成事实结论 —— 这正是「闸门红但证据链断」的反面形态；
2. `globToRegExp` 是 **共享** 匹配器（`fs.glob` / `fs.read` 的 `glob` / `code.search` 的 `glob` / `sandbox-walk`），
   一处语义盲区 = 四处同时盲；
3. **无测试覆盖**：`server/tests` 下搜 `*glob*` → **0 个测试文件**。所以这类缺陷系统自己发现不了。

**修复**：在 `glob.ts` 增 `checkGlobPatternSupport()`（纯函数，不碰 fs），`fs-glob.tool.ts` 在编译正则**之前**
拦下不支持的结构，返回 `invalid_args` 并给出可执行建议（`*`/`**`/`?` 或改用 `code.search`）。
选择「显式拒绝」而不是「偷偷支持字符类」，理由：支持字符类会改变共享匹配器对**含 `[` 的合法文件名**的既有语义
（当前 `a[1].txt` 可被字面量命中），属于 D2 级行为变更；而「拒绝不认识的语法」只影响本来就不工作、且会误导人的输入。### F-10 续 · 取证自我更正（重要，避免把「我的检索方式」记成「仓库缺测试」）

我第一次用 `fs.glob(pattern="*glob*", path="server/tests")` 得 0 命中，据此想写「glob 无测试覆盖」。
**这是错的**：`*` 在本工具契约里不跨分隔符，而 `fs-glob.test.ts` 位于 `self-upgrade/` 子目录，
所以 `*glob*` 的 0 命中是**真阴性**，不是覆盖缺口。改按 `**/*glob*` 才会命中。
实际存在：`server/tests/self-upgrade/fs-glob.test.ts`（含 `globToRegExp` 的 `*` 不跨分隔符断言）。
同一根因也解释了 F-10 的严重性 —— **`*` 不跨分隔符这条语义，人和模型都会误判**，而工具回执不区分「语法不支持」与「确实没有」。

> 结论修正：**测试存在**（在 D4 的 `tests/self-upgrade/`），所以 F-10 不是「无判据」，而是
> 「判据只钉了 `*`/`**` 的正向形状，没有钉**不支持语法必须报错**」——即判据面缺的是**反向断言**。

### F-10 修复设计（D1 边界内，`src/tools/builtin/`）

- 共享匹配器 `globToRegExp` **语义不动**（它对含 `[` 的合法文件名仍按字面量匹配，属既有契约，改动是 D2 级）。
- 新增 `checkGlobPatternSupport()`：**纯函数**、零 IO、可单测，判定三类「会被静默当字面量」的写法：
  1. 与通配符共存的字符类 `[...]`（如 `[d-l]*`）→ 明确拒绝；
  2. 花括号枚举 `{a,b}` → 明确拒绝（本仓库无此语法）；
  3. 空模式 → 明确拒绝。
  保留「纯字面量含方括号」（如 `a[1].txt`）不拒，避免误伤真实文件名。
- `fs-glob.tool.ts` 在 `globToRegExp()` **之前**调用它，失败即 `invalid_args`（不耗重试预算），并在 message 里说清
  「会被当字面量」这一后果，附可执行替换建议。
- 不做的事（需人批，超出 D1）：不改 `fs-read` / `code-search` 的同名 `glob` 参数行为，只把 helper 导出供其后续采用。---

## 阶段 5 · 精炼重构落点与验证矩阵（全部实测）

### 5.1 改动落点（**全部在 D1**：`src/tools/` 与 `src/utils/`，未触 D4/D3/D2）

| # | 文件 | 改动 | 行数 | 归因 |
|---|---|---|---|---|
| 1 | `server/src/tools/builtin/glob.ts` | 新增 `GlobSupportVerdict` / `checkGlobPatternSupport()`（纯函数）；原 `globToRegExp` **语义零改动**；补测试备注块 | 39 → **117** | D1 |
| 2 | `server/src/tools/builtin/fs-glob.tool.ts` | 编译正则**之前**拦不支持语法 → `invalid_args`（`retryable:false`）；补测试备注块 | 127 → **163** | D1 |
| 3 | `server/src/utils/sse.ts` | 一帧由「两次 `res.write`」改为「先拼帧、单次 write」（字节等价，删除半帧可能性）；补测试备注块 | 58 → **82** | D1 |

未改 `package.json`（D3 需人批）、未改 `tests/`（D4 人所有）、未改 `services/`/`controllers/`（D2 首次需人批）。
因此**不需要重锚** `.self-upgrade/baseline.json`（受保护目录零改动）。

### 5.2 验证矩阵（本轮真实执行，非预期值）

| 验证 | 命令/工具 | 结果 |
|---|---|---|
| 语法 | `code.check(glob.ts)` | 语法正确，117 行 |
| 语法 | `code.check(fs-glob.tool.ts)` | 语法正确，163 行 |
| 语法 | `code.check(sse.ts)` | 语法正确，82 行 |
| 类型（server 全量） | `type_check(root=server)` | **tsc --noEmit 0 错误** |
| 类型（client 全量） | `type_check(root=client)` | **tsc --noEmit 0 错误** |
| 回归面 | `vitest run tests/self-upgrade/fs-glob.test.ts` | **1 file / 28 passed / exit 0**（改动后复跑，19:41） |
| 行为①（F-10） | `node --experimental-strip-types` 直跑 `checkGlobPatternSupport` | `"[d-l]*" REJECT: 不支持字符类 [...]（第 1 个字符）…`；`"{a,b}.ts" REJECT: 不支持花括号枚举 …`；`"" REJECT: glob 模式为空`；`"*.ts" OK`；`"**/*.ts" OK`；`"a[1].txt" OK` |
| 行为②（F-9） | 同上，假 res 收字节 | `writes=2`；`["event: message\ndata: {\"a\":1}\n\n", "event: err\ndata: null\n\n"]`（destroyed 跳过；BigInt 降级 null；字节与原两次写一致） |
| 行数棘轮 | `node scripts/check-file-size.mjs` | exit 0：955 达标 / 0 越线（新增行数均远低于 300 行上限，无需抬 ceiling） |

### 5.3 过程中被我自己的闸门拦下的一次真实事故（值得记）

第一版测试备注里写了字面量 `` `**/*.ts` ``，其中的 `*/` **提前终止了块注释** → `glob.ts` 直接变成语法错误。
拦住它的是 `code.check`（`Expression expected`）+ `node --experimental-strip-types` 的
`ERR_INVALID_TYPESCRIPT_SYNTAX`，两次都在**编译前**报出，没有进入构建产物。
修复：备注里改成 `` `**` 加 `/*.ts` `` 写法。
**这正好是本次审查主题的活例**：闸门（静态语法检查）在缺陷进入运行态之前就喊了出来 —— 但它只是我手动调用的；
如果 CI 没有「改动文件必跑 `code.check`/`tsc`」，同类事故会直接落到 `dist/`。建议把该断言挂进 pre-commit。

### 5.4 未完成项（**不伪造为已完成**）

| 项 | 为何不做 | 归属 |
|---|---|---|
| 拆分 `npm run test` 为 `test:code` + `test:conformance`（缺工具链时 exit 3 UNEXEC） | `package.json` 属 D3，需人批；`scripts/` 属 D4 人所有 | 人 |
| 为 F-10 增加**反向断言**用例（`[d-l]*` 必须 `ok:false`） | `tests/**` 属 D4，自动采纳只允许写 staging，须人 promote | 人 |
| F-8 跨源凭据头改为「黑名单 ∪ 名称模式网」 | 安全面策略变更，需先确认不与现有 `redirect-headers` 判据冲突 | 提议 |
| F-7 91 件行数豁免的存量收敛 | 属连续多轮工程，单轮不宜大改 | 提议 |
| e2e（`scripts/e2e.sh`）、变异探针（`check:mutation`）、全量 vitest | **UNEXEC**：本次仅做定点验证；全量被工具策略限制（禁止整跑 vitest），e2e 需起服务 | UNEXEC |
| `test:krsi` 一致性 | **UNEXEC**：本机无 Go（`[krsi] 找不到 Go`，exit 2） | UNEXEC |

### 5.5 结论

- 代码本身的**质量基线很高**：零空 catch、零 `console.log`、`as any` 只在测试、无 `dangerouslySetInnerHTML`、
  错误码/风险表/错误分类全部是**表驱动 + 编译期兜底**，路径/SSRF/HMAC/摘要这些闸门都有「为什么这么写」的锚。
- 真正的缺口不在业务逻辑，而在**证据面**：
  ① 聚合脚本把「缺工具链」与「代码回归」压成同一个红（F-1）；
  ② 文档读数多处漂移且无闸（F-2）；
  ③ 检索面存在**静默假阴性**，0 命中不可区分「没有」与「语法不认识」（F-10，已修并实测）；
  ④ 91 件行数豁免只冻结不收敛（F-7）；
  ⑤ 安全黑名单天然滞后（F-8）。
- 本轮已修 F-10、F-9 并逐条实测；其余四项给出可执行方案，等人在 D3/D4 侧 promote。---

## 阶段 6 · 补记：`test.run` 的「假绿」（F-11，本次实测，P1）

| 调用 | 回执 |
|---|---|
| `test.run(file="tests/self-upgrade/fs-glob.test.ts", root="server")` | `全部通过：2/2`？**不是** —— 实际 `{"total":0,"passed":0,"failed":0}`，工具文案却是「全部通过」 |
| `node node_modules/vitest/vitest.mjs run tests/self-upgrade/fs-glob.test.ts` | `Test Files 1 passed (1)` / `Tests 28 passed (28)` / exit 0 |

**同一个文件，同一份仓库，两个结论：`0/0 全通过` vs `28/28 全通过`。**

危害比红更重：`0/0` 的语义是「此文件没有用例」，但工具把它渲染成**通过**。
任何「跑一下这个文件确认没坏」的验证动作，都可能拿到一个**什么都没证明的绿灯**。
按同一根因，`test.run` 对任何「收集到 0 个用例」的输入（路径写错、include/exclude 不覆盖、
文件名拼错）都会给出「全部通过」—— 这正是「闸门存在但证据链为零」的教科书形态。

定位方向（未改，属工具面/配置面，需人定）：
1. `test.run` 应在 `total === 0` 时返回**非通过**（例如 `status: "no-tests"`，退出码 3 UNEXEC），
   与 `check-task-metadata` 既有的 exit 3 语义对齐；
2. 路径解析应拒绝「文件存在但不在 vitest 收集面内」的输入，并回执命中的 config 与 include 规则。
3. 修复前，**唯一可信的判据入口**是 `node node_modules/vitest/vitest.mjs run <file>`
   （本日志 5.2 的 28/28 即用此入口取得）。

> 这一条是本轮审查里最「对症」的发现：问题不是没人写判据，而是**判据的执行器会把「零证据」报成「通过」**。