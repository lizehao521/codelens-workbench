# M2 对抗互审 · 审查方 A（异结构：质量入口 → 语义入口）

## 1. 审查范围与结论

- **快照**：`docs/review/m2-r128/snap1/`（对应 2026-12-31 16:31 UTC+8 的 `codelens-wt-a`，分支 `rsi-a`）。审查时逐文件 `diff -rq` 比对，snapshot 与 wt-a 当前工作区**完全一致**（无漂移）。
- **被审文件（5 个）**：
  - `server/src/services/mcp/mcp-path-discipline.ts`（改，78 行）
  - `server/tests/mcp-arg-flags.test.ts`（新增，41 行）
  - `server/tests/r122-dogfood-root.test.ts`（新增，27 行）
  - `docs/review/_r122_dogfood.mjs`（改，68 行）
  - `docs/review/value-check.json`（改，+2 条 R129-C1/C2）
  - 上下文（未改）：`server/src/services/mcp/mcp-manager.service.ts`、`docs/review/round124-dogfood.txt`、`docs/review/round126-dogfood.txt`
- **只读动作**：`git diff/show/status`、grep、`node -e` 语义复算、`node docs/review/_r122_dogfood.mjs`（只读探针）、`node scripts/check-value.mjs --root=<wt-a> --json`（只读闸）、`node scripts/check-file-size.mjs --root=<wt-a>`（只读闸，未用 `--tighten`）。未修改任何被审代码/配置/数据。
- **结论一句话**：R129-C1 的 args 修复方向正确、新单测在旧实现下确实会红；但 **`value-check.json` R129-C1 `alt_cost="中"` 不在枚举（已实证 check-value V1 FAIL）**，且探针存在逻辑重复/判据自相矛盾/死代码，R129-C2 改行还打坏了 R128 的破坏夹具 M3 find 串。

---

## 2. 质量入口（6 信号）

| 信号 | 读数 | 结论 |
|---|---|---|
| 复杂度/重复 | `isResolvableArg` 在 `mcp-path-discipline.ts:20-23` 与 `_r122_dogfood.mjs:40` **两份实现**；正则 `/^[a-z][a-z0-9+.-]*:\/\//i` 又与 `isPathLike`（`mcp-path-discipline.ts:28`）重复 | 当前两份逐字等价（已并排核对），但无共享来源 → 漂移风险（见 F3） |
| 布尔旗标 | 探针 `ok = servers.every(allExist) && importsResolver && callsResolver && absolutePathsInConfig.length===0`（`_r122_dogfood.mjs:66`） | 命名可读；`wiring` 布尔来自字符串匹配，粒度粗（见 F4/F8） |
| 深层嵌套 | 无新增深层嵌套（最长 2 层 map/loop） | OK |
| 全局状态 | 无新增模块级可变状态；`resolveServerEntryPaths` 仍为纯函数 | OK |
| 循环依赖 | 新增 import 仅 `node:path` 既有 + 测试新增 builtins/vitest；无环 | OK |
| 文件行数棘轮 | `node scripts/check-file-size.mjs --root=codelens-wt-a` → `1688 文件 / 0 越线 / PASS`；`scripts/file-size-baseline.json` 未在 diff 中（**ceiling 未被抬**）；`mcp-path-discipline.ts` 78 行 < 300；`mcp-manager.service.ts` 354 ≤ 358；新测试 41/27 行 | OK（已实证） |

---

## 3. 发现表

> 状态：**已证实** = 有命令输出/逐行代码证据；**推测** = 未实跑、待互审核对。

| 编号 | 级别 | 位置(文件:行) | 问题 | 证据/复现 | 建议（不改代码） |
|---|---|---|---|---|---|
| F1 | **P0** | `docs/review/value-check.json:47` | R129-C1 `alt_cost="中"` 不在 `check-value.mjs` 枚举 `零/低/高`（`scripts/check-value.mjs:36`、`:80`）→ V1 **FAIL**，价值闸红 | **已证实**：`node scripts/check-value.mjs --root="C:/Users/Admin/Desktop/codelens-wt-a" --json` 输出 `V1 FAIL：1 处数据面不合契约；detail: id=R129-C1: alt_cost 不在枚举 零/低/高`，`ok:false`；其余 V2/V3/V4/V6/V7/V8/V9 均 PASS/SKIP/WARN | 把 R129-C1 的 `alt_cost` 改为枚举内取值（按 `alt_cost_reason`「替代做不到」语义应为 `高`，或按成本口径裁决 `低`），并重跑 check-value 至 V1 PASS；不要为「中」扩枚举而不登记 |
| F2 | P1 | `docs/review/_r122_dogfood.mjs:40` ↔ `server/src/services/mcp/mcp-path-discipline.ts:20-23` | 探针**复制**了一份 `isResolvableArg` 规则做复算，而不是调用真实实现（对比 `_r123_dogfood.mjs:13-15` 直接 import TS）。TS 规则改了探针不会跟随 → 探针 PASS 可对真实回归假绿 | **已证实**：两份表达式逐字等价（`a.length > 0 && !a.startsWith('-') && !/^[a-z][a-z0-9+.-]*:\/\//i.test(a)` vs `if (arg.length===0||arg.startsWith('-')) return false; return !/^...:\/\//i.test(arg)`）；探针只读源码字符串 `src.includes('path.isAbsolute')`/`src.includes('isPathLike')`（:34-37），**未**把 `isResolvableArg` 纳入符号检查，也不在 `ok` 里。若仅回退 TS args 解析到 `path.resolve(cwd,arg)`，脚本仍会 PASS | 让探针直接加载/转译真实模块（或至少对 `isResolvableArg` 符号+行为做契约断言），并把「探针 PASS」与「真实实现行为」绑定；否则把探针降级为「配置体检」而不是「路径纪律验用」 |
| F3 | P1 | `server/src/services/mcp/mcp-path-discipline.ts:22` | 协议识别只认 `scheme://`：`mailto:`、`node:fs`、`data:`、`urn:` 仍被当相对路径拼成 `<cwd>/...`；且与 env 侧 `isPathLike`（:26-29，`node:fs` 无 `/` 判为非路径）口径不一致 | **已证实**（`node -e` 按同式复算）：`node:fs` → `C:\repo\server\node:fs`；`mailto:a@b` → `C:\repo\server\mailto:a@b`；`urn:x:y` → `C:\repo\server\urn:x:y`；`data:text/plain,hi` → `C:\repo\server\data:text\plain,hi`；而同一字符串放 env 侧 `isPathLike('node:fs')=false`（保留）。`file:///C:/x`、`https://x/y` 则正确保留 | 明确「URL/URI scheme」判定是否应只限 `://`；若要覆盖 `scheme:` 需与 env 侧共用同一判定函数（单点定义），并在注释/测试写清 `mailto:`/`node:fs` 预期 |
| F4 | P1 | `docs/review/_r122_dogfood.mjs:44-46` | 探针新语义保留 flag/URL 后，`exists`/`allExist` 仍对**全部** `resolvedArgs` 做 `fs.existsSync`：一旦配置加入 `--stdio`/`-y`/URL，`exists` 必为 false → 探针恒 FAIL（与新语义自相矛盾）；反之 `rawArgs=[]` 或 `cfg.servers=[]` 时 `[].every(Boolean)` 真空为 true | **已证实**（读码）：`resolvedArgs.map(a=>fs.existsSync(a))` 对 `--stdio` 会查盘；当前配置 `server/config/mcp-servers.json` 仅 1 个相对路径参数所以实测 PASS（`allExist:true`）；空数组真空通过为 JS 语义**已证实** | `exists` 只对 `isResolvableArg(a) && !path.isAbsolute(a)` 的项（或仅对绝对化后的路径项）判存在；`cfg.servers`/`args` 为空时显式判 FAIL/UNEXEC 而不是真空绿 |
| F5 | P1 | `docs/review/_r122_dogfood.mjs:54-63` | 文件头承诺第 3 条「解析结果与进程 cwd 无关（换 cwd 得到同一绝对路径）」**未被验证**：`a1=path.resolve(base,a)`、`a2=path.resolve(altBase,a)` 对相对路径恒不相等，`if (a1===a2) out.cwdIndependent=true` 永不触发；且 `cwdIndependent` 不进 `ok`；`base` 写死 `path.resolve(SERVER)`（:41）与进程 cwd 无关 | **已证实**（读码；实跑输出 JSON 中**没有** `cwdIndependent` 字段，实测 `node docs/review/_r122_dogfood.mjs` 输出仅有 configFile/servers/absolutePathsInConfig/wiring/resolverSymbol）。这是历史遗留，但本轮改了这个文件的 ROOT/底座，仍原样保留 | 要么删掉/改写第 3 条承诺与死分支，要么真正换 `baseCwd` 调用真实解析函数并断言结果一致；至少不要让「未验证」的字段看起来像判据 |
| F6 | P1 | `docs/review/_r128_mutation_probe.mjs:82` | R129-C2 改写了 `_r122_dogfood.mjs:17` 的 ROOT 行，R128 破坏夹具 M3 的 `find` 串仍是旧行 `... : path.join(path.resolve(HERE, '../..'), 'server');` → `orig.includes(find)` 失配，将记录 `M3: FIXTURE-ERROR（find 串未命中，未产生变异）`，破坏夹具由 3/3 退化 | **已证实**（静态比对：`_r128_mutation_probe.mjs:82` 的 find 串 vs `_r122_dogfood.mjs:17` 现内容；探针源码 :62-66 失配即返回 FIXTURE-ERROR） | 同步更新 M3 的 `find` 串（或改为锚点更稳的替换），重跑 `_r128_mutation_probe.mjs` 确认 M3 KILLED；任何改动被夹具 find 的脚本都应在同轮更新夹具 |
| F7 | P1 | `server/src/services/mcp/mcp-path-discipline.ts:36`、`:46` | `--path=./x` 这类 `--flag=<相对路径>` 被 `startsWith('-')` 整体豁免，flag 内的相对路径**不**绝对化（漏放）；同时 doc 注释仍写「`args`：相对路径按 cwd 解析；绝对路径不动」，未提 flag/URL/空串豁免 → 注释失真 | **已证实**（`node -e` 同式复算）：`--path=./x` → `--path=./x`（原样）；`--config=x.json` → 原样；对照 `./rel` → `C:\repo\server\rel`。旧实现下 `--path=./x` → `C:\repo\server\--path=./x`（也错，但新实现是「不处理」而非「解析」） | 明确契约：若 flag 内嵌路径不在本轮范围，就把注释改为「仅非 `-` 开头、非 `://` 的参数按 cwd 解析」并在用例里钉住 `--path=./x` 现状；若要覆盖则需解析 `=` 右侧路径 |
| F8 | P1 | `server/tests/mcp-arg-flags.test.ts:13-40` | 新用例覆盖面偏窄：只测 `--stdio`、`-y`、`--config=x.json`、`https://x/y`、裸文件名；未测空串、`-`、`--`、`./rel`、`../x`、`file://`、`mailto:`/`node:fs`、`--path=./x`、带空格值、`C:\abs`（跨平台）、显式 `cwd` 下 flag 不被拼、以及 env 分支不受影响 | **已证实**（逐行读测试） | 补边界用例表（尤其 F3/F7 的口径），把「新规则边界」写成可判红断言；否则 F3/F7 的口径漂移无任何测试会捕获 |
| F9 | P2 | `docs/review/_r122_dogfood.mjs:17` | `--root=` 语义从「server 目录」改为「仓库根」是**破坏性 CLI 契约变更**：旧调用 `--root=<repo>/server` 现读 `<repo>/server/server/config/mcp-servers.json` → ENOENT | **已证实**：`node docs/review/_r122_dogfood.mjs --root="C:/Users/Admin/Desktop/codelens-wt-a/server"` → `ENOENT ...\server\server\config\mcp-servers.json`，exit 1 | 确认仓内无旧调用方（grep 仅测试/文档）；建议文件头/RSI 记录显式标注「`--root=` 语义改为仓库根（与同批 6 脚本一致）」，避免外部旧习惯调用 |
| F10 | P2 | `docs/review/_r122_dogfood.mjs:34-37`、`:66` | `resolverSymbol` 只查 `path.isAbsolute`/`isPathLike` 两个字符串；`ok` 不含 `resolverSymbol`；`r122-dogfood-root.test.ts:19,25` 只断言 `stdout.toContain('PASS')`，未断言退出行为的精确输出行（若 JSON 路径含 `PASS` 字样会假绿） | **已证实**（读码；当前实测输出 `PASS 自用验用…` 且 JSON 不含 PASS 字样） | 断言 `PASS 自用验用` 整行 + `status===0`；探针把关键符号纳入 `ok` 或删除无判据作用的字段 |
| F11 | P2 | `docs/review/round124-dogfood.txt`、`docs/review/round126-dogfood.txt` | `git status` 显示 `M`，但**内容与 HEAD 完全一致**（blob 相同），不是探针输出刷新；属 EOL/stat 噪声 | **已证实**：`git hash-object -- <f>` 与 `git rev-parse HEAD:<f>`、`git rev-parse :<f>` 均相等（`b06faf1…` / `a3bf4b3…`）；`git diff -- <f>` 为空；`cmp` 与 HEAD 导出字节一致；`git diff --numstat` 只列 3 个文件 | 本轮账本/产物清单不要把它们算作改动；提交前确认是否为 CRLF/stat 噪声，避免脏状态混入 |
| F12 | P2 | `wt-a/.self-upgrade/service-audit.jsonl`（未跟踪） | 工作区多出未跟踪运行时文件（疑为测试/运行副作用），来源未归属 | **已证实**（`git status --porcelain` 有 `?? .self-upgrade/service-audit.jsonl`），未确认产生来源 = **推测** | 确认是否测试副作用并纳入忽略/清理策略，勿带入提交 |

**已证实 vs 推测**：F1–F11 均**已证实**（命令输出或逐行代码/字节比对）；F12 的「来源」为**推测**（存在性已证实）。无其他未验证推测结论。

---

## 4. 语义入口（行为规格逐项判定）

`resolveServerEntryPaths` args 分支：旧 `path.isAbsolute(arg) ? arg : path.resolve(cwd, arg)`（HEAD）→ 新 `!path.isAbsolute(arg) && isResolvableArg(arg) ? path.resolve(cwd, arg) : arg`（`mcp-path-discipline.ts:46`），`isResolvableArg`（:20-23）= 非空 且 不以 `-` 开头 且 不匹配 `scheme://`。调用方 `resolveSpawnEntry`（:65-78）内部调用本函数，`mcp-manager.service.ts:126` 以 `resolveSpawnEntry(config, scrubEnv)` 接线（与快照一致）。

以 `C:\repo\server` 为 cwd（`node -e` 同式复算，win32）：

| 输入 arg | 旧实现结果 | 新实现结果 | 是否符合路径纪律原意 |
|---|---|---|---|
| `""`（空串） | `C:\repo\server` | `""` | ✅ 改对（空串不是路径） |
| `-` | `C:\repo\server\-` | `-` | ✅（约定为 stdin/flag 占位，保留） |
| `--` | `C:\repo\server\--` | `--` | ✅ |
| `-y` / `--stdio` | `<cwd>/-y` / `<cwd>/--stdio` | 原样 | ✅ 本轮主修目标 |
| `--config=x.json` | `<cwd>/--config=x.json` | 原样 | ✅（相对串仍相对子进程 cwd，可接受） |
| `--path=./x` | `<cwd>/--path=./x` | 原样 | ⚠️ 漏放：flag 内相对路径不绝对化（F7） |
| `./rel` | `<cwd>\rel` | `<cwd>\rel` | ✅ 不变 |
| `../x` | `<cwd>\..\x` | `<cwd>\..\x` | ✅ 不变 |
| `sub/dir`、`a b/c d` | 解析 | 解析 | ✅ 带空格值正常 |
| `C:\abs`、`C:/abs`、`\\srv\share` | win32 下 `isAbsolute=true` 原样 | 同左 | ✅（POSIX 下 `C:\abs` 仍会被拼接，属既有跨平台缺口，非本轮引入） |
| `https://x/y`、`http://`、`file:///C:/x` | `<cwd>/https:/x/y` 等 | 原样 | ✅ |
| `node:fs`、`mailto:a@b`、`data:text/plain,hi`、`urn:x:y` | 拼接 | **仍拼接** | ❌ 误伤（F3）：`://` 之外的 scheme 未识别 |
| `-foo.txt`（`-` 开头文件名） | 拼接 | 原样 | ⚠️ 以 `-` 开头裸文件名被当 flag；`./-foo.txt` 正常解析。沿用 CLI 惯例，可接受但需在契约里写明 |
| `' --x'`（前导空格）、`~/x`、`%TEMP%/x` | 拼接 | 拼接 | 与旧一致（无 trim/展开），非回归 |

env 分支未改（`mcp-path-discipline.ts:47-50`）。`resolveSpawnEntry` 签名未变，既有 `mcp-spawn-entry.test.ts:32-40` 的等价断言仍成立。

---

## 5. 测试判别力（旧实现下会不会红）

1. **`mcp-arg-flags.test.ts` 用例 1/2/3 — 会红（真判别力）**：按旧式 `path.isAbsolute(a)?a:path.resolve(CWD,a)` 复算（win32，`CWD=C:/repo/server`）：`--stdio` → `C:\repo\server\--stdio` ≠ 期望 `--stdio`；`-y`、`--config=x.json` 同；`https://x/y` → `path.resolve('C:/repo/server','https://x/y')` = `C:\repo\server\https:\x\y` ≠ `https://x/y`；裸文件名 `mcp-servers/x.cjs` 新旧均为 `C:\repo\server\mcp-servers\x.cjs`。=> 回退旧实现 3 条全部红（**已证实**，静态+同式复算）。
2. **`r122-dogfood-root.test.ts` 用例 1（cwd=server → exit 0 且 PASS）— 旧状态会红**：HEAD 版探针 `callsResolver` 检查 `resolveServerEntryPaths(config, process.cwd())`，而现行 `mcp-manager.service.ts:126` 已是 `resolveSpawnEntry(config, scrubEnv)`（grep 全仓无该旧串）→ 旧探针 `callsResolver:false`、exit 1 → 测试红（**已证实**）。若只把 manager 接线改回旧调用，新探针 `wired.includes('resolveSpawnEntry(config, scrubEnv)')` 为 false → 同样红（**已证实**）。
3. **`r122-dogfood-root.test.ts` 用例 2（`--root=仓库根`）— 旧探针会红**：旧探针把 `--root=` 当 server 目录 → 读 `<repo>/config/mcp-servers.json`，该文件不存在（`ls` 已确认）→ `node:fs` ENOENT、exit 1（新探针对 `--root=<repo>/server` 实测 exit 1，**已证实**）。
4. **假绿缺口（已证实）**：探针不加载 TS 模块，只查 `path.isAbsolute`/`isPathLike` 两个字符串 + 自带 `isResolvableArg` 副本。若只回退 `mcp-path-discipline.ts:46` 的修复（manager 接线不动），探针 `resolverSymbol`/`wiring` 仍全 true、脚本仍 PASS，`r122-dogfood-root.test.ts` 两用例都绿；能抓住该回归的只有 `mcp-arg-flags.test.ts`。所以「探针 PASS」不能单独作为 R129-C1 的验用证据。
5. **平台/cwd 依赖（已证实）**：`r122-dogfood-root.test.ts:9` 用 `import.meta.url` 求 ROOT、:13 用 `process.execPath`，**无本机绝对路径硬编码、无平台分支**；`_r122_dogfood.mjs:41` `base=path.resolve(SERVER)` 与进程 cwd 无关，换 cwd/CI 不会假红；测试跑 `server/` 目录也只需仓内 `server/mcp-servers/codelens-knowledge-mcp.cjs` 存在（已 `ls` 确认 6481 bytes）。但在别的 cwd/CI 若仓库缺 `server/config/mcp-servers.json` 或目标 cjs 才红（属真实依赖）。`toContain('PASS')` 判据略宽（F10）。
6. **探针 PASS 判据与真实语义一致性（已证实）**：wiring 串 `resolveSpawnEntry(config, scrubEnv)` 真实存在于 `mcp-manager.service.ts:126`（`importsResolver` 对应 :20），实跑输出两项均 true；但 `allExist` 对 flag/URL 的判定与 R129-C1 新语义矛盾（F4），第 3 条 cwd 无关承诺未被验证（F5），符号检查不含新函数 `isResolvableArg`。
7. **`probe-root-anchor.test.ts` ⑥（既有回归）— 仍绿**：R129-C2 后 `_r122_dogfood.mjs:17` 仍满足「含 `--root=`」「含 `'../..'`」「有 `HERE`/`fileURLToPath`、无裸 cwd」（已核对判据行）。但 R128 的 `_r128_mutation_probe.mjs:82` M3 find 串失配（F6）。

---

## 6. 账本/合规

- `value-check.json`：R129-C1/C2 字段结构（id/round/type=修复/who_uses=本人/calls_30d=无观测/verdict=私人自用/recheck_date=2027-01-25/exempt=false）均过 V1；**唯一不合**为 R129-C1 `alt_cost="中"`（F1，P0）。V6 确认 `修复` 在 `docs/review/type-enum.json` 的 `all` 内；V7/V8 通过；V2 当前 `since=R10-C1` 范围不含 R129（RSI log 内无 R129 条目，见下），故 V2 未对 R129 三问判红。
- `RSI-REVIEW-LOG-NEW.md` 中 `grep -c R129` = 0、无 R128/R129 轮次小节（最新为轮 78 / since=R10-C1）；**推测**（非本轮快照判红项）：若按流程 R129 收口需在 RSI log 登记变更单（含 判据=/闸门=/账本=），目前尚未见，需与 CodeLens 收口口径核对。
- `round124-dogfood.txt` / `round126-dogfood.txt`：**不是探针输出刷新**，blob 与 HEAD 完全相同，仅 `git status` 的 EOL/stat 噪声（F11，P2）。
- 行数基线未改（`scripts/file-size-baseline.json` 不在 diff；`check-file-size --root=wt-a` PASS）。

---

## 7. M2 比对用摘要（≤10 行）

1. **F1（P0，已证实）**：`value-check.json:47` R129-C1 `alt_cost="中"` 不在枚举 `零/低/高`，实测 `check-value --root=wt-a` V1 FAIL；这是硬合规红，双方请核「是否必须本轮改回枚举内」。
2. **F2/F4/F5（P1，探针争议）**：`_r122_dogfood.mjs:40` 复制 `isResolvableArg` 自行复算、不加载真实 TS；`allExist` 对保留的 flag/URL 仍 `existsSync`；`cwdIndependent` 死代码且不进 `ok` —— 请对方核「探针 PASS 能否算 R129-C1 的有效验用（假绿是否成立）」。
3. **F3/F7（P1，语义边界）**：`isResolvableArg` 只认 `scheme://`（`mailto:`/`node:fs`/`data:` 仍被拼路径）且 `--path=./x` 漏放、`:36` 注释未更新 —— 请对方判定这是「可接受边界」还是「必须修+补测（F8）」。
4. **F6（P1，已证实）**：R129-C2 改了 `_r122_dogfood.mjs:17` 的 ROOT 行，`_r128_mutation_probe.mjs:82` M3 的 find 串失配将 FIXTURE-ERROR —— 请对方核是否同轮同步破坏夹具。
5. **F11（P2，已证实）**：`round124/126-dogfood.txt` 的 `M` 是纯 EOL/stat 噪声（blob == HEAD），不是探针刷新，不应计入产物。
