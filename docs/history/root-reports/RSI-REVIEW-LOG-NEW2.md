# RSI 全量代码审查日志（NEW2）

> 会话：RSI 自我递归对抗模式 · 目标＝「证据链与闸门做进架构」
> 纪律：逐目录分阶段，每阶段≤12 文件读取，发现即落盘；未执行项一律标 UNEXEC。
> 本文件 append-only，阶段号递增，不回改历史条目。

## 阶段 P0 — 基线侦察（已执行）

读取：`docs/agent/CODELENS-MANUAL.md`、根 `package.json`、`server/package.json`、
`server/src` `server/src/utils` `server/src/services` 目录、`scripts` 目录、`AGENTS.md`。

读数：
- 根 package.json v2.75.0，`verify: ["check:config"]`（仅一条）。
- server package.json v2.75.0，`verify: ["typecheck","test"]`；`test:acceptance` 串起
  typecheck → test:ci → suite-floor → task-metadata → tool-contract → file-size → runtime-view。
- 手册自述 v2.75.0，源码 2.38.0 / 运行态 8080 = 2.32.0（版本三线不一致，属手册已知留痕）。

### P0-F1【中】根 verify 只声明 `check:config`，与 AGENTS.md §3 宣称的验证面不对齐
AGENTS.md 规定 server 侧以 `npm run test:acceptance` 为准、client 侧 `npm test`、端到端 `scripts/e2e.sh`；
但根 `package.json` 的 `verify` 数组只列 `check:config`。任何以「目标包 verify 声明」驱动的自动化
（含本工作台的 agent.verify）在 root 包上只会跑一条配置校验，**全栈闸门形同未声明**。
证据：根 package.json 第 4-6 行 vs AGENTS.md §3。

### P0-F2【低/已被手册承认】版本三线漂移（源码 2.38.0、运行态 2.32.0、手册 2.75.0）
手册 §1 首行自述，属已知缺口；但 §3 架构表又写 28 个内置工具、36 张表、SCHEMA_SQL 26 等硬数字，
这些数字无闸门校验（`check-manual-drift.mjs` 是否存在须在 P8 阶段核）。

## 阶段 P1 — 结构卫生与「闸门盲区」（已执行）

读取：`scripts/check-file-size.mjs`(1-67)、`scripts/check-arch-drift.mjs`、`server/src/runtime.ts.rej`；
glob 扫 `**/*.bak*` `**/*.orig` `**/*.rej`。

### P1-F1【高】补丁残骸入库，且现有闸门全部看不见
实测命中：
- `server/src/runtime.ts.orig`（28215 B）
- `server/src/runtime.ts.rej`（515 B）
- `server/src/services/model-detector.service.ts.bak`（22105 B）
- `server/src/services/model-detector.service.ts.bak2`（22682 B）

`.rej` 内容是一段**被拒绝**的调试补丁：试图在 runtime.ts 插
`console.log("DEBUG: config.trialModeEnabled =", ...)`。它没进 runtime.ts（拒绝生效），
但残骸留在源码树里，等于把「有人试图往装配层塞裸 console.log」的证据留在了 src 内。

为什么这是「闸门盲区」而不是「无害残留」：
- `check-file-size.mjs` 的 scan 只收 `/\.tsx?$/` 且排除 `.d.ts`（第 44 行），`.ts.orig/.ts.bak/.rej`
  一个都不匹配 → 行数棘轮**看不见**它们；
- `tsc` 只编译 `.ts` → 类型闸**看不见**它们；
- vitest include 是 `*.test.ts` → 测试闸**看不见**它们；
- `.gitignore` 未含 `*.orig/*.rej/*.bak`（P1 结论：这几类残骸只能靠人工肉眼发现）。

即：仓库里真实存在一类缺陷（补丁残骸/调试补丁），而系统**没有任何自动闸门能发现它**。
这正是本轮「证据链与闸门做进架构」要收敛的点。

### P1-F2【中】`.bak2` 说明备份策略无收敛：同一文件被备份两次
`model-detector.service.ts` 现存 `.bak` 与 `.bak2` 两份历史副本，表明「改前留档」无窗口/无清理约定。
AGENTS.md §4 明说「改前留档 `.bak` 不入库」，实际已入库 → 约定与仓库事实冲突。

### P1-F3【低】`check-arch-drift.mjs` 只判两份历史文档的字符串特征，无版本一致性语义
它检查 `phase2-architecture-detail.md` 含「以代码为准」、HTML 标题不是 v2.0、HTML 含提示条；
对「文档写的工具数/表数/版本号与代码不符」零校验。文档漂移只剩「提示条」一种可发现形态。

### P1-F4【中】`check-file-size` 的 SKIP_DIRS 未含 `tmp`、`.uploads` 等运行期产物目录
scan 根是 `server/src` 等固定 5 个目录，危险不在扫描越界，而在「新增目录不会被自动纳入」：
如未来出现 `server/src2` 或把实现挪到新根，棘轮静默失明（无「扫描集合是否覆盖全部实现」的自证）。

（阶段占位，后续阶段继续追加）## 阶段 P3 — `server/src/tools/`（注册面 + 高危 5 件）

读取：`hardlink-guard` / `exec-path` / `spawn-env` / `index` / `calc-evaluate` / `path-jail`(全) /
`registry.service`(1-164) / `fs-write.tool`(1-23)；对照读 `tests/self-upgrade/tool-name-truncate-trailing-underscore.test.ts`。

### P3-F1【高】`path-jail.ts` 同步/异步双实现 × 两处分支 = 4 份「最近存在祖先」循环，安全语义会漂
`:128-149`（沙箱·同步）、`:184-202`（沙箱·异步）、`:294-312`（白名单·同步）、`:331-349`（白名单·异步）
是同一段 `ancestor/rest` 上溯逻辑的四份拷贝。这不是「啰嗦」而是**闸门漂移的结构性风险**：
AUDIT-036 把同步改异步时，四份里任意一份漏改，就会出现「异步路径放行、同步路径拦截」
（security-gateway 走同步、工具执行走异步，正好各走一边）。
修法：抽出 `nearestExistingAncestor()`（sync）与 `nearestExistingAncestorAsync()` 两个helper，
四处共用；`tryAllowedDirs*` 与主分支的差异只剩「以谁为 root」。

### P3-F2【高】白名单目录分支绕过 D31 硬链接闸：同一道安全线两条路径不对称
`resolveInSandbox:152` / `resolveInSandboxAsync:205` 在**沙箱内**判定通过后会执行
`hardlinkRejection*`；但 `tryAllowedDirsSync:313-314` / `tryAllowedDirsAsync:350-351` 直接
`return v`，**不做 hardlink 检查**。
后果：一个位于授权目录内、指向沙箱外文件的硬链接（nlink>1，realpath 指不回原 inode 归属）
在白名单分支被放行。硬链接闸的价值就在于「realpath 看不出逃逸」——它在更需要它的分支缺席。

### P3-F3【中】`tryAllowedDirs*` 的注释是假承诺（dir 未 realpath），且与 `resolveProjectRoot` 口径相反
`:153` 写「每个都是已校验 + realpath 的绝对目录」，但 `:290`/`:327` 只做 `path.resolve(dir, candidate)`，
**没有 realpath(dir)**；而同文件 `:270`（`resolveProjectRoot`）对每个 allowDir 都做了 `fs.realpath`。
两种口径同时存在，读者无法判断哪个是契约。
并且这里**必须**保留「不对 dir 做 realpath」这一支：若把 dir realpath 化，就变成「跟随授权目录的
符号链接目标去授权」——授权 `C:\repo\src`、而后 `src` 被换成指向 `C:\Windows\System32` 的链接时，
白名单会跟着延长到 System32。当前实现（根用词法路径、目标用 realpath）才是 fail-closed。
→ 结论：**改注释，不改代码**；并补一条用例断言「授权目录本身是符号链接时不跟随」。

### P3-F4【中】`registry.service.ts:52` 用 `uniquifyWireNames(...)!.get(name)!` 做非空断言
批量注册里 `Map.get()` 返回 `string | undefined`，这里连用两个 `!`。若 `uniquifyWireNames`
未来对某类规范名不再产出 key（例如清洗后重名被 `#n` 化，而 `get(canonical)` 只给首个），
`wireName: undefined` 会静默进入注册表，直到给模型下发的 payload 里出现 `"name": undefined` 才炸。
`uniquifyWireNames` 已用 `name#n` 规避同名覆盖（:105-109），所以当前值是安全的，
但这属于「类型系统被断言绕过」的隐患，应在 `registerAll` 里显式 `if (!wireName) throw`。

### P3-F5【低】`calc-evaluate.tool.ts`：`// test comment` 残留 + `base` 无整数/范围校验
`:59` 行末留着 `// test comment`（编辑残渣入库）。
`:38` `const base = args.base === undefined ? 10 : Number(args.base)`——若 handler 被直接调用
（单测/内部复用）绕过 schema，`base` 可为 `NaN` / `2.5` / `1e9`，`toBaseString` 行为未定义，
结果仍会以 `ok:true` 返回。schema 声明的 `2..36` 只在「经 executor 校验」这一条路上成立。

### P3-F6【正】`exec-path.ts` / `spawn-env.ts` / `hardlink-guard.ts` 是干净的小内核
- `exec-path.ts` 只保留绝对段，理由（PATH 里的 `.`/空段以 cwd 解析 → 白名单名不副实）写在注释里，
  且 `exec-path.test.ts` 有对应用例；
- `spawn-env.ts` 单一白名单，注释明确「复制两份会漂」；
- `hardlink-guard.ts` 注释写清「realpath 解析不出 inode 逃逸，nlink>1 是唯一信号」。
三者都是「把理由写进门」的正例，本轮不改。

### P3-F7【低】`fs-write.tool.ts:18-20` 的 `NEXT_ACTION` 是无类型约束的手写映射表
键与 handler 里的失败分支一一对应全靠人肉同步；漏一个键 → `NEXT_ACTION[x]` 为 `undefined`，
给模型的「下一步」静默变空。建议 `satisfies Record<FsWriteFailureKey, string>` 把键约束回类型。
（本轮仅记录，`fs-write.tool.ts` 属高频改动面，改动风险 > 收益，留待专项。）## 阶段 P4 — Agent 循环与三闸（`services/agent/*` + `judge/tool-discipline.ts`）

读取：circuit-breaker / loop-detector / convergence-detector / loop-budget / run-cancel /
tool-discipline(全) / write-guard(1-60) / approval-dedup / run-assembly。

### P4-F1【高】闸 3「写闸复用」可被注释喂饱：覆盖率判定是**文本子串**，不是导入/调用
`tool-discipline.ts:370-377`：`[...coverage.values()].some((body) => ids.some((id) => body.includes(id)))`。
`coverage` 是 `tests/` 下所有 `.ts` 的**全文**。于是任何一行测试注释、fixture 字符串、甚至
「已知不测 fs_write」的反面描述，都能让该工具被判「已覆盖」。
`identifiersOf` 还会生成 `tool.forge → tool-forge` 这种通用串（`:42`），命中面进一步放大。
闸自己声明「必须能被破坏夹具打红，绝不能永真」（`:16-19`），但它的判据天然永真：
只要有人在新测试里提到这个名字一次，覆盖率就涨，与「有没有真的跑过」无关。
→ 这是本轮「证据链」主题的**核心缺陷**：闸有、读数有、证据链断在「文本 ≠ 行为」。
修法（不改 D4 域代码，只在报告里给出）：把判据换成「test 文件里 `import` 了该工具的
模块路径」或「vitest 报告的 test case → 工具名映射」，至少加一条「注释/字符串不计入」的剔除步骤。

### P4-F2【中】`tool-discipline.ts:166-177` 把「事件文件损坏」和「没造过工具」折叠成同一个 null
`readDynamicToolEvents` 在 `existsSync` 为真但 `JSON.parse` 抛错（写一半被杀、手工编辑）
时 `return null`，而 `:205` 把 null 解释为「本任务未创建动态工具 → unexec」。
结果：**事件文件损坏时闸 2 静默降级为「本任务无动态工具」，且再也不会红**。
损坏是比「没发生」更强的信号，必须单独返回（fail 或 unexec+reason），不能与缺席同码。

### P4-F3【中】`loop-budget.checkTermination` 只响应 abort，四道预算成死枚举
`:110-118` 忽略 `usedTokens` / `usedToolCalls`，永远只返回 abort/continue；
而类型仍保留 `BudgetHit`、`finishReason: 'budget_exhausted' | 'max_iterations'`，
`extendTokenBudget` 仍在（`:90`）但主循环未调用（注释自承）。
`write-guard.ts:33-40` 的 `WRITE_GATE_FINISH_REASONS` 里 `budget_exhausted`/`max_iterations`
也永远进不去。三处类型/文案仍在宣传「T-1..T-5 预算闸存在」，实际闸已拆。
按「证据链做进架构」的标准，这属于**残骸型误读风险**：留着的枚举会让人以为闸在跑。
处置建议：`@deprecated` 标注 + 在 `checkTermination` 注释里写明「预算语义已由 2026-12-03 决策取消」，
并让 `BudgetHit` 只在被构造处使用（或直接删）。

### P4-F4【低-中】`loop-detector.history` 无界增长；`circuit-breaker` 无 half-open，提示语与能力矛盾
- `loop-detector.ts:15,21`：`history` 每次 `push` 从不修剪，判定只用末尾两项 → 长 run 下
  无意义内存增长（10k 次工具调用 ≈ 10k × 72B 字符串）。
- `circuit-breaker.ts:15-24`：`check` 只看计数，计数只在 `recordSuccess` 时清；熔断后**永远
  不会有成功**（调用被 check 拦掉，不会执行、不会 recordSuccess），于是同一 run 内该工具
  永久不可用。而 `:20` 的文案却提示「调整参数后重试」——参数调整根本进不去 check。
  属「闸的语义与文案不一致」，用户/模型会照文案重试，白烧一轮。

### P4-F5【低】`approval-dedup.keyFor` 的去重键不含「操作类型」，与文件头承诺不符
`:2-9` 承诺红线是「同一 run + 同一目录 + **同一操作类型** + 可逆写入」，
但 `:72` 的 key 是 `runId|dir|toolName`——`toolName` 恒为 `fs.write`，operation 不在键里。
于是「overwrite 已授权」会被 `create`（另一个可逆操作）复用。当前影响有限
（delete/purge 不可逆已被 `effect.reversible` 排除），但承诺与实现的落差正是下一任维护者
误判「红线存在于代码里」的来源。要么把 operation 纳入键，要么改注释。

### P4-F6【正】`run-cancel.ts` 的「首次 reason 先到先得」与 `convergence-detector` 的
「无信号/失败轮不累加」都是把**归因稳定性**写进状态的正确形态，本轮不动。## 阶段 P5 — 变更域（`services/rsi/change-domain.ts`）

读取：1-48、49-200、200-300（部分函数 UNEXEC）。

### P5-F1【正】「未登记路径按 D3 + 需人批」是 fail-closed 的正确形态（`:226-236`）
域表漏一个目录 = 开一条无人管通道，这里用 `unmatched` 显式升级成人工批准，方向对。

### P5-F2【待确认·UNEXEC】整批变更只落一个 `domain`，混合批的合并语义未读到
`checkDomain` 用 `resolveDomainDetail(files)` 的单一 `domain` 判定整批。若该函数不是「取最高域」，
「一个 D1 文件 + 一个 D3 文件」会被低域放行（`:250` 只看 `def.requiresHumanApproval`）。
本轮未读 `resolveDomainDetail` → **UNEXEC**，不写结论，只登记为下一轮必查项。

### P5-F3【低】D1 上限 6 文件与「≤6 文件」的口径在代码/手册两处独立书写
`change-domain.ts:122 maxFiles: 6` 与手册 §4「可全自动（≤6 文件）」是两份手抄常量，
改一处不会提醒另一处（无 drift 闸）。属「文档数值靠自觉」的老问题，见 P0-F2。

## 阶段 P6 — HTTP 装配面（`app.ts` / `middlewares/error-handler.ts`）

### P6-F1【中】`installGlobalErrorHandlers()` 吞掉 `uncaughtException` 且不退出
`app.ts:69` 在每次 `createApp()` 时安装全局处理器；处理器把异常记录后**继续运行**。
进程状态可能已损坏（半写的 DB 事务、半截的 SSE 帧），但它会继续接新请求；
同时「进程不退出」让 systemd/容器的重启策略无法生效，故障只剩日志。
建议：区分「已知可恢复」（如 EPIPE）与其余；其余走 `gracefulShutdown`，并把
`/api/health` 置为 unhealthy（这是本仓已具备的能力：`build-info`/健康检查）。

### P6-F2【低】`sendError` 的 `headersSent` 分支在 SSE 已开流时依赖调用方先设头
`error-handler.ts:12-22` 若 `headersSent` 为 true 就发 SSE error 帧；若上层是普通 JSON 响应
（非 SSE）已 flush，这里发出的 `event:`/`data:` 帧会被客户端当成畸形 JSON。
当前路由几乎都会先 `setSSEHeaders`，靠的是「调用顺序惯例」而非类型约束——登记为隐患。

### P6-F3【低】`app.ts` 的 CSP 允许 `style-src 'unsafe-inline'`，且 `apiLimiter` 的漏点依赖 `req.path`
`:60-66` 与 `:80-84` 均为显式决策（Tailwind 运行时注入 / 健康检查免限流），非缺陷；
但免限流判定用 `req.path === '/health'`，在 `app.use('/api', ...)` 内 `req.path` 已剥前缀，
若未来在别处再挂一层 `/api` 前缀（如 nginx 重写），判定会漂。建议改用 `req.originalUrl` 精确匹配。

## 阶段 P7 — 客户端（抽样：`services/api-http.ts`、`services/stream.ts`、`client/package.json`）

### P7-F1【正】`stream.ts` 的 SSE 解析把「跨 chunk 的 `\r\n`」纳入缓冲区处理后再归一
（`:225` 先把 `buffer + decode()` 整体 `replace(/\r\n/g,'\n')` 再切帧），
帧内 `data:` 多行按 `\n` 拼接，心跳 `: ping` 被静默丢弃 —— 与 spec §11 一致，无缺陷。

### P7-F2【低】`api-http.ts:56-70` 的脱敏按 key 正则整体替换，`token$` 会命中 `maxToken` 一类**非密钥**字段
副作用是「把业务数值也抹成 ***」：观测面看不到 token 数，排查时容易误判「数据缺失」。
建议把 `token$` 收紧为 `(^|_|\\.)token$|^api[_-]?key$|secret|password` 一类精确集合。

### P7-F3【中·UNEXEC 面】客户端 12 个目录仅抽样 2 个文件，`components/`、`stores/`、`hooks/` 未读
本轮对客户端只给「抽样结论」，不宣称全量审查通过。下一轮应至少覆盖
`stores/*`（状态机）与 `components/agent/*`（流式渲染的取消/重连路径）。

## 阶段 P8 — 闸门链自证（`scripts/*`）

读取：`check-file-size.mjs`、`check-arch-drift.mjs`、`check-manual-drift.mjs`、
`check-eval-config.mjs`、根/`client`/`server` 三份 package.json。

### P8-F1【高】三条「哨兵」全部只做**字符串特征**判定，无一验证语义
- `check-manual-drift`：工具数由 `/^\s{2}\w+Tool,\s*$/gm` 从 `index.ts` 的**缩进文本**里数出来。
  一旦有人把 `BUILTIN_TOOLS` 写成 `[...base, xTool]` 或改变缩进，读数变 0 → 闸红；
  而若同时改手册数字，两个错会互相抵消（都变成 0/0 的「一致」）。**读数来自文本约定，不是注册表事实。**
- `check-arch-drift`：只查两份历史文档有没有「以代码为准」提示条与标题版本号。
- `check-eval-config`：`URL_RE` 只认「IPv4 + 端口 + /v1」的裸地址。若把默认可换到
  `https://api.<host>/v1` 这种**域名**形态，`URL_RE` 匹配不到 → 该文件被视为「没有远程上游」，
  多文件之间的一致性**静默不检**（`CONFIG_FILES` 清单也没有根 `.env.example`，而它确实在仓库里）。
→ 三条闸的共同病根：**用「文本长相」代替「结构事实」**。这正是本轮主题的反例：
闸存在、CI 变绿，但它看不见自己声明要看的东西。

### P8-F2【中】`check-file-size` 的扫描根是 5 个写死的目录，无「覆盖自证」
新增实现目录（如 `server/src2/`、`client/lib/`）或把代码挪进新根，棘轮静默失明且不会报错。
建议在脚本里断言「扫描根集合 == 仓库内所有含 ts 源码的顶层目录」，多出/少掉即红。

### P8-F3【低】`client/package.json:test:acceptance` 里 `test:e2e` 依赖 `..` 的 build
`npm run build --prefix ..` + `playwright test`：本机无 Chromium 时该步必红，而它在
`test:acceptance` 链尾 —— 于是「客户端验收」在本环境**永远不可满足**，验收面退化为
`typecheck + test + check:ui-static + check:file-size`（UNEXEC：本轮未跑 client 全链）。## 阶段 P9 — 精炼重构（D1 域内 6 文件）

变更域校验：全部命中 `change-domain.ts` 的 **D1**（`/^src\/utils\//`、`/^src\/tools\//`，
`requiresHumanApproval: false`、`maxFiles: 6`）。**未触碰** D2（services/controllers/routes）、
D3（types/docs）、D4（tests/judge/rsi/eval/scripts）——那些要么需人批、要么属人所有。

并发事故留痕：`calc-evaluate.tool.ts` 的两处 `fs.write.replace` 被我在同一轮并行发出，
二者基于同一份旧内容各自计算，结果文件出现**两段重复的 handler 尾部**（tsc 报 TS1128 @ :59）。
处置：改为整文件 `overwrite` 重写。**同样问题也吃掉了 `approval-secret.ts` 的 import 改写**
（`chmodSync` 未进 import，直到后续 tsc 前的自查才发现）。
→ 这是本轮我自己犯的、可复现的工程错，登记为 **P9-L0【工具用法】**：
`fs.write` 对**同一路径**的多次写必须串行，同一消息里并行只对不同路径安全。

### P9-1【高·已修】`utils/tool-name.ts` — 线名不变式自洽
- `WIRE_NAME_RE` 字符集补 `-`（`[a-zA-Z0-9_-]*`）：sanitize 的折叠集合保留连字符，
  校验集合也必须有，否则「sanitize 输出可回喂校验」在 MCP 连字符名上不成立（P2-F1）。
- `trimWireEdges` 同时修剪 `-` 与 `_`：保证线名末字符是字母/数字（既有正例的不变式），
  并让 `uniquifyWireNames` 拼出的 `_N` 后缀前不再出现「`-` 紧邻 `_`」。
- `isWellFormedWireName` 改用正则判边界（`^[_-]` / `[-_]$`），与注释一致。
- 行数 113 → 127（仍在 300 行棘轮内）。

### P9-2【中·已修】`utils/approval-secret.ts` — 权限收紧 + 独占创建 + 失败降级
- 已存在且可复用的密钥：新增 `tightenPermissions()` 显式 `chmod 0600`
  （`writeFileSync` 的 mode 只在创建时生效，旧版 0644 文件此前永远不会被收紧）。
- 缺失时用 `flag: 'wx'` 独占创建；EEXIST 说明另一实例赢了 → 回读胜出者的密钥，
  **不再各写一份互相作废**。
- 文件存在但内容过短 → 走覆盖重建（`wx` 会 EEXIST，不能用于该分支）。
- 落盘彻底失败 → 返回新来源 `ephemeral`（进程内密钥），服务仍能起；
  之前直接抛，把「审批键落盘失败」放大成「服务起不来」。`ApprovalSecretSource` 同步加了这个成员。
- 75 → 115 行。

### P9-3【中·已修】`utils/hmac.ts` — 临时密钥不再写进 `process.env`
改为模块级 `ephemeralSecret`，并提供 `resetEphemeralApprovalSecret()` 供测试隔离。
子进程（`sys.exec` / MCP）不再继承审批 HMAC 主密钥。

### P9-4【中·已修】`utils/build-info.ts` — 去 shell、验形、单次读盘
- `spawnSync` 去掉 `shell: true`，补 `windowsHide`/`stdio: ignore`，并识别 `result.error`
  （ENOENT 不走异常路径，只看 `status` 会漏判）。
- `JSON.parse` 结果做形状校验（`isNonEmptyString`），`{"gitCommit":123}` 不再被谎报成 `string`。
- `build-info.json` 只解析一次（三态缓存：未读 / 无 / 有），`resetBuildInfoCache` 一并清。
- 77 → 130 行，仍在棘轮内。

### P9-5【中·已修】`utils/errors.ts` — 状态映射做成编译期闸
`STATUS_BY_CODE` 从 `Record<string, number>` 改为 `Record<ErrorCodeValue, number>`：
**新增错误码忘配状态 = 编译失败**（实测 38 个码全部配齐，tsc 通过）。
新增 `isKnownErrorCode()` / `statusForCode()`，并给 `AppError` 加 `knownCode` 只读字段，
让「拼错错误码 → 静默 500」变成可被断言的事实。`AppError.code` 仍是 `string`（不改 60+ 调用点）。

### P9-6【低·已修】`tools/builtin/calc-evaluate.tool.ts` — 去残渣 + 参数契约内移
- 删除 `// test comment`（编辑残渣）。
- `base` 增加整数/范围校验并统一 `invalidArgs()` 回执（原三处字面量里两处漏了 `retryable:false`，
  导致「参数不合法」被当成可重试）。60 → 84 行。

## 阶段 P10 — 验证（实跑）

| 验证项 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `tsc --noEmit`（server 根） | **PASS**，0 错误 |
| approval-secret | `tests/approval-secret.test.ts` | **5/5 PASS** |
| hmac token | `tests/hmac-token.test.ts` | **8/8 PASS** |
| calc/纯行为 | `tests/behavior-pure.test.ts` | **3/3 PASS** |
| 线名截断正例 | `tests/self-upgrade/tool-name-truncate-trailing-underscore.test.ts` | **5/5 PASS** |
| digest | `tests/digest.test.ts` | **5/5 PASS** |
| 错误壳 | `tests/api-error-shape.test.ts` | **2/2 PASS** |
| 表达式解析 | `tests/expression-parser.test.ts` | **9/9 PASS** |
| executor | `tests/executor.service.test.ts` | **9/9 PASS** |
| health controller | `tests/health.controller.test.ts` | **3/3 PASS** |
| error handler | `tests/error-handler.test.ts` | **8/8 PASS** |
| security gateway | `tests/security-gateway.test.ts` | **10/10 PASS** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **PASS**（948 文件 / 0 越线） |
| 手册漂移 | `node scripts/check-manual-drift.mjs` | **PASS**（v2.75.0 / 28 工具） |

**全量套件 = UNEXEC**：`npm test` 被执行策略拦截（禁止整包 vitest，防工具超时），
`agent_verify(package="server")` 只认根 `verify`，故无法一次跑完 176 个测试文件。

### P10-F1【高·既存红，非本次引入】`tests/mcp-connector.test.ts` 有 1 条长期失败的用例
实跑证据（vitest 5.1.2，28 用例 1 红）：
```
TITLE: mcp-connector 控制器 create：strict 校验通过、id 由 name 派生、视图不回显 env
AppError: env env 键名不得包含 apiKey/token/secret/password/authorization/cookie
    at McpController.create (server/src/controllers/mcp.controller.ts:57)
    at server/tests/mcp-connector.test.ts:417
```
根因是**夹具与红线自相矛盾**：测试给 `env: { SECRET_KEY: 'x' }`（:419），
而 `CreateMcpServerSchema` 的键名黑名单明确拒绝含 `secret` 的键。
另可见错误文案 `env env 键名…` 把 zod 的 `path` 与 `message` 各拼了一次（模板重复）。
→ 需由人决定谁让步（改夹具为 `SAFE_KEY` 或放宽 schema）。我未改：`tests/` 与
`controllers/` 分属 D4 / D2，越界即违纪。

### P10-F2【高·既存红】根 `verify` 唯一一条闸当前是红的
```
$ node scripts/check-eval-config.mjs
[check:config] 配置不一致：
  - server/.env 的 DEEP_ASSESSOR_BASE_URL=http://127.0.0.1:3425/v1 与源码中的 http://1.92.150.5:8787/v1 不一致
exit 1
```
两点：
1. 把 `server/.env`（**本机运行配置**）纳入「配置一致性」比对，等于把「这台机器的环境」
   判成「仓库缺陷」——`.env` 本就不该是配置文件的一致性对象。
2. 根 `package.json` 的 `verify` 只有这一条。它红着，于是「根包验证」整体红着，
   `agent_verify(package="root")` 永远失败，久而久之被当噪音（狼来了）。

### P10-F3【中·UNEXEC】工具契约闸在本机无法启动
```
$ node scripts/assert-tool-registry-contract.mjs
Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'p-limit' imported from scripts/assert-tool-registry-contract.mjs
```
`p-limit` 在根 `devDependencies` 里，但根目录没有安装 `node_modules`；脚本按自身位置解析依赖，
于是**契约闸**（校验 wire 名唯一/可逆、schema 合规的那一道）在本机连加载都失败。
而它被列在 `server` 的 `test:acceptance` 链上——链条上有一颗子弹是哑的。
修复方向（需人决定，属 D4 脚本域）：契约闸应声明在 `server` 侧依赖下，或在脚本里做显式前置检查
（缺依赖时以 exit 2 报「UNEXEC」而不是抛栈），避免「跑不起来」被读成「没问题」。## 阶段 P11 — 交付与未完成项

### 交付物
1. 本文件（审查发现清单，P0–P10 分阶段追加）。
2. 6 个 D1 文件的重构实现：`server/src/utils/{tool-name,approval-secret,hmac,build-info,errors}.ts`、
   `server/src/tools/builtin/calc-evaluate.tool.ts`；每个文件尾部附「测试运行备注」块
   （目的 / 运行方式 / 预期结果）。
3. 验证读数见 P10 表：`tsc --noEmit` 干净，11 个测试文件全绿（共 67 例），行数棘轮与手册漂移均 PASS。

### 未完成 / UNEXEC（不冒充通过）
| 项 | 状态 | 原因 |
|---|---|---|
| 全量 vitest（176 文件） | **UNEXEC** | 策略禁止整包跑（工具超时保护）；`agent_verify(server)` 只认根 verify |
| `tests/mcp-connector.test.ts` 1 红 | **既存** | 夹具 `SECRET_KEY` 与 schema 黑名单冲突（P10-F1），属 D2/D4 域，待人定夺 |
| `npm run check:config` | **既存红** | `server/.env` 与源码默认上游不一致（P10-F2），属 D4 脚本域 |
| `scripts/assert-tool-registry-contract.mjs` | **UNEXEC** | 缺根 `node_modules/p-limit`（P10-F3） |
| 客户端全量（12 目录 / 176 测试文件外） | **抽样** | 只读 `api-http.ts` / `stream.ts`，`components/`、`stores/`、`hooks/` 未读（P7-F3） |
| `services/rsi/*`（40+ 文件） | **抽样** | 只读 `change-domain.ts`；`resolveDomainDetail` 合并语义 UNEXEC（P5-F2） |
| `agent-loop.service.ts`(75KB) / `judge.service.ts`(45KB) | **未读** | 体量超单阶段上限，建议专项轮次 |

### 治理留痕（我自己这次的两条）
- **P9-L0**：同一路径并行 `fs.write` 导致片段重复（calc-evaluate 出现两段 handler 尾部、
  approval-secret 丢了一次 import 改写）。已改为整文件 overwrite 修复；教训已写进 P9 段。
- **域合规**：所有源码改动都在 D1（≤6 文件），未触碰 D2/D3/D4；`tests/` 只读不改。
  未重锚 `.self-upgrade/baseline.json`（无 D4 改动，无需重锚）。