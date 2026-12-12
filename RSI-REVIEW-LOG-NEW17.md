## 阶段 1 — `server/src/utils/` + 正则/输入闸面（安全工程师 / 测试工程师 / 架构师）

**已核验无缺陷（避免下一轮重复审）**
- `utils/sandbox-probe.ts`：`probeSandboxWritable('./tmp/__probe_missing_17__', 0)` 实测返回 `false` 且目录未创建（`created=false`）——「根不存在时凭空建目录并报可写」的老缺陷已封。
- `utils/ssrf-guard.ts`：实测 `validateTarget` 对 `127.0.0.1`、`localhost`、`2130706433`、`0177.0.0.1`、`0x7f000001`、`127.1`、`[::1]`、`[::ffff:127.0.0.1]`、`[::ffff:7f00:1]`、`localhost.`、`169.254.169.254`、`0.0.0.0`、`10/8`、`172.16/12`、`192.168/16`、`100.64/10`、`224/4`、`127.255.255.254` 全部 `DISALLOWED_IP`；`file://` → `BAD_PROTOCOL`；`user:pw@host` → `EMBEDDED_CREDENTIALS`；`8.8.8.8` 放行。**行为正确**。
- `utils/json-repair.ts`：实测 `{"a": 1,}` `{"a": 1,` `{"a": 'x'}` `{"a": [1,2,]}` `{"a": 1` `{"t": "say "hi""}` `{"a":{"b":{"c":1}` 全部 `ok=true`；`{"a": "it's fine"}` 正确判为「无需修复」（`repaired=false`）。

### 1.1 【重要·安全】交替型 ReDoS（`(a|aa)+`）被显式放行，且其「兜底理由」不成立
- 证据：`server/src/utils/regex-safety.ts:12-13` 自述「不做重叠分支判定……该形状由 `code.search` 的 `maxResults` 与扫描体量兜底（见已知残留）」。
- 实测：`checkRegexPattern('(a|aa)+$')` → `{"ok":true}`（对照 `(a+)+$`、`^(a*)*$`、`((a)*)*`、`(x+x+)+y`、`^(\\w+\\s?)+$` 均被拒）。
- 兜底不成立的两条证据：① `server/src/tools/builtin/code-search.scan.ts:34` 是 `regex.test(line)` —— 回溯发生在**单行内部**，`maxResults` 在拿到第一个命中之前根本不起作用；② 同文件 `:31-37` 无单行长度上限，一行 1 MB 的 minified JS 足以把单线程事件循环（SSE 心跳、健康探针）拖死，与「扫描体量」无关。
- 影响面：`code.search regex:true` 是模型/用户可控入参（`code-search.tool.ts:96`）。

### 1.2 【重要·测试】ReDoS 闸本身零测试覆盖（假阴性风险）
- 证据：`server/tests` 全量 325 个文件对 `checkRegexPattern|hasNestedUnboundedQuantifier|regex-safety` 命中 **0** 处。
- 后果：1.1 的口径取舍没有任何用例钉住；后续任何人改这里（含本轮的修复）都不会有红灯。闸门存在但无护栏。

### 1.3 【重要·缺陷】`anchor.repository.ts` 把用户词当正则编译，双重缺陷
- 证据：`server/src/services/memory/anchor.repository.ts:181` `window.match(new RegExp(termLower, 'g'))`；`terms` 来自检索词（用户/模型输入），**未转义**，也**未过 `checkRegexPattern`**。
- 缺陷 A（正确性）：词里含 `(`、`[`、`*` 等元字符 → `new RegExp` 抛 `SyntaxError`，`makeSnippet` 无 try/catch，异常直穿到上层 → 一条带 `c++` 的查询就能让锚点写入失败。
- 缺陷 B（性能/安全）：词里含 `(a|aa)+` 类形状即成为 ReDoS 注入点；且该正则在 `for i += 50` 的滑窗循环里被 **重新构造 × O(n/50) × 词数** 次，放大常数极大。
- 修法：`indexOf` 统计（无需正则）或 `escapeRegExp(term)` + 只构造一次。

### 1.4 【建议·缺陷】上游错误规则的正则无闸
- 证据：`server/src/services/model-sync/model-sync.service.ts:579` `new RegExp(String(rule.match), 'i').test(errorText)`；`rule` 来自 `EolDetectionRule`（provider 配置/同步载荷），`errorText` 来自上游响应体。
- 两条路径都不可信：规则可写成灾难性模式，`errorText` 是外部可控长文本。同一 `checkRegexPattern` 闸未在此处使用。

### 1.5 【建议·契约】`sanitizeToolName('')` 静默产出 `'t'`
- 实测：`sanitizeToolName('')` → `'t'`（长度 1，末字符合法）。空名被「改名放行」而不是拒绝，注册表里出现 `t` 这种无法追溯来源的线上名。
- 影响：低（正常注册名非空），但违反「线上名可逆」的契约精神：从 `t` 无法回推 `''`。

（后续阶段追加）## 阶段 2 — HTTP 面 / 审批 / 维护 / 成本（合规·法务 / SRE / 成本优化师 / 运维）

**已核验无缺陷（记录以免重审）**
- `middlewares/management-guard.ts`：管理面**fail-closed** —— 配 `ADMIN_TOKEN` 则必须带 `X-Codelens-Admin-Token` 或 Bearer，`sha256 + timingSafeEqual` 比较（:52-55）；未配则只放行真实 TCP 回环，且显式不信任 `X-Forwarded-For`（:40-48）。MCP spawn / 插件注入 / 回滚 / 沙箱授权这些高危入口已不再裸奔。
- `middlewares/error-handler.ts:40-42`：未知错误只回 `服务内部错误 (name)`，不回上游体、不回密钥；SSE 已 flush 时改发 `event: error` 帧并恒带 `retryable:false`（:12-25）——「错误壳契约」成立。
- `controllers/health.controller.ts:1-5`：`getFatalStats().total > 0` 即 degraded，封住了「uncaughtException 之后健康面永远 ok」。
- `tools/builtin/test-run.tool.ts:255-261`：`total===0 || passed===0` 必须红（「未收集到任何用例（0/0）：无证据不等于通过」）——假绿已封。
- 降级可见性：`agent-loop.service.ts:615-619` 降级时 `emitMeta(iteration, 'native', reason)`，`session.degraded / degraded_reason` 落库（schema.ts:12-14）；且 `:1479-1483` 走 `attributeDegradation` 归因。产品/SRE 视角的「降级用户知不知道」已闭环。

### 2.1 【重要·合规】审批审计链没有「谁批的」
- 证据：`services/memory/approval.repository.ts:73-76` INSERT 列只有 `tool_call_id/status/decision/reason/mismatch…/expires_at/decided_at/created_at`；`:115-121` 决策写入是 `SET decision=?, reason=?, decided_at=?, status='decided'` —— **没有任何决策主体字段**（无 `decided_by` / 渠道 / 客户端 IP / UA）。
- 后果：desktop、Web、MCP 三条链路都能批准同一个高危调用，事后只能证明「某处批准过」，不能回答「谁批的」。这正是合规/法务维度要求的审批审计链完整性缺口。
- 修法（D2，建议）：`approvals` 增列 `decided_by`（`channel` + 主体标识，如 admin/device/session）、`decided_ip`、`decided_ua`；`decide()` 签名补 `actor`。

### 2.2 【建议·合规】保留策略会连带删掉审计证据
- 证据：`services/maintenance/db-maintenance.service.ts:63-68` —— `retentionDays>0` 时 `DELETE FROM sessions`（注释自述「级联删除 messages / tool_calls / approvals 等带 FK 的明细」），随后删 `agent_runs / agent_traces / judge_runs / judge_verdicts`。
- 冲突：保留策略本意是「少留用户数据」，实际把**审批与判决证据**一并抹掉；`retentionDays` 默认 0（不删）掩盖了这个设计冲突，一旦运维按合规要求开 30 天，审计链就按天消失。
- 修法（D2，建议）：审计三表（approvals / judge_verdicts / agent_runs）走独立 `AUDIT_RETENTION_DAYS`，且默认「保留骨架 + 脱敏正文」。

### 2.3 【建议·成本】token 用量无法按「渠道」归因，native↔react 成本对比做不出来
- 证据：`repositories/schema.ts:394-410` `agent_reviews` 有 `prompt_tokens/completion_tokens/latency_ms/provider/model`，**无 channel 列**；`tool_calls` 才有 `channel`（schema.ts:66）。`review.service.ts:185-200` 的 INSERT 也没有渠道。
- 后果：降级到 react 之后「贵了多少」只能靠人肉推算；「预算闸是否真拦」有 `checkTermination(budget, tokens)`（agent-loop.service.ts:570）兜底，但「为什么烧」缺渠道维度。
- 修法（D2，建议）：`agent_reviews` 增 `channel`，或在 run 结算里落 `native_tokens / react_tokens` 两列。

（后续阶段追加）## 阶段 3 — 测试面 / 架构面 / 客户端（测试工程师 / 架构师 / SRE / 产品设计师）

### 3.1 【阻塞·测试】`fs-write-json-escape-recovery.test.ts` 在**未改任何源码**时 2/18 红
- 实跑证据：`test.run tests/self-upgrade/fs-write-json-escape-recovery.test.ts` → `失败 2/18`；为排除「是我本轮改动带出来的」，我先把本轮对 `json-repair.ts` 的改动**临时回退**再跑，结果同样是 `失败 2/18`，回退后已恢复改动。
- 红的是两条 `expect(result.repaired).toBe(false)`：
  - `{"key" "value"}`（缺冒号）→ 实际 `ok:false, repaired:true`；
  - `{"a":`（严重截断）→ 实际 `ok:false, repaired:true`。
- 根因（契约分叉，不是纯 bug）：`repaired` 一字段两义 ——
  - 生产侧 `services/agent/call-resolver.ts:75/92/100` 把它当「**尝试过**自动修复」，用来区分文案「参数 JSON 自动修复失败」vs「上游返回的工具调用参数 JSON 不完整」；
  - 用例侧按「**修复成功**」解释。
- 影响：该文件在 `test:integration` 组（`package.json:20`），而 `test:acceptance` 会跑 `test:ci`（`package.json:21/27`）→ 验收必红。「红灯常驻」会让真回归淹没在噪音里（SRE 视角：故障信号信噪比被自己拉低）。
- 建议（需人裁决，二选一，不要两头糊）：① 生产加 `attempted` 字段、`repaired = ok && didRepair`，同步改 call-resolver 文案（D2）；② 保留生产语义、改用例口径（D4，必须人 promote）。

### 3.2 【重要·架构】ReDoS 闸只挂在 `code.search` 一处，其余 12 处 `new RegExp(` 无闸
- 全量扫描 `server/src` 的 `new RegExp(` 共 13 处；唯一调用 `checkRegexPattern` 的是 `tools/builtin/code-search.tool.ts:96`。
- 其中两处**输入不可信**：`services/memory/anchor.repository.ts:181`（用户检索词，未转义 —— 见阶段 1 的 1.3）、`services/model-sync/model-sync.service.ts:579`（provider 规则 + 上游错误体）。
- 架构结论：闸是「按调用点手挂」的，不是「按 API 收口」的 —— 谁新写一处 `new RegExp(用户输入)`，闸不会自动生效。建议把 `checkRegexPattern` 收口成 `compileUserRegExp(source, flags)`（D1 已提供 `escapeRegExp` 作为字面量侧工具），并让 lint/契约脚本禁止 `new RegExp(` 直接出现在 `src/tools|src/services`。

### 3.3 【已核验·安全】客户端无 XSS 面
- `client/src` 123 个文件对 `dangerouslySetInnerHTML|innerHTML|new Function|eval(` 命中 0（唯一 6 条命中是 `isStructuredEval/evalData` 之类变量名）。Markdown 渲染走组件而非 innerHTML。

### 3.4 【已核验·架构】收敛权与域权限确实在代码里，不在提示词里
- 收敛：`services/agent/convergence-detector.ts:97-99` 明写「失败轮 / 无信号轮不累加收敛计数」「threshold<=0 永不判收敛」，`agent-loop.service.ts:917` 自述「只读 RunState 相邻轮差异，模型自述不参与」。
- 域闸：`server/scripts/auto-adopt.ts:507-508` `checkDomain({files, trigger:'schedule', humanApproved:false})` —— 无人值守只放 D1；D2 以上/D4 判据层不自动采纳。这条与 AGENTS 的 D1/D4 约定一致。
- 缺口：闸在**离线脚本**里（`scripts/`，D4 人域），运行态没有对应校验；也就是说「模型在会话内直接改 D4 文件」不会被运行时拦住，只能靠事后审计。

### 3.5 UNEXEC（本轮未实测，不许当成通过）
- `tools/builtin/process-tree.ts` 的 `killProcessTree` 在 Windows 下「返回后进程是否真的没了」（需 `process.kill(pid,0)` 抛 ESRCH 才算死）—— 未跑。
- `services/judge/*`（`judge.service.ts` 45 KB、`red-team.ts`、`deep-assessor.ts`）只看目录与收敛判据，未逐文件审；「红队说无异议即收敛」的裁决路径未验证。
- `test:acceptance` 全量（162 文件级）未跑：本轮只跑单文件；**UNEXEC**。
- 端到端 `scripts/e2e.sh` 未跑：**UNEXEC**。

（后续追加：精炼与重构落盘清单）## 阶段 4 — 精炼与重构落盘（只动 D1：`src/tools/`、`src/utils/`）

### 4.1 `server/src/utils/regex-safety.ts`（162 → 240 行）
- 新增 `hasAmbiguousAlternation(pattern)`：组树扫描（`collectGroups` 记 open/close/parent/是否被无界量词修饰）→ 自外向内传播「无界上下文」→ 对处于该上下文的组按顶层 `|` 切分支（`splitTopLevelAlternatives`）→ 去尾随量词（`stripTrailingQuantifier`）→ 两两比对「相等 / 互为前缀」（`hasPrefixOverlappingAlternatives`）。
- 新增 `escapeRegExp(input)`：给「用户词当字面量」的场景一个共享转义函数（对应 1.3 的正确修法）。
- `checkRegexPattern` 在既有嵌套闸之后加一道「重叠分支」闸；**互不为前缀的分支照常放行**，避免误杀。
- 文件头第 3 条从「不做重叠分支判定 + bash 靠 maxResults 兜底」改写为「前缀重叠在无界上下文内拒」，并写明原兜底理由为何不成立。
- 尾部补「测试运行备注（NEW17）」：目的 / 运行方式 / 预期 / 两条回归信号。

### 4.2 `server/src/tools/builtin/expression-parser.ts`（333 → 350 行）
- 科学计数法：`1e3`=1000、`1.5e-3`=0.0015、`101e3`(base2)=40；`1e309`→`RESULT_NOT_FINITE`；`1e`→`INVALID_NUMBER`；**base ≥ 15 不启用**（`1e3` 在 base16 仍是 483，e 是数字）。
- 词法修正：指数符号 `+/-` 只在 `e/E` 之后并入同一字面量 —— 否则 `1e-3` 会被切成 `1e` + `-3`（本轮实测踩到并修掉）。
- 诊断文案：`2(3)` 仍报 `UNKNOWN_FUNCTION`（语义不变），但 message 变成「"2" 是数字而不是函数名；隐式乘法不被支持，请写成 2*(」。
- 不动 `-2^2 = 4` 的既有语法约定（文件头 `factor := unary ('^' factor)?` 已明写），并在备注里说明「这是约定，不是缺陷」。
- 尾部补「测试运行备注（NEW17）」。

### 4.3 `server/src/utils/json-repair.ts`（299 → 320 行）
- `fixTrailingCommas` 增加「连续逗号」分支：`{"a":1,,}` → `{"a":1}`、`[1,,2]` → `[1,2]`、`{"a":[,]}` → `{"a":[]}`；字符串内 `x,,y` 不动（实测 `repaired:false`）。
- 尾部补「测试运行备注（NEW17）」。
- **未动** `repaired` 字段语义（见 3.1 的契约分叉，属人裁决项；私自改会让 call-resolver 的「自动修复失败」文案退化成「不完整」）。

### 4.4 只出建议、不落盘的补丁（越 D1 域，需人批）
1. `services/memory/anchor.repository.ts:181`：
   ```diff
   - const matches = (window.match(new RegExp(termLower, 'g')) ?? []).length;
   + const needle = termLower;           // 字面量检索，不走正则
   + const matches = needle === '' ? 0 : window.split(needle).length - 1;
   ```
   或用 `import { escapeRegExp } from '../../utils/regex-safety.js'` + `new RegExp(escapeRegExp(termLower), 'g')`（并在循环外预编译）。
2. `services/model-sync/model-sync.service.ts:579`：命中 `pattern === 'regex'` 前先 `checkRegexPattern(String(rule.match))`，不通过则按 `contains` 降级或直接判规则无效（fail-closed）。
3. `services/memory/approval.repository.ts`：`approvals` 增 `decided_by / decided_ip / decided_ua`，`decide(id, decision, reason, actor)` 落主体（对应 2.1）。
4. `repositories/schema.ts` `agent_reviews` 增 `channel`（对应 2.3）。
5. `server/package.json:4-7`：`verify` 从 `["typecheck","test"]` 抬到与 `test:acceptance` 同口径（对应 0.1）——**这次不许再抬 file-size ceiling**，只加闸不放松。

### 4.5 验证矩阵（本轮实跑，逐条可复核）
| 命令 | 结果 |
|---|---|
| `type_check root=server` | 0 error（改动前、改动后各一次，均干净） |
| `test_run tests/expression-parser.test.ts` | 9/9 通过 |
| `test_run tests/self-upgrade/code-search.test.ts` | 29/29 通过（regex 闸改动未打破检索行为） |
| `test_run tests/self-upgrade/json-repair-truncated-trailing-comma.test.ts` | 4/4 通过 |
| `test_run tests/self-upgrade/fs-write-json-escape-recovery.test.ts` | **2/18 失败（改动前即如此，已用「临时回退」证明与本轮无关）** |
| node 直跑 `regex-safety` 14 例探针 | NEW14 的 6 例口径不变；NEW17 新增 4 例 REJECT、2 例 ok |
| node 直跑 `expression-parser` 11 例探针 | 1e3/1.5e-3/101e3(base2)/1e309/1e/2(3)/base16 全部符合预期 |
| node 直跑 `json-repair` 6 例探针 | 前 3 例修复成功，字符串内 `,,` 不动 |
| `test:acceptance` 全量 | **UNEXEC**（未跑；且按 3.1 会红） |
| `scripts/e2e.sh` | **UNEXEC** |
| `process-tree` kill 彻底性实测 | **UNEXEC** |

### 4.6 本轮没有做、也不该由我做
- D2（services/repositories/controllers）的任何写入：`anchor.repository`、`model-sync`、`approval.repository`、`schema.ts` 全部只给补丁文本。
- D4（`tests/`、`scripts/`、`judge/`、`rsi/`、`eval/`、`self-upgrade/`）的任何写入：3.1 的红灯只能人裁决。
- `.self-upgrade/baseline.json` 未重锚（没有 D4 改动，不需要）。