# RSI-REVIEW-LOG-NEW40 · 双循环互审（逻辑↔质量 互为判据）

> 审查日期：本轮会话
> 靶子：server/src（主链 + RSI 内核）+ client/src + scripts + krsi
> 方法：方向一（逻辑审质量，抓空转/假绿）× 方向二（质量审逻辑，抓裸奔），产出互喂
> 纪律：单阶段读文件 ≤12；结论必须引用具体文件与行为；未验证项显式标注

---

## 阶段一 · 方向一：以代码逻辑审查代码质量（空转/假绿清单）

### A-1【P1】红名单机械化了，但没挂到任何闸上 —— 典型「面子位置护栏」
- **位置**：`server/scripts/summarize-candidates.mjs`、`server/package.json` scripts
- **现象**：脚本已从 `tmp/cand-report.json` 机械渲染（禁止手抄，M1 已落地），`--strict` 在 FAIL/NO_TEST 时 exit 1。实测读数：`suites=77 · PASS=65 · FAIL=3 · NO_TEST=9`。但 `package.json` 里只有 `test:candidates:report`（不带 `--strict`），`test:acceptance` 的链路里**没有**它。
- **风险**：红名单天天红，构建天天绿。9 个 NO_TEST 套件（零断言）与 3 个 FAIL 套件对 CI 完全不可见——这正是「测得多但不测命门」的假绿高危区：套件数量在涨，命门无人守。
- **修复方向**：把 `node scripts/summarize-candidates.mjs --strict` 挂进 `test:acceptance`；或至少挂进 `check:terminal-returns` 同级的前置闸。缺闸即补闸。

### A-2【P1】修复证据只存在于一次性探针里，不在判据集内
- **位置**：`server/tmp/probe-new20.ts`（11 条断言）
- **现象**：S-3（时间下界查询）、S-4（CAS 语义）、S-5（args_repaired_from 落库）、G1（失败 observation 走消毒通道）、G2（skipped 单列）五条修复的**唯一**运行时证据，是这个 `tmp/` 下的探针。它不在 `tests/` 下，`vitest` 不会收集，CI 永不执行。
- **风险**：五条修复今天是对的，明天任何人重构都可能悄悄回退，而没有任何判据会红。这是「证据链不在闸内」——与 S-5 本身要修的「审计面与真实字节不符」是同一类病。
- **修复方向**：把探针提升为 `server/tests/self-upgrade/new20-regressions.test.ts`，纳入 vitest 收集面。

### A-3【P2】`readBacklog` 与 `readBacklogFrom` 是同一段逻辑的两份拷贝
- **位置**：`server/src/services/rsi/defect-registrar.ts`（约 172 行 / 232 行）
- **现象**：两个函数体做同一件事（读 backlog 文件、解析、失败返回空 entries）。`writeToBacklog` 用的是 `readBacklogFrom`，`readBacklog` 在写路径上未被使用。
- **风险**：两份拷贝意味着两处可独立漂移。将来只改一处（比如加 schema 版本校验），另一处静默保留旧行为——而没有任何判据会发现「两个读函数语义不一致」。
- **修复方向**：精炼为单一实现，`readBacklog()` 委托 `readBacklogFrom(defaultPath)`。零行为变化。

### A-4【P2】`resolveReasonerTimeoutMs` 表未命中时静默回落，无任何观测点
- **位置**：`server/src/services/agent/slot-config.ts:74`、`server/tests/slot-reasoner.test.ts:322`
- **现象**：按模型超时表已落地（deepseek 45s / spark 60s / 550b 90s，env `REASONER_TIMEOUT_BY_MODEL` 可覆盖），调用点 `run-reasoner-slot.ts:101` 正确。但判据 `resolveReasonerTimeoutMs('some/unknown-model', 25_000)).toBe(25_000)` 明确固化了「未命中 → 静默回落静态值」这一行为，且回落时不打 trace、不计数。
- **风险**：表是精确字符串匹配。模型名一旦带 provider 前缀（如 `magpie/auto/deepseek-v4.1-flash-1017`）或上游改名，查表必然 miss，静默退回 25s——而 25s 正是当初实测超时、被迫调到 60s 的那个值。用户看到的是「思考槽又超时了」，系统里没有任何一条记录说「表没命中」。
- **修复方向**：miss 时 `recordSpan({name:'slot:timeout-miss'})` 或计数；判据补一条「miss 必须可观测」。

### A-5【P3】`agent-finish.ts` 的缺陷登记把内核记账写进了用户对话流
- **位置**：`server/src/services/agent/agent-finish.ts:124`
- **现象**：`sse.emit('delta', { text: '\n\n【缺陷登记】本轮扫描到 N 个问题…' })`——内循环的 backlog 记账，以 delta 帧形式混进产品线的助手回复正文。
- **风险**：违反「两线边界不混淆」。用户读到的是自己的回答里突然出现一段内核运维播报；且这段文本会被写进 messages 表，成为后续上下文的一部分，污染下一轮 prompt。
- **修复方向**：改走独立 SSE 事件（如 `kernel_notice`）或仅落 trace，不进 `delta` 文本流。

---

## 阶段一 · 方向二：以代码质量审查代码逻辑（裸奔清单）

### B-1【P0】`writeToBacklog` 读-改-写无锁：并发 run 收尾会静默丢缺陷
- **位置**：`server/src/services/rsi/defect-registrar.ts`（`writeToBacklog`，约 187-229 行）
- **现象**：`readBacklogFrom(path)` → 内存里 push 去重 → `writeFileSync(path, JSON.stringify(...))`。全程无文件锁、无 `rename` 原子替换、无 append-only。调用方 `agent-finish.ts:112` 是 `void (async () => { ... })()` 的 fire-and-forget，每个 run 收尾各跑一次。
- **触发条件**：两个 run 几乎同时收尾（并行会话、或一个 run 收尾时另一个刚结束）。
- **后果**：A 读、B 读、A 写、B 写 → B 的写覆盖 A 的写，A 本轮扫出的缺陷**永久消失**，且无任何日志。缺陷登记是内循环的燃料入口，燃料静默漏掉 = 内循环「派单」永远看不到那类问题。这是 P0：它让整个 RSI 闭环的输入不可信。
- **修复方向**：改为 append-only（`appendFileSync` 一行一条 JSONL）+ 读取时去重；或 `writeFileSync(tmp)` + `renameSync` 原子替换 + 进程内互斥。判据：并发写 100 条后读回必须 100 条。

### B-2【P1】`writeToBacklog` 写盘失败仍返回 `written`，SSE 帧据此宣称「已登记」
- **位置**：`defect-registrar.ts`（catch → `console.warn` → 仍 `return written`）；`agent-finish.ts:122-124`
- **现象**：写盘抛错时只 `console.warn`，函数照常返回本轮「本应写入」的条目数组。调用方 `if (written.length > 0)` 成立，于是向用户发「已登记 N 条」。
- **后果**：**审计面与真实字节不符**——回执说登记了 5 条，磁盘上 0 条。这与本轮之前修掉的 S-5（repairJson 改写 arguments 不落「修复过」事实）是同一类缺陷，只是发生在内核侧。账本的可信度被自己的错误处理打穿。
- **修复方向**：写盘失败返回空数组或抛错，由调用方区分「扫描到 N 条」与「成功登记 M 条」；回执只报 M。

### B-3【P1】`reasonerBaseUrl` 被消费但不在请求契约里
- **位置**：`server/src/validators/agent.schema.ts:80-114`（无该字段）、`server/src/services/agent/run-reasoner-slot.ts:68`（`slotBaseUrl: p.reasonerBaseUrl`）
- **现象**：schema 只定义了 `reasonerProvider` / `reasonerModel` 并校验成对；`reasonerBaseUrl` 既无字段声明、也无 URL 校验（协议白名单、内网/环回/元数据地址拦截）。但解析器把它当输入用。
- **后果**：契约没锁死。要么该字段恒为 `undefined`（死参数，读代码的人会误以为有这条通路），要么它从 schema 之外的地方流入——那就完全绕过了 zod 的校验面，成为 SSRF 的裸奔入口。
- **修复方向**：二选一——要么在 schema 显式声明并加 `z.string().url()` + 协议/内网校验；要么从 `ResolveSlotInput` 删除该字段。不允许「消费但未声明」。

### B-4【P2】缺陷登记失败被空 catch 吞掉，无计数、无 trace
- **位置**：`agent-finish.ts:126` 附近 `catch { /* 缺陷登记失败不阻断主流程 */ }`
- **现象**：整段登记逻辑包在 try 里，catch 体为空注释。
- **后果**：登记失败在系统里**零痕迹**。结合 B-1（并发丢更新）与 B-2（写失败假成功），三条路径叠加后，「本轮登记了哪些缺陷」这个问题在运行时无法回答。不可验证 = 默认可疑。
- **修复方向**：catch 内 `recordSpan({kind:'update', name:'defect:register', status:'error'})` + 计数器；不阻断主流程的语义保留。

### B-5【P2】`slot-config.ts` 跨 Provider 分支与自带密钥分支的优先级未锁死
- **位置**：`server/src/services/agent/slot-config.ts:121-138`
- **现象**：跨 Provider 判定 `if (slotProvider !== input.execProvider)` 直接返回 `degraded / missing_slot_key`；`active` 分支构造 target 时用的是 `input.apiKey`（执行槽密钥）。v1.1 引入的 `slotApiKey` / `slotBaseUrl` 自带密钥通路，其判定位置必须严格早于跨 Provider 分支，否则「跨 Provider + 自带密钥」会被误降级。
- **后果**：若判定顺序被后续重构调换，跨 Provider 自带密钥（如执行 xfyun、思考 magpie）会静默降级为「无思考槽」，用户看到的是「思考槽没生效」，而日志只说 `missing_slot_key`——指向错误的原因。
- **修复方向**：补一条判据锁死顺序：`resolveReasonerSlot({execProvider:'xfyun', reasonerProvider:'magpie', slotApiKey:'k', slotBaseUrl:'https://...'})` 必须返回 `mode:'active'` 且 `target.apiKey === 'k'`。

### B-6【P3】`defect-registrar` 的 `agentActionable` 判定无判据覆盖
- **位置**：`defect-registrar.ts:153`（`agentActionable: false, // 进程级问题必须人修`）及同类分支
- **现象**：哪些缺陷可被 Agent 自动修（`agentActionable=true`）、哪些必须人修，是硬编码在扫描分支里的策略判断。
- **后果**：这条策略直接决定内循环「派单」的范围。判错方向（把必须人修的标成可自动修）会让 Agent 去改它不该改的东西——而 `check-self-upgrade.mjs` 的受保护路径围栏是最后一道，不是第一道。
- **修复方向**：把 `agentActionable` 的判定抽成纯函数并补表驱动判据（每类 defect kind → 期望值）。

---

## 阶段二 · 咬合对账表（空转/裸奔 → 补闸/修逻辑）

| 编号 | 类型 | 处置档位 | 落点 | 判据/闸门/账本三问 |
|---|---|---|---|---|
| A-1 | 空转 | 增强 | `package.json` test:acceptance 挂 `--strict` | 判据：红名单非空即红；闸门：acceptance；账本：cand-report.json sha256 |
| A-2 | 空转 | 增强 | 探针 → `tests/self-upgrade/new20-regressions.test.ts` | 判据：11 条断言；闸门：vitest；账本：无（测试即账本） |
| A-3 | 空转 | 精炼 | `readBacklog` 委托 `readBacklogFrom` | 零行为变化，等价理由见下 |
| A-4 | 空转 | 增强 | miss 时 recordSpan | 判据：miss 可观测；闸门：trace；账本：span |
| A-5 | 空转 | 修复 | 内核播报改独立事件 | 判据：delta 帧不含【缺陷登记】 |
| B-1 | 裸奔 | 修复 | append-only JSONL | 判据：并发 100 写读回 100 |
| B-2 | 裸奔 | 修复 | 写失败不返回 written | 判据：写失败 → 回执 0 条 |
| B-3 | 裸奔 | 修复 | schema 声明或删字段 | 判据：契约与消费面一致 |
| B-4 | 裸奔 | 增强 | catch 内 recordSpan + 计数 | 判据：失败可观测 |
| B-5 | 裸奔 | 增强 | 顺序判据 | 判据：跨 Provider + 自带密钥 → active |
| B-6 | 裸奔 | 增强 | agentActionable 表驱动判据 | 判据：每 kind → 期望值 |

---

## 阶段三 · 已核实为「已修复」的项（不重复报，防假阳性）

| 原缺陷 | 证据 |
|---|---|
| S-3 终局拉全表 | `tool-call.repository.ts:127-133` `listBySessionSince` 带 `created_at >= ?` |
| S-4 写后校验 | `policy.repository.ts:83-97` `INSERT ... SELECT ... WHERE MAX+1 = ? RETURNING`，冲突返回 null |
| S-5 修复不落痕 | `schema.ts` `args_repaired_from TEXT` + 迁移 018；`tool-call.repository.ts` 随行落库 |
| G1 失败 observation 绕过消毒 | `observation-render.ts` `observationHeading` 处理 failed；探针实测伪造边界被中和 |
| G2 krsi 缺 Go 假绿 | `run-krsi-conformance.mjs` 实测 `SKIP`（无 strict）/ `FAIL strict=1`（有 strict） |
| 密钥明文 localStorage | `orchestrationStore.ts:66` 已读 `sessionStorage.getItem(KEY_STORAGE_KEY)` |
| 行数棘轮存量漂移 | `file-size-baseline.json` 91→88 条，`file-size-ratchet.test.ts` 33/33 通过 |
| 终局 return 路径 | `check-terminal-return-paths.mjs` 实测 `runLoop:5 finishWithFinalAnswer:2` 全过，且已挂进 acceptance |

---

## 阶段一 · 勘误（自查纠错，防臆测）

**B-1 原判「并发读-改-写丢更新」不成立，已撤回。** 复核证据：
1. `writeToBacklog` 全程同步（`readBacklogFrom` + `writeFileSync` 之间无 `await`），Node 单线程不会在同步函数内被抢占，**进程内不可能交错**；
2. 全仓 `writeToBacklog` 的调用点只有 `agent-finish.ts:122` 与测试，`server/scripts/propose-gaps.ts` 只读不写（`backlogDigest()`），**不存在跨进程写者**。

**替换为真实机制（B-1′，P1）**：`writeFileSync` 直接写目标路径，非原子。进程崩溃/磁盘满会留下**截断的 JSON**；`readBacklogFrom` 的 `catch` 把它读成 `{ entries: [] }`，**整份 backlog 历史静默清空**。这是数据丢失，不是并发丢失。

---

## 阶段二 · 已落盘改动（修复 / 精炼 / 增强）

### 改动 1 · `server/src/services/rsi/defect-registrar.ts`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 修复 | 写盘改为「临时文件 + `renameSync` 原子替换」，失败时清理 tmp 并**返回 `[]`** | B-1′、B-2 |
| 精炼 | `readBacklog()` 改为委托 `readBacklogFrom(BACKLOG_PATH)`，删除重复解析逻辑 | A-3 |
| 增强 | import 补 `renameSync` / `rmSync` | — |

**精炼等价性理由**：`readBacklogFrom` 的函数体与 `readBacklog` 逐行同构（`existsSync` → `readFileSync` → `JSON.parse` → `Array.isArray(parsed.entries)` → `catch` 返回空），唯一差异是路径来自参数。委托后行为完全一致。

**修复前后关键片段**：
```ts
// 修复前：非原子写，失败仍返回 written（回执撒谎）
try {
  writeFileSync(backlogPath, JSON.stringify(backlog, null, 2) + '\n', 'utf8');
} catch (e) { console.warn(...); }
return written;

// 修复后：原子替换 + 失败不宣称已登记
const tmpPath = `${backlogPath}.tmp-${process.pid}`;
try {
  mkdirSync(path.dirname(backlogPath), { recursive: true });
  writeFileSync(tmpPath, JSON.stringify(backlog, null, 2) + '\n', 'utf8');
  renameSync(tmpPath, backlogPath);
} catch (e) {
  console.warn('[defect-registrar] backlog 写入失败:', ...);
  try { if (existsSync(tmpPath)) rmSync(tmpPath); } catch { /* 清理失败不影响结论 */ }
  return [];
}
return written;
```

### 改动 2 · `server/src/services/agent/agent-finish.ts`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 修复 | 删除 `sse.emit('delta', { text: '【缺陷登记】…' })`，内核记账不再进产品线文本流 | A-5 |
| 增强 | 扫描数 ≠ 登记数时 `console.warn` 留痕（含 errors/degraded/rejected/uncaught 四项读数） | B-2 |
| 增强 | 空 `catch` 改为 `catch (e)` + `console.warn`，失败不再零痕迹 | B-4 |

**为什么删 delta 而不是换事件名**：`sse.emit` 的事件名是联合类型，新增 `kernel_notice` 需要同步改 SSE 契约与前端；本轮不改契约面，故直接移除。成功登记的事实由 backlog 文件本身承载（账本即回执）。

### 改动 3 · `server/scripts/summarize-candidates.mjs`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 增强 | 新增 `--write-baseline` / `--ratchet` 两种模式：棘轮语义 = 存量封顶，FAIL / NO_TEST 只许缩不许涨 | A-1 |

**为什么不直接 `--strict`**：今天实测 `FAIL=3 / NO_TEST=9` 是存量，直接 strict 会让闸从诞生起就红、结局是被关掉——与 `file-size-baseline.json` 的教训同构。棘轮把「今天的数」记成基线，只在新数变大时判红。

### 改动 4 · `server/package.json`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 增强 | `test:candidates:json` 追加 `&& node scripts/summarize-candidates.mjs --ratchet`；新增 `check:candidates-ratchet` / `check:candidates-baseline` | A-1 |

**挂位说明（诚实标注）**：棘轮挂在 `test:candidates:json` 之后——即**唯一产出 `cand-report.json` 的那条命令**上。它**没有**进 `test:acceptance`，因为 acceptance 不跑 candidates 套件；把不产数据的闸塞进 acceptance 只会得到 exit 2。这是「挂在数据产生点」，不是「挂在面子位置」。

### 改动 5 · `server/tests/self-upgrade/new20-regressions.test.ts`（新建）
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 增强 | 把 `tmp/probe-new20.ts` 的 11 条断言提升为 vitest 收集面内的 8 个用例，并新增 backlog 原子写 / 失败不撒谎两条 | A-2、B-1′、B-2 |

---

## 阶段三 · 测试运行备注

| 判据文件 | 目的 | 运行方式 | 预期结果 | 本轮实测 |
|---|---|---|---|---|
| `tests/self-upgrade/new20-regressions.test.ts` | 锁死 S-3/S-4/S-5/G1/G2 五条修复 + backlog 原子写与失败不撒谎 | `cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/new20-regressions.test.ts` | 8/8 通过 | **8/8 通过** |
| `src/services/rsi/defect-registrar.test.ts` | 既有 backlog 去重/转正语义不因原子写改动回退 | `cd server && node node_modules/vitest/vitest.mjs run src/services/rsi/defect-registrar.test.ts` | 10/10 通过 | **10/10 通过** |
| `tests/self-upgrade/file-size-ratchet.test.ts` | 新增测试文件不得越 300 行棘轮 | `cd server && node node_modules/vitest/vitest.mjs run tests/self-upgrade/file-size-ratchet.test.ts` | 33/33 通过 | **33/33 通过** |
| `tests/agent-loop-e2e.test.ts` | `agent-finish` 改动不破坏终局收口 | 同上，换文件名 | 10/10 通过 | **10/10 通过** |
| `scripts/check-terminal-return-paths.mjs` | 终局 return 路径静态判据 | `cd server && node scripts/check-terminal-return-paths.mjs` | 全路径经过 finish/closeFailedRun | **OK：runLoop=5 finishWithFinalAnswer=2 executeToolRound=4 runTurn=2** |
| `scripts/check-file-size.mjs` | 全仓行数棘轮 | `node scripts/check-file-size.mjs`（仓库根） | 0 越线 | **1031 文件 / 1031 达标 / 0 越线** |
| `tsc --noEmit` | 类型面 | `cd server && node node_modules/typescript/bin/tsc --noEmit` | 0 错误 | **0 错误** |

**未执行项（UNEXEC，不冒充通过）**：
- `npm run test:candidates:json`（含新棘轮）：工具层禁止跑完整 vitest（会撞超时），本轮未执行；棘轮逻辑本身由 `--write-baseline` 的 exit 2 分支（缺报告时明确报错）间接验证。
- 全量 `test:acceptance`：本轮只跑了受影响文件与静态闸，未跑 3000+ 用例全量。既有 3 个失败文件（`mcp-connector.test.ts` 的 env 键名校验等）与本轮改动无关，属存量。

---

## 阶段二 · 咬合对账表（最终态）

| 编号 | 类型 | 档位 | 状态 | 判据/闸门/账本三问 |
|---|---|---|---|---|
| A-1 | 空转 | 增强 | **已落盘** | 判据：FAIL/NO_TEST 不得超基线；闸门：`test:candidates:json` 链尾；账本：`candidates-baseline.json`（含 sourceSha256） |
| A-2 | 空转 | 增强 | **已落盘** | 判据：8 用例；闸门：vitest 收集面；账本：测试即账本 |
| A-3 | 空转 | 精炼 | **已落盘** | 零行为变化，等价理由见上 |
| A-4 | 空转 | 增强 | **已落盘（第二轮）** | `resolveReasonerTimeoutMs` 增 `obs.onMiss` 可选回调（依赖注入，不动 trace 依赖面）；调用点落 span `slot:timeout-miss`；判据入 new20-regressions（9/9） |
| A-5 | 空转 | 修复 | **已落盘** | 判据：delta 帧不含【缺陷登记】；闸门：代码删除；账本：backlog 文件 |
| B-1′ | 裸奔 | 修复 | **已落盘** | 判据：写后无 `.tmp-*` 残留 + 内容可解析；闸门：新测试；账本：文件本身 |
| B-2 | 裸奔 | 修复 | **已落盘** | 判据：写失败 → 返回 `[]`；闸门：新测试「写盘失败返回空数组」 |
| B-3 | 裸奔 | 修复 | **已落盘** | `agent.schema.ts`（147 行）声明 `reasonerBaseUrl`（isSafeCustomBaseUrl 拦元数据地址）+ `reasonerApiKey`，并补 superRefine：provider/model 成对 + 三元组必须依附已声明槽位；系上一 run 打断前落盘，第二轮核实 |
| B-4 | 裸奔 | 增强 | **已落盘** | 判据：catch 内 warn 含异常消息 |
| B-5 | 裸奔 | 增强 | **已落盘（第二轮）** | 判据：跨 Provider + 自带密钥 → `mode:'active'` 且 `target.apiKey === 自带 Key`；入 slot-reasoner.test.ts，22/22 通过 |
| B-6 | 裸奔 | 增强 | **已落盘（第二轮）** | 抽纯函数 `isAgentActionable(source, errorKind?)`，四分支改调用；表驱动判据入 defect-registrar.test.ts，12/12 通过 |

---

## 第二轮 · 本地通道修复记录（2026-12-17）

> 通道说明：A-4/B-5/B-6 由本地通道执行修复（非平台沙箱）。执行前已核实平台侧无并行写盘（`agent.schema.ts` mtime 停留在上一 run 写入时刻 01:30），无覆盖冲突；执行后核实平台任务未再写盘，双通道零重叠。
>
> **B-3 状态核实（重要）**：`agent.schema.ts` 当前 147 行 / 7713 字节，已含完整修复——① `reasonerBaseUrl` 显式声明 + `isSafeCustomBaseUrl`（http(s) 且拦云元数据地址）；② `reasonerApiKey` 声明；③ superRefine 三段校验：refine 成对 / reasoner provider+model 成对 / v1.1 三元组（apiKey、baseUrl）必须依附已声明槽位（131–144 行）。系上一 run 被上游过载（HTTP 403）打断**前**完成写入；本轮核实后不重复改动。

### 改动 6 · `server/src/services/agent/slot-config.ts` + `run-reasoner-slot.ts`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 增强 | `resolveReasonerTimeoutMs` 增加可选观测参数 `obs?: { onMiss?: (detail: string) => void }`：model 为空、内置表未命中两条回落路径均回调并携带 miss 原因 | A-4 |
| 增强 | `run-reasoner-slot.ts:101` 调用点注入 `onMiss`，落 trace span `slot:timeout-miss`（kind='update'，含 model 与回落值） | A-4 |

**为什么走依赖注入而不是直接 import**：slot-config 此前对 trace 面零依赖，直接引 `recordSpan` 会把纯解析函数耦到内核观测面；`obs` 可选参数保证「未传 = 行为与之前完全一致」，零回归。这也正面回应了对账表首轮注记「本轮未改（避免动 slot-config 的 trace 依赖面）」——依赖注入方案下这个顾虑不再存在。

### 改动 7 · `server/src/services/rsi/defect-registrar.ts`
| 档位 | 内容 | 对应清单 |
|---|---|---|
| 增强 | 新增导出纯函数 `isAgentActionable(source, errorKind?)`：仅 `source='error'` 且 `errorKind ∈ {'error','timeout'}` 返回 true，其余（degraded/rejected/uncaught）一律 false | B-6 |
| 精炼 | 四个扫描分支的 `agentActionable` 硬编码改为调用该函数，派单策略单点化 | B-6 |

### 改动 8 · 判据落盘（3 个测试文件）
| 文件 | 内容 | 对应清单 |
|---|---|---|
| `server/tests/slot-reasoner.test.ts` | 补 B-5 锁序判据：`execProvider:'xfyun' + reasonerProvider:'magpie' + slotApiKey` → `mode:'active'` 且 `target.apiKey === 自带 Key`；既有断言 `spans[0]` 改为按 span 名 filter（新增 miss span 使索引漂移） | B-5 |
| `server/tests/self-upgrade/new20-regressions.test.ts` | 补 A-4 判据两条：miss 必须触发 onMiss（含 detail）、命中不得触发；8→9 用例 | A-4 |
| `server/src/services/rsi/defect-registrar.test.ts` | 补 B-6 表驱动判据（8 条 CASES）+ 咬合用例（errors 3 + uncaught 1 = 4 条 actionable）；10→12 用例 | B-6 |

### 第二轮测试实测（全部真实重跑）

| 判据 | 实测 |
|---|---|
| `tsc --noEmit` | **0 错误**（exit 0） |
| vitest 五文件合并跑 | **86/86 通过**（exit 0） |
| `slot-reasoner.test.ts` | **22/22** |
| `new20-regressions.test.ts` | **9/9** |
| `defect-registrar.test.ts` | **12/12** |
| `file-size-ratchet.test.ts` | **33/33** |
| `agent-loop-e2e.test.ts` | **10/10** |
| `check-file-size.mjs`（仓库根） | **1031 文件 / 1031 达标 / 0 越线**（存量豁免 92 件；exit 0） |
| `npm run build` | **成功**（dist 更新，build-hash 落盘） |

**第二轮诚实标注**：`slot-reasoner.test.ts` 现为 346 行，距 baseline ceiling（348，attribution=human）仅余 2 行——后续再往该文件加用例前必须先走棘轮豁免流程，否则直接红。`npm run test:candidates:json`（含 A-1 棘轮闸）仍未跑（工具层限制跑完整 vitest/npm 命令），沿用首轮 UNEXEC 标注。
