# RSI 全量代码审查日志 · 第 3 轮（RSI-REVIEW-LOG-3）

> 执行模式：Rsi 自我递归对抗审查（本轮任务为「收尾 + 自裁 + 全量复审」）。
> 上轮产出：`RSI-REVIEW-LOG.md`（第 1 轮 108 行）、`RSI-REVIEW-LOG-2.md`（第 2 轮 231 行）、`RSI-REFACTOR-RESULT.md`、`RSI-TEST-NOTES-2.md`。
> 本文件只追加，不覆盖前两轮。时间：2026-12-09（会话本地时间）。

## 阶段 0：前两轮成果的回归核验（先证没有回归，再谈新发现）

| 核验面 | 命令 | 本轮实测 | 判定 |
|---|---|---|---|
| eval 缺陷夹具 | `eval_run`（12 套件全量） | **129/129（100%）** | 无回归 ✓ |
| server 类型面 | `cd server && node node_modules/typescript/bin/tsc --noEmit` | exit 0，stdout/stderr 皆空 | 无回归 ✓ |
| client 类型面 | `cd client && node node_modules/typescript/bin/tsc --noEmit` | exit 0，空输出 | 无回归 ✓ |
| 行数棘轮 | `cd server && node ../scripts/check-file-size.mjs` | 首跑 **FAIL 3 处** → 修后 941/941 达标 | **上轮遗留回归，本轮已修** |
| 定向套件 | `management-guard 11/11`、`re-view.service 5/5`、`adversary.service 5/5`、`ssrf-guard 11/11`、`code-search.smoke 1/1`、`http-request.smoke 1/1` | 全绿 | 无回归 ✓ |

**上轮回归（P1，本轮新发现并修）**：第 2 轮结束时行数棘轮实为红的，三处「只许缩不许涨」被突破：

- `server/src/runtime.ts` 537 行（上限 531，+6）
- `server/src/tools/builtin/http-request.tool.ts` 347 行（上限 341，+6）
- `server/src/utils/ssrf-guard.ts` 311 行（上限 301，+10，其中 10 行是本轮我自己加的多行注释，先自裁掉）

处置：**压注释净增，不提 ceiling**（按 AGENTS「不再抬尺子」）。现为 `runtime 531` / `http-request 341` / `ssrf-guard 297`（ssrf-guard 已缩到 300 以下，可按流程从 91 件豁免清单里移除，但 `scripts/` 是 human-owned，本轮不动，列为待 promote 项）。

## 阶段 1：三项自裁（结论 + 实施 + 契约影响）

### 自裁 1：`/rsi/apply-patch` 与 `/rsi/verify` 挂不挂 `managementGuard`？

**结论：挂，但配「渠道令牌」而不是裸挂（折中）。**

评估过程（不是拍脑袋）：
- 这两个端点的破坏力：`apply-patch` 会 `git apply` **改源码**，`verify` 会 spawn 校验进程 —— 与已受管的 `mcp` / `plugins` / `sandbox-permissions` 同级，甚至更直接。
- Minis 链路契约：`rsi-verify.controller.ts:154` 读 `MINIS_HOST`，默认 `localhost:3001`；推送方向是 Minis → 本服务（apply/verify），回传方向是本服务 → Minis（`/rsi/verification`）。
- **同机部署（默认值）**：`managementGuard` 在未配置任何令牌时只放行 loopback → 行为**零变化**，不破契约。
- **跨机部署**：裸挂 guard 且不提供通道令牌，会让链路硬断，只剩「把 ADMIN_TOKEN 交给自动推送方」一条路 —— 那是**扩大人的授权面**，方向错。
- 也不选「不挂」：这是已知后门，`apply-patch` 的写入面比 mcp/plugins 更直接，司法解释不成立。

实施：
- `server/src/middlewares/management-guard.ts`：新增可选 `channelTokens`（与主令牌**并列**、逐令牌恒定时间比较、**不用 `||` 短路**，避免「命中第几个」通过比较次数泄漏）。语义变化有意的、fail-closed：只要配了任一渠道令牌，loopback 也要令牌。
- `server/src/routes/rsi-apply.routes.ts`：两个 POST 端点挂 `managementGuard({ channelTokens: rsiPushChannelTokens() })`；通道令牌单列 `RSI_PUSH_TOKEN`。
  - 为什么**不**复用 `MINIS_VERIFY_TOKEN`：那是我方**出站**回传凭据，复用它做**入站**写权限，等于把「能收我回调」升格为「能改我源码」。
  - 为什么不复用 `ADMIN_TOKEN`：人令牌发给自动推送到方 = 授权面外扩。
- 生效条件写进路由注释：跨机 Minis 需服务端配 `RSI_PUSH_TOKEN`，Minis 侧带 `Authorization: Bearer <RSI_PUSH_TOKEN>`（或配 `ADMIN_TOKEN` 后带 `X-Codelens-Admin-Token`）。

### 自裁 2：`issues` 与 `disputes` 口径

**结论：最小契约变更 = 争议「并入」`issues`（带 `source` 标记），原 `disputes`/`verdicts` 字段原样保留。**

原缺陷链：`adversarialReview` 用主审查员的 `report.issues` 做阈值过滤 → 对抗提出的真实争议只进 `adversaryRecord.disputes` → 表现为 `issues: []` + `disputes: 5` + `degraded: false`，调用方按 `issues` 判读**必然误判零问题**；`dimensionCoverage` 也因此把「安全模式」标成「通过」，而那正是被质疑的维度。

实施（不动 `disputes`/`verdicts`，故既有对拍不破 —— 实测 `review.service.test.ts` 5/5、`adversary.service.test.ts` 5/5 仍绿）：
- `code-review/types.ts`：`QualityIssue` 增加可选 `source?: 'static' | 'adversary'`（可选字段，向后兼容）。
- `code-review/review.service.ts`：
  - 顺序被显式固定为「**先并入，再过滤**」。前提入则阈值白设：`阻塞` 阈值会把整批争议吞掉，同一误判换入口复现；后并入则 `issues: []` 原样保留。
  - 新增 `disputesToIssues()`：争议 Schema 无维度字段 → ① 先认 `associatedItem` 里出现的维度名；② 认不出归入**首个已启用**维度（归进已禁用维度会让「issues 有该维度问题」与「coverage 标已禁用」同时成立，自相矛盾）；③ 全关时退回「安全模式」。按 `文件+行+理由` 去重（多轮对抗会重复列入）。
  - `severity` 固定 `重要`：不冒充 `阻塞`（对抗的是「值得人看一眼」而非「确定错」），也不降到 `建议`（否则默认阈值下又消失）。

### 自裁 3：四项低优先项

| 项 | 处置 | 说明 |
|---|---|---|
| `ssrf-guard` 重定向未透传 `opts` | **已修** | `validateRedirect(raw, from, opts?)` → 透传给 `validateTarget`。修前：调用方显式声明的 `allowInsecure`/`allowPrivate` 只在首跳生效，跳转后静默退回更严默认 → 「首跳放行、合法跳转被拒」，原因在另一层，极难定位。 |
| `shouldSkipFile` 归因 | **已修** | 原 `catch` 一律返回 `size_exceeded/size:0`，把权限不足、悬空符号链接、扫描期删除全部伪装成「尺寸超限」。现在新增 `reason: 'unreadable'` 并带原始 `error` 消息；`WalkSkipReason` 单一导出，`code-search.tool.ts` 跟改。 |
| `warningStore` 单次 `shift` | **已修** | 改为按**溢出量**裁剪（`slice(overflow)`），并对 `maxWarnings` 做 NaN/≤0 兜底。原来是「只淘汰 1 条」，一旦上限可调或批量注入就仍超限。 |
| `change-domain` 正则表收敛 | **不实施（有意）** | `server/src/services/rsi/change-domain.ts` 自己的域表把它判为 **D4（判据层，maxFiles 0，`autoAllowedBy: []`）**。自动迭代去改写「决定谁能改什么」的表，正是它注释里写的「自己给自己发通行证」。另外控制器白名单是**字符串前缀**、域表是**正则**，两者分置是纵深防御（一处写错不连带失效），不算重复。此项改为「记录设计意图，等人工 promote」。 |

## 阶段 2：全量静态审查（本轮覆盖面）

自称的「全量」必须有可复核的口径，所以给数字而不是形容词：

- 扫描：`server/src` + `client/src` 共 **479 个 `.ts/.tsx/.mts`（非测试）文件 / 80,706 行**（自写 AST-free 启发式扫器 `tmp/audit.mjs`，规则 14 条）。
- 命中分布：`env-direct 46` / `console.log 7` / `catch-空或吞 412` / `JSON.parse 裸调用 120` / `as any 14` / `非空断言 28` / `吞错箭头 .catch(()=>{}) 6` / `>500 行文件 18` / `as unknown as 24` / `宽松等号 16` / `eval 1`（安全模式检查器自身的正则表，非调用）/ `空 catch 2` / `TODO 1`（`next-step.ts` 的**匹配词**，非待办）。

### 本轮新发现的真实问题（按级别；已修标「已修」）

- **[P1｜已修] `code-search.tool.ts` 仍保留**两处**自抄的二进制判定**（单文件分支 `177-199`、遍历分支 `222-241`）：判定只有「高位字节占比 > 30%」，且 `readFile` 读**整个文件**（上限 10MB）只为了看 512 字节。后果与上轮修掉的 `sandbox-walk` 完全同型：带中文注释的 `.ts` 被判成二进制**静默跳过**，而 `code.search` 是本项目最主要的自查通道 —— 等于审查工具自身有盲区，还读不到「跳过原因」的真因。**已修**：两个分支统一走 `sandbox-walk.isBinaryFile`（头部样本 + UTF-8 合法性优先），只读一条判定源。
- **[P1｜已修] 行数棘轮在上一轮结束时是红的**（见阶段 0）：三处突破 ceiling 而未报。**已修**：压注释、不提额度。
- **[P2｜已修] `storeProposalArtifact()` 未校验 `proposalId`**（`rsi-apply.routes.ts`）：校验只放在 HTTP handler，内部写盘函数拼同一条 `${id}.json`，内部调用方（推送落盘）可用 `../` 把文件写出 `proposals/` 之外。**已修**：抽出 `PROPOSAL_ID_RE` 单一来源，两处共用；非法 id 直接抛 `INVALID_PROPOSAL_ID`。
- **[P2｜已修] `rsi-apply.controller.ts:88` 非空断言 `item.normalized!`**：第 85 行已显式排除 `null`，但跨循环迭代 TS 收窄失效，于是用 `!` 压住 —— 一旦未来有人删掉上面的 null 分支，这里会从「拒绝非法路径」退化成「500 崩溃」。**已修**：改为局部 `const normalized = item.normalized;`，用收窄替断言。
- **[P2｜已修] `catch (e)` 未使用 + 归因丢失**（`rsi-apply.routes.ts` 读提案分支）：JSON 解析失败与读盘失败同回一句「读取提案失败」，排障无上下文。**已修**：对外仍只回通用话术（不给外部探路径），真实原因写服务端日志。
- **[P3｜已修] `runtime.ts:441` 注释被合并成一行**（`// … ，  // 否则 …`）：上轮编辑残留。**已修**。
- **[P3｜已修] `test-run.tool.ts:196-197` 两个空 `catch {}`**：清理失败被静默。**已修**：显式写「忽略的原因」。
- **[P3｜已修] `test-run.tool.ts` 缺测试备注**：补「测试目的 / 运行方式 / 预期结果 / 常见坑」四段头注释（本轮任务要求项）。

### 复核为「不是问题」的（避免下一轮有人反复翻案）

- `console.log 7 处`：`app.ts` 启动行、`request-log` 中间件（受控输出）、`scheduler.service` 状态行 —— 均为运维面需要的启动/调度日志，无请求体、无凭据。
- `宽松等号 16 处`：全部是 `== null` / `!= null` 惯用（有意同时覆盖 `undefined`），或正则字符集（`'<→<='` 一类），无隐式转型风险。
- `JSON.parse 裸调用 120 处`：绝大多数在「已 try/catch 的读行」或「已知内部合法串」，与上轮修掉的 `providers.controller` 不同型（那里是单行脏数据 500）。
- `as unknown as 24 处`：集中在工具适配层与 `http.RequestOptions` 形状不匹配处，属类型系统边界的一次性擦除。
- `非空断言 28 处`：多数是 `session!.id`（`session` 在同函数上面已判非空），语义成立；本轮只修了其中「断言替代收窄」的那一处。
- `>500 行 18 个文件`：全部在棘轮豁免清单里且有下降趋势记录；`agent-loop 1537` / `judge 1149` / `suites 1039` 是有意的长编排文件，拆分属架构级变更（D3），不在本轮的自动迭代授权内。

## 阶段 3：本轮落盘清单（逐文件）

| 文件 | 改动 | 归属域 |
|---|---|---|
| `server/src/middlewares/management-guard.ts` | 新增 `channelTokens` + `matchesAnyToken`（无短路恒定时间比较）；配置任一令牌即取消「本机免密」 | D3 |
| `server/src/routes/rsi-apply.routes.ts` | 两个 POST 挂 guard；`RSI_PUSH_TOKEN` 通道；`PROPOSAL_ID_RE` 单一来源；`storeProposalArtifact` 校验 id；catch 归因日志 | D2 |
| `server/src/services/code-review/types.ts` | `QualityIssue.source?: 'static' \| 'adversary'` | D2 |
| `server/src/services/code-review/review.service.ts` | 争议并入 `issues`（先并入后过滤）+ `disputesToIssues` + `inferDisputeDimension` | D2 |
| `server/src/utils/ssrf-guard.ts` | `validateRedirect` 透传 `opts`（并压行至 297） | D1 |
| `server/src/tools/builtin/sandbox-walk.ts` | `WalkSkipReason` 单一导出；`unreadable` 归因 + `error` 上下文 | D1 |
| `server/src/tools/builtin/code-search.tool.ts` | 两处自抄二进制判定 → 统一 `isBinaryFile`；`unreadable` 归因 | D1 |
| `server/src/controllers/rsi-apply.controller.ts` | `item.normalized!` → 收窄变量 | D2 |
| `client/src/stores/warningStore.ts` | 按溢出量裁剪 + `maxWarnings` 兜底 | D2 |
| `server/src/tools/builtin/test-run.tool.ts` | 测试备注头注释 + 空 catch 归因 | D1 |
| `server/src/runtime.ts` / `http-request.tool.ts` | 压注释回落棘轮（语义零变化） | D1/D2 |

**触及 human-owned 目录**：无（`tests/` `judge/` `krsi/` `rsi/` `eval/` `scripts/` `self-upgrade/` 全部未改，`server/src/services/rsi/` 亦未改）。改动属显式人工指令（本轮任务），attribution = human。

## 阶段 4：验证证据（实跑，不是「应该」）

- `server` tsc：exit 0，空输出。
- `client` tsc：exit 0，空输出。
- `eval_run`：**129/129**（12 套件全满分，含隐藏用例）。
- 行数棘轮：`941 文件 / 941 达标 / 0 越线`，PASS。
- 定向套件：`management-guard 11/11`、`code-review/review.service 5/5`、`code-review/adversary.service 5/5`、`ssrf-guard 11/11`、`tools/code-search.smoke 1/1`、`tools/http-request.smoke 1/1`。
- 未跑（诚实列示，UNEXEC）：server 全量 `npm run test:acceptance`、`bash scripts/e2e.sh`。原因：体量与时窗（前轮已记录同类约束）；本轮改动面用「单文件套件 + 双端 tsc + 12 套件 eval + 棘轮」覆盖，但**不宣称等价于全量**。

## 汇总（本轮终态）

- 问题分布：**P1 2 / P2 3 / P3 3**（全部已修），另有 1 项**有意不修**（`change-domain`，D4 自锁）。
- 遗留（诚实列示）：
  1. `scripts/file-size-baseline.json` 里 `ssrf-guard` 的 301 豁免已可移除（文件现 297 行），但 `scripts/` 归人所有，需人 promote。
  2. server 全量 `test:acceptance` / `e2e.sh` 未跑（见上）。
  3. `code_review` 工具的**对抗模式**本轮未再尝试（上轮记录：上游凭据 `APIG.0602` 续期问题，非本地配置）；本轮改以「人工 + 静态扫器 + 真类型面 + 定向套件 + eval」四路交叉。
  4. `change-domain` 正则表收敛：设计意图已记录，等人工 promote。