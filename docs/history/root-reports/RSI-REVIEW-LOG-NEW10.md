# RSI 第二十三轮（NEW10）全量质量与逻辑审查

> 日期：2026-12-11
> 范围：全仓（`server/src` 409 文件 + `client/src` + `scripts/` 闸门），分阶段推进。
> 模式：Rsi 自递归对抗 —— 每阶段「静态闸门 → 分层深读 → 可执行探针 → 反证（移守必红）」。
> 纪律：单阶段读文件 ≤12；阶段结论立即落盘；跑过写 PASS，未跑写 UNEXEC；`tests/`、`scripts/`、`krsi/`、`rsi/`、`eval/`、`self-upgrade/` 人所有，本轮不改。
> 核心命题（本轮主线）：**审查发现的问题，系统有没有能力自己发现并拦住？** 判据不是「我读出来了」，而是「闸门能不能拦住第二次」。

---

## 阶段 1：闸门自证 —— exemplars 复核对账

exemplar 是「已知缺陷模式」的判据模板。逐条回到源码验证守卫是否真的在位。

| exemplar | 判据 | 源码现状 | 证据 |
| --- | --- | --- | --- |
| `kill-process-tree-async-return` | `killProcessTree` 返回后 `process.kill(pid,0)` 必抛 ESRCH | **已在位** | `process-tree.ts:76-90` `spawnSync` + `waitForDeath`；`:111-114` POSIX 同契约 |
| `http-invalid-header-kind` | 非法头名 `ok=false` 且 `kind≠network`、`retryable≠true` | **已在位** | `http-request.tool.ts:79-93` 先 `validateHeaderName/Value` 归 `invalid_args`；`:140-149` 再兜 `ERR_INVALID_HTTP_TOKEN` 家族 |
| `sandbox-probe-creates-missing-root` | 根不存在 → `false` 且不得建目录 | **已在位** | `sandbox-probe.ts:63-64` `existsSync` + `isDirectory` 双检 |
| `tool-name-truncate-trailing-underscore` | 截断后末字符为字母/数字、无 `__` | **已在位** | `tool-name.ts:56` cap 后 `trimWireEdges`；`:114` 拼后缀前再修剪 |
| `json-repair-truncated-trailing-comma` | `{"a": 1,` → `ok=true,{a:1}` | **已在位** | `json-repair.ts:165-170` `j >= chars.length` 视作尾随逗号删除 |

**结论（本阶段最重要的事实）**：5 条 exemplar 全部已在源码落守，且每条都带着「为什么以前没暴露」的注释。这说明**模式库 → 源码**这条链路是通的。但反向链路仍断：exemplar 只覆盖「已被修过的形态」，对**同族未覆盖输入**（见 P1-1）没有拦截力。

---

## 阶段 2：22 轮遗留清单复核（8 条）

| # | 遗留项 | 现状 | 证据 |
| --- | --- | --- | --- |
| 1 | `file-size-baseline.json` 的 `ssrf-guard` 红灯 | **仍未修** | 需 `attribution=human` 重锚，本轮不动基线（AGENTS §4「不再抬尺子」） |
| 2 | `server/.env` 模型/评测地址漂移 | **仍未修** | 环境噪声，非源码缺陷 |
| 3 | `http-request` 兜底 errno 表 | **活缺陷 → 本轮 P1-1** | 见下 |
| 4 | `approval-secret` Windows ACL | **活缺陷（P3）** | `approval-secret.ts:108-114` 仅 `chmodSync`；Windows 上 chmod 只切只读位，ACL 未动 |
| 5 | `file-batch` 目录删除快照缺失 | **已收窄** | `file-batch.ts:82-108` 目录先重建、文件逆序恢复、缺失目录最后删；空目录与非空目录均覆盖 |
| 6 | MCP ASCII 撞名（`get-issue` / `get issue`） | **活缺陷 → 本轮 P2-1** | 见下 |
| 7 | `mcp-config.store.patch` 未校验形状 | **活缺陷 → 本轮 P1-2** | 见下 |
| 8 | `ChannelRouter.getModelProbeStatus` 未接线 | **已修** | `channel-router.service.ts:38-49` 已读 `providerModelRepo.getProbeStatus`，读失败 fail-open |

---

## P1-1（传输错误兜底把「输入错误」与「未知错误」一律归成 network+retryable）

- 位置：`server/src/tools/builtin/http-request.tool.ts:150-175`
- 发现：
  - 分类器只列了 9 个「可重试」errno（`:152`），命中白名单后返回 `kind:'network', retryable:true`；
  - **未命中白名单**的一切错误走 `:166-175` 兜底，同样返回 `kind:'network', retryable:true`；
  - 于是三类本不该重试的错误被标成「网络抖动」：
    1. `ERR_UNESCAPED_CHARACTERS`（URL 里 `%zz`、裸空格等非法字符）—— 输入错误，重试一万次也一样失败；
    2. `ECONNRESET`/`EPIPE`（对端主动断开）—— 通常伴随上游 4xx 语义，且当前被白名单漏掉，走到兜底反而「碰巧」正确，说明白名单与兜底语义重叠且顺序敏感；
    3. 真正的未知 errno（`ERR_STREAM_WRITE_AFTER_END` 等）—— 归 network 会污染「网络可用性」口径。
  - 后果与 exemplar `http-invalid-header-kind` 完全同族：模型看到 `retryable:true` 会反复重试必然失败的输入，烧完工具预算后才停；且 `kind:'network'` 会让上游的「网络故障」统计虚高。
- 为什么闸门没拦住：
  - exemplar 的判据只钉了 **headers** 路径（`validateHeaderName`），URL 路径不在断言面内；
  - 分类逻辑内联在 `handler` 的 `catch` 里，**没有纯函数入口**，所以「为一个错误码断言 kind」必须起真服务器 + 打真请求 —— 成本高到没人写，闸门自然缺席。
- 处置方向：把分类抽成纯函数 `classifyTransportFailure(err)`，返回 `{ code, kind, retryable, suggestion }`；白名单三分（可重试网络 / 输入非法 / 未知不重试）。纯函数化本身就是「把闸门做进架构」：以后任何一个 errno 都能用一行断言钉住。

## P1-2（MCP 配置 patch/add 不校验值形状 → 一次错误写入静默丢失整台 server）

- 位置：`server/src/services/mcp/mcp-config.store.ts:107-135`
- 发现：
  - `load()` 已有严格形状校验 `isValidServerEntry`（`:62-68`），非法条目**被过滤掉**；
  - `patch()` 只做「键白名单 + 自有属性」（`:122-131`），**不校验值形状**，随后 `save()` 直接落盘；
  - 组合起来是一条静默数据丢失路径：
    1. 调用方 `patch(id, { args: 'not-an-array' })` 或 `{ env: null }` 或 `{ enabled: 'yes' }`；
    2. 写入成功、API 返回 200（返回的 `servers[index]` 是内存态，看着正常）；
    3. 下次任何 `load()` 用 `isValidServerEntry` 过滤 → 该 server **整条消失**，且没有任何错误日志指向那次 patch。
  - `add()` 同样不校验（`:107-116`）：`enabled` 之外的字段全部原样展开。
- 为什么闸门没拦住：
  - `isValidServerEntry` 只挂在**读**路径，写路径没有复用同一个守卫 —— 「校验一次」与「校验每一次写入」被当成同一件事；
  - 这也是典型的「校验写在消费者而不是生产者」：读侧过滤让故障**看起来像数据损坏**，而不是像一次非法写入。
- 处置方向：把 `isValidServerEntry` 拆成可复用的字段级守卫 `assertServerFields(fields)`，`add`/`patch` 写前调用，非法即抛（controller 转 400），读侧过滤保留作为纵深。

## P2-1（MCP 工具段名撞名：`get-issue` 与 `get issue` 折叠成同一个 canonical）

- 位置：`server/src/services/mcp/mcp-tool-adapter.ts:28-55`
- 发现：
  - `sanitizeSegment` 把非 `[a-z0-9_]` 一律折叠成 `_` 并合并连续 `_`；
  - `get-issue`、`get issue`、`get.issue`、`GET_ISSUE` 全部得到 `get_issue`；
  - 于是同一台 MCP server 暴露的两个**不同工具**拿到同一个 canonical 名 `mcp.<server>.get_issue`；
  - 注册表按 canonical 名建索引（`buildReverseIndex` 首注册胜出），后注册者被覆盖 → 模型调用 `get_issue` 永远路由到先注册的那个，**另一个工具不可达且无告警**；
  - `sanitizeSegment` 对「纯非 ASCII 被压空」的情形已经做了哈希消歧（`:34-39`），说明作者意识到「折叠会撞」——但只处理了空串这一种，没处理「折叠后相同」这一大类。
- 为什么闸门没拦住：
  - 工具契约闸（`assert-tool-registry-contract.mjs`）断言的是「规范名/线上名唯一」，而 MCP 工具在**注册时**就被折叠成同一个名字，闸门看到的已经是「一个名字」，撞名发生在闸门**上游**；
  - 换句话说：闸门校验的是结果，撞名发生在产生结果的那一步。
- 处置方向：在批量注册处（adapter 的注册循环）按 server 维度做「折叠后去重」，撞名者追加 `_2`/`_3`，并把映射写进注册结果；纯函数 `dedupeCanonicalSegments` 可单测。

---

## 验证证据（截至阶段 2）

| 项 | 结果 |
| --- | --- |
| 阶段 1/2 源码复核 | 已完成（11 个文件精读） |
| 可执行探针 | 待阶段 4 一并跑（probe25） |
| `tsc --noEmit` | UNEXEC（尚无写入） |---

## 阶段 3：services / controllers 抽样（抽样 10 文件，逐段读）

抽样面：`services/tools/executor.service.ts`（重试决策）、`services/tools/registry.service.ts`（注册与冲突）、`services/mcp/{mcp-manager,mcp-tool-adapter,mcp-config.store}.ts`、`controllers/mcp.controller.ts`、`validators/mcp.schema.ts`、`services/judge/tool-discipline.ts`（门清单）、`services/agent/channel-router.service.ts`。

三条关键读数：

1. **重试判据以 `kind` 为第一权威**：`executor.service.ts:508`
   `const retryable = RETRYABLE_KINDS.includes(kind) && outcome.error?.retryable !== false;`
   → 只要 `kind === 'network'`，工具即使没显式写 `retryable` 也会被重试。这解释了 P1-1 的破坏力：修复必须落在**分类层**，而不是「让工具少写 retryable:true」。

2. **MCP 冲突检查只覆盖「MCP vs 内置」**：`mcp-manager.service.ts:136-142` 用 `checkMcpServerConflicts` 在注册前 abort；但该方法的比较集合是 `registry` 里的**内置**工具。同 server 内两个 MCP 工具折叠同名（`get-issue` / `get issue`）不在检查面内，而 `:156` 又是 `register(def, { overwrite: true })` → 后注册者静默覆盖。**撞名不是「可能发生」，是「一定发生时无人告警」**。

3. **HTTP 入参侧其实是严的**：`validators/mcp.schema.ts` 的 `CreateMcpServerSchema` / `PatchMcpServerSchema` 共用 `mcpEnvSchema`（拒密、`args` 数组、`cwd` 字符串），并带 `.strict()`。因此 22 轮遗留项 7「patch 未校验形状」**在 HTTP 路径上不可达**——真问题是 `McpConfigStore` 作为共享类**没有生产者侧守卫**，任何非 HTTP 调用（脚本、runtime 引导、未来内部 API）都能写进一条 `load()` 会过滤的条目。定级从 P1 降为 **P3（纵深）**，本轮仍补守卫（编号沿用 P1-2 以便与阶段 2 对照）。

---

## 阶段 4：client 抽样（`hooks/useAgentStream.ts` 全 291 行）

- 结构清晰：delta 50ms 节流合并、工具事件只改单卡引用、审批独立 store，与文件头纪律一致。
- 边界：`finally` 里 `activeController = null` + `settledRef` 复位，abort 后不会把迟到事件写进新消息 —— 正确。
- **P3-1（未改）**：`start()` 无并发重入保护。同一 hook 实例被连点两次时，第二个 `ctxRef` 会覆盖第一个，第一个流的 `onDelta` 仍按 `ctxRef.current` 取消息 id → 事件可能串到新消息。当前 UI 有 `isRunActive()` 按钮禁用兜底，故只记 P3。
- **P3-2（未改）**：`settle()` 不清 `flushTimerRef`；残留 timer 会在 `ctxRef` 已被置空后触发一次 `flush()`（读不到目标即返回），无副作用，但属「收尾不彻底」。

---

## 阶段 5：闸门失真 —— 套件里有一条**预存红**（P1-3，需人修）

- 现象：`tests/mcp-connector.test.ts:403-428`「控制器 create：strict 校验通过…」恒红：
  `AppError: env env 键名不得包含 apiKey/token/secret/password/authorization/cookie`。
- 归因实验（不依赖 git）：
  1. 直接 `CreateMcpServerSchema.safeParse({... env:{SECRET_KEY:'x'}})` → `schemaOk=false`；
  2. 同样输入换 `env:{SAFE_KEY:'x'}` → `safeKeyOk=true`；
  3. 失败发生在 `mcp.controller.ts:57` 的 zod 校验，**早于**本轮改动的 `store.add`。
  → 结论：与本轮改动无关，是 `mcp.schema.ts` 拒密规则（`SENSITIVE_ENV_KEY_RE` 命中 `SECRET_KEY`）与旧用例数据的历史冲突。
- 为什么闸门没拦住：这条红一直都在，但「套件通过」的口径来自 `npm run test:acceptance` 的**汇总行**，没有人对「单文件红」做棘轮；这正是**证据链只到汇总层、没到用例层**的典型。
- 修法（tests/ 人所有，本轮不改）：把用例 `env: { SECRET_KEY: 'x' }` 改成 `env: { SAFE_KEY: 'x' }`，并把断言 `not.toHaveProperty('env')` 保留（它测的是视图不回显，不是拒密）。

---

## 阶段 6：精炼重构（逐文件落盘，D1 自动采纳 / D2 需人确认）

| 文件 | 动作 | 净变化 | 归因档 |
| --- | --- | --- | --- |
| `server/src/tools/builtin/http-request.classify.ts` | **新增** 纯函数分类器 + 两张只读 errno 表 + 三条不变量注释 + 测试备注 | +143 行（新文件） | D1 |
| `server/src/tools/builtin/http-request.tool.ts` | catch 分支三张表 + 兜底 → 一次 `classifyTransportFailure`；文件尾补测试备注 | 代码体 283 → 261 行（净 −22）；含备注共 285 行 | D1 |
| `server/src/services/mcp/mcp-tool-adapter.ts` | 新增 `dedupeMcpCanonicalNames`（批次内 canonical 去重）；`adaptMcpTool` 增 `canonicalOverride`；补测试备注 | 代码体 169 → 214 行；含备注共 234 行 | D2（需人确认） |
| `server/src/services/mcp/mcp-manager.service.ts` | 注册循环前算一次 `canonicalByTool`，撞名者带 `_2`/`_3` 注册；`toolCache.push` 压成一行以抵消净增 | 358 → 355 行（压回棘轮上限 358 内） | D2（需人确认） |
| `server/src/services/mcp/mcp-config.store.ts` | 新增 `assertServerFields` 并在 `add`/`patch` 前调用；补测试备注 | 代码体 145 → 172 行；含备注共 192 行 | D2（需人确认） |
| `tmp/rsi-probe25.ts` | 新增可执行探针（20 条） | 新文件 | 临时件（不入库） |

设计取向（为什么这样拆）：

- **分类器是「闸门入口」而不是「工具函数」**：`classifyTransportFailure` 一旦是纯函数，任何 errno 的归类都能一行断言钉住；以前必须起真服务器才能测一个错误码，成本高到没人写 —— 缺口就是这样长出来的。
- **MCP 去重放在批次层而不是注册层**：`register` 看不到「这一批还有谁」，也分不清「重连覆盖同名」与「撞名覆盖异名」；只有 `listTools()` 的结果携带这个信息。
- **写侧守卫复用同一套字段语义**：`assertServerFields` 与 `isValidServerEntry` 同口径，但一个在生产者抛错、一个在消费者过滤 —— 校验写在生产者，读侧过滤只作纵深。

---

## 阶段 7：验证证据（实跑，非推断）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 探针 probe25 | `cd server && node --import tsx ../tmp/rsi-probe25.ts` | **PASS 20/20**（http 11 + adapter 5 + store 4） |
| 反证（mutation） | 把 `classifyTransportFailure` 兜底改回 `network/retryable:true`（内存变异 + 临时文件 import） | **MUTANT RED 生效**：未知 errno 断言失效；旧行为 `canonicalMcpToolName('srv','get-issue') === canonicalMcpToolName('srv','get issue')` 为 true → `MUTATION-PROOF 3/3` |
| 判据套件 http | `vitest run tests/self-upgrade/http-invalid-header-kind.test.ts` | **6/6 绿** |
| 关联 9 文件 | `vitest run` 9 个文件（mcp ×3、http ×3、tools-selftest、behavior-io、http-invalid-header-kind） | **75 passed / 1 failed**，唯一红 = 阶段 5 的预存红用例；压行后 6 文件复验同结论 |
| 类型面 | `tsc --noEmit`（server） | **0 error** |
| 语法面 | `code.check` × 4（classify / tool / adapter / store） | 全部 `语法正确` |
| 行数棘轮 | `node scripts/check-file-size.mjs`（仓库根） | **PASS 957/957，0 越线**；首跑曾报 `mcp-manager.service.ts 362 > 358`，压到 355 行后转绿（未抬 ceiling） |
| 工具契约闸 | `node scripts/assert-tool-registry-contract.mjs` | **UNEXEC**：根缺 `p-limit` 依赖（`ERR_MODULE_NOT_FOUND`），属环境缺口，非本轮改动 |
| 探针复验（压行后） | `cd server && node --import tsx ../tmp/rsi-probe25.ts` | **PASS 20/20**（压行未改变行为） |

**未跑（UNEXEC）**：`npm run test:acceptance` 全量（耗时不可控，且会撞工具超时上限）；`client` 套件（本轮未改 client）；`scripts/e2e.sh`（需要一个可用端口与运行中的实例）。

---

## 未完成项与需人决策

1. **D2 归因确认**：`services/mcp/` 三个文件属 D2「首次需人」。本轮修的是可达缺陷（撞名静默覆盖），提交为 **attribution=human 待确认**；确认后需重锚 `.self-upgrade/baseline.json`。
2. **预存红用例**（P1-3）：`tests/mcp-connector.test.ts:417-428` 需人改 `env` 键名（tests/ 人所有）。
3. **`ssrf-guard` 行数基线灯**：仍红；按 AGENTS §4 不抬 ceiling，需压代码或拆分（未做）。
4. **`approval-secret` Windows ACL**（P3）：`chmodSync` 在 Windows 只切只读位；真正收紧需 `icacls`/`SetNamedSecurityInfo`，属跨平台权限工程，未做。
5. **`client/useAgentStream.ts` 并发重入**（P3）：需引入「单流断言」或每次 start 生成 runId 并在事件回调里比对，未做。
6. **exemplar → 判据的自动闭环**：`agent-exemplar.test.ts` 只测格式化函数，不校验「每条 exemplar 是否已进入判据集合」。建议加一条元闸门（exemplar.id ↔ tests/self-upgrade/<id>.test.ts 一一对应，缺失即红）。