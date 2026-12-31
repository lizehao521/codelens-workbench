# M2 对抗互审 · 审查方 B 报告（异结构审查：语义入口 → 质量入口）

- **审查对象**：snapshot 1（`docs/review/m2-r128/snap1/`，对应 2026-12-31 16:31 UTC+8 wt-a 工作区），`snap1-tracked.diff`（含 `docs/review/value-check.json`）。
  - 被改：`server/src/services/mcp/mcp-path-discipline.ts`（新增 `isResolvableArg`，1 处 args 映射）、`docs/review/_r122_dogfood.mjs`、`docs/review/value-check.json`
  - 新增：`server/tests/mcp-arg-flags.test.ts`、`server/tests/r122-dogfood-root.test.ts`
  - 上下文（未改）：`server/src/services/mcp/mcp-manager.service.ts`（`resolveSpawnEntry(config, scrubEnv)` 接线在 :126，`scrubEnv` 在 :343-355）
- **只读边界**：未修改 wt-a/主仓任何代码、配置、数据；只读 grep/diff/git 与 `node -e` 计算、只读跑探针（探针只读文件并打印）、只读跑主仓 `scripts/check-value.mjs --root=<wt-a>`。仅写入本报告。
- **规格核对**：`docs/agent/spec.md` 无「MCP 路径解析」条款（grep `路径纪律|resolveServerEntryPaths|resolveSpawnEntry` 0 命中；仅有 stdio only / AC-12 等）；本纪律的事实规格 = 模块头注释（:1-12）+ 既有测试 `server/tests/mcp-path-discipline.test.ts`、`mcp-spawn-entry.test.ts` + `AGENTS.md` §0 价值闸 / §4 不抬棘轮。本轮属「修复既有约定被 flag/URL 破坏」，未改契约本体，无破坏性行为变化（现有两个旧测试的输入全部不含 `-`/URL/env 非路径，逐条推演仍绿）。
- **结论一句话**：旧实现确实把 `--stdio` 拼成 `<cwd>/--stdio`，新实现对其修正正确、两份新测试在旧实现下必红（已证实）；但 **价值闸 V1 被 R129-C1 的 `alt_cost:"中"` 打红（真实 FAIL）**，探针自身存在“新规则下遇 flag 必假 FAIL + 影子实现漂移 + 死检查”，且快照时刻 R129 无日志/轮次记录/提交，账本只落了 value-check 单边。

---

## 一、发现表

| 编号 | 级别 | 位置(文件:行) | 问题 | 证据 / 复现 | 建议（不改动代码） | 状态 |
|---|---|---|---|---|---|---|
| B-01 | **P1** | `docs/review/value-check.json:47`（wt-a，R129-C1 条目；diff hunk 同） | 新增条目 `alt_cost: "中"` 不在机检枚举 `零/低/高`，仓库自带价值闸 V1 FAIL（exit 1） | 实跑 `node scripts/check-value.mjs --root=C:/Users/Admin/Desktop/codelens-wt-a` → `[FAIL] V1 1 处数据面不合契约 — id=R129-C1: alt_cost 不在枚举 零/低/高`，`exit=1`；主仓与 wt-a `scripts/check-value.mjs:36` 均为 `const COST = ['零', '低', '高']` | 按真实评估改为 `低` 或 `高`（不要为过闸编造理由），本地补跑 `check:value` 必须 exit 0 再收口；其余字段（type=修复∈枚举、who_uses=本人、calls_30d=无观测、verdict=私人自用、recheck_date=2027-01-25、exempt=false）经同次检查均合法 | 已证实 |
| B-02 | P2（若收口时仍未补则升 P1） | wt-a `RSI-REVIEW-LOG-NEW.md`、`docs/review/round129-*`、`git log/status` | **账本-证据一致性**：快照时刻 R129 只有 value-check 单边落条；`RSI-REVIEW-LOG-NEW.md` greps `R128|R129|轮 128|轮 129` 0 命中；无 `round129-*` 产物；R129 改动全部未提交（HEAD=`0807a29` 仍是 R128-A-C1；`git status`: 3 个 M 被审文件 + 2 个 ?? 新测试 + `?? .self-upgrade/service-audit.jsonl`）。后果：`check-value.mjs` V2 只扫日志内票，`since=R10-C1` 只覆盖 7 张旧单，R129-C1/C2 的「判据=/闸门=/账本=」三问根本不进机检（V2 报 PASS 属范围外假安心） | 实跑 check-value 输出 `[PASS] V2 since=R10-C1 起的 7 张变更单…`（不含 R129）；`grep` 无 R129 日志票；`git show --stat 0807a29` 仅 R128 文件。另：`round128-a-dogfood.txt` [3]/[4] 如实记录 `_r122_dogfood` exit=1（与 HEAD 旧探针恒假失败吻合，非假绿）；`round124-dogfood.txt`/`round126-dogfood.txt` 状态 M 但 `git diff --numstat` 为空（疑仅 CRLF，归属待确认） | 收口时补 `round129-*` 自用验用/红→绿读数、RSI 日志票（含三问串）并精确路径提交；确认两份 dogfood.txt 与 `service-audit.jsonl` 是否本轮产物。若为进行中快照，注明「未收口」即可，不得作为已验收交付 | 已证实 |
| B-03 | P2 | `snap1/server/src/services/mcp/mcp-path-discipline.ts:19-23,46` | 只修了表象的一部分：仍把「非 flag、非 URL」的任何 token 一律 `path.resolve(cwd,arg)`。残留：**① 非路径 token 被拼路径**——`@scope/pkg`（npx 常见）、`mcp/server-filesystem`（docker 镜像名，含 `/`）、子命令 `stdio`/`run`、裸包名 `foo` 都变成 `<cwd>/...`；**② 两段式/等号值**——`--config=x.json` 整段原样保留（相对值不归一；因子进程 cwd=解析后 cwd，功能上暂时自洽）、`--config x.json` 把 `x.json` 转成 `<cwd>/x.json`（可用但语义混杂）；**③ 以 `-` 开头的真实相对路径**（如 `-config/x.json`）被误放过不解析；**④ Windows 盘符/UNC 在 POSIX 上**（`C:\x`、`\\srv\sh`）仍被当相对路径拼接（既有行为，非本轮引入）；空串由 `<cwd>` 改为原样保留（改善）。另：模块头注释 :1-12 与函数注释 :32-40 仍是旧口径「相对路径按 cwd 解析；绝对路径不动」，未写明 flag/URL/空串例外，文档与实现漂移 | `node -e` 按快照同式实现实算（CWD=`C:/repo/server`）：`['--config','x.json']→['--config','C:\\repo\\server\\x.json']`；`['-config/x.json']→['-config/x.json']`（未解析）；`['@scope/pkg']`、`['stdio']` 均被拼 cwd 前缀；`['--config=./x.json']` 原样。当前仓库 `server/config/mcp-servers.json` 只有 `args:["mcp-servers/codelens-knowledge-mcp.cjs"]`，故残留尚不影响本仓库现有配置（影响面=用户经 `/api/v1/mcp/servers` 自配 npx/docker 类 server：**推测待验证**，无真实遥测） | 先定规格再动：args 只在「像路径」（以 `./`/`../` 开头，或含分隔符且落盘存在/带路径扩展名）时才按 cwd 解析，或显式记录「裸 token 不解析」的例外清单；至少把注释改为现行三分类（flag/URL/路径），并为残留边界补意图用例（见 B-05） | 已证实（行为）/ 影响推测待验证 |
| B-04 | P2 | `snap1/docs/review/_r122_dogfood.mjs:40,44-46,53-63,66`、`:32` | 探针自身三处结构风险：**(1) 影子实现**：本地再写一份 `isResolvableArg`（:40），与源码 :22 及 `isPathLike` :28 的 URL 正则共 3 份拷贝；探针验的是手抄逻辑而非 TS 真函数，规则一变即漂移；**(2) 与 R129-C1 自相矛盾的 FAIL 条件**：`exists = resolvedArgs.map(fs.existsSync)`（:45）——新逻辑保留 flag/URL 后，一旦真实配置含 `--stdio`/`-y`/`https://…`，`fs.existsSync('--stdio')=false` → `allExist=false` → 探针 FAIL，恰把本轮修的配置形态判死（当前配置无 flag 所以未触发）；**(3) 死检查**：注释第 3 条声称“与进程 cwd 无关”，但 :53-63 只尝试置 `out.cwdIndependent=true`，相对路径 `a1!==a2` 恒不成立、字段永不出现、也不参与 :66 的 `ok`；且 `altBase` 基于 `ROOT` 而非 `SERVER`。此外 `ok` 用 `servers.every`，空服务器数组可平凡通过；`callsResolver` 是源码子串 `resolveSpawnEntry(config, scrubEnv)`（:32）脆性匹配，换行/加参即假红 | 实跑探针（只读）：`cd wt-a/server && node ../docs/review/_r122_dogfood.mjs` → exit 0、`PASS 自用验用…`、`wiring={importsResolver:true,callsResolver:true}`；`--root=C:/Users/Admin/Desktop/codelens-wt-a` 同 exit 0 PASS。源码与快照 `diff` 为空（快照即当前 wt-a，未漂移）。`existsSync('--stdio')` 为 false 可直接推演 | 探针只对 `isResolvableArg(resolvedArg)===true` 的项做 `existsSync`；`ok` 加 `servers.length>0`；删掉或真正实现 cwd 无关断言；规则收敛到单一可导入实现（或改用编译器产物 import），避免三份拷贝漂移 | 已证实 |
| B-05 | P2 | `snap1/server/tests/mcp-arg-flags.test.ts:14-40` | 新测只钉了「长/短/等号 flag 保留、URL 保留、相对文件名仍解析」三点（判别力成立，旧实现必红），未钉 B-03 的残留边界（`@scope/pkg`、子命令、`--config x.json`、空串、`-config/x.json`），也未对 `resolveSpawnEntry` 端到端（flag 穿过 spawn 入口）断言；`r122-dogfood-root.test.ts` 同理只测探针是否 PASS，未测探针在含 flag 配置下不误报（该行为当前恰好是错的，见 B-04） | 阅读测试 + 旧/新逻辑 `node -e` 对比（见下节）。`mcp-arg-flags` 3 条全红于旧实现，全绿于新实现 | 先补规格再补用例：把意图中的「哪些 argv 视为路径」写成一表多用例；并加一条 `resolveSpawnEntry` 端到端保留 `--stdio`；本轮可不改，建议作为下一轮小单 | 已证实 |

**已验证无问题（供对账）**：未改 `scripts/file-size-baseline.json` 及其他受控脚本；`mcp-manager.service.ts` 354 行 ≤ 基线 ceiling 358（:236-237），`mcp-path-discipline.ts` 78 行，均未触棘轮；`mcp-manager.service.ts` 不在 diff 中（仅上下文）；`scrubEnv` 确实存在（:343-355）且 `resolveSpawnEntry(config, scrubEnv)` 是唯一接线点（:126），与 `mcp-spawn-entry.test.ts` 的等价性判据相容；新测试落在 `server/tests/` 与 R127 记录的写范围惯例一致。P0 = 0。

---

## 二、「旧实现下测试是否红」逐条结论

1. **`server/tests/mcp-arg-flags.test.ts` — 旧实现 3/3 必红，新实现 3/3 绿（已证实，计算）**
   - 用 `node -e` 复刻快照函数（旧：`path.isAbsolute(a)?a:path.resolve(cwd,a)`；新：加 `!isAbs && isResolvableArg`），CWD=`C:/repo/server`：
     - 旧 `['--stdio','mcp-servers/x.cjs'] → ['C:\\repo\\server\\--stdio','C:\\repo\\server\\mcp-servers\\x.cjs']`，断言第 0 项 `'--stdio'` 失败（Linux 同理产出 `/repo/server/--stdio`）。
     - 旧 `['-y','--config=x.json',…] → ['C:\\repo\\server\\-y','C:\\repo\\server\\--config=x.json',…]`，两条断言失败。
     - 旧 `https://x/y → 'C:\\repo\\server\\https:\\x\\y'`，断言 `'https://x/y'` 失败；裸文件名 `x.cjs` 仍按 cwd 解析。
   - 新实现三条与断言逐字一致 → 绿；既有 `mcp-path-discipline.test.ts`、`mcp-spawn-entry.test.ts` 的输入均不触发新分支，推演仍绿。非假绿、非等价变异体。
2. **`server/tests/r122-dogfood-root.test.ts` case 1（cwd=server、无 `--root=`）— 对 HEAD 旧探针必红，对修后探针绿（已证实）**
   - 旧探针（`git show HEAD:docs/review/_r122_dogfood.mjs`）`callsResolver: wired.includes('resolveServerEntryPaths(config, process.cwd())')`；现行 manager 已改为 `resolveSpawnEntry(config, scrubEnv)`（:126），字符串不存在 → `ok=false` → `process.exit(1)`；且 wt-a `docs/review/round128-a-dogfood.txt` 第 [3] 行独立实测：`cwd=server _r122_dogfood: exit=1 FAIL`（与推演一致）。
   - 修后探针本次只读实跑：exit 0、stdout 含 `PASS 自用验用…`（非仅 JSON 字面量碰巧含 PASS）。
3. **`r122-dogfood-root.test.ts` case 2（`--root=<仓库根>`）— 对 HEAD 旧 ROOT 语义必红，对修后绿（已证实）**
   - HEAD 旧 ROOT = `<repo>/server`，传仓库根后 `cfgPath=<repo>/config/mcp-servers.json` 不存在 → `readFileSync` 抛 ENOENT → exit 1；`round128-a-dogfood.txt` 第 [4] 行实测 `--root=根: exit=1` 一致。
   - 修后探针实跑 `--root=C:/Users/Admin/Desktop/codelens-wt-a` → exit 0 PASS；ROOT 语义与 `_r127_scan/_r127_sum/_r126_dogfood` 的 `resolve(HERE,'../..')` 同口径。
   - 环境敏感性：目标 `server/mcp-servers/codelens-knowledge-mcp.cjs` 已 `git ls-files` 入库，换 checkout 不丢；`ROOT` 用 `fileURLToPath(new URL('.', import.meta.url))` 锚定，跨平台/任意 cwd 不漂移；`spawnSync` 用 `encoding:'utf8'`、`timeout:60000`，`r.stderr ?? ''` 兜底超时 null；弱点是依赖真实配置+盘上文件（若未来配置改指向未入库文件会红），以及探针 `ok` 空数组可平凡满足（见 B-04）；当前真实配置 1 条 server、PASS 非平凡。对照既有 `server/tests/probe-root-anchor.test.ts:159` 硬编码 `C:/Users/Admin/Desktop/codelens-wt-a/...`（非本轮引入），新测试未写死本机用户路径，明显更好。
4. **总体判别力**：两份新测试都在旧实现下必红（不是空断言/恒绿），修后实测/计算绿；`r122-dogfood-root` 的 case 1 只对「接线字符串」有判别力（旧/新 ROOT 下都 PASS），ROOT 语义的判别完全由 case 2 承担——可接受，但值得在评审摘要注明避免误读覆盖面。

---

## 三、M2 比对用摘要（请对方重点核对的 3 个争议点）

1. **`value-check.json:47` `alt_cost:"中"` 是否已把仓库闸打红？** 我实跑 `node scripts/check-value.mjs --root=<wt-a>` 得 `V1 FAIL / exit=1`（枚举只允许 零/低/高）；请独立复跑确认，并核对 R129-C1/C2 无日志票→V2 不覆盖是否成立。
2. **探针能否算「可用」？** `_r122_dogfood.mjs:45` 对所有 resolvedArgs 做 `existsSync`，新规则保留 flag 后配置含 `--stdio`/`-y` 会必然 FAIL；且 :40 影子实现与源码 :22 已三份 URL 正则拷贝、:53-63 cwd 无关检查是死代码——是否同意判 P2（而不是随 C1 一并视为已知悉）。
3. **新实现边界算「修复」还是「部分修复」？** 我用 `node -e` 证实 `@scope/pkg`、`mcp/server-filesystem`、`stdio`、`-config/x.json` 等仍被误处理/误放过（当前仓库配置不含这些，影响面推测）；请核对是否认可 P2 残留而非要求本轮清零，以及对「旧实现必红」的 3/3 + 2/2 判别结论有无异议。
