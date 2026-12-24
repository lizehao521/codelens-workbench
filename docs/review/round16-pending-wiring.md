# 轮 16 · 悬置项择优适配续 + 路由错误壳接线（P-01/P-02/P-18/P-11/P-09）

> 轮次：16（2026-12-22）· 模式：混合（诊断 → 修复 / 增强 / 重构 / 精炼）
> 指令：「轮 16：从 v2 协议全文自主执行完整闭环；优先处理待人工决策→择优适配清单中的悬置项（P-01..P-22）；可从尚未被轮 1-15 深度处理的区域继续找真实问题。」
> 靶区（自主确定）：`server/src/routes/*`（异步 handler 错误壳接线）+ `server/src/utils/async-handler.ts` / `redirect-headers.ts` +
> `server/src/services/proactive/run-target.ts` + `server/src/services/artifacts/artifact.service.ts`（P-09/P-11 续）+ 对应判据与文档。
> 前 15 轮已处置：轮 15 已修 P-03..P-07、P-12、P-13、P-14、P-08（见 `docs/review/round15-governance-pending.md`）。本轮承接剩余可执行项。
> 未改任何 protected 文件（逐文件已核对 `.self-upgrade/baseline.json`）；未写 `.self-upgrade/`（D4 重锚提案见文末，交 guardian）。

---

## 阶段一 · 诊断（双循环互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R16-Q1 | 高 | `server/src/utils/async-handler.ts`（全仓 0 引用）+ `server/src/routes/*.ts`（8 文件 11 处内联 `.catch(next)`）+ `docs/decisions/ADR-008.md:13` / `docs/spec.md:199` / `docs/phase1-architecture.md:121` | 三份文档宣称「async handler 统一经 asyncHandler 包装」，实际 `asyncHandler` **0 引用**；11 处路由内联 `void x().catch(next)` 与它逐字等价；`rsi-scheduler.routes.ts` 的 2 个 `async` handler 未包装；`tests/` 对该模块 **0 判据** | 文档与代码漂移：新加路由没有统一壳，谁忘了 `.catch(next)`（块体不返回 promise）就丢 rejection → 请求挂死；删/改 `async-handler.ts` 或改坏接线也无任何红 | C1 把 13 处异步路由统一接 `asyncHandler`（零行为变化）+ 判据；C6 修正三份文档的错误表述 |
| R16-Q2 | 中 | `server/tests/redirect-headers.test.ts`（对裸 `*-key` 刻意未断言）+ `server/src/utils/redirect-headers.ts` 枚举表 | 测试只钉「已登记枚举 10 个头 + 模式兜底」；`ocp-apim-subscription-key` / `x-subscription-key` / `x-functions-key` 三个 Azure APIM/Functions 凭据头既不在枚举也不被模式命中（实测），测试「刻意未断言」；`cache-key` / `idempotency-key` 类普通头应保留也无负例 | 跨源 302 可带走这三类云厂商凭据（与模块存在理由直接相悖）；同时若后人把模式放宽成裸 `*-key` 通配，也没有负例能红 | C2 显式登记三头（枚举而非通配）+ 负例（普通 `*-key` 保留 + 未登记裸 `*-key` 保留） |
| R16-Q3 | 中 | `server/tests/proactive-run-target.test.ts` 文件头注释 + `server/src/services/proactive/run-target.ts:51-55` | 文件头自认「registry 为空 → 占位 deepseek/deepseek-v3 分支在静态 registry（9 家）下不可达，本文件不对其构造假依赖（留作注释，不伪造覆盖）」 | 占位分支无判据：被误删/改坏（如改成别的 provider、漏默认 model）没有任何红；`永不抛` 契约的最后一档无人守 | C3 把占位分支抽成导出的纯函数 `pickProviderTarget(providers)`（`resolveRunTarget` 改调它，零行为变化）+ 直接单测 `[]` / 单 provider / defaultModel 缺省 / models 为空 |
| R16-Q4 | 中 | `server/src/services/artifacts/artifact.service.ts:38-43`（`ArtifactDetail.content` 注释「二进制/超大 artifact 不在本接口返回正文」）vs `:145`（`actual.toString('utf8')`） | 注释宣称二进制不返回正文；实现对所有字节按 UTF-8 有损解码（非法字节 → U+FFFD）照常返回；无判据钉住该真实行为 | 读者以为有二进制判定/保护，实际没有；客户端拿到 U+FFFD 无法区分「原文如此」与「解码损坏」 | C4 对齐注释到真实契约（有损 UTF-8 解码、无二进制标记）+ 判据锁定（含非法 UTF-8 字节的 content/contentBytes）；二进制标记属响应契约扩展 → 登记待产品裁决 |
| R16-Q5 | 中 | `server/src/utils/async-handler.ts:1` / `docs/decisions/ADR-008.md:13` / `docs/spec.md:199` | 「Express 5 does not auto-catch」/「Express 5 不再自动捕获 async handler 的 rejection」**事实错误**：实读 `server/node_modules/router/lib/layer.js:119,155` —— `isPromise(ret)` 时 `ret.then(null, err => next(err))`，Express 5 会把**返回的** rejected promise 自动交 `next(err)`；丢 rejection 的是「不返回 promise 的写法」（块体 `void p.catch(next)` / 内部 try-catch 后再抛） | 错误文档误导后来者（既可能以为 Express 5 必须包装、也可能以为块体 async handler 也安全）；与真实失败模式脱节 | C6 修正三处表述为「Express 5 只对**返回的** promise 自动 next(err)；约定统一显式 `asyncHandler` 包装，不依赖是否 return」 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R16-L1（P-01） | 高 | `server/src/routes/*.ts`（agent/artifacts/checkpoints×2/routines/mcp×3/judge/runs/proposals = 11 处 `void x().catch(next)`；rsi-scheduler 2 个 async handler 未包装） | 异步路由的 rejection 全靠手写内联 `.catch(next)`；无统一壳、无判据 | 新增路由忘记 `catch(next)`（或写成块体 async 不 return）→ rejection 丢失 → 请求悬挂；`asyncHandler` 死代码与文档漂移共存 | C1 统一接线 + 静态闸（routes 目录不得再出现 `.catch(next)`，`asyncHandler(` 计数钉死 13） |
| R16-L2（P-02） | 中 | `server/src/utils/redirect-headers.ts:19-30,66-73` | 模式兜底只认 `api[-_]?key / token / secret / password / passwd / credential / signature / authorization`；实测 `stripCrossOriginCredentials({'x-subscription-key':'k','x-functions-key':'k','ocp-apim-subscription-key':'k'}, 跨源)` → 全部原样保留 | 跨源重定向把这三类云厂商凭据发给新主机（对方 302 即可拿到），与模块唯一职责相悖 | C2 三头登记进 `CROSS_ORIGIN_CREDENTIAL_HEADERS`（显式枚举，不放宽成裸 `*-key` 通配） |
| R16-L3（P-18） | 中 | `server/src/services/proactive/run-target.ts:51-55` | `listProviders()[0]` 在静态 registry（9 家）下恒存在 → `return { provider:'deepseek', model:'deepseek-v3' }` 不可达、不可测、无判据 | 该「永不抛」兜底一旦被改错/误删不会红；也挡着后人重构 | C3 抽 `pickProviderTarget` 纯函数 + 直接判据（覆盖空表兜底） |
| R16-L4（P-11） | 中 | `server/src/services/artifacts/artifact.service.ts:145-146` | 二进制字节（如 `00 ff fe 41`）被 `toString('utf8')` 解成 `\u0000\uFFFD\uFFFDA` 返回；无 binary 标记；注释又宣称「二进制不在本接口返回正文」 | 客户端拿到的「正文」被静默损坏；无判据约束这一路径；契约表述误导 | C4 对齐注释 + 锁真实行为（口径：`contentBytes` 是字节数，`content` 有损解码）；二进制标记另立（需产品裁决） |
| R16-L5（P-09） | 中 | `server/src/services/artifacts/artifact.service.ts:111-146` | `realpath`（`resolveWithinSandbox`）→ `stat` → `open(abs,'r')` 之间**无防换链**；`.artifacts` 对 Agent 可写；`open` 后再 `fstat` 只判类型/大小，不比对身份 | 若 `abs` 在 realpath 之后被换成指向沙箱外的符号链接：`open` 跟随并读到沙箱外文件正文回给客户端（jail 判定被绕过）；若 stat 与 open 之间被换成别的文件，fstat 也不会发现（读到的是 B 的大小/类型，仍被当 A 返回） | C5 `open` 带 `O_NOFOLLOW`（POSIX）+ `stat` 与 `fstat` 的 dev/ino 身份比对（换文件即 404）；导出两个纯/薄函数补判据 |
| R16-L6（其余悬置项裁决） | 低 | P-10 / P-15 / P-16 / P-17 / P-19 / P-20 / P-21 / P-22 | 见文末「悬置项处置总表」 | — | 裁决=接受现状/维持（理由逐条登记，不强行改动） |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 文档宣称统一 asyncHandler 但 0 引用（空转）↔ 11+2 处异步路由错误壳裸奔：C1 先落静默闸判据（改前 1 failed：`routes 内联 .catch(next)` 命中 11）→ 接线 → 绿；C6 再把错误表述改准确 |
| Q2 ↔ L2 | 裸 `*-key` 云头刻意未断言（空转）↔ 三凭据跨源不剥（裸奔）：C2 先加三头「必须剥」用例（红）→ 登记枚举 → 绿；负例（cache-key 类保留）锁不误伤 |
| Q3 ↔ L3 | 占位分支「留作注释不覆盖」（空转）↔ 分支不可测（裸奔）：C3 先写 `pickProviderTarget` 判据（红：导入失败）→ 实现 → 绿 |
| Q4 ↔ L4 | 注释「二进制不返回正文」vs 实现有损解码（空转/漂移）↔ 二进制路径无判据（裸奔）：C4 对齐注释 + 锁行为（变异探针：改 `latin1` 解码 → 红） |
| Q5 ↔ C6 | Express 5 行为表述错误（空转：文档说假话）↔ 真实失败模式（块体 async 不 return 会丢 rejection）无人文档化：C6 三处修正（纯文档，零行为变化） |
| Q1-Q5 同源 | C1 的静态闸（routes 不得手写 `.catch(next)`）同时把「新路由漏壳」这一裸奔面钉死；C5 的判据把 P-09 从「登记」转为「有闸可验」 |

### 变更单表（阶段一立项）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R16-C1 | 重构 | 空转 R16-Q1 / 裸奔 R16-L1（P-01） | `server/src/routes/*.ts`（9 文件 13 处）+ `server/tests/async-handler-wiring.test.ts`（新） | 11 处内联 `void x().catch(next)` + 2 个裸 `async` handler → 统一 `asyncHandler(...)`（逐处等价：同样的 req/res 入参、同样的 `.catch(next)`、同样不返回 promise） | 新判据（行为 4 条 + 静态闸 3 条）：改前 1 failed（`routes 内联 .catch(next)` 11 命中 / asyncHandler 计数 0）→ 改后全绿；既有 45 条相关判据全绿；tsc 0 | 写前 `.bak`（`codelens-run/backups/`）+ 本文件 |
| R16-C2 | 修复 | 空转 R16-Q2 / 裸奔 R16-L2（P-02） | `server/src/utils/redirect-headers.ts` + `server/tests/redirect-headers.test.ts` | 三个云厂商凭据头不在枚举也不被模式命中 → 显式登记（`ocp-apim-subscription-key` / `x-subscription-key` / `x-functions-key`）；文档化「裸 `*-key` 不做通配，只认已登记」 | 先加「三头跨源必剥」用例 → 红（3 failed）→ 登记 → 绿 12/12+；负例（`cache-key` / `idempotency-key` / `x-vendor-key` 保留）非恒真（变异探针） | 写前 `.bak` |
| R16-C3 | 增强 | 空转 R16-Q3 / 裸奔 R16-L3（P-18） | `server/src/services/proactive/run-target.ts` + `server/tests/proactive-run-target.test.ts` | 占位分支藏在 `resolveRunTarget` 末尾不可测 → 抽 `pickProviderTarget(providers)`（导出的纯函数），`resolveRunTarget` 尾部改调它；占位常量 `FALLBACK_RUN_TARGET` 导出 | 新判据：`pickProviderTarget([])` → deepseek/deepseek-v3；单 provider → defaultModel；defaultModel 空 → models[0]；models 空 → `''`；`resolveRunTarget` 7 条既有用例全绿 | 写前 `.bak` |
| R16-C4 | 增强 | 空转 R16-Q4 / 裸奔 R16-L4（P-11） | `server/src/services/artifacts/artifact.service.ts`（接口注释）+ `server/tests/artifacts-panel.test.ts` | 注释「二进制不返回正文」vs 有损 UTF-8 解码 → 注释改为真实契约（有损解码、无二进制标记、扩展需产品裁决）+ 判据锁行为 | 新用例：`00 ff fe 41` → `content` 含 2×U+FFFD + NUL + 'A'、`contentBytes===4`；变异探针（`latin1` 解码）→ 红 | 写前 `.bak` |
| R16-C5 | 增强 | 裸奔 R16-L5（P-09） | `server/src/services/artifacts/artifact.service.ts` + `server/tests/artifacts-panel.test.ts` | realpath→open 无防换链 → `openArtifactFile`（POSIX `O_NOFOLLOW`；Windows 退化只读）+ `sameFileIdentity(pre, post)`（dev/ino 比对，换文件即 404） | 新判据：`sameFileIdentity` 同文件 true / 异文件 false；POSIX 符号链接 open 必拒（win32 跳过）；既有 13 条制品判据全绿 | 写前 `.bak` |
| R16-C6 | 精炼 | 空转 R16-Q5 | `server/src/utils/async-handler.ts:1` + `docs/decisions/ADR-008.md:13` + `docs/spec.md:199` + `docs/phase1-architecture.md:121` | 「Express 5 不再自动捕获 async rejection」错误表述 → 准确表述（自动捕获的是**返回的** promise；不返回 promise 的写法会丢，故统一 `asyncHandler` 显式包装） | 零行为变化（纯注释/文档）；`assert-env-docs` / `check-arch-drift` / 全量测试全绿 | 写前 `.bak` |

> 说明：一张单只做一件事；C4 与 C5 同文件但分两次验收（先注释+判据，再守卫+判据），各留 `.bak` 与独立红→绿。

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 类型 | 红（改前/探针） | 实现（关键改动） | 绿（改后） |
|---|---|---|---|---|
| R16-C1 | 重构 | 新判据首跑 **2 failed \| 5 passed**：静态闸列出 11 处内联 `.catch(next)`（agent 1 / artifacts 1 / checkpoints 2 / judge 1 / mcp 3 / proposals 1 / routines 1 / runs 1）；`asyncHandler(` 计数 0 ≠ 13 | 9 个 route 文件 13 处统一 `asyncHandler(...)`：agent（/agent/stream）、artifacts（detail）、checkpoints（rollback + rollbackRun）、judge（deep-judge）、mcp（remove/connect/disconnect）、proposals（approve）、routines（/routines/:id/run）、rsi-scheduler（trigger + status 两个 async handler）、runs（resume）。等价性：旧 `(req,res,next)=>void x(req,res).catch(next)` ≡ `asyncHandler((req,res)=>x(req,res))`（返回 `(req,res,next)=>{void fn(req,res,next).catch(next)}`）；入参/next 调用/返回值 undefined 全同；fn 同步抛错同样同步冒泡给 Express。 | 接线后首跑 **1 failed \| 6 passed**：`agent.routes.ts` 注释里写了字面 `.catch(next)` 被静态闸抓到 → 改注释措辞（不写该字面串）→ **7/7 绿**；typecheck 0 |
| R16-C2 | 修复 | 先加 4 条判据 → **2 failed \| 12 passed**：`ocp-apim-subscription-key` / `x-subscription-key` / `x-functions-key` 跨源原样保留；三头不在枚举表 | `CROSS_ORIGIN_CREDENTIAL_HEADERS` 追加三头（显式登记，不放宽成裸 `*-key` 通配）；模式兜底注释写明「裸 *-key 不做通配（会误伤 cache-key/idempotency-key），已知 Azure 裸 *-key 走枚举登记」 | **14/14 绿**；变异探针（正则 `api[-_]?key` → `key`）→ 负例 1 failed（4 个头全被剥成 `{}`）→ 还原 → 14/14 |
| R16-C3 | 增强 | 先加 3 条判据 → **3 failed \| 7 passed**：`pickProviderTarget is not a function` | `run-target.ts` 新增导出 `FALLBACK_RUN_TARGET`（冻结）与 `pickProviderTarget(providers)`（空表→占位；否则首个 provider 的 defaultModel→models[0]→''；每次新对象）；`resolveRunTarget` 尾部改 `return pickProviderTarget(listProviders())`（行为等价） | **10/10 绿**（既有 7 条 + 新 3 条） |
| R16-C4 | 增强 | 契约注释与实现不符（文档级红：注释称「二进制不返回正文」，实现 `toString('utf8')` 有损解码）；判据对现状即绿 → 用变异探针取红 | `ArtifactDetail.content` 注释改写为真实契约（有损 UTF-8 解码、非法字节 U+FFFD、无二进制标记；二进制标记属响应契约扩展需产品裁决）；`contentBytes` 注释明确是原始字节数 | 新用例绿（14/14）；变异探针 `toString('utf8')` → `toString('latin1')`：**1 failed**（`expected '\u0000ÿþA' to be '\u0000\uFFFD\uFFFDA'`）→ 还原 → 14/14 |
| R16-C5 | 增强 | 先加 3 条判据 → **2 failed \| 15 passed**：`sameFileIdentity` / `openArtifactFile` 不存在（POSIX 符号链接例本机 win32 直接 return） | `artifact.service.ts` 新增导出 `sameFileIdentity(pre, post)`（dev+ino；ino=0 时只比 dev）、`openArtifactFile(abs)`（POSIX `O_RDONLY|O_NOFOLLOW`；Windows `O_NOFOLLOW` 为 null → 退化 `'r'`）；抽出 `statRegularArtifact()`；`get()` 在 `open` 后 `fstat` 增加身份比对（换文件 → `ArtifactNotFoundError: artifact 在读盘前被替换`） | **17/17 绿**（拆文件后：panel 14 + read-guard 3）；含 http 面 24/24 |
| R16-C6 | 精炼 | 文档事实错误：`async-handler.ts` 头注 / ADR-008:13 / spec.md:199 称「Express 5 不再自动捕获 async rejection」；实读 `server/node_modules/router/lib/layer.js:119,155`：`isPromise(ret)` → `ret.then(null, err => next(err))`（**返回的** promise 会被自动接） | 4 处注释/文档改准确（`async-handler.ts`、`ADR-008.md`、`spec.md`、`phase1-architecture.md`）：Express 5 只自动接「返回的」promise；会丢 rejection 的是不 return 的写法（块体 `void p.catch(next)` 等）；故约定统一显式 `asyncHandler` 包装 | 零行为变化：typecheck 0；全量 449/3719 绿；env/arch-drift 闸绿 |

### 行数棘轮红→绿（中途发现 · 本轮内闭合）

- `tests/artifacts-panel.test.ts` 追加 C4/C5 后 **316 行 > 300** → `check-file-size` 报 1 越线（exit 1）。
- 处置：C5 三条判据（不需 DB 夹具）拆到新文件 `tests/artifacts-read-guard.test.ts`（~90 行），panel 回收 14 条用例、~260 行 → 棘轮 **1175/1175 达标 / 0 越线**。
- 该调整只动测试文件归属（零用例删减：C4 在 panel，C5 在 read-guard）。

### 文件 / 备份 / 回滚点

- 源码改动（13）：`server/src/routes/{agent,artifacts,checkpoints,judge,mcp,proposals,routines,rsi-scheduler,runs}.routes.ts`、
  `server/src/utils/{async-handler,redirect-headers}.ts`、`server/src/services/proactive/run-target.ts`、
  `server/src/services/artifacts/artifact.service.ts`。
- 判据改动（5）：`server/tests/async-handler-wiring.test.ts`（新）、`server/tests/artifacts-read-guard.test.ts`（新）、
  `server/tests/artifacts-panel.test.ts`、`server/tests/redirect-headers.test.ts`、`server/tests/proactive-run-target.test.ts`。
- 文档（3+3）：`docs/decisions/ADR-008.md`、`docs/spec.md`、`docs/phase1-architecture.md`；本轮记录 `docs/review/round16-pending-wiring.md`、
  `docs/review/round16-vitest.json`（摘要）、`docs/review/round16-vitest.raw.json`（原始 JSON 已收敛为占位，避免大文件入库）。
- 每次写前自动备份在 `codelens-run/backups/20261222-14*/…__<path>.bak`（含探针改动的 3 次还原前备份）。
- 未改 `.self-upgrade/`、未改任何 protected 文件（0 命中，见下）。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R16-C1 行为 4 条 + 接线闸 3 条 | `tests/async-handler-wiring.test.ts`（新，7 用例） | asyncHandler 语义（3 参 / resolve 不调 next / reject 交同一 err / 同步抛错冒泡）+ routes 不得手写 `.catch(next)` + `asyncHandler(` 计数 13（9 文件）+ 导入来源 | `node node_modules/vitest/vitest.mjs run tests/async-handler-wiring.test.ts` | 7/7 |
| R16-C2 4 条 | `tests/redirect-headers.test.ts`（14 用例） | 三云头跨源必剥 + 枚举登记 + 同源保留 + 负例（cache-key / idempotency-key / x-cache-key / x-vendor-key 保留，锁「不放宽通配」） | `… run tests/redirect-headers.test.ts` | 14/14 |
| R16-C3 3 条 | `tests/proactive-run-target.test.ts`（10 用例） | 空表占位、单 provider 缺省链、返回新对象（不被调用方污染） | `… run tests/proactive-run-target.test.ts` | 10/10 |
| R16-C4 1 条 | `tests/artifacts-panel.test.ts`（14 用例） | 二进制/非法 UTF-8 有损解码、contentBytes 为原始字节数 | `… run tests/artifacts-panel.test.ts` | 14/14 |
| R16-C5 3 条 | `tests/artifacts-read-guard.test.ts`（新，3 用例） | sameFileIdentity（同/异文件）、POSIX 符号链接 open 必拒（win32 跳过）、普通文件回归锁 | `… run tests/artifacts-read-guard.test.ts` | 3/3 |
| 关联回归 | `tests/artifacts-panel-http.test.ts` 等 | 路由接线后 HTTP 面（403/400/404/413 映射）不回归 | `… run tests/artifacts-panel-http.test.ts` | 7/7 |

- 变异探针 2 次（C2 负例、C4 解码）+ 红基线 4 次（C1/C2/C3/C5），均实跑并还原；还原后相关文件复绿。
- 全量：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round16-vitest.raw.json` → **449 文件 / 3719 用例全绿**（1403/1403 suites；failed=0，pending=0）。基线（轮 15）：447 / 3701 → +2 文件、+18 用例。

---

## 阶段四 · 验收对账表（本轮 6 张单）

| 编号 | 轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R16-C1 | 16 | 重构 | 空转 R16-Q1 / 裸奔 R16-L1（P-01） | 9 route 文件 13 处异步 handler 统一 `asyncHandler` + 接线闸判据 | 验收绿 |
| R16-C2 | 16 | 修复 | 空转 R16-Q2 / 裸奔 R16-L2（P-02） | 登记 Azure 三枚裸 `*-key` 凭据头 + 负例（不放宽通配） | 验收绿 |
| R16-C3 | 16 | 增强 | 空转 R16-Q3 / 裸奔 R16-L3（P-18） | 占位分支抽 `pickProviderTarget` 纯函数 + 判据 | 验收绿 |
| R16-C4 | 16 | 增强 | 空转 R16-Q4 / 裸奔 R16-L4（P-11） | 制品 content 契约注释对齐 + 有损解码判据（变异探针） | 验收绿 |
| R16-C5 | 16 | 增强 | 裸奔 R16-L5（P-09） | 读盘前 TOCTOU 守卫（O_NOFOLLOW + dev/ino 身份比对） | 验收绿（POSIX 符号链接用例本机 win32 跳过） |
| R16-C6 | 16 | 精炼 | 空转 R16-Q5 | 修正 Express 5 async 错误冒泡错误表述（4 处注释/文档） | 验收绿（零行为变化） |

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server） | **449 文件 / 3719 用例全绿**（1403/1403 suites；基线 447/3701；+2 文件 +18 用例；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1175 文件 / 1175 达标 / 0 越线（存量豁免 93 件；较上轮 1173 +2 = 两份新判据文件；中途 316 行越线已拆文件修绿） | 0 |
| D4 漂移 | `.self-upgrade/baseline.json`（624 protected；sha256，CRLF→LF） | 5 条既有漂移（与轮 15 完全相同，未新增）/ 0 缺失；本轮 13 源码 + 5 判据 + 3 文档改动逐一核对 **0 命中 protected** | — |

---

## D4 重锚提案（模型只提案，guardian 执行）

1. **5 条既有漂移**（轮 1-8 既有，本轮未触碰）：
   - `tests/post-sync-verify.e2e.test.ts`
   - `tests/post-sync-verify.unit.test.ts`
   - `src/services/judge/eval-rate.ts`
   - `src/services/judge/tool-discipline.ts`
   - `src/services/rsi/iteration-gate.ts`
   - 提案：guardian 在确认这 5 条漂移已被理解（对应轮 1-8 的已验收改动）后，逐条重锚（写前备份 `baseline.json`；`auditReanchor` 留痕；`protectedHashDelta` 会被标 anomaly，需人工确认后落盘）。
2. **新增 tests/ 判据文件纳入 baseline**（当前 tests/ 共 244 份，其中 53 份不在 protected = 「added」）：
   - 轮 11（4）：`regex-safety-gate`、`redirect-headers`、`utf8-boundary`、`sys-exec-sink`；
   - 轮 12（6）：`governance-budget`、`governance-contract`、`governance-heldout`、`governance-monotonic`、`governance-orchestration`、`governance-revocation`；
   - 轮 13（1）：`memory-knowledge`；
   - 轮 14（2）：`artifacts-panel`、`artifacts-panel-http`；
   - 轮 15（1）：`anchor-query-validation`；
   - 轮 16（2）：`async-handler-wiring`、`artifacts-read-guard`；
   - 其余 37 份为此前其它改动新增（同属 added 态，建议一并 `--baseline` 纳入或分批确认）。
   - 提案：guardian 按 `--baseline` 流程把这 53 份纳入 protected（新文件纳入属「加固尺子」，不触发 protectedHashDelta）。
3. 本轮改动文件命中 protected 的清单：**空**（无需还原）。

---

## 悬置项（P-01..P-22）处置总表（轮 16 更新）

| 编号 | 轮 16 处置 | 说明 |
|---|---|---|
| P-01 asyncHandler 死代码/文档漂移 | **本轮已修（C1+C6）** | 13 处接线 + 判据；文档表述改准确 |
| P-02 裸 `*-key` 头 | **本轮已修（C2）** | 三头显式登记 + 负例（不放宽通配） |
| P-03..P-07 | 轮 15 已修（C1..C5），本轮复核通过 | 见 `docs/review/round15-governance-pending.md` |
| P-08 FIFO/设备阻塞 | 轮 15 已修（C8），本轮复核通过（stat 先于 open 保持） | — |
| P-09 realpath→open TOCTOU | **本轮已修（C5）** | O_NOFOLLOW（POSIX）+ dev/ino；win32 退化路径残留登记 |
| P-10 artifact list 无分页 | 裁决=接受现状 | 加 limit 属响应契约变更，需产品裁决；当前调用面小 |
| P-11 二进制/非 UTF-8 解码 | **本轮部分闭合（C4）** | 契约注释对齐 + 行为锁定；`binary` 标记/415 属响应契约扩展 → 待产品裁决 |
| P-12..P-14 | 轮 15 已补/已修，本轮复核通过 | — |
| P-15 rsi RUN_MAX_ROWS=50 | 裁决=接受现状 | 保守上限；扩大拉高每 tick 成本 |
| P-16 rsi 命名拼写 | 裁决=接受现状 | 导出面契约，重命名收益低/破坏 import |
| P-17 rsi cron L/W/# 与 DST | 裁决=接受现状 | 文档已声明不支持 L/W/#；DST 属已知限制 |
| P-18 resolveRunTarget 占位分支 | **本轮已闭合（C3）** | 抽纯函数 + 判据（不再「留作注释」） |
| P-19 scheduler.service.ts 冗余 cast | 裁决=接受现状（protected） | 按 D4 红线不动 |
| P-20 regex-safety 有意误拒 | 裁决=接受现状 | 文件头已声明；`{,3}` 按有界处理 |
| P-21 治理层默认休眠 | 维持默认休眠 | gateFor() 仍返回 undefined；启用改每个工具调用准入行为 → 需产品签发流程 |
| P-22 AnchorService 模块级 _db/setDb | 保留 | protected 的 `tests/self-upgrade/anchor.test.ts` 夹具；生产走构造器注入 |

---

## 收口与剩余风险

- 最高价值产出：把 P-01/P-02/P-09/P-11/P-18 五个悬置项收敛；把三份文档的「Express 5 不自动捕获 async rejection」错误表述改成实测口径（`router/lib/layer.js` 只自动接**返回的** promise）；9 个 route 文件 13 处异步 handler 统一到 `asyncHandler` 并用静态闸钉死（routes 目录不得再出现 `.catch(next)`，计数 13）；跨源重定向补上 Azure 三枚裸 `*-key` 凭据头且用负例锁住「不放宽成通配」；制品读盘补上 O_NOFOLLOW + dev/ino 身份比对的双重 TOCTOU 守卫并锁行为；`resolveRunTarget` 的「永不抛」占位档从不可测变为可判据。
- 全量 449 文件 / 3719 用例、typecheck、env 闸、arch-drift、棘轮 1175/1175 全绿；D4 零新增漂移（0 protected 命中）。
- 剩余风险：
  1. **D4（人工）**：5 条既有漂移未重锚；53 份 added 判据文件（含本轮 2 份）待 guardian `--baseline` 纳入；提案见上。
  2. **C5 平台差**：本机 win32，`fs.constants.O_NOFOLLOW` 为 null（退化 `'r'`；POSIX 符号链接用例直接 return 跳过）。Windows 上「stat 之前被换链」的窗口只能靠平台语义约束（建符号链接需特权），「stat 之后换文件」由 dev/ino 身份比对兜住（本机已验证 dev/ino 可用）；POSIX 的 ELOOP 路径需在 POSIX 环境复验一次。
  3. **C1 静态闸脆弱性（有意）**：`asyncHandler(` 计数钉死 13。新增异步路由必须同步更新判据（红会提醒）；这是「缺闸即补闸」的代价，已在判据文件内说明。
  4. **C2 行为收紧（有意）**：跨源时 `ocp-apim-subscription-key` / `x-subscription-key` / `x-functions-key` 从「原样发送」变为「剥离」。若存在依赖跨源携带这三头的私有链路，需要改成同源或显式豁免（当前仓库内 0 引用）。
  5. **P-11 未做二进制标记**：`content` 仍是有损 UTF-8 文本；`binary` 标记 / 415 属响应契约扩展 → 待产品裁决。
  6. **C5 导出面扩大**：`openArtifactFile` / `sameFileIdentity` 从 service 模块导出供判据直测（服务端内部模块，非 HTTP 契约）。
  7. **接受现状项**：P-10、P-15、P-16、P-17、P-19、P-20、P-21、P-22（理由见上表）。
  8. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在 `docs/review/round16-pending-wiring.md`（本文件）；汇总计数在 `docs/review/round16-vitest.json`；同名 `.raw.json` 为占位（避免大 JSON 入库）。
  9. **EOL**：本轮改动文件保持原行尾（D4 0 漂移；未做归一化）。

