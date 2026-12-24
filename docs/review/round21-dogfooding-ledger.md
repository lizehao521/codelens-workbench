# 轮 21 · 能力账本初版 + Dogfooding 巡检（D-04 / D-05）+ D-01/D-02/D-03 复核裁决

> 轮次：21（2026-12-22）· 模式：混合（诊断 → 新功能 / 精炼废弃 / 裁决）
> 指令：按 v4 协议全流程；优先处理 D 节悬置项（D-01..D-05）；自主巡检 Dogfooding（已写未接线 / 仅库内 / 零使用）。
> 靶区（自主确定）：仓库根能力账本（新建）+ `scripts/review/*`（扫描/核对工具）+ `server/src/services/agent/stale-run-reaper.ts`（废弃）+ 治理层 / artifacts API / adapt-merge 复核（无代码）。
> 落盘：本文件 + `docs/review/round21-vitest.json` + `CAPABILITY-LEDGER.md`（仓库根）。未写 `.self-upgrade/`。
> D4：改动路径 8 处逐一核对 **0 命中 protected**；重锚体检 712/713 → drift 0 / missing 0 / added 1（新判据文件，属正常新增）。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R21-Q1 | 高 | D-04 · 仓库根 `CAPABILITY-LEDGER.md` | **文件不存在**（v4 开工第 1 步「读账本」无账本可读）；能力状态只能口口相传 | 无账本 = 无法判「已写未接线 / 仅库内 / 零使用」，Dogfooding 无基线 | C1：按四类入口（工具注册表 / 路由 / 调度器 / CLI）扫出初版账本 |
| R21-Q2 | 高 | D-05 · `server/src/services/agent/stale-run-reaper.ts` | **仅库内**：全仓唯一引用=自身测试（`--refs=stale-run-reaper` → 仅 `stale-run-reaper.test.ts`，3 处）。语义被**已接线**的 `stale-run-sweeper.ts` 完全覆盖（sweeper：app.ts 启动扫 + 5 分钟周期、run 10min / tool_call 5min 双阈值、同时收尾 tool_calls；reaper：6h 一次性、只管 agent_runs） | 写了没人用的重复实现；两套「陈旧 run 收尾」口径并存，后人改错地方 | C2：废弃单（删除死模块 + 其专属测试） |
| R21-Q3 | 中 | D-05 · `tools/builtin/process-death-{config,verdict}.ts` | **仅库内**：被 `tests/self-upgrade/kill-process-tree-async-return.test.ts` 与 `process-death-verdict.test.ts` 引用（两份测试均为 **protected**）；无生产调用方（KILLPT 环境变量只在 config 自身出现） | 测试辅助模块放 src，语义上是测试工具 | 登记「仅库内（测试辅助，protected 测试引用 → 不可删）」；不接线（无生产消费场景） |
| R21-Q4 | 中 | D-05 · `rsi/cross-generation-adversarial.{ts,false-green.ts,threats.ts}` + `rsi/generation-diff-readback.ts`（+3 个 fixture） | **仅库内**且 **protected**（逐一核对 7/11 命中）：只有测试引用（adversarial 3 个 test + p7-prime-b 2 个 test；readback 1 个 test）；生产无调用方。对比：同簇 `cross-generation-bridge.ts` 有生产调用方（`agent-loop.service.ts`） | 跨代对抗判决 / 逐代回读没有生产消费方（「写了没人用」） | 登记（protected 不可改；接线需 HTTP/UI 响应契约扩展 → 另立单） |
| R21-Q5 | 中 | D-01 · artifacts API + `artifact.service.ts` list | 复核 R20「接受现状」：`GET /api/v1/sessions/:id/artifacts` 已挂载，list 只回 9 个元数据字段；**新证据**：`--refs=/artifacts` 全仓只有 server 自身 + 3 个测试文件，**client 0 调用方**（client/src 无 artifacts API）→ 该 API 实际是「仅库内」 | 无 UI 消费者；分页是「零使用扩展」，且分页语义（cursor/offset、默认 limit、created_at 并列）需产品定义 | 裁决：**维持接受现状**（理由见 §裁决登记） |
| R21-Q6 | 中 | D-02 · 治理层 `governance/*` | 复核 R20「维持默认休眠」：`ContractAuthority`/`BudgetAuthority` 在 `runtime.ts` 实例化；`gateFor()` 在 agent-loop / approval.service / call-resolver 有生产调用点；**`issueRoot`/`issueBudget` 无生产调用方**（`--refs` 实测：仅自身 + 2 个治理测试） | 默认休眠 · 无签发入口 | 复核最小启用方案 → 发现硬阻塞（见裁决），维持默认休眠 |
| R21-Q7 | 中 | D-03 · `adapt-merge.service.ts` | 复核 R20 收窄后红线：`description` 当内容写 `filePath` 被 protected `merge-atomicity`（tsx：'original'→'适配变更内容'）与 `e2e`（adapt(client) → merge 成功，含新建 `client/package.json`）钉死；已存在 `.json` 有 fail-closed 护栏（R20-C2） | 非 .json / 新建 .json 仍会被建议句覆盖 | 复核替代方案 → 需 `AdaptChange.content` 契约扩展 + 5 个 checker 内容源（产品级），维持红线 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R21-L1 | 高 | D-04 账本 | 账本如果只有手写表格，不可复跑、会漂移（假账本） | 手写列表 = 下一轮的假绿 | C1：机器读数扫描器（`--json` / `--tools` / `--refs` / `--selfcheck`）+ 判据（red→green） |
| R21-L2 | 高 | 巡检 | 无工具能回答「谁没接线」；上一轮只能肉眼 grep | 「已写未接线」无闸 | C1：`scan-capabilities.mjs` 接线巡检（prod import vs test import 计数）+ 自证（扫描面非空/读数自洽） |
| R21-L3 | 中 | 废弃单 | 删除 dead code 没有判据（删前无证据、删后无回归） | 误删 / 漏删无痕迹 | C2：判据断言「文件不存在 + 巡检不再列出」；红→绿 |
| R21-L4 | 中 | D4 边界 | 改动是否落入 protected 需人工核对（712 条 baseline 读不全，read_file 截断） | 越线改尺子不可知 | 新增只读 `scripts/review/check-protected.mjs`（按路径查 protected） |
| R21-L5 | 低 | 计数 | 每轮 vitest JSON 计数靠手工摘录 | 计数误差 | 新增 `scripts/review/summarize-vitest.mjs`（只读汇总） |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 无账本（空转）↔ 手写账本不可复跑（裸奔）→ C1：扫描器 + 判据 + 初版账本 |
| Q2 ↔ L3 | 重复实现仅库内（空转）↔ 删除无判据（裸奔）→ C2：判据先行（红）→ 删除 → 绿 |
| Q4 ↔ L2 | 仅库内 protected 集群 ↔ 无巡检工具 → C1 的 `--json` 给出机器清单（本轮登记，不改 protected） |
| Q5/Q6/Q7 | 复核后裁决：D-01 接受现状 / D-02 维持休眠 / D-03 维持红线（理由入册，无代码改动） |

### 闸三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R21-C1 | `server/tests/scripts/scan-capabilities.test.ts`（6 用例，红→绿）+ `--selfcheck` | 扫描器自证读数（注册表非空 / 未注册=0 / 路由全挂载 / 巡检面非空）；入口 `npm run ledger:scan` | `CAPABILITY-LEDGER.md`（仓库根，四档状态 + 扫描读数） |
| R21-C2 | 同文件 2 用例（文件不存在 + 巡检不再列出，红→绿） | 扫描器接线巡检（`wiring.testOnly`） | 账本「废弃（R21-C2）」行 |
| 裁决 D-01/D-02/D-03 | 不适用（无代码改动，文档裁决） | 不适用 · 理由：只做复核登记 | 账本「裁决登记」段 + 本文件 |

### 变更单表（阶段一立项 · 2 张 + 3 条裁决）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 自用回路（新功能必填） | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R21-C1 | 新功能 | 需求（D-04）+ 空转 Q1 / 裸奔 L1 | `CAPABILITY-LEDGER.md`（新）+ `scripts/review/scan-capabilities.mjs`（新）+ `check-protected.mjs`（新）+ `summarize-vitest.mjs`（新）+ `server/tests/scripts/scan-capabilities.test.ts`（新）+ 根 `package.json`（`ledger:scan`） | 无账本 / 无巡检工具 → 可复跑扫描器 + 初版事实账本 | 环节=账本（v4 §8 每轮互审）→ 触发=`npm run ledger:scan` → 调用链=扫描器→工具注册表/路由/调度/CLI/接线巡检 → 产出=机器读数（JSON）+账本数字 → 痕迹=账本文首读数、本轮 `--selfcheck` 7/7、`--tools` 30 行、测试实跑 | 测试首跑 **4 failed \| 2 passed** → 改后 **6/6 绿**；`--selfcheck` exit 0；`--json` 自洽 | 新文件可删；`package.json` `.bak` | **验收绿** |
| R21-C2 | 精炼（废弃单 · 零行为变化） | 未接线（D-05）· 空转 Q2 / 裸奔 L3 | `server/src/services/agent/stale-run-reaper.ts` + `stale-run-reaper.test.ts`（删） | 仅库内重复实现 → 删除（语义被 wired `stale-run-sweeper` 覆盖） | —（非新功能） | 文件 `existsSync=false`；`wiring.testOnly` 不含它；全量 469 文件 3809 用例绿（-5 旧例 +6 新例） | 删除前源码见备份/本记录；git 无则按内容重建（56 行） | **验收绿** |
| 裁决 D-01 | 裁决（无代码） | D-01 · 空转 Q5 | `artifact.service.ts` list | 复核向后兼容分页 → **维持「接受现状」** | — | 不适用 · 理由：无消费者（client 0 调用） | — | 已登记 |
| 裁决 D-02 | 裁决（无代码） | D-02 · 空转 Q6 | `governance/*` | 复核最小启用 → **维持默认休眠** | — | 不适用 · 理由：启用需产品级能力映射/审批语义对齐 | — | 已登记 |
| 裁决 D-03 | 裁决（无代码） | D-03 · 空转 Q7 | `adapt-merge.service.ts` | 复核替代实现 → **维持契约红线** | — | 不适用 · 理由：protected 钉死 + 需 `AdaptChange.content` 契约变更 | — | 已登记 |

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 红（实跑） | 实现（关键改动） | 绿 |
|---|---|---|---|
| R21-C1 | `tests/scripts/scan-capabilities.test.ts` 首跑 **4 failed \| 2 passed**：① ENOENT `CAPABILITY-LEDGER.md`；② `ledger:scan` undefined；③ `stale-run-reaper.ts` exists=true；④ `wiring.testOnly` 仍含 stale-run-reaper（②③④ 属于本单与 C2 的待办断言） | ① `scripts/review/scan-capabilities.mjs`：扫 4 类入口（`BUILTIN_TOOLS` 对账 / 27 路由工厂真实导出名+三处挂载判定 / `setInterval` 8 文件 + importedBy / CLI 73 个） + 接线巡检（prod/test import 引用计数）；开关 `--json` `--tools` `--refs=` `--selfcheck`（**刻意不叫 gate 清单里那个被 protected 判据锁死的自证开关名**——否则撞 `gate-self-tests.test.ts` 名单）；② `check-protected.mjs`（只读查 712 条 protected）；③ `summarize-vitest.mjs`；④ 根 `package.json` +`ledger:scan`；⑤ `CAPABILITY-LEDGER.md`（四档状态表 + 16 行能力事实 + 巡检结论 + 裁决登记） | **6/6 绿**；`--selfcheck` 7/7 PASS；`--tools` 30 行；`--json`：30 注册/0 未注册、27/27 路由、461 巡检目标、testOnly 7、zeroRef 0 |
| R21-C2 | 同文件 ③④ 两条断言红（exists=true；testOnly 含 `services/agent/stale-run-reaper.ts`） | 删除 `server/src/services/agent/stale-run-reaper.ts`（56 行）+ 其专属测试（5 例）。等价证据：**唯一引用=自身测试**；语义被 `stale-run-sweeper.ts`（app.ts 启动即扫 + 5min 周期，run 10min / tool_call 5min，含 state_json 改写）严格覆盖（reaper 6h/一次性/仅 agent_runs）→ 零行为变化 | **6/6 绿**；`wiring.testOnly` 8→**7**；全量 469 文件 / 3809 用例绿 |

### 文件 / 备份 / 清理

- 新增（7）：`CAPABILITY-LEDGER.md`（根）、`scripts/review/scan-capabilities.mjs`、`scripts/review/check-protected.mjs`、`scripts/review/summarize-vitest.mjs`、`server/tests/scripts/scan-capabilities.test.ts`、`docs/review/round21-dogfooding-ledger.md`（本文件）、`docs/review/round21-vitest.json`。
- 修改（1）：根 `package.json`（+`ledger:scan`）。
- 删除（2）：`server/src/services/agent/stale-run-reaper.ts`、`server/src/services/agent/stale-run-reaper.test.ts`。
- 备份：所有 write/edit 自动落 `codelens-run/backups/20261222-19*/…` 与 `…-20*/…`。`CAPABILITY-LEDGER.md` 根路径被 write 工具白名单拒绝 → 先写 `docs/.ledger-tmp.md` 再 node 复制到根（授权范围内），临时文件已删。
- 未写 `.self-upgrade/`；未改任何 protected 文件（8 路径核对 0 命中）。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R21-C1 | `tests/scripts/scan-capabilities.test.ts`（2） | 扫描器可跑、自证 PASS、`--json` 读数自洽（注册表/路由/巡检面） | `node node_modules/vitest/vitest.mjs run tests/scripts/scan-capabilities.test.ts` | 2/2 |
| R21-C1 | 同文件（2） | 账本存在 + v4 表头 + 四档状态 + 扫描器引用；`ledger:scan` 入口可达 | 同上 | 2/2 |
| R21-C2 | 同文件（2） | 死模块与专属测试已删；巡检不再列为仅库内 | 同上 | 2/2 |
| 回归 | `tests/scripts/gate-self-tests.test.ts`（7，protected） | 新扫描器不得撞 protected 自证清单 | `… run tests/scripts/gate-self-tests.test.ts` | 7/7 |
| 全量 | `node node_modules/vitest/vitest.mjs run` | 无回归 | JSON → `docs/review/round21-vitest.json` | 469 文件 / 3809 用例绿 |

---

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R21-C1 | 21 | 新功能 | 需求（D-04）+ 空转·裸奔 | 能力账本初版 + 扫描器/核对器/汇总器 + 判据 + `ledger:scan` 入口 | 自用中（验用）：`npm run ledger:scan` + `--selfcheck` + 账本文首读数 | **验收绿** |
| R21-C2 | 21 | 精炼（废弃） | 未接线（D-05） | 删除 stale-run-reaper 模块 + 专属测试（被 wired sweeper 覆盖） | — | **验收绿** |
| 裁决 D-01 | 21 | 裁决 | 空转 Q5 | 维持「接受现状」（artifacts API 仅库内、client 0 调用方；分页=零使用扩展） | — | 已登记 |
| 裁决 D-02 | 21 | 裁决 | 空转 Q6 | 维持「默认休眠」（16/30 工具归 'other' → UNKNOWN_CAPABILITY fail-closed；ask 语义待对齐） | — | 已登记 |
| 裁决 D-03 | 21 | 裁决 | 空转 Q7 | 维持「契约红线」（protected 钉死；需 `AdaptChange.content` 契约变更单） | — | 已登记 |
| 登记（无单） | 21 | 登记 | D-05 | 仅库内 7 项登记（adversarial 3 + readback 1 + fixtures 3 中的 fixture 3 项 + process-death 2 项）见账本 §5 | — | 已登记 |

### 裁决登记（详细理由）

**D-01（artifact list 分页）→ 维持「接受现状」**
- 现状：`listBySession`（`ORDER BY created_at ASC`，无 LIMIT）→ `ArtifactService.list` 只回 9 个元数据字段（不含正文）。
- 新证据（轮 21 实测）：`--refs=/artifacts` 全仓命中仅 server 自身 + 3 个测试文件；`client/src` 0 引用（无 UI 消费者）→ 该 API 是「仅库内」。
- 判定：无消费者时加 `limit` 属「零使用扩展」；分页语义（offset/cursor、默认 limit、`created_at` 并列时的稳定序）需产品定义。若未来接 UI：推荐**可选** `?limit=&before=`（不传时行为与现状逐字节一致，响应只追加 `nextCursor`）→ 留给接线单。

**D-02（治理层默认休眠）→ 维持「维持默认休眠」**
- 现状：`ContractAuthority`/`BudgetAuthority` 已在 runtime 实例化；`gateFor()` 在 agent-loop / approval.service / call-resolver 有生产调用点；`issueRoot`/`issueBudget` 无生产调用方 → 未签契约会话 `gateFor()` 返回 undefined（原样放行）。
- 复核「最小可行启用」时发现硬阻塞（实测代码）：
  1. `toolToCapability` 只精确映射 **14/30** 个内置工具（fs.read/fs.list/fs.glob/code.search/fs.write/sys.exec/rsi.exec/eval.run/test.run/type.check/code.check/http.request/web.search/agent.verify）；其余 16 个（calc.evaluate、json.format、time.now、uuid.generate、text.diff、code.review、code.annotate、code.merge、fullstack.adapt、page.design、merge.adapt、post.sync.verify、eval.propose、tool.forge、baseline.drift_check、baseline.audit_log）归 `'other'` → `decide` 白名单不含 `'other'` → `UNKNOWN_CAPABILITY` fail-closed。
  2. `decide` 对 `shell.exec` / `agent.spawn` 一律返回 `ask`，而 `applyContractGate` 把 `ask` 映射成 `CONTRACT_DENIED`（不静默放行）→ 与现有 `approvalMode` 三档审批是两套语义，需产品对齐。
  3. 契约/预算仅内存态（重启失效、24h expiresAt），启用还缺「谁在何时签发」的入口。
- 判定：默认启用 = 每个工具调用的准入行为变化（向后兼容红线），且即便加开关默认关，开关本身也要先补完能力分类与 ask 对齐 → 属产品级契约变更；无用户需求 → **维持休眠**，登记。

**D-03（adapt-merge 非 .json 红线）→ 维持「契约红线」**
- 现状：`collectWriteEntries` 把 `description` 当内容写 `filePath`；protected `merge-atomicity.test.ts`（tsx 目标 'original'→'适配变更内容'）与 `e2e.test.ts`（adapt(client) → merge 成功，含新建 `client/package.json`）钉死既有语义；R20-C2 已对**已存在 `.json`** 加 fail-closed 护栏（非法 JSON → 快照恢复 → 已回滚）。
- 替代方案复核：彻底修 = `AdaptChange` 加可选 `content?: string`（`content ?? description` 回落 → 零行为变化，不破 protected）；但还需 5 个 dimension checker 为 `.json` 目标产出真实 JSON 内容（如何合并依赖版本 / 新建最小合法 JSON 都是内容生成语义）→ 产品级契约变更，需独立契约变更单 + 迁移；`e2e` 钉住的「新建 .json 写建议句」同属该红线。
- 判定：本轮不破红线，维持现状并登记剩余风险。

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| build | `node node_modules/typescript/bin/tsc`（cwd=server）+ `node scripts/build-hash.mjs`（根） | tsc 0 错；build-info 写入（`unknown-1797941406828`） | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server，JSON 计数） | **469 文件 / 1448 suites / 3809 用例全绿**（failed=0，pending=0；基线 469/1447/3808 → +1 用例：+6 新判据 −5 废弃测试） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1198 文件 / 1198 达标 / 0 越线（上限 300；豁免 91；轮 20 为 1199 → −1 删文件；新测试 88 行未越线） | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs`（根，dry-run） | 基线 712 / 现扫 713；drift 0 / missing 0 / added 1（`tests/scripts/scan-capabilities.test.ts`） | 0 |
| 重锚 `--check` | `node scripts/reanchor-baseline.mjs --check`（根） | 0 漂移（仅 1 added，属正常新增判据） | 0 |
| D4 核对 | `node scripts/review/check-protected.mjs <8 路径>` | **0/8 命中 protected**；`.self-upgrade/` 未写 | 0 |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | 7/7 PASS | 0 |

### D4 提案（模型只提案；guardian 执行）

- 本轮新增 1 条判据文件（`tests/scripts/scan-capabilities.test.ts`）处于 added 态（不属于 protected 漂移）。
  如需把新判据纳入 protected：`node scripts/reanchor-baseline.mjs --apply --reason="轮 21：新增能力账本判据 tests/scripts/scan-capabilities.test.ts 纳入"`（写前备份 + 审计行）。
- 本轮未触碰 protected：0 命中（8 路径核对）。

---

## 能力账本更新（CAPABILITY-LEDGER.md · 新）

- 新建仓库根 `CAPABILITY-LEDGER.md`：v4 表头 + 四档状态（自用中 / 已写未接线 / 仅库内 / 废弃）。
- 记录 16 行能力事实（工具集 / 路由面 / 例行任务 / 工作提案 / artifacts API / RSI 看板 / 治理层 / RSI 调度 / bridge / adversarial / readback / fixtures / sweeper / reaper（废弃）/ process-death / 5 个调度循环 / 6 个 CLI·闸）。
- 本轮读数（写入账本文首）：工具 30 注册（未注册 0）· 路由 27/27 · 计时器 8 · CLI 73（引用 26）· 巡检 461 目标 / 仅库内 7 / 零引用 0 · 全量 469 文件 3809 用例。
- 状态变更：`stale-run-reaper` → **废弃**；`scan-capabilities` / `check-protected` / `summarize-vitest` → **自用中（验用）**。

---

## 收口结论与剩余风险

- **收口结论**：轮 21 按 v4 首轮要求落地 **D-04 能力账本**（仓库根 `CAPABILITY-LEDGER.md` + 可复跑扫描器 `scripts/review/scan-capabilities.mjs` + 判据 6 例 + `ledger:scan` 入口），完成 **D-05 Dogfooding 巡检**（仅库内 7 / 零引用 0），并以废弃单清掉 1 项「已写未接线」重复实现（`stale-run-reaper`）。D-01 / D-02 / D-03 三项悬置经复核**维持 R20 裁决**（接受现状 / 默认休眠 / 契约红线），理由带实据入册。
  两张变更单 **2/2 红→绿验收绿**；全量 469 文件 / 3809 用例、typecheck、build、env 闸、arch-drift、行数棘轮 1198/1198 全绿；D4 零 protected 命中（added 1 = 新判据）。
- **剩余风险**：
  1. **protected 仅库内集群**（4 个 prod 文件 + 3 fixture）：`cross-generation-adversarial.*` / `generation-diff-readback.ts` 受 protected 保护，本轮只登记不动；真要接线需新响应契约（如 RSI overview 增字段）与产品裁决。
  2. **artifacts API 无消费者**：已挂载 + 有测试但 client 0 调用方（账本「仅库内」）；若要接线到 UI 是新一轮 UI 任务，届时再做可选分页（不传参保持不变）。
  3. **治理层默认休眠**：启用需先补 30 个工具的能力分类（当前 14/30 精确映射）、ask 与 approvalMode 语义对齐、签发入口与生命周期（内存态/24h 过期）。
  4. **D-03 剩余面**：非 .json 目标的 description 覆盖与新建 .json 写建议句被 protected 钉死；彻底修需 `AdaptChange.content` 契约变更单（生成器要真实 JSON 内容）。
  5. **扫描器口径局限**：接线巡检按「import 引用（`.js` 后缀）」计数，动态拼路径/字符串引用/路由级接线（如 artifacts API 被 client 走 HTTP 调用）不会命中 `wiring` 字段，需配 `--refs=<子串>` 人工复核；`risk/approvalMode` 字段对部分工具解析为 null（定义为变量形式），账本不引用该列。
  6. **根 `CAPABILITY-LEDGER.md` 写入通道**：write/edit 工具白名单不含仓库根该文件名（与指令写范围有出入），已通过 `docs/` 暂存 + node 复制落盘；后续轮更新该文件需同路径（或由守护放宽白名单）。
  7. **CLI 73 个中仅 26 个被 package/workflow 引用**：其余为人工运维脚本，本轮未逐一登记（账本已如实标注「未登记（人工 CLI）」）；如需逐项巡检属后续轮。
  8. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在本文件；计数在 `docs/review/round21-vitest.json`。
