# 轮 11 诊断与执行记录 · 靶区：安全与可靠性工具层（`server/src/utils/` + 两个直接消费边界）

> 轮次：11（2026-12-22）· 模式：混合（诊断 → 修复 / 增强）
> 靶区（自主确定）：`server/src/utils/`（regex-safety / regex-alternation / redirect-headers / utf8 /
> sse / hmac / digest / json-repair / ssrf-guard / tool-name / approval-secret / sandbox-probe / errors /
> build-info / fatal-stats / hash）及其直接消费边界 `server/src/tools/builtin/sys-exec.sink.ts`、
> `server/src/tools/builtin/code-search.tool.ts`。
> 选靶依据：轮 1-10 已深度处理 rsi/cross-generation（轮1）、judge+网关（轮2）、客户端审批链（轮3）、
> 编排（轮4）、agent 主循环（轮5）、post-sync-verify（轮6-8）、scripts 闸门层（轮9）、主动型子系统（轮10）。
> `server/src/utils/` 从未被互审（全日志 grep：`utils/` 仅 1 次顺带提及）；且源码自认两处判据缺口
> （`regex-safety.ts` 尾部 G4「0 vitest 判据」、`redirect-headers.ts`「用例目前不在 tests/ 里」）。

---

## 阶段一 · 双清单（双循环互审）

### 方向一（以代码逻辑审代码质量 → 质量空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R11-Q1 | 高 | `server/src/utils/regex-safety.ts:104` / `regex-alternation.ts:139` | 灾难性回溯（ReDoS）闸 `checkRegexPattern` 一族在 `tests/` **0 命中**（文件尾自认 G4 缺口）。`tests/self-upgrade/code-search.test.ts` 头注释自称覆盖「`(a+)+$` 与超长模式必须在 new RegExp 之前被拒」，但该文件 regex 用例只有 `[`（SyntaxError 分支）与 `function (alpha|beta)`（正常匹配）两条 —— 闸的分支删掉也全绿 | 闸是 `code.search(regex:true)` 在 `new RegExp` **之前**唯一防护；把 `hasAmbiguousAlternation` 或 `hasNestedUnboundedQuantifier` 分支删掉/改坏，3519 条全量用例照绿，单线程事件循环可被一条 `(a+)+$` 卡死 | 新增 `tests/regex-safety-gate.test.ts`：必拒表 / 必放表 / 长度上限 / 空模式 / 两闸互补 / code.search 端到端；变异探针证明非恒真 |
| R11-Q2 | 中 | `server/src/utils/redirect-headers.ts:44,60` | 跨源重定向凭据剥离 `isSameOrigin` / `stripCrossOriginCredentials` 在 `tests/` **0 命中**（文件尾自认「该用例目前不在 tests/ 里」；`http-request.tool.ts:255` 自认「只在 tests/ 之外被验证过」） | 出站头 VERBATIM 直传，它是「对方回 302 就偷走 Authorization/Cookie/X-Api-Key」的唯一防线；改坏无任何用例会红 | 新增 `tests/redirect-headers.test.ts`：枚举表 10 个头 + 模式兜底头 + 同源保留 + 默认端口归一 + scheme/port 变更 + 新对象语义 + 不误伤 tokenizer |
| R11-Q3 | 中 | `server/src/utils/utf8.ts:14,28` | `utf8TrimIncompleteTail/Head` 是 `sys.exec` 与 `fs.read` 截断输出的字符边界唯一闸，**0 测试**（tests/ 0 命中） | 边界退错一位（`>` 改 `>=`）会把完整字符丢掉或留 U+FFFD，中文/emoji 才可见，英文夹具永远绿 | 新增 `tests/utf8-boundary.test.ts`：1/2/3/4 字节完备与残缺、连续续字节、全续字节、head/tail 对切拼接无 U+FFFD |
| R11-Q4 | 中 | `server/src/tools/builtin/sys-exec.sink.ts:25` | `makeSink` 三条不变式（容量 / 字符边界 / 摊还 O(1)）只写在注释里，`tests/` **0 命中**（`sys-exec.test.ts` 只测了 100KB ASCII 的 truncated 一路） | 容量越线、接缝 U+FFFD、折叠退化都无判据（且其中一条真的坏了，见 L1） | 新增 `tests/sys-exec-sink.test.ts`：容量上界、接缝无 U+FFFD、truncated 口径、头尾保留、10000 小 chunk 折叠 |

### 方向二（以代码质量审代码逻辑 → 逻辑裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R11-L1 | 中 | `server/src/tools/builtin/sys-exec.sink.ts:61` | `text()` 的「未截断」分支 `if (total <= usable) return head.toString('utf8') + tail.toString('utf8')` 不做边界归一并**分别** decode —— 当 `headLimit < total <= usable` 且多字节字符横跨 head/tail 接缝时，输出出现 **U+FFFD**。实测 `makeSink(1000)` + 798 字节中文：`truncated=false`、`hasFFFD=true`、801 字节。违反文件头不变式 2「接缝必须落在 UTF-8 字符边界，中文/emoji 不得出现 U+FFFD」 | 工具输出出现替换符（且 truncated=false 让人以为原文如此）；`sys.exec` 每次输出都要走这里 | 未截断分支改 `Buffer.concat([head, tail]).toString('utf8')`（此时 head+tail 覆盖全部字节，拼回 Buffer 后无接缝） |
| R11-L2 | 中 | `server/src/utils/regex-alternation.ts:86-92`（`collectGroups`） | `)` 之后 `while (pattern[next] === ' ') next += 1;` **跳过空格**再找量词 —— 把 `(a|aa) +` 当成「组 + 无界重复」判 true（实测 `checkRegexPattern('(a|aa) +')` → ok:false），而 JS 正则里 `+` 量化的是空格；同文件配套的 `hasNestedUnboundedQuantifier` **不跳空格** → 两闸口径分叉 | 误拒安全模式（用户被要求改写本来无害的正则）；口径分叉让「哪条闸先命中」不可预期 | 量词只看紧邻 `pattern[i + 1]`（删掉跳空格），补「量词紧邻判定」判据 |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L2 | 同一模块的两面：L2 是逻辑裸奔（跳空格→误拒），Q1 是判据缺位（0 vitest）。**先写 Q1 判据表 → `(a|aa) +` 必放行一条转红** → 修 L2 转绿（实测红：3 failed \| 32 passed）。 |
| Q3 ↔ L1 | 边界函数 0 判据（Q3）↔ sink 未截断分支绕过边界裁剪出 U+FFFD（L1）。sink 判据里的「未截断承接缝」一条即 L1 的红：修前 `1 failed \| 9 passed` → 修后 10/10。 |
| Q2 ↔ http.request | 跨源剥凭证 0 判据；变异探针（`sameOrigin = true`）→ 5 条转红，证明判据钉在命门上。 |
| Q4 ↔ L1 | makeSink 0 测试 ↔ 接缝 bug。Q4 判据把 L1 钉红即咬合闭环。 |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R11-L1/C5 | `tests/sys-exec-sink.test.ts`（10 条）+ 变异探针（回退成旧拼接 → 1 failed） | `sys-exec.sink.text()` 未截断分支 `Buffer.concat` | 无（纯函数；bytesTotal/truncated 读数即对外事实） |
| R11-L2/C6 | `tests/regex-safety-gate.test.ts`「量词紧邻判定」+ 必放行表 2 条 | `collectGroups` 只看紧邻量词 | 无（纯函数） |
| R11-Q1/C2 | 新文件 35 条（必拒 16 / 必放 13 / 边界 2 / 端到端 4）+ 变异探针（关掉交替闸 → 7 failed） | `code.search` handler 在 `new RegExp` 前调 `checkRegexPattern` | 无（纯函数） |
| R11-Q2/C3 | 新文件 10 条 + 变异探针（`sameOrigin = true` → 5 failed） | `stripCrossOriginCredentials`（消费于 `http-request.tool.ts:180`） | `credentialsDropped` 事实字段（既有） |
| R11-Q3/C4 | 新文件 11 条 + 变异探针（`>` → `>=` → 3 failed） | `utf8TrimIncompleteTail/Head`（消费于 fs-read / sys-exec.sink） | 无 |

### 变更单表（轮 11）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R11-C1 | 修复 | 裸奔 L1 | `server/src/tools/builtin/sys-exec.sink.ts:61` | 未截断分支两次 toString → 接缝 U+FFFD；→ `Buffer.concat([head, tail]).toString('utf8')` | `makeSink(1000)`+`中×266`：`text()==='中×266'`、无 U+FFFD；既有 10/10 | 写前 .bak（`20261222-104608…sys-exec.sink.ts.bak`） |
| R11-C2 | 增强 | 空转 Q1 | `server/tests/regex-safety-gate.test.ts`（新，35 用例） | ReDoS 闸 0 vitest 判据 → 必拒/必放/边界/两闸互补/工具端到端 | 35/35 绿；变异探针 7 failed | 新文件 |
| R11-C3 | 增强 | 空转 Q2 | `server/tests/redirect-headers.test.ts`（新，10 用例） | 跨源剥凭据 0 判据 → 表驱动 + 新对象语义 | 10/10 绿；变异探针 5 failed | 新文件 |
| R11-C4 | 增强 | 空转 Q3 | `server/tests/utf8-boundary.test.ts`（新，11 用例） | 字符边界裁剪 0 判据 → 表驱动 + 任意切点无 U+FFFD | 11/11 绿；变异探针 3 failed | 新文件 |
| R11-C5 | 增强 | 空转 Q4 | `server/tests/sys-exec-sink.test.ts`（新，10 用例） | makeSink 0 判据 → 三条不变式 + 折叠 | 10/10 绿（修 L1 前 1 failed） | 新文件 |
| R11-C6 | 修复 | 裸奔 L2 | `server/src/utils/regex-alternation.ts:86-92` | `)` 后跳空格找量词（与嵌套闸口径分叉、误拒 `(a|aa) +`）→ 只看 `pattern[i+1]` | 必放行表 2 条 + 紧邻判定 1 条转绿；红基线 3 failed | 写前 .bak（`…104608…regex-alternation.ts.bak`） |

---

## 阶段二 · 逐张单红→绿验证（实跑）

| 单 | 红（改前/探针） | 修 | 绿（改后） |
|---|---|---|---|
| R11-C1 | 探针：回退成 `head.toString + tail.toString` → `sys-exec-sink.test.ts` **1 failed \| 9 passed**（`未截断但已过 headLimit：接缝不得出现 U+FFFD` 断言 `expected true to be false`）；更早的独立探针实测 `truncated=false hasFFFD=true bytes=801` | `Buffer.concat([head, tail]).toString('utf8')` | **10/10** |
| R11-C6 | 探针：回退成跳空格版 → `regex-safety-gate.test.ts` **3 failed \| 32 passed**（`(a|aa) +`、`(a|aa)  {2,}`、`量词紧邻判定`） | `const quantifier = pattern[i + 1]` | **35/35** |
| R11-C2 | 变异探针：`if (false && hasAmbiguousAlternation(pattern))` → **7 failed \| 28 passed**（6 条必拒 + 1 条端到端；其中 `(a|aa)+` 端到端还真的跑了 1381ms 的文件扫描） | 恢复（无实现改动，纯补判据） | **35/35** |
| R11-C3 | 变异探针：`const sameOrigin = true;` → **5 failed \| 5 passed**（枚举表/大小写/模式兜底/http→https/端口） | 恢复 | **10/10** |
| R11-C4 | 变异探针：`need >= back + 1` → **3 failed \| 8 passed**（完整字符被丢：`abc`→`ab`、`41e4b8ad`→`41`） | 恢复 | **11/11** |
| R11-C5 | 与 R11-C1 同一红（Q4 判据把 L1 钉红） | 同 C1 | **10/10** |

靶区复跑（四份判据一起）：`Tests 66 passed (66)`，exit 0。

### 文件 / 备份 / 回滚点

- 改动（源码 2）：`server/src/tools/builtin/sys-exec.sink.ts`、`server/src/utils/regex-alternation.ts`（另：
  `regex-safety.ts` / `regex-alternation.ts` 尾部「G4 缺口」注释同步为「轮 11 已补判据」，纯注释）。
- 新增判据（4）：`server/tests/regex-safety-gate.test.ts`(35)、`server/tests/redirect-headers.test.ts`(10)、
  `server/tests/utf8-boundary.test.ts`(11)、`server/tests/sys-exec-sink.test.ts`(10)。
- 探针改动的 4 个文件（regex-safety / redirect-headers / utf8 / regex-alternation / sys-exec.sink）均已按
  原样恢复并复跑全绿；每次写前备份在 `codelens-run/backups/20261222-10/11…__*.bak`。
- 临时探针脚本（`server/scripts/_tmp-*.mjs` / `_tmp-*.test.ts`）已全部删除（cleanup 实跑 removed 15 → 2）。

## 阶段三 · 测试备注

- 运行方式：`cd server && node node_modules/vitest/vitest.mjs run <file>`。
- 设计要点：全部表驱动 + 负例（必拒/必放成对）；分界用例钉常量（`MAX_REGEX_PATTERN_LENGTH`、
  `TRUNCATE_NOTICE_RESERVE`、`total === usable`）。
- 行数：4 个新文件各 ≤150 行；改动的 2 个源码文件均 <300 行（`check-file-size` 1163/1163 达标）。

## 阶段四 · 验收对账表

| 编号 | 轮次 | 类型 | 来源 | 处理 | 状态 |
|---|---|---|---|---|---|
| R11-C1 | 11 | 修复 | 裸奔 L1 | sink 未截断分支 Buffer.concat 消 U+FFFD 接缝 | 验收绿 |
| R11-C2 | 11 | 增强 | 空转 Q1 | ReDoS 闸 35 条判据 + 变异探针 | 验收绿 |
| R11-C3 | 11 | 增强 | 空转 Q2 | 跨源凭据剥离 10 条判据 + 变异探针 | 验收绿 |
| R11-C4 | 11 | 增强 | 空转 Q3 | utf8 边界 11 条判据 + 变异探针 | 验收绿 |
| R11-C5 | 11 | 增强 | 空转 Q4 | makeSink 10 条判据（含把 L1 钉红） | 验收绿 |
| R11-C6 | 11 | 修复 | 裸奔 L2 | collectGroups 量词紧邻（删跳空格），误拒纠正 | 验收绿 |

## 守护门禁（实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（server） | 0 输出 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（server 全量） | **437 文件 / 3585 用例全绿**（基线 433/3519；+4 文件 +66 用例） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1163 文件 / 1163 达标 / 0 越线 | 0 |
| D4 漂移核验 | 逐条对 `.self-upgrade/baseline.json`（624） | 619 一致 / 5 漂移（全是轮 1-8 既有）/ 0 移除 / 0 新增哈希漂移；新增 4 判据文件在 `tests/`（不在基线哈希内，属 added 待人工重锚） | — |

## 剩余风险

1. **D4（人工）**：5 条既有漂移（post-sync-verify.e2e/unit、judge eval-rate/tool-discipline、rsi iteration-gate）
   未重锚；本轮 0 新增。新增 4 份 `tests/` 判据文件需人工 `--baseline` 纳入（现状：基线为 2026-12-19 快照，
   已有 54 个后加 `tests/` 文件同样处于「added」态）。
2. **`async-handler.ts` 死代码**：`asyncHandler` 全仓 0 引用（仅 docs/spec 与 ADR-008 文案宣称「统一经它包装」，
   实际各路由用内联 `void x().catch(next)`）。删/接线属另一议题，本轮未动（另立单）。
3. **跨源凭据头覆盖**：模式兜底只认 `api[-_]?key|token|secret|password|passwd|credential|signature|authorization`
   （分隔符边界）；`x-subscription-key` / `x-functions-key` 这类「裸 *-key」云厂商头不在内（测试刻意未断言）。
   收紧会误伤 `cache-key` 类普通头——需人裁决是否扩表。
4. **regex 闸已知保守面**：`(?:x(a+))*` 有意误拒（文件头声明）；`{,3}` 之类按有界处理（与 JS 语法一致）。
5. **`sink.text()` 未截断分支**：修后仍是对整段 Buffer 一次性 decode（与旧行为同量级）；超大 limit 不担心 O(n)。
6. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在本文件；需辅助同步回主日志（同轮 10 约定）。
7. **EOL**：`write_file`/`edit_file` 可能整文件转 CRLF（轮 9 已知坑）；本轮改动文件如出现 CRLF，`sha256`
   口径（latin1 + `\r\n`→`\n`）下不构成 D4 漂移，测试亦不受影响；如需统一 LF 由人顺手归一。
