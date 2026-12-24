# 轮 43 完整收口总结 · 剩余风险辩论（v4 第 23 轮 · 辩论轮 · 10 轮推进第 1 轮）

> 轮次：43（2026-12-24）· 协议 v4 第 23 轮 · **辩论轮**（v4 双循环互审延伸）· 用户已授权：**10 轮推进第 1 轮 · 自动推进 + 完整守护记录 + 每期授权 + 不遗留**。
> 用户指示：**本轮 = 剩余风险辩论** —— 对当前剩余风险清单（A 节维持入册 9 项复核 + B 节主题方向 tooken / 治理 / 功能（skill）诊断候选）按《剩余风险辩论规则》（guardian 起草）逐条与质量面对辩，达成结论（关闭 / 立单 / 维持 / 澄清关闭），产出《辩论结论对账表》+《辩论产出变更单》。**不新增功能、不重构**（辩论只定结论，执行留给下一轮）；仅当辩论结论为「立单」时草拟变更单（不执行）。
> 用户补充（2026-12-24）：主题方向「功能」**不限于 skill** —— 功能面整体 = skill 库 / 工具 / 控制器 / 服务 / 组件 / 接线；B 节候选须覆盖功能全局，并在收口对账表说明**功能面覆盖范围**（见 ② B 节前置覆盖表）。
> 主题落点：**15 项逐条辩论 → 立单 5（DEBATE-C4..C8，下轮执行）/ 维持入册 10（A 节 9 + B4）/ 澄清关闭 0 / 已消解关闭 0 / 未决 0**；本轮不改 src / tests，只落辩论记录 + 账本 + 主日志。
> 落盘：`docs/review/round43-remaining-risk-debate.md`（本文件）、`docs/review/round43-baseline-vitest.json`（开工基线 516 文件 / 4037 用例）、`docs/review/round43-vitest.json`（收口全量）、`CAPABILITY-LEDGER.md`（轮 43 段）、`RSI-REVIEW-LOG-NEW.md`（轮 43 节）；临时探针（`codelens-evolution-workbench/_r43_probe.mjs` + `server/tests/_r43_tmp_skill_wiring.test.ts`）收口自删；未写 `.self-upgrade/`；`check-protected` **0/5**。

**开工 6 步**：① 读账本 `CAPABILITY-LEDGER.md`（轮 42 版 + 轮 42 段）✓ ② 基线 typecheck exit 0 / 全量 **516 文件 / 1566 suites / 4037 用例全绿**（`docs/review/round43-baseline-vitest.json`，既有红 0）③ 轮次 43（用户点名剩余风险辩论 · 10 轮推进第 1 轮）④ 模式 辩论（v4 双循环互审延伸；无 2a/2b/2c 执行）⑤ 逐条辩论 ⑥ 收尾。
**账本巡检（开工）**：`scan-capabilities.mjs --selfcheck` **11/11**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3；classMethodWiring files=18 / classes=12 / methods=77 / zeroRef=0）→ 与轮 42 一致，无新「已写未接线 / 零引用」（文件级 zeroRef=0 / testOnly=5 已知）。
**D4 体检（开工）**：`reanchor-baseline.mjs --check` → 基线 **761 / 现扫 761**，drift 0 / missing 0 / added 0（轮 42 的 added 2 已由 guardian 重锚 759→761 ✓ 收敛）。
**行数棘轮（开工）**：`check-file-size.mjs` → **1248/1248 达标 / 0 越线**（豁免 91 件）。

---

## ① 规则商榷结果（CodeLens 表态）

**表态：同意 + 4 处具体修改（已并入本轮规则，不再另起一轮）。**

| # | 修改点 | 理由 |
|---|---|---|
| 1 | **B 节须先给「功能面覆盖表」**（skill 库 / 工具 / 控制器 / 路由 / 服务 / 组件 / 治理编排 七个子面逐面给实测读数；「无候选」的子面也要写读数） | 用户补充明确「功能」不限于 skill；只挑有话说的一面 = 洗绿。先给全量读数再逐条辩论，缺口与空白都留痕 |
| 2 | **「立单」型变更单必须带『行为变化 / 风险声明』一行**（尤其接线单） | 本仓库 `SKILL_LIBRARY_ENABLED` 默认 `'true'`（env.ts:143）→ 技能注入接线 = 默认行为变化；必须把「执行轮若全量回归变红 → 停轮上报，不擅改开关默认」写死在单里 |
| 3 | **写范围外项（client/）的结论只能是「维持入册」或「立单到写范围内可做的那部分」** | 硬约束写范围不含 `client/`；把「改 client」写进变更单 = 越权。客户端零引用导出 → 只能立「scanner 侧读数」单 |
| 4 | **「维持」项复核必须当场复跑读数（grep / 命令），不得只引轮 41 文档文字**（延续轮 41 商榷 #3） | 辩论的意义是当场复测；本轮 A 节 9 项全部实跑（见逐条证据） |

**采纳后的辩论结构**（沿用规则原文）：主张（逻辑面）→ 反证 / 消解（质量面）→ 结论（四选一）→ 处置 → 证据。**无「未决」。**
**本轮边界**：不改 src / tests（临时探针文件收口自删）；立单只提案，执行留下轮；关闭 / 维持项只登记不改代码。

---

## ② 逐条辩论记录（15 项：A 节 9 复核 + B 节 6 候选）

### A 节 · 轮 41 辩论后维持入册（9 项 · 复核）

---

#### R43-A1 · 委托预算休眠（`delegateBudget` / `delegateFor` / `attenuateBudget` 0 生产调用）

- **主张**：三符号在 `server/src` 各只有 1 处命中 = 定义行 → 委托面（预算委托 / 契约委托 / 预算衰减）仍无生产调用。
- **反证 / 消解**：本轮实测 `server/src`（516 文件）grep：`delegateBudget` 1 命中（`budget-authority.ts:190` 定义行）、`delegateFor` 1 命中（`contract-authority.ts:160` 定义行）、`attenuateBudget` 1 命中（`budget-guard.ts:166` 定义行）→ **无新入口、无新接线**；委托属父子代理链产品入口，仓库仍无子代理 / 委托链调用方 → 无自用回路不立项（v4 §7 开工三查）。与轮 41 完全一致。
- **结论**：**维持入册**（③ 无自用回路 · 产品裁决）。
- **处置**：维持登记；未来若有子代理产品入口 → 开新单（不复活旧路径）。
- **证据**：`server/src` grep 三符号各 1 命中（`budget-authority.ts:190` / `contract-authority.ts:160` / `budget-guard.ts:166`，均为定义行）。

---

#### R43-A2 · 熔断即终止 run（熔断只拒工具不终止 run）

- **主张**：熔断只拒工具调用（`BUDGET_DENIED(reason=circuit_open)`），不终止 run —— 模型仍可出文本。
- **反证 / 消解**：protected 判据钉死现状：`governance-budget-velocity-breaker.test.ts:205` `expect(events.find((e) => e.name === 'done')!.data.finishReason).toBe('stop')`；本轮 `check-protected` 实测该文件 **PROTECTED**（baseline 761）→ 改「熔断即终止 run」= 动 protected 判据（D4 红线）→ 不可改。
- **结论**：**维持入册**（③ protected 契约红线）。
- **处置**：维持登记；若未来要做 → 先走契约变更单（改 protected 需用户裁决）。
- **证据**：`governance-budget-velocity-breaker.test.ts:205`（本轮 grep 复跑命中）；`check-protected` → PROTECTED。

---

#### R43-A3 · D-03 红线（adapt-merge 非 .json 契约）

- **主张**：`adapt-merge.service.ts` 把 `description` 当内容写 `filePath`（非 .json 目标）—— 历史裁决「契约红线」。
- **反证 / 消解**：本轮实测 `adapt-merge.service.ts:207` `entries.push({ path: ch.filePath, content: ch.description ?? '' });`（现状未变）；protected `tests/fullstack-adapt/merge-atomicity.test.ts:88` `expect(written).toBe('适配变更内容')` 钉死该语义（本轮 `check-protected` → **PROTECTED**）；无替代内容源 → 彻底修需 `AdaptChange.content` 契约变更单。
- **结论**：**维持入册**（③ 契约红线）。
- **处置**：维持（已入册；轮 21 起无变化）。
- **证据**：`adapt-merge.service.ts:207`；`tests/fullstack-adapt/merge-atomicity.test.ts:88`（PROTECTED）；`docs/review/round21-dogfooding-ledger.md` D-03 裁决。

---

#### R43-A4 · 3 protected 死导出（导出 1170 · dead 3）

- **主张**：`--json` 死导出 3 个：`baseline-audit.ts :: writeAuditLog`、`cross-generation-adversarial.ts :: RISK_LEVEL_JUSTIFICATION`、`generation-diff.build.ts :: SHELL_WRITE_COMMANDS`。
- **反证 / 消解**：本轮 `--selfcheck` 实测 `exports=1170; dead=3`；`check-protected` 三文件 **3/3 PROTECTED**（baseline 761）→ 不可删；protected `scan-capabilities.test.ts` 的「死清单恰为 3 protected」exact 断言钉死（防回潮，也说明非 protected 面死导出 = 0）。
- **结论**：**维持入册**（③ protected 不可改）。
- **处置**：维持登记（非 protected 死导出维持 0）。
- **证据**：`--selfcheck`（exports=1170 · dead=3）；`check-protected` 3/3 PROTECTED；`scan-capabilities.test.ts`（PROTECTED）。

---

#### R43-A5 · plan 多 done / 默认关闭

- **主张**：plan 分支多 done 事件 + `PLAN_DAG_ENABLED` 默认关闭。
- **反证 / 消解**：本轮实测 `env.ts:123` `PLAN_DAG_ENABLED: z.string().default('')` → 空串 → `parseBool` false（:435 `planDagEnabled: parseBool(env.PLAN_DAG_ENABLED)`）；「多 done」属 SSE 契约语义（改需另立契约单）。无新证据。
- **结论**：**维持入册**（③ 产品裁决 · 默认关）。
- **处置**：维持登记。
- **证据**：`env.ts:123 / :435`。

---

#### R43-A6 · 人格注入（server/src grep PERSONA=0）

- **主张**：人格提示词 v1 无运行时自动注入 —— 只作 system prompt / 角色设定。
- **反证 / 消解**：本轮实测 `server/src`（516 文件）grep `PERSONA` → **0 文件 0 命中**（无注入代码）；注入会改每次 LLM 调用的 system prompt 与 token 计费 → 属产品裁决（轮 30 已登记「人格=魂 / v4=手册，互不替代」）。
- **结论**：**维持入册**（③ 产品裁决）。
- **处置**：维持登记（不注入；用法不变）。
- **证据**：`server/src` grep `PERSONA` = 0 文件；账本 §0 人格表。

---

#### R43-A7 · apiConsumers 105·36 近似

- **主张**：HTTP 端点消费方巡检读数 = 105 端点 / 69 有 client 引用 / 36 未引用（静态字面量近似）。
- **反证 / 消解**：本轮 `--selfcheck` 实测 `endpoints=105; unreferenced=36`（与轮 37/40/41/42 一致）；36 条未引用清单含 `DELETE /api/v1/skills/:name`、`plugins` 5 端点、`plan` 5 端点等（本轮 `--json` 复跑）；静态字面量匹配天然近似；轮 37 抽样核对（plan / checkpoints / skills DELETE）client 真 0 引用 → 误差属可接受范围（真未引用为主，不洗绿）。
- **结论**：**维持入册**（③ 可接受近似 · 已抽样核对）。
- **处置**：维持登记。
- **证据**：`--selfcheck`（105·36）；`apiConsumers.unreferenced` 36 条（本轮复跑）；`scan-capabilities.test.ts` 对 artifacts 2 端点 / plugins 5 端点的未引用断言。

---

#### R43-A8 · Q5 `tokenBudget` 口径（meta=首档 / done=终值）

- **主张**：`meta.tokenBudget` = 首档 / `done.tokenBudget` = 自适应终值 —— 两个出口同名字段不同值。
- **反证 / 消解**：protected 判据钉住两值：`token-budget-adaptive.test.ts:163` `expect(meta.data.tokenBudget).toBe(1280)`（首档 128000×0.01）、`:166` `expect(done.data.tokenBudget).toBe(2560)`（上调终值 128000×0.02）；本轮 grep 复跑命中两行；`check-protected` → **PROTECTED**。下游消费方按 done 终值取预算 → 无意改口径。
- **结论**：**维持入册**（③ 口径裁决 · 已判据钉住）。
- **处置**：维持登记。
- **证据**：`token-budget-adaptive.test.ts:163 / :166`（本轮复跑）；PROTECTED。

---

#### R43-A9 · Q6 治理启用语义边界（none 工具被升 hard）

- **主张**：`GOVERNANCE_GATE_ENABLED` 开启后，`approvalMode='none'` 的工具也会被契约 `ask` 升 hard。
- **反证 / 消解**：本轮实测 `env.ts:125` `GOVERNANCE_GATE_ENABLED: z.string().default('')` / `:436` `governanceGateEnabled: parseBool(...)` → 默认 false（保守开关隔离；默认行为逐字不变）；`session-governance.ts:9` 注释同述「默认空=false → 不签发 → 行为与改造前逐字不变」；开启后的语义是产品口径（轮 32/37 已登记）。
- **结论**：**维持入册**（③ 产品裁决 · 默认关）。
- **处置**：维持登记。
- **证据**：`env.ts:125 / :436`；`session-governance.ts:9`；`server/src` 命中 2 文件 3 处。

---

### B 节 · 本轮主题方向（tooken / 治理 / 功能）诊断候选（6 项）

#### 功能面覆盖表（用户补充要求 · 先给读数再辩论）

| 子面 | 本轮实测读数 | 候选 |
|---|---|---|
| **skill 库**（service / repository / controller / routes / seed / 注入 / 客户端 modal） | 路由 3 端点（`GET/POST /skills`、`DELETE /skills/:name`）已挂载；`runtime.skillLibrary.list()` = **5** 条 seed（skillLibraryEnabled=true）；客户端 `ToolSkillModal` 走 `listSkills`（GET）；**注入路径未接线**（`loop.deps.skillLibrary === undefined`，实测）；**注入预算口径 len/4**（实测 218 vs 672）；**能力账本无 skills 行**（grep 0 命中） | B1 / B2 / B5 |
| **工具**（30 内置） | 注册 30 / 未注册 0 / 29 个 `.tool.ts`；**`--tools` 事实表 `risk=null` 11/30、`approval=null` 12/30**（扫描窗口 800 字符截断；29 文件全部声明 `risk:`，grep 32 命中） | B3 |
| **控制器** | `server/src/controllers` 28 个文件全部被 `server/src` 其它文件引用（0 未引用；含 routine / work-proposal / rsi-reflection） | 无新候选 |
| **路由** | 27/27 已挂载（`--selfcheck`）；105 端点 69 引用 / 36 未引用（= A7 已维持） | 无新候选（A7 覆盖） |
| **服务**（文件级接线） | 464 目标文件 `zeroRef` 0 / `testOnly` 5（3 fixture + 2 process-death，已知）；repositories 类方法 77 → `zeroRef` 0（classMethodWiring） | 无新候选 |
| **治理编排 / 资源记忆**（A-13 装配层） | `resource-memory` 5 导出 + `orchestration-gate` 2 导出 **仅库内**（0 生产调用；protected 测试引用）；`assertDAG` → task-decomposer、`assembleResources`/`skillResourceDescriptors` → system-prompt 已接 | B4 |
| **组件**（client） | 320 个导出 → **26 个** 0 外部引用 / 0 测试引用 / 无自用（一次性近似扫描）；`deadExports` 常设口径只扫 `server/src` → 客户端无闸 | B6 |

> 说明：以上读数为本轮一次性探针实测（`_r43_probe.mjs` 已收口自删）；「无新候选」子面同样留读数（防只挑有话说的一面）。

---

#### R43-B1 · 技能注入生产未接线（功能 · skill 接线）

- **主张**：`AgentLoopDeps.skillLibrary?`（`agent-loop.service.ts:172`）由 `:616` 消费：`buildSystemPrompt(req.taskKind, policyForPrompt, req.executionMode, this.deps.skillLibrary, req.message)`；`buildSystemPrompt` 在 `skillLibrary && skillLibrary.enabled && userMessage` 时匹配 topK=3 并把「【相关技能（命中即遵循其步骤）】」段注入 system prompt（`system-prompt.ts:76-88`，含 `SKILL_INJECT_BUDGET = 8000` 裁剪 + dropped 标注）。**但 `runtime.ts` 的 `new AgentLoopService({...})`（:275-321）没有传 `skillLibrary`**，而 `skillLibrary` 在 `:398` 才创建（`new SkillLibraryService(...)` + `seedSkills(...)`）→ `deps.skillLibrary` 恒 undefined。本轮实测（临时 vitest 探针，收口已删）：`createRuntime({ dbPath: ':memory:', skillLibraryEnabled: true })` → `runtime.skillLibrary.enabled === true`、`runtime.skillLibrary.list() === 5`，而 `(runtime.loop).deps.skillLibrary === undefined`。**注入分支 0 生产调用 + 0 判据**：`server/tests` grep「相关技能」= **0**；grep `buildSystemPrompt` 的 6 个测试文件均不传 skillLibrary。能力目录 `wired: { skills: true }`（`runtime.ts:434`）与事实不符（服务 + HTTP 已接，注入面未接）。
- **反证 / 消解**：不能判「误报」——① 实测 `deps.skillLibrary === undefined` 是硬事实；② 备份核对：`codelens-run/backups/20261222-121543-209893__server_src_runtime.ts.bak` 与 `20261223-185906-815780__server_src_runtime.ts.bak` 的 `new AgentLoopService` 同样未传 → 不是轮 37/42 压行引入；③ 注入能力本身可用（探针：提供 fake skillLibrary 时 `buildSystemPrompt` 输出含「【相关技能…】」，不提供则无该段）→ 属「写了没人用」的接线缺口。风险面：`SKILL_LIBRARY_ENABLED` 默认 `'true'`（`env.ts:143`，`.env.example:68` 亦 true）→ **接线 = 默认行为变化**（命中即注入，内置 5 条技能全命中约 +672 token/次，见 B2 实测），执行轮须全量回归兜底。
- **结论**：**立单** → **DEBATE-C4**（增强 · 接线）。
- **处置**：`runtime.ts` 把 `skillLibrary` 构造上移到 `new AgentLoopService` 之前，并在 deps 对象补 `skillLibrary,`（runtime.ts 495/534，余 39，够 1 行）；新增判据文件 `server/tests/skill-injection-wiring.test.ts` 3 例（① createRuntime(skillLibraryEnabled:true) → loop deps.skillLibrary 非 undefined；② 提供 skillLibrary + 命中消息 → prompt 含「【相关技能」段；③ 未命中 / 未启用 → 无该段，零开销）；执行轮全量回归；若既有用例因注入段变红 → **停轮上报**（不改开关默认值、不改 protected 判据）。
- **证据**：`runtime.ts:275-321`（loop 构造无 skillLibrary）/`:398`（skillLibrary 创建）/`:434`（wired.skills=true）/`:477`（runtime 返回 skillLibrary）；`agent-loop.service.ts:172 / :616`；`system-prompt.ts:14 / :76-88`；探针实测（deps.skillLibrary=undefined；list()=5；fake 注入 true）；tests grep「相关技能」= 0；两份 backup 未传。

---

#### R43-B2 · 技能注入预算口径（`len/4` 粗估 vs CJK 1 token/字）（tooken）

- **主张**：`skillResourceDescriptors`（`orchestration-gate.ts:48-61`）用 `tokens: Math.max(1, Math.ceil(content.length / 4))`（:58）粗估；而全库计量口径 `estimateTextTokens`（`token-estimator.ts:17`）对 CJK 按 **1 token/字**（`CJK_CHARS_PER_TOKEN = 1`，:10-12）。两口径不一致 → 中文技能被低估：本轮探针实测 **5 条内置策略技能**：descTokens 合计 **218** vs `estimateTextTokens` 合计 **672**（**3.1×**）；一条 4435 字中文技能：descTokens **1109** vs **4381**（**3.95×**）。`SKILL_INJECT_BUDGET = 8000`（`system-prompt.ts:14`）走 `assembleResources(descriptors, 8000)` 按 descriptor.tokens 裁剪 → 真 token 口径下可放行 ~**31.6k** token 的中文技能内容（8000 × 3.95）。
- **反证 / 消解**：① 当前注入未接线（B1）→ **现状零生产影响**；② 上下文 occupancy 走 `estimateMessagesTokens`（含 system prompt 文本，CJK 口径正确，`context-manager.service.ts` buildView）→ 不会导致上下文超窗；影响限于「8000 注入预算这道闸不按真 token 计」。③ 不是误报：口径差是实测数（218/672、1109/4381）；一旦 B1 接线即生效。④ protected `governance-orchestration.test.ts:182` 只断言 `tokens >= 1` → 改口径不破坏 protected 断言（本轮 check-protected 该文件 PROTECTED，但不改它）。
- **结论**：**立单** → **DEBATE-C5**（修复 · 计量口径）。
- **处置**：`skillResourceDescriptors` 的 `tokens` 改用 CJK 感知估算（推荐 `estimateTextTokens(content)`，`orchestration-gate.ts` 引 `../agent/token-estimator.js` —— governance→agent 已有先例 `heldout-executor.ts` 引 `system-prompt`）；新判据文件 `server/tests/skill-inject-budget-cjk.test.ts` 3 例（① 中文技能 tokens ≥ 字数下界（> len/4 × 2）；② ASCII 技能保持 ~len/4 量级；③ `assembleResources` 8000 预算按真 token 裁剪 + `dropped` 显式）；不改 protected 测试；全量回归绿。与 DEBATE-C4 同轮执行（先 C5 后 C4，或同轮两单）。
- **证据**：`orchestration-gate.ts:58`；`token-estimator.ts:10-12 / :17`；`system-prompt.ts:14 / :79`；探针实测（内置 5 条：42/45/39/47/45 vs 141/129/128/150/124；长中文技能 1109 vs 4381）；`governance-orchestration.test.ts:182`（PROTECTED，断言 `>= 1` 兼容）。

---

#### R43-B3 · 工具事实表 `risk` / `approvalMode` 读数 11/12 为 null（功能 · 工具）

- **主张**：`--tools` 事实表 30 个工具中 `risk=null` **11** 个（`code.annotate` / `code.review` / `code.search` / `eval.propose` / `fs.read` / `fs.write` / `fullstack.adapt` / `http.request` / `page.design` / `sys.exec` / `tool.forge`）、`approval=null` **12** 个（多 `time.now`）。根因：`scan-capabilities.mjs:81-96` 只从 `export const … = {` 起取 **800 字符窗口**（:84 `src.slice(m.index, m.index + 800)`）做正则；这些工具的对象字面量（含长 description / inputSchema）把 `risk:` / `approvalMode:` 推到窗口之外。**不是工具缺声明**：29 个 `.tool.ts` 全部有 `risk:`（grep 32 命中），如 `fs-write.tool.ts:81-82` `risk: 'medium' / approvalMode: 'soft'`、`time-now.tool.ts:25-26` `risk: 'low' / approvalMode: 'none'`、`sys-exec.tool.ts:86` `risk: 'high'`。→ 账本「工具事实表」读数缺项，`--json` 的 `tools.defs[].risk/approvalMode` 对 11/12 个工具不可用。
- **反证 / 消解**：不影响运行时（纯读数）；protected `scan-capabilities.test.ts:51` 只断言 `defs.every(d => typeof d.name === 'string' && typeof d.wireName === 'string')`（本轮读回）→ 修窗口不破坏 protected 断言；修后读数会从 11/12 null → 0/0，需要新判据钉住（不能改 protected 文件）。→ 可低成本处理（1 个脚本 + 1 个新判据），不是误报。
- **结论**：**立单** → **DEBATE-C6**（修复 · 扫描口径）。
- **处置**：把窗口改成「配对花括号取整个对象块」（或按对象块边界切片）后再取 `risk:` / `approvalMode:` 首个命中；`--selfcheck` 保持 11/11；新判据文件 `server/tests/scripts/scan-capabilities-tool-facts.test.ts` 3 例（① 30/30 `risk` 非 null；② 30/30 `approvalMode` 非 null；③ 关键抽样：`fs.write` = medium/soft、`sys.exec` = high、`merge.adapt` = high/hard）；不改 protected `scan-capabilities.test.ts`。
- **证据**：`--tools` 输出（11 行 risk=null / 12 行 approval=null）；`--json` 统计（total defs 30 / risk null 11 / approval null 12）；`scan-capabilities.mjs:84`；`fs-write.tool.ts:81-82`、`time-now.tool.ts:25-26`、`sys-exec.tool.ts:86`；`scan-capabilities.test.ts:51`（PROTECTED，断言只及 name/wireName）。

---

#### R43-B4 · 编排 / 资源记忆治理面 7 导出仅库内（治理）

- **主张**：`resource-memory.ts` 的 `writeGate` / `distill` / `resolveConflict` / `retrieveWithBudget` / `markFalsified` + `orchestration-gate.ts` 的 `retrieveMemory` / `governancePort` 共 **7 个导出**，`server/src` 生产 **0 调用**（grep 各仅定义行 / 模块内引用）；唯一消费方 = `server/tests/governance-orchestration.test.ts`（:16-20 import，:116-183 用例）。A-13 装配层只把 `assertDAG`（→ `task-decomposer.ts:89`）与 `assembleResources` / `skillResourceDescriptors`（→ `system-prompt.ts`）接到真实链路；记忆治理面（写入门控 / 提炼 / 冲突消解 / 按层检索 / 证伪 / 记忆检索 / 治理端口）无生产入口。
- **反证 / 消解**：① 无产品入口：生产记忆面 = `sessions` / `messages` / `anchor` / `retention-policy`（无三层记忆存储/检索子系统）→ 接线 = 无自用回路不立项；② `governance-orchestration.test.ts` 本轮 `check-protected` → **PROTECTED** → 删导出会破 protected 测试（不可改）→ **不可删**；③ 纯函数 0 IO，保留无运行风险；「仅库内」是 v4 §8 允许的状态档，不是缺陷。
- **结论**：**维持入册**（③ protected 测试引用 + 无产品入口）。
- **处置**：维持登记（不接线、不删除）；若未来出现三层记忆产品入口 → 按新需求单接线。
- **证据**：`server/src` grep 7 符号（各仅定义行/模块内）；`governance-orchestration.test.ts:16-20 / :116-183`（PROTECTED）；`orchestration-gate.ts:24-44`；`task-decomposer.ts:89`（assertDAG 生产调用）；`system-prompt.ts:11 / :79`（assembleResources 生产调用）。

---

#### R43-B5 · 技能库未入能力账本（功能 · 账本完整性）

- **主张**：`CAPABILITY-LEDGER.md` 全篇 grep「技能库」/「skill」= **0 命中**（本轮实测）→ 技能库（3 端点 + `SkillLibraryService` + `SkillRepository` + `seedSkills` + `SkillsController` + 客户端 `ToolSkillModal` 读面）**没有 §1/§2 的登记行**（入口 / 调用方 / 自用证据 / 状态四档）；只有「HTTP API 面（27 路由文件）」汇总行与 `--selfcheck` 的 27/27 挂载读数间接覆盖。v4 §8 要求能力入账并给状态四档（自用中 / 已写未接线 / 仅库内 / 废弃）。
- **反证 / 消解**：不是误报 —— 账本确实 0 命中；但也不是行为缺陷（只是账本完整性）。可低成本处置：**只改账本**（docs 面，零 src），补 §1 一行「技能库（skills）」+ §6 一条维护口径。状态如何填取决于 DEBATE-C4 结果：接线前 =「已写未接线（注入面）/ 自用中（HTTP+客户端读面）」；接线后 =「自用中（验用）」。
- **结论**：**立单** → **DEBATE-C7**（增强 · 账本登记）。
- **处置**：`CAPABILITY-LEDGER.md` §1 增「技能库（skills）」行：入口 `GET/POST /api/v1/skills`、`DELETE /api/v1/skills/:name`（`skills.routes.ts` → index.ts `/api/v1`）；调用方：`client ToolSkillModal`（`listSkills`）、`seedSkills`（`BUILTIN_STRATEGY_SKILLS` 5 条）、`system-prompt` 注入（按 DEBATE-C4 结果）；自用证据：`--selfcheck` 27/27 + `runtime.skillLibrary.list()` = 5（探针）+ 新判据；状态：按 C4 结果填（建议「自用中（验用）· 注入面随 DEBATE-C4 接线」或如实「已写未接线」）；§6 增 1 条「技能库维护」口径。与 DEBATE-C4 同轮执行。
- **证据**：`CAPABILITY-LEDGER.md` grep「技能库」/「skill」= 0；`skills.routes.ts:18-20`（3 端点）；`runtime.ts:398 / :438`；`client/src/components/layout/ToolSkillModal.tsx:72`（listSkills）；`client/src/services/api-observability.ts:166`。

---

#### R43-B6 · 客户端零引用导出 26 个（功能 · 组件；无常设口径）

- **主张**：一次性近似扫描 `client/src`（.ts/.tsx，75 文件）：320 个导出中 **26 个** 0 外部引用 / 0 测试引用 / 无自用（自用 ≤ 声明行）——含组件 `Spinner` / `DotPulse`（`components/common/Spinner.tsx`）、API 函数 `patchMcpServer`（`api-mcp.ts`）/ `getProviderCapabilities`（`api-providers.ts`）/ `planRsiDomain`（`api-rsi.ts`）/ `refreshSessionSummary`（`api-sessions.ts`）、`tool-grouping.ts` 4 函数（`groupSeverity` / `shouldCollapseRound` / `buildRoundSummary` / `gapBetween`）、`approvalStore.ts` 4 个（`selectPendingApprovals` / `useApproval` / `isExpired` / `isAborted`）等。`deadExports` 常设口径只扫 `server/src`（`scan-capabilities.mjs:374` `sources = prodScopes.filter(f => f.startsWith('server/src/'))`）→ **客户端零引用导出无闸**。
- **反证 / 消解**：① **`client/` 不在本轮写范围**（硬约束写范围：server/src、server/tests、server/scripts、scripts、docs、CAPABILITY-LEDGER.md、codelens-evolution-workbench、根配置）→ 不能删 client 代码；② 静态文本近似可能漏掉动态/字符串引用；③ 影响面 = 冗余代码（无行为缺陷）；④ 可在写范围内做的低成本部分 = **scanner 侧补读数**（`scripts/review/scan-capabilities.mjs` + 新判据文件）→ 常设口径可复跑，删不删留给未来轮（且需客户端构建验证）。
- **结论**：**立单** → **DEBATE-C8**（增强 · 常设读数；0 client 改动）。
- **处置**：`scan-capabilities.mjs` 增 `clientDeadExports` 字段（scope `client/src`；口径与 `deadExports` 同款：0 外部引用 + 0 测试引用 + 自用 ≤1（声明行）；文本近似）；`--selfcheck` 增 1 项（12/12）；新判据文件 `server/tests/scripts/scan-capabilities-client-exports.test.ts` 3 例（① 读数非空且 `dead` 为数组；② 当前读数在册（`dead.length >= 20` 且含 `Spinner` 或 `patchMcpServer` 之一，不写死 exact 数）；③ 合成夹具自证：被引用的不算、注释不算）；不改 protected `scan-capabilities.test.ts`；**不改 client/**。
- **证据**：一次性探针实测（client exports scanned 320 / dead 26，名单见上）；`scan-capabilities.mjs:354-399`（deadExports 只扫 server/src）；`client/src` 75 文件。

---

## ③ 辩论结论对账表（15 项 · 无未决）

| 编号 | 议题 | 主张（逻辑面摘要） | 反证（质量面摘要） | 结论 | 处置 | 证据（本轮实测） |
|---|---|---|---|---|---|---|
| R43-A1 | 委托预算休眠 | 三符号 0 生产调用 | 无新入口 / 无自用回路 | **维持入册** | 维持（同上轮） | grep 三符号各 1 命中=定义行（:190/:160/:166） |
| R43-A2 | 熔断即终止 run | 熔断只拒工具不终止 run | protected e2e 钉死 `finishReason='stop'` | **维持入册** | 维持（契约红线） | `governance-budget-velocity-breaker.test.ts:205`（PROTECTED） |
| R43-A3 | D-03 红线 | adapt-merge 非 .json 契约红线 | protected 钉死 + 无替代内容源 | **维持入册** | 维持（契约红线） | `adapt-merge.service.ts:207`；`merge-atomicity.test.ts:88`（PROTECTED） |
| R43-A4 | 3 protected 死导出 | 导出 1170 · dead 3 | 全 protected 不可改；exact 断言钉死 | **维持入册** | 维持登记 | `--selfcheck` exports=1170 · dead=3；check-protected 3/3 PROTECTED |
| R43-A5 | plan 多 done / 默认关 | 多 done 事件 + 默认关闭 | `PLAN_DAG_ENABLED` 默认 `''` → false | **维持入册** | 维持登记 | `env.ts:123 / :435` |
| R43-A6 | 人格注入 | 无运行时注入 | `server/src` grep PERSONA=0 | **维持入册** | 维持登记 | 516 文件 grep = 0 文件 |
| R43-A7 | apiConsumers 105·36 | 静态近似读数 | 105/36 一致；抽样真 0 引用 | **维持入册** | 维持登记 | `--selfcheck` endpoints=105 · 36；unreferenced 36 条 |
| R43-A8 | Q5 tokenBudget 口径 | meta=首档 / done=终值 | 判据钉两值 | **维持入册** | 维持登记 | `token-budget-adaptive.test.ts:163/166`（1280 / 2560，PROTECTED） |
| R43-A9 | Q6 治理启用语义边界 | none 工具被升 hard | 默认 `''` → false（隔离） | **维持入册** | 维持登记 | `env.ts:125 / :436`；`session-governance.ts:9` |
| **R43-B1** | **技能注入生产未接线** | `deps.skillLibrary` 恒 undefined；注入分支 0 生产 / 0 判据；能力目录称 wired=true | 实测 undefined 硬事实；备份亦未传；注入能力本身可用 → 接线缺口；默认开关 true → 接线有行为变化 | **立单** DEBATE-C4 | runtime.ts 传 `skillLibrary`（构造上移）+ 新判据 3 例 | `runtime.ts:275-321/398/434`；`agent-loop.service.ts:172/616`；探针 `deps.skillLibrary=undefined`、`list()=5`；tests「相关技能」=0 |
| **R43-B2** | **技能注入预算口径（CJK）** | `len/4` vs CJK 1 token/字 → 低估 3.1–3.95× | 现状未接线零影响；occupancy 口径正确不超窗；口径差是实测数 → 接线即生效 | **立单** DEBATE-C5 | `skillResourceDescriptors` 改 CJK 感知估算 + 新判据 3 例 | 内置 5 条 218 vs 672；长中文 1109 vs 4381；`orchestration-gate.ts:58`；`token-estimator.ts:10-12` |
| **R43-B3** | **工具事实表 risk/approval null 11/12** | `--tools` 30 工具中 11 risk=null、12 approval=null；窗口 800 字符截断 | 非工具缺声明（29 文件全有 risk）；protected 断言只及 name/wireName → 修窗口安全 | **立单** DEBATE-C6 | 扫描改取对象块 + 新判据 3 例（0/0 null） | `--tools` 输出；`scan-capabilities.mjs:84`；`fs-write.tool.ts:81-82`、`sys-exec.tool.ts:86` |
| **R43-B4** | **编排/资源记忆 7 导出仅库内** | `writeGate`/`distill`/`resolveConflict`/`retrieveWithBudget`/`markFalsified`/`retrieveMemory`/`governancePort` 0 生产调用 | 无产品入口；protected 测试引用（不可删） | **维持入册** | 维持登记（不接线不删） | grep 7 符号 0 生产调用；`governance-orchestration.test.ts:16-20`（PROTECTED） |
| **R43-B5** | **技能库未入能力账本** | 账本 grep「技能库/skill」= 0 → 无 §1 登记行 | 账本完整性缺口（非行为缺陷）；只改账本（零 src） | **立单** DEBATE-C7 | 账本 §1 补「技能库」行 + §6 一条（状态按 C4 结果） | 账本 grep 0；`skills.routes.ts:18-20`；`runtime.ts:398/438`；`ToolSkillModal.tsx:72` |
| **R43-B6** | **客户端零引用导出 26 个** | client 320 导出 → 26 零引用（近似）；deadExports 只扫 server/src | `client/` 写范围外不可删；近似误差；写范围内可做 = scanner 读数 | **立单** DEBATE-C8 | `scan-capabilities` 增 `clientDeadExports` 读数 + 新判据 3 例（0 client 改动） | 探针 320 / 26；`scan-capabilities.mjs:374`（sources 只 server/src） |

**统计**：立单 **5**（B1 / B2 / B3 / B5 / B6）· 维持入册 **10**（A1–A9 + B4）· 澄清关闭 **0** · 已消解（直接关闭）**0** · 未决 **0**。
**功能面覆盖范围**（用户补充）：skill 库（B1/B2/B5）· 工具（B3）· 控制器（无新候选，28 文件 0 未引用）· 路由（无新候选，27/27 挂载；36 未引用 = A7 维持）· 服务（无新候选，zeroRef 0 / testOnly 5 已知 / repositories 77 方法 0 零引用）· 治理编排资源记忆（B4）· 组件（B6）。**七个子面全部给出实测读数**。

---

## ④ 辩论产出变更单（DEBATE-C4..C8 · 仅立单项 · 待下一轮执行）

```
变更单 DEBATE-C4（轮 43 辩论产出 · 待下轮执行）
- 类型：增强（接线 · 既有能力「技能注入」接回主循环）
- 来源：剩余风险辩论 R43-B1（技能注入生产未接线）
- 位置：server/src/runtime.ts（loop 构造 :275-321 / skillLibrary 构造 :398）；新判据 server/tests/skill-injection-wiring.test.ts（新文件）
- 现状 → 目标：new AgentLoopService({...}) 无 skillLibrary；skillLibrary 在 loop 之后创建 →
  deps.skillLibrary 恒 undefined（实测）；buildSystemPrompt 的「【相关技能…】」注入分支 0 生产调用 + 0 判据。
  → 目标：把 skillLibrary 构造上移到 loop 之前并传入 deps（runtime.ts 495/534 余 39，够 1 行）；
  buildSystemPrompt 注入分支生产可达。
- 自用回路（接线单必填）：环节=Act（system prompt 装配）→ 触发=每次 run 的 buildSystemPrompt(..., req.message)
  → 调用链=runtime.loop.deps.skillLibrary → skillLibrary.match(message, 3)（minScore 0.15）→
  assembleResources(skillResourceDescriptors(matched), 8000) → 「【相关技能（命中即遵循其步骤）】」段进 system prompt
  → 产出=prompt 含技能段；自用痕迹=新判据 e2e（runtime.skillLibrary.list()=5 + buildSystemPrompt 输出含「相关技能」）
- 验收判据：新判据 3 例绿（① createRuntime({dbPath:':memory:', skillLibraryEnabled:true}) → loop deps.skillLibrary 非 undefined；
  ② 提供 skillLibrary + 命中消息 → prompt 含「【相关技能」段；③ 未命中 / 未启用 → 无该段（零开销））；
  typecheck 0；全量回归绿；未改 protected（check-protected 0 命中）
- 闸三问：判据=skill-injection-wiring.test.ts 3 例；闸门=全量回归 + check-file-size + check-protected；
  账本=§1「技能库」行（DEBATE-C7）+ §6 一条「技能注入接线」维护口径
- 基线（改动前）：516 文件 / 4037 用例全绿；runtime.ts 495/534；deps.skillLibrary=undefined
- 预计改动文件：1 src（runtime.ts）+ 1 新判据文件（~50 行）
- 行为变化 / 风险声明：**是行为变化（接线）** —— SKILL_LIBRARY_ENABLED 默认 'true'（env.ts:143；.env.example:68 亦 true）
  → 接线后默认 run 命中即注入技能段（5 条内置技能全命中 ≈ +672 token/次，B2 实测）；
  执行轮须全量回归；若既有用例因注入段变红 → **停轮上报 guardian**（不擅改开关默认值、不改 protected 判据）
- 回滚点：写前备份 .bak（codelens-run/backups/）
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C5（轮 43 辩论产出 · 待下轮执行）
- 类型：修复（计量口径 · 与全库 CJK 口径对齐）
- 来源：剩余风险辩论 R43-B2（技能注入预算口径 len/4 vs CJK 1 token/字）
- 位置：server/src/services/governance/orchestration-gate.ts:58（skillResourceDescriptors）；
  新判据 server/tests/skill-inject-budget-cjk.test.ts（新文件）
- 现状 → 目标：tokens = Math.max(1, Math.ceil(content.length / 4))（CJK 低估 3.1–3.95×：内置 5 条 218 vs 672；长中文 1109 vs 4381）
  → 改用 CJK 感知估算（推荐 estimateTextTokens(content)，引 ../agent/token-estimator.js；governance→agent 已有先例 heldout-executor）
- 自用回路：N/A（修复 · 计量口径；随 DEBATE-C4 接线后即生效）
- 验收判据：新判据 3 例绿（① 中文技能 tokens ≥ 字数下界（> len/4 × 2）；② ASCII 技能保持 ~len/4 量级；
  ③ assembleResources(…, 8000) 按真 token 裁剪 + dropped 显式）；protected governance-orchestration.test.ts:182
  （tokens >= 1）兼容不红；typecheck 0；全量回归绿
- 闸三问：判据=skill-inject-budget-cjk.test.ts 3 例；闸门=全量回归 + check-file-size + check-protected；
  账本=§6 一条「技能注入预算口径」+ §5 轮 43 段
- 基线（改动前）：orchestration-gate.ts 63 行；内置 5 条 descTokens=218 / estimateTextTokens=672
- 预计改动文件：1 src + 1 新判据文件，0 protected 改动
- 行为变化 / 风险声明：仅注入裁剪口径；未接线时无生产影响；与 DEBATE-C4 同轮执行（建议先 C5 后 C4）
- 回滚点：写前备份 .bak
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C6（轮 43 辩论产出 · 待下轮执行）
- 类型：修复（扫描口径 · 工具事实表）
- 来源：剩余风险辩论 R43-B3（工具事实表 risk/approvalMode 11/12 为 null）
- 位置：scripts/review/scan-capabilities.mjs:81-96（800 字符窗口）；
  新判据 server/tests/scripts/scan-capabilities-tool-facts.test.ts（新文件）
- 现状 → 目标：--tools 30 工具中 risk=null 11、approval=null 12（fs.write / sys.exec / tool.forge 等；根因窗口截断）
  → 改为取配对花括号的整个对象块后再取 risk:/approvalMode:；目标读数 0/0 null
- 自用回路：N/A（修复 · 读数）
- 验收判据：新判据 3 例绿（① 30/30 risk 非 null；② 30/30 approvalMode 非 null；③ 抽样 fs.write=medium/soft、
  sys.exec=high、merge.adapt=high/hard）；protected scan-capabilities.test.ts:51（只断言 name/wireName）不红；
  --selfcheck 11/11；全量回归绿
- 闸三问：判据=scan-capabilities-tool-facts.test.ts 3 例；闸门=全量回归 + --selfcheck + check-file-size + check-protected；
  账本=§4 扫描器行（工具事实表 0 null 读数）
- 基线（改动前）：--tools 11/12 null；scan-capabilities.mjs 628 行（scripts/ 不在棘轮扫描根）
- 预计改动文件：1 脚本 + 1 新判据文件，0 src 改动
- 行为变化 / 风险声明：仅读数（不改运行时）；修后 --tools 输出变化（11/12 null → 0/0）
- 回滚点：写前备份 .bak
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C7（轮 43 辩论产出 · 待下轮执行）
- 类型：增强（账本登记 · v4 §8）
- 来源：剩余风险辩论 R43-B5（技能库未入能力账本）
- 位置：CAPABILITY-LEDGER.md §1（新行「技能库（skills）」）+ §6（1 条维护口径）
- 现状 → 目标：账本全篇 grep「技能库」/「skill」= 0 → 无 §1 登记行 →
  补 1 行：入口 GET/POST /api/v1/skills + DELETE /api/v1/skills/:name（skills.routes.ts → index.ts）；
  调用方 client ToolSkillModal（listSkills）+ seedSkills（5 条）+ system-prompt 注入（随 DEBATE-C4）；
  自用证据=--selfcheck 27/27 + runtime.skillLibrary.list()=5 + 新判据；状态四档按 C4 结果填
  （建议：自用中（验用）· 注入面随 DEBATE-C4 接线；若 C4 未执行则如实「已写未接线」）
- 自用回路：N/A（账本登记）
- 验收判据：账本读回含「技能库（skills）」行（入口 / 调用方 / 自用证据 / 状态四栏齐）；§6 新增 1 条；
  不改 src/tests
- 闸三问：判据=账本读回 + grep「技能库」≥1；闸门=check-protected（账本非 protected）；
  账本=§1 新行 + §6 一条
- 基线（改动前）：账本 grep「技能库」= 0
- 预计改动文件：1（CAPABILITY-LEDGER.md）
- 行为变化 / 风险声明：文档面（零行为）；与 DEBATE-C4 同轮执行（状态按 C4 结果）
- 回滚点：写前备份 .bak
- 状态：待办（下轮执行）
```

```
变更单 DEBATE-C8（轮 43 辩论产出 · 待下轮执行）
- 类型：增强（常设读数 · 客户端零引用导出）
- 来源：剩余风险辩论 R43-B6（客户端零引用导出 26 个无常设口径）
- 位置：scripts/review/scan-capabilities.mjs（新增 clientDeadExports 字段 + --selfcheck 1 项）；
  新判据 server/tests/scripts/scan-capabilities-client-exports.test.ts（新文件）
- 现状 → 目标：deadExports 只扫 server/src（:374）→ client/src 320 导出中 26 个零引用无闸 →
  --json 增 clientDeadExports { scope: 'client/src', scannedFiles, scannedExports, dead: string[] }；
  口径与 deadExports 同款（0 外部引用 + 0 测试引用 + 自用 ≤1 声明行；文本近似）；--selfcheck 11→12
- 自用回路：N/A（读数）
- 验收判据：新判据 3 例绿（① 读数非空 + dead 为数组；② 当前读数在册（dead.length >= 20 且含 Spinner 或 patchMcpServer 之一，
  不写死 exact 数）；③ 合成夹具自证（被引用不算 / 注释不算））；protected scan-capabilities.test.ts 不红；
  --selfcheck 12/12；全量回归绿；**0 client 改动**（client/ 写范围外）
- 闸三问：判据=scan-capabilities-client-exports.test.ts 3 例；闸门=全量回归 + --selfcheck + check-file-size + check-protected；
  账本=§4 扫描器行读数（clientDeadExports）
- 基线（改动前）：一次性探针 320 导出 / 26 零引用；--selfcheck 11/11
- 预计改动文件：1 脚本 + 1 新判据文件，0 src / 0 client 改动
- 行为变化 / 风险声明：仅读数（不改 client、不改运行时）；删除动作留待未来轮（需客户端构建验证）
- 回滚点：写前备份 .bak
- 状态：待办（下轮执行）
```

**行为变化声明**：五张单均为「待办」—— **本轮未执行**（辩论轮边界）。下一轮执行时按各自验收判据红→绿推进；DEBATE-C4 为接线（行为变化），DEBATE-C5/C6 为口径 / 读数修复，DEBATE-C7 文档面，DEBATE-C8 读数面（0 client 改动）。

---

## ⑤ 本轮落盘与账本更新

- 新文档：`docs/review/round43-remaining-risk-debate.md`（本文件）。
- 基线 / 收口读数：`docs/review/round43-baseline-vitest.json`（516 文件 / 1566 suites / 4037 用例，开工）、`docs/review/round43-vitest.json`（收口，同读数）。
- `CAPABILITY-LEDGER.md`：
  - 文首「最近扫描」补轮 43 注记（读数同轮 42：516/4037；exports=1170 · dead=3；105·36；classMethodWiring 18/12/77→0；11/11）。
  - §4 读数行补轮 43（check-protected 0/5；reanchor 761/761 drift 0 / added 0；棘轮 1248/1248；vitest 516/4037）。
  - §5 新增「轮 43 · 剩余风险辩论」段（15 项结论：立单 5 / 维持 10 + 关键读数）。
  - §6 新增 1 条「剩余风险辩论维护（轮 43）」汇总口径（按规则商榷 #2：维持项统一进 §5；§6 只增 1 条）。
- `RSI-REVIEW-LOG-NEW.md`：追加轮 43 节（规则商榷 + 逐条辩论 + 对账表 + 变更单 + 门禁表 + 收口）。
- 临时探针（`codelens-evolution-workbench/_r43_probe.mjs` + `server/tests/_r43_tmp_skill_wiring.test.ts`）收口自删。
- 未写 `.self-upgrade/`（D4 已收敛 761；本轮无新增判据文件，无需重锚提案）。

---

## ⑥ 守护门禁表（本轮改文件：3 文档面 + 2 报告）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错（产物无新代码） | 0 |
| 全量测试（开工基线） | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round43-baseline-vitest.json`（cwd=server） | **516 文件 / 1566 suites / 4037 用例全绿**（failed 0 / pending 0） | 0 |
| 全量测试（收口） | 同上 → `round43-vitest.json` | **516 / 1566 / 4037 全绿**（failed 0 / pending 0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | 85=85，独立读取键 1 | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1248/1248 达标 / 0 越线**（豁免 91） | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **11/11 PASS**（registered=30 / files=27 / timers=8 / cli=73 / targets=464 / endpoints=105·36 / exports=1170 · dead=3；classMethodWiring 18/12/77→0） | 0 |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **761 / 现扫 761**；drift 0 / missing 0 / added 0 | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮改动 5 路径>` | **0/5 命中 protected**（baseline 761） | 0 |

> 本轮只改文档面（docs + 账本 + 主日志 + 报告），未改 src / tests → typecheck 与行为面零影响；`build` 产物无新代码。D4 基线保持 761（无新增判据 → 无 added，无需 guardian 重锚）。

---

## ⑦ 收口总结

轮 43（**剩余风险辩论** · v4 第 23 轮 · 10 轮推进第 1 轮）四拍闭环：**规则商榷** —— CodeLens 表态同意 + 4 处修改（B 节须先给功能面覆盖表 / 立单必带行为变化·风险声明 / 写范围外项只能维持或立写范围内部分 / 维持项当场复跑读数），已并入本轮规则；**逐条辩论 15 项**（A 节 9 复核 + B 节 6 候选，无未决）→ **立单 5 项**（DEBATE-C4 技能注入接线；DEBATE-C5 技能注入预算 CJK 口径；DEBATE-C6 工具事实表扫描窗口；DEBATE-C7 技能库入账本；DEBATE-C8 客户端零引用导出常设读数）、**维持入册 10 项**（A1–A9 + B4 编排/资源记忆 7 导出仅库内）。

**关键新发现**（本轮实测）：① 技能注入**生产未接线**（`runtime.loop.deps.skillLibrary === undefined`，`runtime.skillLibrary.list()=5`）——注入分支 0 生产调用 + 0 判据；② 注入预算口径 `len/4` 与 CJK 1 token/字差 **3.1–3.95×**（218 vs 672；1109 vs 4381）；③ `--tools` 事实表 `risk=null` **11/30**、`approval=null` **12/30**（800 字符窗口截断，非工具缺声明）；④ 技能库**未入能力账本**（grep 0）；⑤ 客户端 **26 个**零引用导出无常设口径（client 写范围外 → 只立 scanner 读数）；⑥ 编排/资源记忆 **7 导出仅库内**（protected 测试引用 → 维持）。

**数据**：开工基线 516 文件 / 1566 suites / 4037 用例全绿；收口全量同读数；棘轮 1248/1248 达标 / 0 越线；`--selfcheck` 11/11；D4 761/761（drift 0 / missing 0 / added 0）；`check-protected` **0/5**（本轮改动 5 路径全非 protected）；未写 `.self-upgrade/`；临时探针收口自删。

**剩余风险辩论完成**（15/15 有结论 · 无未决 · 立单 5 张待下轮执行 · 功能面七子面全覆盖）。
