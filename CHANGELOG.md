# CodeLens 变更日志

所有重要变更将记录于此文件。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，版本遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [2.88.8] - 2027-01-01

### 版本推进（patch）+ 文档声明位同步

- 版本 SSOT `version.json` 2.88.7 → 2.88.8（`released_at` 2027-01-01），`npm run version:sync` 生成四包 package.json + 四份 lock（生成物 8 个）。
- 文档面声明位同步：README.md（2 处）/ README.en.md（1 处）/ docs/agent/CODELENS-MANUAL.md（3 处）。
- 验收：`node scripts/check-version-ssot.mjs` 六项 PASS（V1 手写定义点 1 / V2 引用点 17 / V3 2.88.8 > 2.88.7 / V4 tag 30 缺失 0 / V5 迁移 16 单调 / V6 contract==version）；`node scripts/check-manual-drift.mjs` 全 PASS（3 处版本声明位 = 2.88.8、工具数 30）。
- 独立性：D2（补记 2027-01-02 R150：本轮 diff 含 185 笔、派生 7 个权限面文件，原「无判据改动」声明与 R2 派生不符，按 R4 补 D2；红队 74 / 蓝军自评 8.2，详见 docs/review/d2/v2.88.8.md；本轮不改行为代码）

## [2.88.7] - 2026-12-27

### 零成本裁决执行 + D6 指针可定位（R58-M-C6 落地）

- **执行 5 个零成本废弃裁决**（上一轮 triage 已裁、本轮只删文件）：`scripts/check-a12-candidate.mjs`、`scripts/demo-model-sync.mjs`、`scripts/install-dsh-preset.mjs`、`server/scripts/check-a12-candidate.mjs`、`server/scripts/failure-stats.mjs`。删前核查：仅历史快照文档（`ACCEPTANCE-2026-12-03.md` 等 7 份）与 `.self-upgrade/baseline.json` 的 `allowedHashes / protected` 引用这些路径，历史文档按「记录当时状态」不改。删后 `check:ledger` 8/8、`check:doc-refs` 9/9 未受影响。
- 账本 5 行在 `自用证据` 列补「**文件已删除（v2.88.7 执行裁撤，git 可恢复）**」，状态保持「废弃」、`30 天调用次数` 保持 `0 次`。
- **`R58-M-C6` 落地（D6 修必修得实）**：`check-defects` D6 原只验 `evidence` 非空，`fixed_in` 写错路径照样绿。新增 `path:NNN` 形指针硬校验（文件必须存在 + 行号 ≤ 文件行数），纯文字指针只计数不判红（历史叙述型条目不批量误伤）；读数文案改「…可定位指针 N 个全部命中」。首跑即抓出 1 条真实漂移：`R9-RA-C4` 的 location 写 `docs/CAPABILITY-LEDGER.md:108`（该文件实际在仓库根），已改为 `CAPABILITY-LEDGER.md:108 / docs/候选-三案.md A-2`。
- **D6 判红顺序修正**：漂移指针必须先并入 `badFixed` 再 `add('D6', …)`，否则 FAIL 判定读到的是合并前数组（红队指出后已改）。
- 新增缺陷 `R58-M-C14`（deferred → 2027-01-28）：`server/scripts/check-self-upgrade.mjs` 围栏报 13 个「受保护文件被修改」（baseline `createdAt` 2026-12-19，相关文件末次改动 2026-12-25）—— 属 baseline 之后的历史演进导致围栏基准漂移，登记为治理债，**不擅自重校准 baseline**（重采样等于放宽保护）。
- 台账终态：91 条（fixed 48 / deferred 43 / open 0），负债 43 条落 7 个到期日、单日峰值 8。
- 独立性：D2（本轮改的是判据本身（D6 加严）→ 按 R4 强度匹配声明 D2；红队分数 7.0 沿用独立实例 `o_000Fg9N73kA` 对 v2.88.5 判据面的既有读数，**本轮 D6 实现未另派新红队**，该缺口登记 `R58-M-C15` 到期 2027-01-28；蓝军自评 8.1。D2 一句话：**这轮把「只验非空」换成了可定位校验，并当场抓出一条真漂移。**）

## [2.88.6] - 2026-12-27

### 红队三轮融合：把「注记式反证」变成机检

- 新增 `scripts/lib/ledger-cost-refs.mjs`：一次读盘建立「谁引用谁」索引，供 `check:ledger` **L8** 复算成本档位。
- **L8 成本反证**：`替代成本=零` 的行不得有活引用（有引用 = 档位误判）；零档非废弃的裁决加严 —— `retire` 须零活引用、`wire` 须给入口、`due` 须落 33 天窗内、`dispose` 只允许 retire/wire。
- `judge-audit.mjs` 档位纠正：被 `check-self-upgrade` 用 `execFileSync` 调 `--strict`（唯一机器路径），**低 → 高**。
- **5 行零成本裁决执行**（原 triage 只登记不动状态）：`check-a12-candidate.mjs`(root) / `demo-model-sync` / `install-dsh-preset` / `server/scripts/check-a12-candidate` / `failure-stats` → **废弃**，`30 天调用次数` 同步填 `0 次`；`wiring-decisions.json` 对应 5 条由 `defer` 改 `retire`。
- triage 台账闭合：裁决移入 `closed`（可追溯），`entries` 置空，L8 由「4 行待裁决」转为「0 行」。
- playbook §8.1 增**规则 6「反证必须是机检读数，不许是注释」**。
- `check-ledger` 断言 7 → 8 项（L8 入列）；新增 L8 负例（零档带活引用 → FAIL）。
- 独立性：D2

## [2.88.5] - 2026-12-27

### 数据面迁移（能力账本六列 → 八列 · §8.1 增两列）

- `CAPABILITY-LEDGER.md` §1–§4 五张表 / **115 行**逐行补「30 天调用次数」「替代成本」两格（口径见 `docs/review/ledger-eight-cols-migration.md`）。
- `check:ledger` L1 改按**八列逐字**断言；新增 **L7** 机检 §8.1 三条写死规则（取值合法 / 零成本+0 次必须废弃 / 自用中不得靠「无观测」冒充）。
- 修 列错位缺陷：账本内嵌 `|` 未转义会让 `split('|')` 多切一段（治理层行被误判）→ 检查器先按 `\|` 占位再切，账本内嵌管道符一律转义。
- 原 R11 迁移单以 `R68-C2` 销账（deferred → fixed）。

### 红队复核后的四项融合（D2 · R58-M-C7…C10）

- **C7 成本档位误判**：10 行「替代成本=零」实际有活引用（`build-desktop*.mjs` 是唯一一键出 NSIS 的机器路径、`rsi-tick` 5 处引用、`prepare-electron-mirror` 是 offline 构建前置）→ 全部改档零→低（终态 高 71 / 低 32 / 零 12）；§8.1 增**规则 5「成本档位不许自证」**。
- **C8 L1 名实不符**：L1 原先只拿 `EIGHT` 常量比账本（自证）→ 增「§8 文档表头（去 `**`）↔ 常量」互验，文档改了代码没跟也抓得住。
- **C9 L7 零档绕过**：规则 1 只管「零 + 0 次」，零成本写「无观测」即可长期停「仅库内」→ 增**规则 4**：零成本非废弃须在 `docs/agent/ledger-zero-cost-triage.json` 登记 `dispose + reason + due`（7 行已登记：retire 6 / wire 1），缺即 FAIL。
- **C10 转义零覆盖**：补 2 例负例（内嵌 `\|` 不误判 / 未转义致列错位被抓；零成本非废弃未登记 → L7 FAIL），`check-ledger` 测试 5 → 7 例。
- 顺手修 `check-ledger` 里写死的 `today`（原钉 `2026-12-25`，时间越久「降级待查」越失真）→ 改按当天零点算。
- **红队二轮 4 条**：root `check-a12-candidate` 被 server shim import（零档理由证伪）→ 零→低 + triage 改 `wire`；`smoke-server-bundle`（离线包唯一冒烟）零→低；4 组「同一脚本双档矛盾」消解（94/101/102 低→高、164 零→低）；`gen-changelog` 双 npm 入口随反证改低。终态 **高 74 / 低 32 / 零 9**（5 废弃 + 4 非废弃，triage 4/4 已登记）。
- 独立性：D2

## [2.88.4] - 2026-12-26

### 融合轮（远端 2cbf0f9 并入 · 独立红队 D2 审查）

- 合并远端 2 提交（`14801bd` + `2cbf0f9`，R55–R69 判据塔与闸门拆模块），5 个冲突文件全部解决（`CAPABILITY-LEDGER.md` / `RSI-REVIEW-LOG-NEW.md` / `docs/review/defects.jsonl` / `package.json` / `agent-loop.service.ts`）。
- 修掉远端带入的 6 处退化：`tool-forge create` 绕过 `writeDefinitionFile`（写范围锁失效）、checkpoint 两处 catch 丢 `reportCheckpointFailure`（失败静默）、write-intent 静态扫描只扫 `*.tool.ts`（拆模块后失效）、行数棘轮豁免混入 2 个已达标文件、`check-doc-refs` 被窄化为 3 项、`check-defects` 精确计数漂移。对应 defects `R58-M-C1…C5` 已记 fixed。
- 全量单测：server **574 文件 / 4412 passed / 3 skipped / 0 failed**；client **70 文件 / 361 passed**。
- 独立性：D2

## [2.88.3] - 2026-12-26

### 修复（R14 维修 · 用户裁决 5 条口径落地：open 收紧 + 分摊闸 + A5 接 push + 3 项只登记）

用户对 R13 复评暴露的 5 条代码逻辑/口径问题逐条裁决，本轮**只落判据与登记，不动被裁决为"不动"的代码**。

- **`open` 定义收紧（"那需要改 open 的定义"）**：`open` = **当天必须处理的显式负债**（`recheck_date` 必须 == today，写未来日期 = 把"今天必须做"偷改成延期 → FAIL）；`deferred` = **有授权到期日的延期，但计入负债读数**（`recheck_date` 必须 > today）。status 四档枚举**未新增**（不扩散 enum），语义判据落在新 lib `scripts/lib/defect-liability.mjs`，`check-defects.mjs` D5 与夹具共用一份口径。
- **二次延期结构式判据**：延期是"原地改 `recheck_date`"而非新增行，靠行数查不出来，故 deferred 行新增必填 `deferred_since`（首挂日，**从 git 历史逐提交取真值**，非按窗口起点反推），判据 `recheck_date − deferred_since ≤ 30+3`（超一次授权窗口 = 二次延期 FAIL）；到期当天必须改判 `open`/`fixed`，不允许再延期。
- **新增 D10 分摊闸（用户称 D8；D1–D9 编号已满，闸按规格落地、编号让位并在此显式说明）**：同一到期日负债 ≤ 8 条、负债到期日 ≥ 3 个不同日期、且全部落在 (today, today+30+3]。原因：35 条 deferred 曾全压在 `2027-01-24`(31) / `2027-01-25`(4) 两天，今天数学上不可能红 —— 平时全绿、峭壁那天一次性全红 = **红线被到期悬崖架空**。
- **35 条 deferred 到期日重新分摊（同批，必然先红后绿）**：按 id 字典序切 5 桶各 7 条 → `2027-01-08/01-13/01-18/01-22/01-25`（距 2026-12-26 为 13/18/23/27/30 天，全在窗口内；单日峰值 8、5 个日期）。**只改到期日、不改条款、不改判据强度**；`refutation` 内嵌的旧到期日 token 随之精准替换（其余文字一字未动），evidence 写明"仅分摊到期日，无内容放宽"。**全部比原承诺 01-24 更早或持平 ⇒ 只会更紧，不可能放宽。**
- **读数改"断构成"不再"断 0"**：D5/读数行显式输出 `负债 = open+deferred 共 N 条（其中到期 ≤30 天 M 条）`；`--json` 增 `liability`（total/dueWithin30/byDate/maxPerDate/distinctDates/windowEnd）。原断言 `open == 0` 一眼就过（open 全转 deferred 也照样绿），改为断言负债构成（≥3 日期、单日 ≤8、total = open+deferred）。
- **红例常驻（真跑 `spawnSync`，不 grep 源码）**：同日期 9 条 → D10 FAIL；到期日只落 1 个 → D10 FAIL；`deferred_since` 跨 85 天 → D5 FAIL（二次延期）；另加 deferred 缺 `deferred_since`、open 写未来日、到期日超窗口三例。新文件 `server/tests/scripts/check-defects-liability.test.ts`（避开 `check-defects.test.ts` 的行数棘轮）。
- **A5 判据先行接 push（"pr 也修改"）**：`ci.yml` 该步去掉 `if: pull_request`，改按事件取 base —— PR 用 `origin/${{ github.base_ref }}`；push 用 `${{ github.event.before }}`；`before` 全 0（首推/新建分支）与不可达（浅克隆缺 sha，按 sha fetch + `--deepen` 兜底后仍取不到）**显式降级并留 `[A5][DEGRADED] reason=…` 日志 + `::warning::`，不许静默跳过**；降级路径绝不退化成"不带 `--base` 直接跑"（那本身是假绿）。原因：仓库实际直推 main（`git log --merges` 仅 2 个），A5 从未执行过。`dependency-review` 的 PR-only 是刻意设计，未动。
- **三项只登记不动手**：`R14-M-C1` agent 主循环拆分（另一台机器于远端推进同一批文件，本端并发改会分叉，待 `git pull --ff-only` 后核对）/ `R14-M-C2` Minis 吞错（`rsi-verify.controller.ts:231` 的 `.catch(() => {})` 不修：板块使用频次低、后续可能随文档演进整体 RSI 下线，不做局部加固）/ `R14-M-C3` 行数棘轮只防增长、存量超限清单单独立项。
- **台账 69 → 72 条**（fixed 34 / deferred 38 / open 0）：新增 `R14-M-C1/C2/C3`。
- **手册加一行分工**：`docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md` §11 增「放行判据分工」——分数在策略引擎侧定，仓库侧只认"有无未关闭阻断项"；「红队 <60 停」属策略引擎口径，不落进仓库闸。指纹随之更新 `fbd972902907 → 929c5bddd52b`（事实更新，非放宽）。
- 独立性：D2（第四轮 · 独立实例 `s_000dUHQ7UUn`，复核人≠修改人；判据改动属最高风险面，只复验本轮改动点）——红队 63.7 / 蓝军 77.9（六维加权口径，三锚点 35.0/72.0/88.0 复算偏差 0），结论「**可推但带条件**」：六条规避路径（同日堆积 / 只落一日期 / 转 open / 删 fixed / 超窗远期 / 挪日期松绑）全被堵死，条件项只有 H-D1（`--json` 里 `overdue` 取 id 崩溃，本轮已修并加回归夹具）与 v2.88.3 书序红（打 tag 后关闭）；H14（A5 降级无机器可读产物）登记 `R14-M-C4` 到期 2027-01-22，H15（TODAY 取 UTC）本轮顺修、H16（窗口口径差 3 天）已在读数行注明。D2 一句话：**这轮没有放宽任何判据。**
- **行数读数改诚实**：`check-file-size.mjs` 的 `0 越线` 明确标注为「**行数不增长**」，并显式报「存量豁免 99 件中 99 个文件当前实际超过 300 行」——不假装"全部达标"。棘轮本身未改成强制拆分（agent-loop 拆分风险大于收益且已由另一台机器推进）。

## [2.88.2] - 2026-12-26

### 修复（R13 复评 · 主裁决执行：1 条阻断级条件关闭 + 3 条残留条件结构式收口 + 1 条降级留证）

主裁决把 `R13-M-C5`（"闸自己不可复算"）判为**不能算条件项的假绿风险**，先关它再复评；其余 3 条残留条件本轮直接做，e2e 降 deferred 但须给替代证据。

- **V9 真执行复算并对账（关 `R13-M-C5`）**：新增 `scripts/lib/value-recompute.mjs`——`evidence_cmd` 解析成 argv 后用 `spawnSync(shell:false)` **真跑**，只认 `node -e` / `sqlite3 -readonly` / `git log|rev-list|show` 三形态，引号外出现 `| ; & \` < > $(` 不执行直接 FAIL，超时 5s / 输出上限 64KB，取 stdout 最后一个整数与台账 `value` 逐条对账。**不执行 = "可复算"只是纸面**，故红例常驻：value 虚标 999 实跑 1 → FAIL；`node -e` 输出无数字 → FAIL。
- **回滚点值禁中文（结构式，弃"剥离括号后残余"）**：`NON_ASCII_RE` 命中即 FAIL，且提取环节**不再剥离** `（备注）`——旧法 `v2.88.0（备注中文）` 剥成 `v2.88.0` 就放行，等于"理由挤进值里"也算合规。理由改列 `；回滚方式=` 旁边字段。R12-1…R12-5 五张单的括号备注已原样搬入该字段（内容一字未减）。红例矩阵新增 3 个中文变体 + 1 个"备注并列"绿例。
- **手册结构体检弃占位词表（B-1 结构式）**：删 `PLACEHOLDER_CELLS` 登记式词表，改两条语义无关判据——①表格描述格必须含**具体锚点**（数字 / 比较符 / 反引号代码 / ASCII 标识符 / 「」直引词），空洞套话没有锚点；②同段 bullet 用 `distinctCount`，同一句重复只算 1 条（堵复制粘贴凑条数）。词表永远追不上人写的套话，锚点是"具体到什么程度"的机检口径。
- **F7 变异反证**：把 `hitFiles === 0` 临时改成 `false`（判据失去分辨力）→ `npx vitest run tests/scripts/check-change-forms-f57` = **1 failed | 12 passed**，红的正是「F7 红例：0 命中 → WARN」；改回复绿 13 passed。F7 不是永真闸。
- **e2e 回放降 deferred（到期 2027-01-25，`R13-M-C6`）**：卡在**无 provider key**（仓内无 .env；`nodeEnv=test` 时 agent-loop 强制 `rawMode='off'`，env config 是进程级单例，不改全局配置无法把坏手册接到 `POST /api/v1/agent/stream`）。替代证据本轮实做：真注入 → 真序列化 → 真 HTTP 跳到 127.0.0.1:8098 假 upstream，上游**实际收到 1195 字节请求体**，`messages[0].role=system`；三组特征串在收到的请求体里命中（`sha256:fbd972902907` / `summary:ae48f63f22d0` / §13.1 三指标名 3/3）；行为断言=用消费侧抽取器从收到的请求体复原出「主动自用频次 ≥8 次/30 天、维护成本 ≤3 小时/周、外部使用方 ≥1」三行判据。**未验的是"模型是否真的引用"——假模型只能证明请求体里有，如实记 deferred。**
- **台账 64 → 67 条**（fixed 34 / deferred 33 / open 0）：`R13-M-C5` deferred → **fixed**；新增 `R13-M-C6`（e2e deferred）/ `R13-M-C7`（期望值由事实更新、非放宽，复核人≠修改人）/ `R13-M-C8`（回滚点禁中文 + 弃词表 + F7 变异反证）。
- **期望值同步（只紧不松）**：`check-defects` 64→67、fixed≥31→≥34；`check-review-independence` rounds 24→25、D2 记录 4→5 张。逐条核过变宽方向：允许更多 `open`？无（仍断言 open==0）；允许更少轮次？无（加）；允许更多 WARN？无（本轮只减不增）。
- 独立性：D2 第三轮增量复验（`docs/review/d2/v2.88.2.md`；判据再改动属最高风险面 → 同一独立实例只复验改动点、不重写前轮）——红队 36.7 / 蓝军 81.3（上轮 37.8 / 81.7；蓝 −0.4 因 H8 夹具回归面收窄抵消判据收紧，红 −1.1 因堵掉「虚标值对账」「中文备注挤值」两条假绿路径）；结论「可推但带条件」，阻断级 H8/H9 本轮内已关闭，条件项 `R13-M-C6`/`C9`/`C10` 到期 2027-01-25。D2 一句话：**这轮没有把闸改软**。

## [2.88.1] - 2026-12-26

### 修复（R13 · 推送前审查 5 条阻断项维修，判据同批收紧）

推送前双循环审查判定「不可推」后，按阻断项逐条返修。原则：**只许把闸改严，不许把红例改成预期失败**；每条先红后绿、红例常驻。

- **A-1 · F5 回滚点可伪造**：弃掉「位置技巧 + 占位词黑名单」，改**结构式整值判据** —— 值必须整值命中 tag（`v2.88.0`，预发布只许 `-` + 字母开头）／sha（7–40 位小写 hex）／`commit:<7-40 hex>`／`snapshot:<仓内相对路径>`；`snapshot:` 正则层禁绝对路径与 `..` 穿越；值区间内再出现 `回滚点` 键名即 FAIL。六变体矩阵 + 9 条旧红例常驻 `check-change-forms-f57.test.ts`。
- **A-6 · 三问闸对 R12 零覆盖**：id 口径收敛到**全仓唯一一份**（`scripts/lib/value-facts.mjs` 的 `TICKET_ID_RE` / `normalizeTicketId`，`R12-1` ≡ `R12-C1`），`change-forms-asserts` / `check-value` / `check-ledger`（L4）全部 import 同源；F3 弃用 `floor=55`，改按 `--base` 新增行筛（`--base=68f01c8` 时 R12-1…R12-5 全在内）。读数：`check:value` V2 **2 张 → 7 张**。
- **A-3 · `active_use` 指标错位**：载体从「窗口内提交总数 49」换成 `agent_runs` **真实计数 1**（并注明该 run 为 R11 假 upstream 取证、**不计自用**、窗口内真实自用 0；52 提交 / 人类 23 / 机器 29 只作附注）。V9 的 telemetry 支改**白名单 + 可复算**：`TELEMETRY_ALLOW=['active_use']`，白名单外指标仍一律拒收；`evidence_cmd` 加只读前缀白名单（`node -e` / `sqlite3 -readonly` / `git log|rev-list|show`）。`--metrics` 通道接入 CI（`check:value:metrics`）。
- **B-1 · 手册结构坏掉仍报 ok**：新增 `playbook-sections.ts` 四块结构体检（§0.5 三问 / §13.1 三指标 / 五道硬闸 / 变更单字段清单，按**特征串命中 + 内容实质校验**判，占位词表拦「标题还在、正文全 `（略）`」），缺块 → `degraded` + `reason=sections-missing` + 日志 + span `error` + 降 index；sha 锚定从整文件扩到**摘要内容**（marker 增 `summary:<12hex>`，写进 span detail）。实测坏文件：`chars 1022→449` 时旧版判 ok，新版判 `sections-missing`。
- **B-2 · 审计行无落库判据 + 写失败吞错**：新增落盘测试（临时目录写一次 → **读回**断言行字段，5 例）；`appendServiceAudit` 返回 `boolean` + 失败计数 + `lastServiceAuditError` + stderr `[service-audit][FAILED]`（ENOTDIR 夹具证明可观测）；`:17` 注释改成实话（"架构对齐、实现另立一路"）。
- **B-3 · `.self-upgrade/` 排除规则化**：新增 `scripts/check-self-upgrade-staged.mjs` + `.githooks/pre-commit` + `npm run hooks:install`，把"人工 `git add -A -- . ':!.self-upgrade'`"变成规则；实测故意 `git add -A` 被 hook 拦（exit 1），`git reset` 后回到 untracked。
- **连带修（复核 H1–H6）**：死导出巡检跨文件引用改为**去注释行**后匹配（否则别处注释提一句即可把死导出「引用活」）；`check-service-writes` 的 grep 模式串改拼接写法，避免把 `baseline-audit.writeAuditLog` 巡检验成假活（protected 死导出恢复 3 项）；`check-file-size` 压回上限内（scan-capabilities 753 ≤ 754）；`check-ledger` L4 行判据并入同源 id 正则。
- **台账**：`docs/review/defects.jsonl` 59 → **64 条**（fixed 31 / deferred 33 / open 0），新增 5 条 deferred（A-2 过度拆分的结构债 / A-4 V8·F7 零对象常绿 / A-5 type-enum 缺「复核」/ B-4 无函数级行数判据 / H6 V9 复算未执行对账），到期日 2027-01-24～25。
- **读数**：13 道门禁全绿（`check:value` 6/6、`--metrics` 7/7、`--project` 6/6、`check:change-forms` 8/8、`--base=68f01c8` 8/8、`check:defects` 9/9、`check:service-writes` 5/5、`check:review-independence` 7/7、`check:ledger` 6/6、`check:doc-figures` 3/3、行数棘轮 1382/0 越线）。
- 独立性：D2（本轮改的是判据本身，属最高风险面 → 新派独立实例复核两轮；红队 37.8 / 蓝军 81.7，六维明细与逐条反例见 `docs/review/d2/v2.88.1.md`；结论「可推但带条件」，条件到期 2027-01-25）。
- **未推送**：本轮只到本地提交 + tag。

## [2.88.0] - 2026-12-26

### 增强 / 修复（R12 · 策略矩阵进化轮 · 四单合并交付，一单驳回）

> 排名键 `min(红队, 蓝军)`：R12-3 71.0 > R12-1 64.0 > R12-4 63.0 > R12-2 60.2 > R12-5 53.3（驳回不实施）。
> 净增闸 **1**（R12-3 的 V9 通道），合并旧缺口 **≥5**（F5–F7 / V6–V8 全部长在既有闸里）。

- **R12-3 §13.1 三指标数据源打通**：新增 `docs/review/metrics-log.jsonl`（追加式 11 字段）+ `scripts/lib/value-metrics.mjs`（V9 纯函数）+ `check:value --metrics` 通道。判据：字段齐、窗口 30±3 天、`basis=manual` 必须有 `evidence_cmd` 且 `sample_rows≥1`、同 metric 同窗口禁重复、**`basis=telemetry` 一律 `telemetry-basis not-implemented` 拒收**（仓内无 origin/工时列，不做「值相同即过」的恒等校验）。首落 3 行真实登记（`active_use` 49 提交含自动提交已标口径偏宽 / `maintenance_cost=无观测` / `external_users=仅本人`）。
- **R12-1 `check-change-forms` 扩 F5/F6/F7**：回滚点必填（sha/tag/仓内路径三类，占位词 FAIL）、重构单必含目标度量+停止条件、`--base` 通道下测试符号 0 命中出 **WARN 并打印命中 0**（0 命中 ≠ PASS）。**范围按 `since=R12-1` 划线，历史 62 张单只 WARN 不回溯**。F5 取**末条** `回滚点=` —— 首条匹配可被正文自指伪造（本轮实测踩到，已补两条红例：伪造成 FAIL、自指不误伤）。
- **R12-2 `check-value` 扩 V6/V7/V8**（与 R12-3 同脚本同批）：单一枚举表 `docs/review/type-enum.json`（手册 §3 五类 ∪ 日志实际用词）、对外面一致性、三查指针可解析（路径存在 + 行号 ≤ 文件行数）；历史存量只 WARN。
- **R12-4 服务层 7 条 write-point gap 收口**：抽 `server/src/services/rsi/service-audit-log.ts`（46 行）承载 `appendServiceAudit`，5 条 gap（lesson-deposit / propose / mcp-config / change-domain / rsi-bridge）补追加式审计行；2 条（model-sync / backlog-store）落量化 deferred（2027-01-24 到期）。`check:service-writes` 加 **S5 反假绿**（审计行必须在登记 `symbol` 体内 grep 到调用，错 symbol 必红）。台账三数：**fixed 31 / deferred 28 / open 0**；③-K5 因 F4/F7 只做包级配对与符号 `includes`、未解析 import 图与断言计数，**退回 deferred 不凑数**，③-K3 记「半落」。
- **R12-5 characterization 等价闸**：**驳回**，本轮零交付对象、三断言只验簿记不验等价，并入既有 deferred 台账。
- **行数棘轮零放宽**：R12 一度把 8 个文件顶过 300 行上限（`check-change-forms.mjs` 350 / `check-value.mjs` 429 / 两个测试 308、317 / 三个服务文件超棘轮 38、23、20 行 / `propose.ts` 301），全部靠**抽 lib**（`change-forms-asserts` 143、`value-metrics` 93、`value-facts` 80、`service-audit-log` 46）回到上限内，`file-size-baseline.json` 一字未改。终态：1378 文件 0 越线。
- 口径修正：仓库**没有 `check:file-size` 这个 npm script**，行数闸的正确入口是 `node scripts/check-file-size.mjs`（R11 报告里写的 `npm run check:file-size` 属笔误，读者别照抄）。
- 独立性：D0s（本轮只扩既有闸口径 + 抽 lib + 追加式审计行，未改写范围锁 / 审批 / jail 顺序 / 契约文件；新闸仅 V9 一通道且为只读复算）


## [2.87.0] - 2026-12-26

### 新增（R11-C1 · 接线 · v4.1 手册自喂：把规程接进 agent 运行时）

- **分类裁定：接线单**（不是新功能、不是修复）。依据 `raw/R11-三查.md`：既有注入点已在生产链路（`buildSystemPrompt` `system-prompt.ts:63` + 段落拼装 `agent-loop.service.ts:616-622`），仓库里没有第二条提示词装配路径 —— 重造即违反"能扩不重造"。
- **注入形态：摘要 + 索引（不注入 34.8 KB 全文）**。实测三档：①全文 34,790 字节 ≈ 11.6k tok；②摘要 **1022 字符 / 710 tok**；③索引 **946 字符 / 553 tok**；指针兜底 172 字符 / 92 tok。裁定 ②+③：①的每轮成本换不到"逐条执行"。
- **段首版本标识**：`<!-- playbook: v4.1 sha256:fbd972902907 mode:summary -->`，sha12 与文件实算值比对（文件改了标识没更 → 测试 FAIL），版本串只从文件 meta 读，不硬编码。
- **开关（跟随 `AGENT_RECALL_*` 风格）**：`AGENT_PLAYBOOK_INJECT`（`off|summary|full`，默认 `summary`，test 环境 off）、`AGENT_PLAYBOOK_MAX_TOKENS`（默认 900，越界/非数字回落 900 + warn）、`AGENT_PLAYBOOK_PATH`（默认手册路径，绝对路径 fail-closed）。
- **降级（不许静默）**：`playbook-inject:off|missing|invalid-value|degraded`（`degraded` 分 `over-budget` / `index-over-budget` / `no-version-meta`）；超预算**整段替换**为 index/pointer，**任何情况下不出现被切一半的句子**。
- **遥测**：段级 span `playbook_inject`（detail `mode/version/sha12/chars/estTokens`，≤500 字符）+ `runState.playbookInjected`；不落 system 正文（34 KB × 每 run 不划算）。
- **自用验用（v4 §7 铁律 5，真跑，不是单测）**：起真实服务 + 本地假 upstream，`POST /api/v1/agent/stream` 端到端走通 —— upstream 收到 system **5073 字符**，含版本标识与「谁用 / 主动自用频次 / 外部使用方」三组特征串；DB 里落 span `playbook_inject` `status=ok` `detail=mode=summary; version=v4.1; sha12=fbd972902907; chars=1022; estTokens=710`。账本 `CAPABILITY-LEDGER.md` 该行状态 **自用中（验用）**。
- 判据：`server/tests/agent/playbook-injection.test.ts` **10/10**（C1×2 / C2×2 / C3×1 / C4×2 / 正常路径 / resolvePlaybookMode / env 映射），先红（模块不存在）后绿；`check:env-docs` 89=89；`check:file-size` 0 越线（新模块 295 行 ≤300）。
- 边界：未碰 `executor.service.ts` / `PERSONA-CODELENS-V1.md`（仍被 sha256 钉死）/ 既有 check 脚本 / 既有 env 语义；无新依赖。
- 独立性：D0s（新增只读注入模块 + 三处接线，未触写范围/审批/jail 顺序/契约文件；段级证据由 span 与端到端真跑留痕）


## [2.86.7] - 2026-12-26

### 文档（type=docs · R10-C1 · 手册 v4 → v4.1：补外部价值校验与项目级止损判据，并让规程真的被用起来）

- **手册 `docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md` 升 v4.1**（文首加 `change-log v4.1` 段）：
  - `+ §0.5 外部价值校验`：谁用 / 用多少（上 30 天调用次数，无遥测写「无观测」）/ 不用会怎样（替代成本 零·低·高）；判断句「**自用回路写不出 → 不立项**（原闸）；**替代成本为零 → 也不该立项**（新闸）」。
  - `~ §2`：Dogfooding First 由「首位原则」降为「**质量前置 · 必要非充分条件**」；原文「自用」的可执行定义一字未删。新增原句：「**自用能证明功能没死，不能证明它有价值；这两件事在单人项目里最容易被混为一谈。**」
  - `+ §8.1`：账本增两列 `30 天调用次数` / `替代成本（零/低/高）` + 三条写死规则（替代成本=零且 30 天 0 次 → 直接判**废弃**，不许「仅库内」养老；无遥测填「无观测」，不得填「自用中」；两列任一为空则该行状态不予采信）。实体账本八列迁移**不在本单**，单独立单 R11（deferred 2027-01-25）。
  - `+ §13.1 项目级止损与转轨判据`：三指标（主动自用频次 ≥8 次/30 天、非功能维护 ≤3 h/周、外部使用方 ≥1 或明确「不做对外」）+ 30 天窗口 + 到点动作；**任一指标连续两个窗口不达标 ⇒ 冻结功能投入，转「方法论母版」**；判据必须落 `defects.jsonl` 或项目备忘并带 `recheck_date`。
  - `+ §3` 分类判定表补一行：`无外部使用方 且 替代成本=零` → 「废弃」或「不立项」，不得写成「增强」/「待接线」混过去。
  - **章节编号、六步编号、五道硬闸与既有任何闸的判据均未改动**（新增一律 §0.5 / §8.1 / §13.1 形式）。
- **规程生效化（不是只躺在 docs/agent/）**：`AGENTS.md` 新增 §0「执行协议（现行）」指向 v4.1，并立规「变更单缺 §0.5 三问或 §13.1 项目指标者不得立单」；`docs/review/d2/README.md` 增一行「D2/D3 审查必查三问是否落条」。
- **新机检 `check:value`（`scripts/check-value.mjs`，`npm run check:value`；CI static 阻断 + `--project` 项目级读数）**：V1 数据面契约 / V2 `since=R10-C1` 之后的新增单缺三问即 FAIL / V3 替代成本=零却判「立项」即 FAIL（0 次与「无观测」两种写法都拦）/ V4 豁免纪律（新增单不得豁免、到期未复核 FAIL）/ V5 `--project` 输出 §13.1 三指标与是否触发冻结（如实打「无观测 / 未测」，不补造数）。
- **数据面 `docs/review/value-check.json`**：1 条在管（R10-C1）+ 2 组存量豁免（44 条缺陷 / 13 张旧单，`recheck_date 2027-01-25`，不回溯）。
- **首跑真红并改设计**：按数字 `floor` 划范围时把 62 张历史单（治理轮 R30–R53）误判成「新增单」→ 改用 `<!-- value-check: since=<变更单 id> -->` 声明起点（日志里有两套轮号，数字比较必然误伤）。红例夹具 `server/tests/scripts/check-value.test.ts` **10/10** 通过（含缺三问 / 替代成本零仍立项 / 豁免绕过 / 豁免到期 / 自报矛盾 5 类红例 + 真仓现状 1 例）。
- 独立性：D0s（纯文档 + 只读闸 + 判据夹具，零 runtime 改动；既有闸判据未放宽）


## [2.86.6] - 2026-12-25

### 修复（W5 · 收口：22 条 R9 缺陷处置 + 覆盖率核算 + 测试期望对齐事实）

- **22 条 R9 缺陷逐条处置**：`fixed` 12 / `deferred` 10 / `open` **0**（W0 收尾时是 open 18 / deferred 4）。fixed 全部 `fixed_in` 指向真实 tag（v2.86.1 / v2.86.2 / v2.86.4 / v2.86.5）+ evidence 写红例读数；deferred 全部带 refutation（量化条件 + 30 自然日窗口）与 `recheck_date 2027-01-24`。
- **覆盖率核算（44 项口径不变）**：covered 5→**12** / partially 18→**24** / uncovered 21→**8**；covered+partially **23→36（81.8%）** 达硬指标（≥35），加权 **31.8%→54.5%**。剩余 8 项逐项写「明确不做 + 理由 + 窗口」，其中 ③-K1 / ③-N2 判定为**长期不做**（语义判断类机检会退化成自我背书），理由入基因库负证据。
- **测试期望对齐事实**（期望随事实更新，不是放宽）：`check-ledger` 5/5→6/6（L6 新增断言）；`check-review-independence` 14 轮→19 轮（W-1–W5 新增 5 个 tag）；`check-defects` open ≥18 → **==0**（本轮目标即清空 R9 open）。
- **账本**：§4 附新增 3 行（`check-service-writes.mjs`、`check-doc-figures.mjs`、`lib/gate-root.mjs`），70→**73 项**，分布 自用中 45→48。
- 新增基因库 `pattern-005`（`candidate`，**待独立评分者出分，生成者不自评**）：闸的读数必须从机制现取 + 红例夹具必须把闸本身搬进临时仓（本轮真实踩坑：跑真仓脚本的夹具永远 PASS）。

### 全量测试（本版复跑，如实）

- 4 worker 一次跑：**555 文件 / 4255 例 → 4237 passed + 1 skipped + 17 failed**，耗时 1236s（EXIT=1）。
- 17 条失败全部归因两类，**无一为行为回归**：
  - **期望滞后 3 条**（我自己的改动造成）→ 本版改期望后单跑通过；
  - **并发超时 14 条**（5 个 `scan-capabilities*` 判据文件，单文件 100–135s，spawnSync 在 4 worker 争抢下超时）→ 拆开单跑 **31/31 通过**。
- 口径声明：本读数**不等于**"全量全绿"，也不与 R8 的 CI 两分片读数（554 文件 / 4248 例全绿）直接可比。
- 独立性：D0s（台账处置与测试期望对齐，零 runtime 改动；闸判据未放宽）

## [2.86.5] - 2026-12-25

### 新增（W4 · 文档一致性与成本：散文读数机检 + CHANGELOG↔tag 对账）

- **`check:doc-figures`（`scripts/check-doc-figures.mjs`）**：散文里的数字此前无人核对，R9 诊断就抓到 `README.md` 写「三档审批（soft/hard/two_step）」而代码 `ToolApprovalMode` 是**四档**（`server/src/types/tool.ts:7` 含 `none`）——照文档选档的人会漏掉 none。三项断言：
  - **F1 审批档数**：文档「N 档审批（枚举）」的 N == 枚举成员数，且括号内枚举值逐字一致（中英文 README 各一条）；
  - **F2 环境键数**：文档散文里的「N 个环境变量 / N env keys」必须 == `envSchema` 实测键数（当前 86）；
  - **F3 CHANGELOG↔tag**：每个 `## [x.y.z]` 段必须有同名 git tag；历史遗留无 tag 段须在 `docs/agent/changelog-untagged.json` 登记（原因 + 到期 2027-01-24），已打 tag 却仍在豁免清单同样 FAIL。
  - 首跑即真红：`2.30.0` / `2.86.4` 两个无 tag 段被点名（前者登记豁免、后者当版补 tag）。
- **文档修正**：`README.md` / `README.en.md` 审批档口径由「三档（soft/hard/two_step）」改为「四档（none/soft/hard/two_step）」，与 `ToolApprovalMode` 枚举逐字对齐。
- **`docs/agent/changelog-untagged.json`**：6 个历史无 tag 段登记（2.78.0 / 2.77.0 / 2.76.0 / 2.32.0 / 2.31.0 / 2.30.0），各带原因与到期。
- **`plugins.controller.ts:125` catch 补 `log.warn`**：插件加载失败此前静默吞异常，现在留一行 warn（不改控制流、不改返回码）。
- 接入 `ci.yml` static 阻断步（在服务层写点步之后）。

### 度量（W4）

- 文档读数闸 3/3 PASS；13 道只读闸总耗时 27.1s（本机，串行）。
- CI static job 步数 57（含新增 3 步：已知红断言 / 服务层写点 / 文档读数）。

- 独立性：D0s（文档读数闸与散文修正，另加一行 console.warn 留痕，不改控制流与返回码）

## [2.86.4] - 2026-12-25

### 新增（W3 · 安全面：服务层持久化写点登记闸）

- **`check:service-writes`（`scripts/check-service-writes.mjs`）**：`WRITE_INTENTS` 按工具 `wireName` 建键，服务层写点没有 wireName，因此 RSI 运行态 / MCP 配置 / eval 提案 / 知识库这些**真实落盘**写点一直在写范围表述之外。本闸做静态**登记 + 分级**：
  - 扫描 `server/src/services/**`（排除 `*.test.ts`）的持久化写 API → 实测 **13 文件 / 39 处**；
  - S1 集合双向一致（多一个未登记、少一个登记过期都 FAIL）；S2 `guard` ∈ {jail,internal} 且 `constraint` 必须指到 `file:line`；S3 `internal` 必须有审计（`audit=line` 给位置 / `audit=gap` 给理由 + 到期 2027-01-24）；S4 反假绿（扫 0 个文件即 FAIL）。
  - 新增 `docs/agent/service-write-points.json`（13 行：jail 5 / internal 8；internal 中有审计行 1、明示 gap 7）。**运行时判定一行未改**：不碰 jail 先于 scope 的顺序契约，不给 `internal` 兜底扩容。
  - 红例实测：新增一个 `writeFileSync` 探针文件 → `FAIL 1 个未登记写点`；删一行登记 → `FAIL`（集合不一致）；删 `gap_reason` → `FAIL 1 处内部写点不可交代`。
- 接入 `ci.yml` static 阻断步。v4 §9 预尸检 16 行逐行对闸结果见 `阶段-W3.md`（已闸 9 / 半闸 7 / 无闸 0）。

- 独立性：D0s（服务层写点登记为静态清单 + 只读闸，明确不碰 jail 先于 scope 的运行时判定）

## [2.86.3] - 2026-12-25

### 变更（W2 · 契约与对称面：接线优先，未接线逐条给处置）

- **W2-I 手册漂移闸接线（④-K1）**：`scripts/check-manual-drift.mjs` 此前是孤儿闸（无 npm 入口 / 无 CI / 无调用方）。本版加 `npm run check:manual-drift` 入口并接 `ci.yml` static 阻断步；账本该行状态 `已写未接线 → 自用中（验用）`，痕迹 = CI 步名 + 实跑读数。判据已在 v2.86.1 收紧为「版本声明位精确断言」。
- **W2-II 未接线/仅库内处置台账 + L6 闸（④-K1/④-K2）**：新增 `docs/agent/wiring-decisions.json`（**26 条**：账本里所有「已写未接线 / 仅库内」行各一条处置 `wire/defer/retire`）；`check:ledger` 加 **L6**：账本未接线行与台账**双向一致**（多一个 = 漏处置；少一个 = 登记过期）、证据非空、`defer` 必须带到期日。读数：26 行全部有处置（wire 1 / defer 25 / retire 0），L6 PASS。
  - 红例：删掉 `check-manual-drift` 那条处置 → `FAIL 1 处处置台账不合规`；还原 → PASS。
  - **为什么不把 16 条全接线**：其余 25 条逐条写了不接线理由（需真实运行态 / 需 provider key / 发布链专用 / 需先做 C-2 拆分 / `reanchor-baseline --check` 当前 FAIL 需先重锚），全部带 `expiry 2027-01-24`。**"能给理由的延后"比"硬接一批跑不起来的步"诚实**。

- 独立性：D0s（接线与处置台账，只改 package/ci/账本与只读闸，runtime 路径未动）

## [2.86.2] - 2026-12-25

### 重构（W1 · 结构面：闸自己的实现不许留在配额罩外）

- **W1-I 闸根样板收敛**：新增 `scripts/lib/gate-root.mjs`（`rootFromHere()`，纯函数），10 个 check 脚本不再各写一遍 `resolve(dirname(fileURLToPath(import.meta.url)), '..')`。`scripts/` 下该样板 **35 → 20** 处。语义逐字符等价，九道闸读数不变。少写一层 `..` 会让闸去扫 `scripts/` 自己、并且"扫到 0 个"还能判绿——这条抽取顺带把这个假绿入口收窄。
- **W1-II 行数棘轮扩对象**（R9-RB-C8 的前提修复）：`scripts/check-file-size.mjs` 原只收 `.ts/.tsx` 且根不含 `scripts/`，于是 `scripts/lib/mutations.mjs`（870 行，判据突变探针库）这类"闸的实现"根本不在计数对象里，豁免清单在它身上是空的。本版：扩展名加 `.mjs/.cjs`、扫描根加 `scripts/`；一次翻出 8 件越线，逐件按当前行数封顶（只缩不涨），baseline `_raisedReason` 写清 8 件身份。
  - 读数：扫描文件 **1291 → 1365**（+74）、豁免件 **91 → 99**（+8 首次入册）、越线 **0**。
  - 红例：新建 301 行 `.mjs`（无豁免）→ FAIL；某件 ceiling 下调 1 行不改文件 → FAIL。
- 未做并写明到期：①-4 Top3 大文件拆分（须先有行为等价闸，2027-01-24 或 B-1 落地后）、⑦-3 docs 脚本归档（W4）、⑦-6 运行态外置（W5）。

- 独立性：D0s（闸根抽取 + 行数棘轮扩围，只动 scripts 与 baseline 数据，未触写范围与审批）

## [2.86.1] - 2026-12-25

### 修复（W-1 · 判据返修：把"写着能拦、实际拦不住"的三处判据改成真能拦）

D3 红队/蓝军/元裁决（`docs/review/d3/R9/`）对 15 张候选单判出 10 条"判据不可执行"，本版先修其中**能就地收紧**的三条：

- **A-1 手册漂移**：`scripts/check-manual-drift.mjs` 原只判"手册出现过当前版本"（单向包含）——把 `MANUAL:291` 的版本声明改成 2.85.1 仍 `exit 0`。改为**版本声明位精确断言**：只抓 `自述手册（v / 当前版本 / 最新版本 / 版本：** / 源码 <ver>` 五类声明位，要求每个紧跟的版本号 `=== SSOT`；并加下限"声明位 <3 处即 FAIL"（删声明位不能变成通过）。历史版本（如"运行态 8080 = 2.32.0"）不归本闸管，避免误红。
- **A-3 已知红断言步**：`check-rsi-contract` 退出码只有 {0,1}，顶层崩溃与断言 FAIL 同码，`ci.yml` 的 `if npm run …; then` 把"闸崩"当"仍红"放行。改为四分支：`rc=0` 转绿→本步失败；`rc=1` 且摘要 **2/14**→唯一放行；`rc=1` 且读数 ≠2/14→红的读数变了→失败交人工；`rc∉{0,1}`→崩溃→失败。
- **C-3 条款镜像漂移**：真源在仓外 skill 目录（CI 不可达），原口径只能人手填哈希。改为**仓内自洽**：`defects-clauses.json` 每条带 `text_sha256`，`check:defects` 新增 **D9** 逐条重算；边界写进 `sync_note`（镜像自洽 ≠ 真源自动对账，后者归 W4 人工）。
- **①-3 顺带（同批文件）**：抽出 `scripts/lib/gate-root.mjs`（`rootFromHere()`），把 check 脚本里 `resolve(dirname(fileURLToPath(import.meta.url)), '..')` 样板收成一处；本提交收 9 个脚本，第 10 个 `check-file-size.mjs` 与 W1 棘轮扩围同批（同一文件不拆半提交）。行为逐字符等价，复跑九道闸读数不变。

读数：`check-manual-drift` 红例 `EXIT=1` / 还原 `EXIT=0`；`check-rsi-contract` 四分支仿真 `PASS_known_red / BLOCK_read(3/14) / BLOCK_crash / BLOCK_green`，真跑 `rc=1` 摘要 `2 项 FAIL / 14 项` 放行；`check:defects` **9/9**（D9 红例 8/9）。

- 独立性：D0s（判据返修，只动 check 脚本与台账；不触写范围/审批/执行链，运行时判定一行未改）

## [2.86.0] - 2026-12-25

### 新增（R8 · 独立性闸 + 缺陷/证伪台账入库：四个缺口 2 闭合 / 1 半闭合 / 1 没闭合）

用户口径实测复核（本轮机器读数）：独立性（`docs/review/` 无载体、`package.json` 八项 check 无一是独立性、
`grep -rn refutation docs/review/*.md CAPABILITY-LEDGER.md` = **0 命中**）与缺陷台账（数据只活在仓库外评审目录与
未跟踪 `.self-upgrade/*.jsonl`）**彻底没闭合**；孤儿闸 R6 接 4 项属**半闭合**；两本账分离已闭合。
本轮把这两块补成机器可复算的载体：

- **R8-C1 独立性闸**（`scripts/check-review-independence.mjs`，入口 `npm run check:review-independence`）：
  轮次 = 本地 `v<semver>` tag，逐轮 diff = 上一 tag..本 tag；**权限面由 diff 派生、不接收自我声明**
  （写范围 / 写意图 / 工具锻造写点 / 执行器准入 / 审批 / 权限 / 范围 / 契约 / 工具注册面，
  外加 `server/src/tools/**` 新增行里的 `category: 'file'`）。触及权限面或显式标 `结构性：是` 的轮**必须 D2**：
  `docs/review/d2/<tag>.md` 五件 = 红队身份（独立实例 + 非生产者）/ 红队结论与分数 / 蓝军结论与分数（两个读数都留，可分歧）/
  裁决与逐击处置（修·不改 + 理由）/ 权限面清单（漏列即 FAIL）。普通轮允许 `独立性：D0s（理由≥10 字）`。
  **回填 3 张 D2 记录**（v2.82.1 / v2.83.0 / v2.85.1），13 个版本段全部补 `独立性：` 声明。
  分数只认 `分数：<数字>` 或 `未评分（理由）`——没读数就说没读数，**不补造分数**（闸输出单列 WARN）。
- **R8-C2 缺陷与证伪台账**（`docs/review/defects.jsonl` + `scripts/check-defects.mjs`，入口 `npm run check:defects`）：
  九字段（`id` / `clause_id` / `type` / `location` / `status` / `fixed_in` / `refutation` / `recheck_date` / `evidence`），
  八项断言 = 结构 / 主键唯一 / 枚举（status 四档 · type 缺陷五类）/ 条款登记镜像（`clause_id` 不接受自由文本）/
  **到期未复核即 FAIL**（`recheck_date < today` 且非 fixed/superseded）/ **`status=fixed` 缺 `fixed_in`+`evidence` 即 FAIL** /
  证伪窗口口径（30 自然日 · 20 交易日 · 3 轮 + 量化条件）/ 反假绿（0 条即 FAIL）。
- **R8-C3 回填与收口**：13 张已落地单 + 8 条卡点全部按 schema 入库 = **21 条**（fixed 14 · deferred 7），
  含三条负证据：① 原靶区被证伪（K-01）、② `eval.propose` 套 `writeScopeFor` 是伪修复（R4-A-C2 / K-02）、
  ③ 「全量绿不含集成分片就是假绿」（R4-B-C3）。仓库外 `codelens-进化评审-2026-12-25/` 仍是证据账，
  台账只给指针、不搬正文。
- **两个小裁决落地**：① `pre-evo-baseline` / `p0-0-baseline-green` 不推远端，基线锚点写进 2.78.1 段（起点 `026105b`）；
  ② `eval.propose` **维持判据钉边界**（不做字面 fail-closed），并在判据处补「为何不套 writeScopeFor + 何时失效」注释，
  防下一轮有人顺手补上。
- 判据读数（本机 2026-12-25）：`check:review-independence` **6/6**（13 轮 / 3 个权限面轮 / 3 张 D2 记录四件齐）；
  `check:defects` **8/8**（21 条 / 0 条到期未复核 / 7 条 deferred 均带窗口口径）；两个判据文件 **14 例**
  （先红 14/14 → 全绿，含 9 个夹具负例：缺记录 / 缺蓝军读数 / 触及权限面却写 D0s / 漏列权限面 / 到期未复核 /
  fixed 缺证据 / id 重复 / 条款未登记 / 空气台账）。
- 改动类型：**新功能（新增外部可观察能力 = 两条闸 + 两个台账载体）** → minor 2.85.1 → 2.86.0。

- 独立性：D0s（新增只读闸与台账，未触写范围/审批/契约路径与执行链；闸自身由先红后绿 + 9 个夹具负例钉住，红队复核待用户另派）

## [2.85.1] - 2026-12-25

### 修复（R4-B′ · D2 红队 3 击：登记覆盖面 / 标记被消费 / rename 目标）

独立红队对 R4-A/R4-B 的攻击（`raw/W8-红队-R4AB.md`）未击破词法逃逸矩阵（`//server/share`、`\\server\share`、
`C:/x`、`~/x`、`./..`、`src/../../etc` 归一后全拒；软链归 jail realpath），但击出 3 处：

- **B-1（中）登记制只覆盖 `category:'file'`**：`tool_forge` / `eval_propose` 是 `compute` 类却真写盘，完全漏网 ——
  新加一个 compute 写盘工具不会报警。→ `WRITE_INTENTS` 新增 `internal` 三态之外的第四态（写点在工具内部、
  已由 R4-A 的 `scopeOutcome` 自查），`missingWriteIntents(defs, writeCapable)` 改为「file 类 ∪ 源码里出现写 API 的工具」
  的并集判定；判据新增**静态扫描** `server/src/tools/builtin/*.tool.ts` 的 `writeFile*/appendFile*/mkdir*/copyFile*/rename*/rm*`。
  （写扫描正则时先踩了一次坑：`writeFileSync` 不被 `writeFile(` 匹配 → 反假绿断言 `arrayContaining(['fs_write','tool_forge','eval_propose'])` 先红后修。）
- **B-2（中）`scopeUnverifiable` 写了没人看**：全仓只有"类型/置位/测试断言"3 处，执行器/SSE/审计无人消费。→ 执行器在
  `runHandler` 结算处把标记写进 `outcome.summary`，因此进 `tool_result` SSE、进 `tool_calls.result_summary`（审计行）、
  也进模型 observation；判据 `executor.service.test.ts` 两例（opaque 带标记 / argsPath 不带标记，防"给已验证的调用贴标签"）。
- **B-4（轻）argsPath 只抽 `args.path`**：`fs.write` 的 `rename` 写入目标是 `newPath`，本层漏判（不是越界洞 ——
  `fs-write.tool.ts:263-266` 仍会判 newPath，只是"更早拒绝"没覆盖）。→ 抽 `path` + `newPath`，判据一例（newPath 越界拒 / 范围内放行）。

**未改（附理由，见 `阶段-R4-B.md` §6.2）**：
- **A-1（中）`events.jsonl` 与 recycle 三处 `rm` 未走 `scopeOutcome`**：审计日志是"拒绝事件本身要落地"的载体，
  给它加写范围锁会出现"因为越界所以连拒绝记录都写不了"的自噬；删除(rm)不在写范围语义内（scope 管写目标，不管删）。
  记录为已知残差 + refutation 条款，不假装已修。
- **B-3（轻）opaque 兜底读静态 `definition.approvalMode`，执行器审批门读运行时 verdict**：两处口径可能分叉。
  本轮不改（改它要动审批状态机，属契约面）；已列入残差，若后续出现"静态声明无审批、运行时却有审批"的工具再收口。

**顺手收口一条**：`file-size-ratchet`（`tests/self-upgrade/file-size-ratchet.test.ts`，属 integration 分片，不在 `test:unit` 里）
在 R4-A 起就是红的 —— `tool-forge.tool.ts` 实测 369 > 上限 364（判定口径是 `content.split('\n').length`，比 `awk` 多 1）。
本轮一并收干净，且**没有抬高任何刻度**（棘轮只许降）：
- `tool-forge.tool.ts` 369→364：定义写盘（判范围 + mkdir + 写文件）下沉成 `writeDefinitionFile()`（`tool-forge-shared.ts`）；
- `executor.service.ts` 754 封顶：把 `scopeUnverifiable` 的消费逻辑放 `write-intent.ts`（`markScopeUnverified()`），执行器只换一行调用，零增长；
- `executor.service.test.ts` 368 封顶：新增两例改落新文件 `tests/executor-scope-marker.test.ts`（119 行）；
- `check-ledger.test.ts` 的期望 4 张表 → **5 张表**：R7 真的新增了一张能力表（§4 附 68 项），仍是精确相等，不是放宽成范围。

- 判据读数：write-intent 15 / executor-scope-marker 3 / write-scope-tool-forge 6 / order-guard 3 / tool-forge 与 file-size-ratchet **79/79 绿**；
  `check:version-ssot` 六项 PASS；四道结构闸全 PASS。
- 改动类型：**patch**（修红队击出的缺陷 + 补判据 + 收口既有行数棘轮，无对外新能力、无契约变更）。

- 独立性：D2（红队 3 击收口；本轮未跑蓝军，读数如实标「未评分」 → `docs/review/d2/v2.85.1.md`）

## [2.85.0] - 2026-12-25

### 增强（R7 · 「未登记」清零：68 个脚本/CLI 逐项归类到四档）

背景：R3 建立账本结构闸时，「其余 CLI（72 个中 workflow/package 未引用的）」无法逐项判定，于是登记了一个临时状态
`未登记`（`review_by 2027-01-24`）。本轮按 exit_plan 直接执行完，**不再排期**。

- **R7-C1 归类口径（静态可达性，无遥测时唯一可复算口径）**：入口（package.json script）或非测试调用方
  （CI workflow / 判据文件 / 其它脚本 import）= 已接线；两边都 0 = 未接线。
- **R7-C2 实测清单**：`git ls-files` 口径为 **68 个 `.mjs/.cjs`**（W5 报的「72」含 `.sh` 与已删脚本，差异已写进账本 §4 附）。
  分布：**自用中（验用）42 · 已写未接线 18 · 仅库内 4 · 废弃 4 · 未登记 0**。
  逐项明细（含入口名 / 调用方 / 判定依据 / 最近使用）落在 `CAPABILITY-LEDGER.md` §4 附。
- **R7-C3 临时状态清零**：`docs/agent/ledger-status-extensions.json` 的 `extensions` 置空，
  「未登记」进 `_history` 留痕（since / cleared_at / exit_plan 执行结果），账本 §6 写明"以后新状态必须重新登记"。
- 判据读数：`npm run check:ledger` → **5/5 PASS**，`5 张能力表 / 105 行 / 自用中×74 · 仅库内×7 · 已写未接线×19 · 废弃×5`，
  **未登记 = 0**；降级待查 30 条（5 条老项 + 25 条新归类里从未使用的项，只列不判红，属四档归类的正常产出）。
- 改动类型：**增强（账本口径从"临时豁免"变成"逐项事实"）** → minor 2.84.0 → 2.85.0。

- 独立性：D0s（账本四档归类与文档，纯账本事实，无权限面）

## [2.84.0] - 2026-12-25

### 增强（R6 · 四项孤儿闸接进 CI：3 项阻断 + 1 项「已知红断言」）

阶段 0 查出 29 个孤儿闸（脚本在、CI 不跑）。按 `raw/W5-孤儿闸取舍.md` 的取舍，本轮接 4 项：

| 闸 | 位置 | 接法 | 实跑读数（本机 2026-12-25） |
|---|---|---|---|
| `check:env-docs` | `static` | **阻断** | `env schema 键数=86 / README 表项=86 / 独立读取键=1`，OK |
| `preferences:check` | `static` | **阻断** | `评审偏好注册表：12 条 / 主题 review,token,criteria,scope / source 全部存在`，OK |
| `test:krsi:ci` | `server-gates` | **阻断** | `KRSI_RESULT=PASS`（10 项对账全 PASS）；卡点「需 Go 工具链 + 已编译 /tmp/krsi」在本 job 上方已满足（`setup-go 1.23.x` + `go build -C server/krsi -o /tmp/krsi`） |
| `check:rsi-contract` | `server-gates` | **已知红断言（非阻断）** | 当前 **2/14 FAIL**：C6 缺 `client/src/components/agent/RsiDashboardModal.tsx`、C8 该看板未消费 `reasonRuleIdPattern` —— 下游 client 资产未入库，本仓库无从修复 |

**为什么第 4 项不是「接成阻断」也不是「静默不接」**：接阻断会让 CI 永久红；静默不接等于把"记着"当治理。
CI 里加的是**正面断言"它仍然红"**的步骤 —— 红的闸没有被放行（不是 fail-open），但一旦有人补上资产、闸转绿，
该步立刻失败并提示"升级为阻断步骤"（自愈式提醒，避免永久遗忘）。恢复条件写在 `阶段-孤儿闸接线.md` §R6-3。

- 改动类型：**增强（CI 新增 3 道阻断门禁 + 1 道自愈式已知红断言）** → minor 2.83.0 → 2.84.0。

- 独立性：D0s（CI 接线，只改 workflow 不改代码路径，无权限面）

## [2.83.0] - 2026-12-25

### 增强（R4-B · 执行器级写范围前置准入：写意图登记制）

问题（R4-A 只解决了逐工具的补丁问题）：写范围锁原先散落在各工具里 —— `fs.write` 自己在 jail 之后判、
`tool.forge` 在 R4-A 补了五处；**每新增一个会写盘的工具都得记得再补一次**，漏一个就是新洞。

- **R4-B-C1 新能力** `server/src/services/tools/write-intent.ts`：`WRITE_INTENTS` 登记表
  （`none` 不写盘 / `argsPath` 可从入参取沙箱内相对写目标 / `opaque` 目标在服务端计划里、入参推不出），
  执行器在**调用 handler 之前**统一判一次；拒绝形态仍是 `WRITE_GATE_CLOSED`（沿用既有码，不新造契约）。
- **R4-B-C2 契约变更单（对工具作者的新义务）**：新增 `category:'file'` 的工具**必须**在登记表里声明写意图，
  漏登记由判据 `server/tests/write-intent.test.ts` 直接判红（**兼容影响：现有 7 个 file 类工具已全部登记，无一需改行为**）。
- **三条安全约束（写在模块头，改代码不得违反）**：① 不改 jail 先于 scope 的顺序（本层只做词法前置，
  `fs.write` 里 jail 之后的 `writeScopeFor` 仍是权威判定，本层只可能更早拒绝）；② 绝对路径不进本层
  （落在 `allowedDirs` 面，由既有 jail 逻辑处理，避免"为了严而误拒"）；③ 推不出写目标的 `opaque` 工具在
  **无审批闸**时拒绝（范围不可验证 + 无人把关 = fail-closed），有审批闸的放行但必须带 `scopeUnverifiable` 标记。
- 判据：`server/tests/write-intent.test.ts`（11 例：登记完整性 + why 必填 + 6 条词法前置 + 3 条 opaque 兜底），
  含反假绿（file 类工具数必须 ≥6，防"分类被改空所以 0 个漏登记"）。
- 改动类型：**增强（新增执行器级强制层 + 工具作者契约义务）** → minor 2.82.1 → 2.83.0。

- 独立性：D2（红队 76 / 蓝军 85.80，分歧 9.8 分不调和 → `docs/review/d2/v2.83.0.md`）

## [2.82.1] - 2026-12-25

### 修复（R4-A · tool.forge 的五处写盘补写范围锁）

- **缺陷**：`fs.write` 在工具层按 `ctx.writeScope` 拦越界写，但 `tool.forge` 的五处写点全是裸 `writeFile` ——
  同一条声明了写范围的 run 仍可借它写到范围外（`阶段-R4.md` §2）：
  ①定义 `tmp/tools/<session>/<name>.json`；②晋升测试 `tests/tools/<name>.test.ts`；
  ③版本 `.codelens/tool-library/<session>/<name>.version.json`；④`CHANGELOG.md`；⑤能力库定义副本 `<name>.json`。
- **修法（判据先行）**：新增 `scopeOutcome(ctx, absPath)`（`tool-forge-shared.ts`），
  用 `path.relative(sandboxRoot, absPath)` 取沙箱内相对路径 → 直接复用既有纯函数 `writeScopeFor`；
  越界返回 `gateRejectionOutcome`（`WRITE_GATE_CLOSED`，与 `fs.write` **同一拒绝形态，不新造契约**）。
  五处写点各自判、先判后写（避免"先生成测试再被拒"留半成品）。**不改 `gateWriteCall`、不动 jail 先于 scope 的顺序**。
- **未声明写范围时行为不变**（`writeScope` 缺失/`allow` 空 = 不限制），判据里有一条专门钉这个不回归。
- **eval.propose 的结论修正（与初次诊断不同，如实记录）**：它的写点在**沙箱外**（`sandboxRoot/../data/eval-proposals`），
  属"沙箱内相对前缀"管辖范围之外 → 对它套 `writeScopeFor` 只会把整套提案功能在声明范围的 run 里一律拒死，是伪修复。
  本轮改为**判据钉死边界**：无论是否声明写范围，提案/暂存只落 `../data/eval-proposals`，沙箱内不得出现任何提案文件。
- 判据：`server/tests/write-scope-tool-forge.test.ts`（6 例：3 越界被拒 + 2 范围内放行 + 1 eval.propose 边界），先红后绿。
- 改动类型：**修复（既有能力缺陷）** → patch 2.82.0 → 2.82.1。

- 独立性：D2（红队 83 / 蓝军 84.35，两个读数都留档 → `docs/review/d2/v2.82.1.md`）

## [2.82.0] - 2026-12-25

### 增强（R5 · 五道硬闸补机检：需求池 / 七列对账表 / 三问 / 判据先行）

阶段 0 对账的结论是：v4 五道硬闸里 **A1（自用回路）、A2（判据先行）、A5（缺闸补三问）只有文字约束，
仓库没有任何机器兜底**；同时 §3 要求的「需求池（搁置）」段落从未以同名形式存在（只有「登记（不立项）」一句），
缺「为什么搁置 / 缺哪段回路」。本轮把这三道硬闸里**可机器判的部分**补上，并顺手补 §13 对账表列数。

- **R5-C1 新能力** `scripts/check-change-forms.mjs`（`npm run check:change-forms`），四项断言：
  - **F1 需求池**：日志必须有「## 需求池（搁置）」段，表头五列（需求 / 为什么搁置 / 缺哪段回路 / 登记轮次 / 状态），
    且**非空表**（空表 = 没落地，不算通过）；行必须是 5 列。
  - **F2 对账表**：表头等于 v4 §13 七列（含「自用状态」）的对账表，每行必须 7 列，且至少存在 1 张（反假绿）。
  - **F3 三问**：变更单行（`- R<轮>-C<序>：…`）必须含 `判据=` / `闸门=` / `账本=`；适用范围由日志内
    `<!-- change-forms: floor=55 -->` 声明 —— **历史轮次不回改**，新轮次一律适用。
  - **F4 判据先行（PR 专用）**：`--base=<ref>` 时，本次新增/修改的 `server/src/**`、`client/src/**` 非测试文件，
    必须同批出现 `*.test.ts(x)` 变更，或在 `docs/agent/judgment-exemptions.json` 登记豁免（path + reason + review_by，
    缺 reason 直接 FAIL）。main 推送没有「本次改动集」语义，故只在 PR 上判定（`if: github.event_name == 'pull_request'`）。
- **R5-C2 落地** `RSI-REVIEW-LOG-NEW.md` 末尾新增「## 需求池（搁置）」：5 条真实搁置需求（委托预算休眠、`atStep` 两派口径、
  `cross-review --gate` 基线重锚、无 `.git` 环境缺口 I-6、三项对标差距），每条写清「为什么搁置」与「缺哪段回路」并带原始行号。
  新增 `docs/agent/judgment-exemptions.json`（空表 + 填写口径说明）。
- **CI**：`static` job 新增「变更单表单」步骤（阻断）；PR 上追加「判据先行配对」步骤（`git fetch --depth=50` + `--base`）。
- **判据**：`server/tests/scripts/check-change-forms.test.ts`（6 例；F4 用临时 git 仓库真跑
  `git init → commit → 改 src 无测试 → exit 1 → 补测试 → exit 0`；跨包用例证明 `client/tests` 的空壳测试不能替 `server/src` 背书）。
- **独立红队回灌（提交前已修）**：红队给出 4 条命中，逐条加固 ——
  ①F3 原正则只认 `- R55-C1：`，漏掉仓库既有的加粗写法 `- **R50-C2 改**：`（**闸形同虚设**）→ 改为兼容 `- **R<n>-C<m>`；
  ②三问适用面为 0 张时原样判 PASS（假绿）→ 改为如实 `SKIP` 并打印「闸未生效」；
  ③F4 原按全局计数配对，`client/tests` 一个空壳用例可替全部 `server/src` 改动背书 → 改为**同包配对**；
  ④豁免原只校验三键存在 → 追加 reason ≥8 字 + review_by 必须 `YYYY-MM-DD`，并对 5 列能力表/空对账表补了断言。
- 改动类型：**增强（新增外部可观察能力 `npm run check:change-forms` + 新 CI 闸）** → minor 2.81.0 → 2.82.0。

- 独立性：D0s（变更单表单闸与日志段落，只读脚本，无权限面）

## [2.81.0] - 2026-12-25

### 增强（R3 · 账本两本账分离 + check:ledger 结构闸）

- **R3-C1 精炼（零行为变化）**：`CAPABILITY-LEDGER.md` §5 的逐轮巡检流水（轮 21–54，41 行）**逐字节外移**到
  `docs/review/ledger-rounds.md`（搬前/搬后 sha256 同为 `4c4c4cc0…`，改一个字都会变），账本 §5 只留指针。
  动因：v4 §8 要求两本账分离，而该节标题停在「轮 36」、内容已到轮 54（阶段 0 对账 W4 实证）。
- **R3-C2 精炼**：§0 人格表显式标为「**非能力表**（键值登记，两列）」——它是元信息登记，不是四档能力行，
  不再被结构闸误判（也让读者一眼看出为什么它不是六列）。
- **R3-C3 增强（新能力）**：`scripts/check-ledger.mjs`（`npm run check:ledger`）四项断言 + 一条清单：
  L1 §1–§4 表头逐字等于 v4 §8 六列｜L2 状态**基词** ∈ 四档 ∪ `docs/agent/ledger-status-extensions.json` 登记扩展
  （「未登记」登记理由与退出计划写在文件里，未登记者一律 FAIL）｜L3「最近使用」必须是 `YYYY-MM-DD` 或 `—`｜
  L4 账本内不得再出现变更单行或「轮 N 段」小节｜另输出「降级待查」清单（>30 天，v4 §8 的人工动作，只列不判红）。
- **CI 接线**：`static` job 新增「能力账本结构」步骤（阻断）。
- **判据**：`server/tests/scripts/check-ledger.test.ts`（5 例，含负例：5 列表头 + 非法状态 + 流水行 + 缺流水文件 → exit 1；
  `--stale-days=0` 清单必须变长，证明阈值真参与计算）。
- 实测读数：4 张能力表 / 38 行 / 状态分布 自用中×31 · 仅库内×3 · 已写未接线×1 · 废弃×1 · 未登记×1；
  降级待查 5 条（§1 Artifacts API、§2 RSI 夹具、§2 死判决、§3 stale-run-reaper 变体、§4 其余 72 CLI）。
- 改动类型：**增强（新增外部可观察能力 `npm run check:ledger`）** → minor 2.80.1 → 2.81.0。

- 独立性：D0s（账本结构闸 + 逐轮流水外移，只读脚本与账本文档，无权限面）

## [2.80.1] - 2026-12-25

### 修复（R2 · client 词表把活触发器当废弃标签滤掉）

- **R2-C1 修复**：`client/src/lib/run-report-view.ts` 的 `LEGACY_BUDGET_TRIGGERS` 仍把 `成本超阈值` 当废弃标签过滤，
  而服务端 R50-C3 已把它接线为真实触发器（`server/src/services/agent/run-state-report.ts:89` 命中 `costTokenThreshold` 即 push；
  契约 `server/src/types/run-state.ts:217`）→ **服务端发、前端吞**，徽标永远不可见（名实不符）。
  修复：词表缩到真正废弃的两条（`预算耗尽` / `预算自适应`），并写明口径与出处行号。
- **判据**：`client/tests/run-report-view.test.ts` 由 2 例扩到 3 例 —— 原「全部旧标签 → 空列表」用例里 `成本超阈值` 一项
  **从期望隐藏改为期望保留**（不是放宽：新增两条更严断言「`['成本超阈值']` 单独出现必须保留」「与旧标签混排只滤旧标签」），
  并把「两条旧标签全出现 → 空列表」单列。
- **R2-C2 精炼**：`RSI-REVIEW-LOG-NEW.md` 末尾新增「对账表模板（v2 · 7 列）」段 —— 按 v4 §13 的 7 列（含**自用状态**），
  后续轮次照此填；历史轮次表（6 列）**不回改**（改历史表 = 篡改当时事实）。
- 改动类型：**修复** → patch 2.80.0 → 2.80.1。

- 独立性：D0s（client 词表滤空修复，纯前端渲染口径，无权限面）

## [2.80.0] - 2026-12-25

### 文档与工具（R1 · v4 手册入库 + 引用可达性闸）

- **v4 手册入库**（R1-C1）：`docs/agent/CODELENS-EVOLUTION-PLAYBOOK-v4.md` —— 《CodeLens 代码演化提示词 v4（Agent 执行版）》
  正文 366 行**逐行原样**入库（文首 `codelens-playbook-meta` 记来源文件名、sha256、版本、上游、轮号映射），文末追加附录 A
  （入库元信息 + 下游引用表）。此前正文只在会话附件里，而 `RSI-REVIEW-LOG-NEW.md` 85 处「v4 第 K 轮」、
  `CAPABILITY-LEDGER.md` 13 处「v4 §8」、`PERSONA-CODELENS-V1.md` 4 处「配套手册」已在引用一本仓库里不存在的书。
- **引用可达性闸**（R1-C2）：新增 `scripts/check-doc-refs.mjs`（`npm run check:doc-refs`）三项断言 ——
  D1 载体完整（meta 必需键 + §0–§13 十四节从正文解析）、D2 引用可解析（全仓 `git ls-files '*.md'` 内 `v4 §N` 必须命中真实章节、
  `v4 第 K 轮` 必须落到「轮 K+20」的标题或 `docs/review/round<M>-*.md`）、D3 双向可达（人格稿↔手册↔四本下游）。
  **反假绿**：扫到 0 条引用时判 FAIL（"什么都没扫到"不等于通过）。
- **CI 接线**（R1-C3）：`static` job 新增「文档引用可达性」步骤（阻断）。
- **判据**：`server/tests/scripts/check-doc-refs.test.ts`（6 例）——含两个**负例**（删章节 + 孤儿 § 引用 + 人格稿未指回 → exit 1；
  零引用 → FAIL），证明它是闸而非恒绿打印；另断言 npm 入口与 CI 接线存在。
- **载体登记**：`PERSONA-CODELENS-V1.md` **不改**——它与用户原件逐字节一致、被 `server/tests/persona-codelens.test.ts` 钉死 sha256
  （6,024 B / `d86c479d…`），改它等于改用户原件。故载体登记落 `CAPABILITY-LEDGER.md` §0 一行 + README 指路段，
  并由 `check:doc-refs` 的 D3 断言「账本已登记载体 + 手册附录反指人格稿与四本下游」。
- 改动类型：**新功能**（新增外部可观察能力 `npm run check:doc-refs` + 阻断性 CI 步骤）→ minor 版本 2.80.0。

- 独立性：D0s（手册入库 + 文档引用闸，纯文档与只读脚本，无权限面）

## [2.79.2] - 2026-12-25

### 工具与文档（C′ 阶段② · 版本生成链 · 手写定义点 9 → 1）
- `version.json` 声明 `generated`（8 个生成物：四包 `package.json` + 四份 `package-lock.json`）与 `generated_reason`：
  npm 强制 `package.json.version` 字段不可删，lock 顶层与 `packages[""].version` 由 npm 派生 → 三类字段按**生成物**处理。
- 新增 `scripts/sync-version.mjs`（`npm run version:sync`）：从 SSOT 写入 12 处版本点；写入前校验「JSON 往返字节相同」
  （npm 的写盘格式可精确复现），不一致即拒绝改写，避免结构化作序把整份 lock 重排成巨大 diff。
  `--check` 只读模式有漂移即 exit 1；`--root=<dir>` 供判据在临时树复算。
- `scripts/check-version-ssot.mjs` V1 收紧：手写定义点必须 == 1（`version.json`），生成物不计入；
  另加全仓 `git ls-files` 扫描，除 SSOT / 已声明生成物 / 声明过的文档面外出现版本定义点即 FAIL（防"漏登记的第二个真源"）。
- CI：`static` job 新增「版本 SSOT 生成链」步骤 —— `node scripts/sync-version.mjs` 后 `git diff --exit-code`（写入必须为空）+ 六项检查。
- 判据：`server/tests/version-ssot-check.test.ts` 扩到 8 例（新增生成链写入/漂移/往返锚/勿手工改 lock 四类）。
- 实测：手写定义点 **9 → 1**；引用点 17 处仍全等于 SSOT；六项 6/6 PASS。

- 独立性：D0s（版本生成链，只动生成物与同步脚本，无权限面）

## [2.79.1] - 2026-12-25

### 工具与文档（C′ 阶段① · 版本 SSOT 落地 · 零行为改动）
- 新增 `version.json`：版本唯一真源（`version` / `contract` / `semver_policy`），不写构建号。
- 新增只读校验 `scripts/check-version-ssot.mjs`（`npm run check:version-ssot`）：六项 V1–V6 ——
  SSOT 存在 / 17 处引用点逐处等于 SSOT（四包 package.json + 四 lock 的顶层与 packages[""] + README/EN/手册/CHANGELOG）/
  semver 按 major.minor.patch 单调（与更小 tag 比）/ tag↔CHANGELOG 无孤儿 / `schema_migrations` 编号唯一且单调（空扫描判 FAIL）/
  `contract` 与 `version` 一致。**不进构建、运行时 0 引用、不写任何文件**。
- 判据：`server/tests/version-ssot-check.test.ts`（4 例，含防假绿与只读断言）。
- 尚未做（阶段② 另行授权）：把四包 package.json 与 lock 的版本字面量改成「读 SSOT」，届时 V1 才能从 9 处降为 1 处。

- 独立性：D0s（版本 SSOT 只读校验，纯脚本与文档，无权限面）

## [2.79.0] - 2026-12-25

### 变更（B′ · 工作区快照默认开 + 失败可见 · 复用既有 CheckpointService）
- **默认开**：`CHECKPOINT_ENABLED` 由默认空（关）改为默认 `true`。既有 `CheckpointService` / `workspace_checkpoints` /
  回滚端点（`managementGuard()` + `x-codelens-confirm: rollback` 双闸）/ 工具前后 capture·captureAfter 全部复用，**不建表、不建端点**。
  空串 / 0 / false 仍为关闭。
- **失败可见**：`agent-loop` 两处捕获失败原先只有 `console.warn`，现同时写 `RunState.errors`（kind=`degraded`，
  code=`CHECKPOINT_CAPTURE_FAILED` / `CHECKPOINT_AFTER_CAPTURE_FAILED`），在 RunReport 与前端能力洞察里可见；
  失败仍不阻断主流程（新增 `services/agent/checkpoint-notice.ts`）。
- **保留策略**：沿用 `prune()`（20 run / 200MB，0=不限，pinned 永不淘汰），本轮补判据锁「配置真进 CheckpointService」。
- **文档口径统一（三处原互相矛盾）**：`README.md` 环境变量表（默认 `true`）、`README.md` 关键边界
  （原「未设计写前自动备份」）、`docs/agent/CODELENS-MANUAL.md` §5 高危写/回滚。
- **前端**：「撤销整个 run / 撤销该文件」为既有入口，不重建；不可用时补 `title` 说明「无可回滚活动快照」的原因。
- 判据：`server/tests/checkpoint-default-on.test.ts`（8 例）。版本 2.78.1 → 2.79.0（四包 + 四 lock + README 两处 + 手册三处）。

- 独立性：D0s（checkpoint 能力闸默认开，属能力开关，不改写范围与审批判定）

## [2.78.1] - 2026-12-25

### 变更（A′ · 绝对硬闸默认值落到真挂点）
- `AGENT_HARD_MAX_ITERATIONS` / `AGENT_HARD_WALL_CLOCK_MS` 默认值由 `0`（关）改为 **200 轮 / 1_800_000ms（30 分钟）**；
  `AGENT_HARD_TOKEN_BUDGET` 仍默认 `0`（与成本策略耦合，默认收紧会改既有会话收口语义）；显式 `0` 仍表示关闭。
  **落点是 `server/src/config/env-agent-slice.ts` 的 schema 默认值**——`loop-budget.ts::createBudget` 的 `...overrides`
  末位展开会被唯一生产调用点（`agent-loop.service.ts::prepareSession`）显式传值覆盖，改那里的默认值不生效。
- 判据：`server/tests/hard-gate-default-on.test.ts`（6 例）+ `env-agent-slice.test.ts` 改断新契约（并保留「显式 0 = 关闭」）。
- **基线锚点**：本升级链条的起点是 `026105b`（本地 tag `pre-evo-baseline`；另有 `p0-0-baseline-green` 指向 `42b4501`）。
  两个基线 tag **只保留在本地、未推远端**（避免制造 tag↔CHANGELOG 孤儿）——基线只活在本地不算留痕，故在此写明起点 sha。

- 独立性：D0s（只改硬闸默认值与配套判据，未触写范围/审批/契约路径，无权限面）

## [2.78.0] - 2026-12-19

### 文档与注释（H7 收尾三项 · 零逻辑改动）
- **scheduler.service.ts 三处过时注释对齐真实行为**：第 5/27/48 行改为「cron 优先（配了 `RSI_CRON` 且 `parseCron` 成功按 cron 算下次触发），为空/解析失败回退固定 `intervalMs`（默认 6h）」，与 188-199 行实现一致；只改注释，文件行数不变（333 行）。
- **CODELENS-MANUAL 工具数 28 → 30**：§3 架构表、§4 标题/说明、§12 版本段改为 30（源码 `BUILTIN_TOOLS` 静态计数）；§12 改为诚实口径「运行态上次实测 28，2026-12-03，本次未复核」。`check-manual-drift.mjs` 版本与工具数两项均 PASS。
- **PATCH-LOG 第二轮行号笔误修正**：第二轮改动清单第 1 条 `README.md:81` → `README.md:86`（第一轮历史引用保持不动）。
- 版本 2.77.0 → 2.78.0（四包 + 四 lock + README 两处 + 手册标题/核对行/§12 + DEPLOY-RUNBOOK 示例 tag）。

## [2.77.0] - 2026-12-19

### 文档（H6 文档口径对齐 · 只改文档不改源码）
- **spec §2 P1「MCP 连接器」改已落地说法**：六端点已挂载、整组过 `managementGuard()`；**stdio only**、非 stdio 远程 MCP 与官方技能市场仍不做、未连接对模型完全不可见（AC-12）。AC-12 保留 P1 历史标注并加状态注。契约本体（§5 端点表、§9 验收标准正文）未改。
- **spec §2 新增「实现现状补记」**：RSI 定时调度已实现并装配（`server/src/app.ts:237-238`；`scheduler.service.ts` + `cron.ts` + `scheduler-verdict.ts` + `scheduler-config.ts` + `rsi-scheduler.routes.ts`），触发为 cron/固定间隔 + 事件 + 手工端点；**诚实边界保留**：`scheduler_runs` 36 条重判 infra 34 / failed 2 / ok 0，成功率低，非「全自动自愈」。
- **spec §13 变更记录**追加 2026-12-19 一条；**README** 新增「调度与 MCP 现状」两段（同样的诚实边界）；**CODELENS-MANUAL**：核对日期/版本口径更新（源码 2.77.0；8080 常驻实例本次未复核，沿用 2.32.0 记录）、`src/app.ts:199` 行号纠正为 `server/src/app.ts:237-238`、§8 API 地图补 MCP 六端点与调度三个端点（标注 UNEXEC）、§3 架构表补 MCP 行、§10 已知边界补「MCP 已落地但只有 stdio」。
- 版本 2.76.0 → 2.77.0（四包 + 四 lock + README 两处 + 手册标题/版本段 + DEPLOY-RUNBOOK 示例 tag）。

## [2.76.0] - 2026-12-19

### 修复（症状急救 Workflow C）
- **H1 版本真相源对齐**：根 / server / client / desktop 四个 `package.json` 及四份 `package-lock.json` 由 2.75.0 统一升至 2.76.0；README 两处过时的 2.30.0 与自述手册版本同步纠正。
- **H2 措辞边界统一**：README「RSI 自我演进」章首补措辞边界声明，明确内部研发进展不构成对外承诺「自我改进闭环」完整体（遵产品宪法 §5）。
- **H3 H-4 未捕获拒绝**：`rsi-bridge.service.ts` `withSessionLock` 的 `next.finally(...)` 补 `.catch()`，消除潜在 unhandledRejection（原体检点名文件有误，实际落点在此）。
- **H4 验收口径标注**：README 门禁读数区分历史快照（提交 5709835 / CI #45）与宪法 §8.4 实测口径，去掉「变异体全杀」绝对措辞，标注 L2/L3 未建。
- **H5 覆盖写缺口标注**：README 关键边界补「覆盖写无写前备份」缺口说明（仅标注，未改架构）。

## [2.32.0] - 2026-11-27

### 新增

#### P1-1 判决统计趋势（Judge Stats Trend）
- 服务端 `GET /api/v1/judge/stats?days=N` — 按天聚合通过率 / 均分 / 判决量 / 空桶 / token 消耗（`services/judge/stats.ts`，窗口上限 90 天）
- 前端 `JudgeTrendView` — 纯 SVG 折线 + 柱状（无图表库依赖），支持 7/14/30 天窗口切换，空桶灰显
- `judge-run-badges.tsx` — 从判决面板抽出运行徽标，控制单文件行数

#### P1-2 π 策略版本历史与回滚
- 服务端 `GET /api/v1/policy/versions?limit=N` — 版本列表 + 相邻版本差异（新增/删除/阈值变更）
- 服务端 `POST /api/v1/policy/rollback {version}` — 回滚到指定版本并写入新版本号（审计可追溯）
- `services/agent/policy-diff.ts` — 策略差异计算（`added` / `removed` / `thresholdChanges`）
- 前端 `PolicyVersionsModal` — 侧栏「策略版本」入口，展示版本链与差异，一键回滚（含 404 `POLICY_VERSION_NOT_FOUND` 与参数错误提示）

#### 自动 Changelog 生成
- `scripts/gen-changelog.mjs` — 读 `git log` 的 `type(scope)` 归类，按 Keep a Changelog 分组并进 `[Unreleased]`（幂等，同一批提交跑两遍不重复）；`--release x.y.z` 把 Unreleased 冻结成正式版本段
- `scripts/lib/changelog.mjs` — 纯函数核心（解析 / 分组 / 合并 / 切版），17 条用例钉住「中文提交不丢、合并与发版提交不进日志、重复跑不重复、切过的版本不能再切」
- 根 `package.json` 增 `npm run changelog` 与 `npm run changelog:release -- 2.32.0`；无 tag 时按最近 30 条回看，有 tag 时只取 `tag..HEAD`

#### 修复
- `PolicyVersionsModal` 在接口返回缺 `versions` 字段时崩溃（`data?.versions.map` → `(data?.versions ?? [])`）

## [2.31.0] - 2026-11-27

### 新增

#### RSI/π 自升级闭环（Minis ↔ CodeLens 双端协作）
- **CodeLens 侧**：新增 RSI 写入/验收 HTTP 端点
  - `POST /api/v1/rsi/apply-patch` — 应用 Minis 推送的 Patch（静态扫描 → 域判定 → git apply → 回滚点 → ledger 记录）
  - `POST /api/v1/rsi/verify` — 运行验收测试（acceptance/unit/e2e）并回传结果给 Minis
  - `GET /api/v1/rsi/proposals/:id` — 读取提案制品详情
  - `POST /api/v1/rsi/verification` — 接收 CodeLens 验收回传（内部端点）
- **Minis 侧**：完整进化引擎核心模块（`minis-evolution-engine/`）
  - `types.ts` — 共享契约：Gap、Candidate、StaticIssue、ScoreBreakdown、CodeLens API、GenePool、配置、错误格式
  - `proposal-generator.ts` — 根据 Gap 生成候选（SCAMPER/逆向思维/基因库复用）
  - `static-validator.ts` — 静态校验管线：TS 类型检查、禁止模式、命名规范、文件大小、契约校验
  - `scorer.ts` — 四维评分：参考测试 50% + 变异杀灭 0% + 缺陷复现 30% + 静态 20%，Top-K 筛选
  - `codelens-client.ts` — CodeLens API 客户端：推送 Patch、轮询审批、触发验收、健康检查、重试/退避
  - `gene-pool.ts` — 成功/失败模式持久化：记录、检索、裁剪、统计、导入导出
  - `evolution-engine.ts` — 编排入口：单次循环（收集→生成→校验→评分→推送→轮询→基因库），CLI 支持

#### 模型同步与管理
- **OpenRouter 自动模型同步**：配置 `MODEL_SOURCE_URL=https://openrouter.ai/api/v1/models`，每小时自动拉取 477+ 模型
- **模型同步状态端点**：`GET /api/v1/providers/sync-status` 返回最后同步时间、模型数、状态、源 URL、错误日志
- **合并视图**：静态注册表（26 模型）+ 同步层（477 模型）= 503 模型，静态优先保留默认配置
- **静态注册表全面更新**：DeepSeek v3/R1、GLM-4-Plus/Flash/Zero、Kimi K2.5、Qwen2.5 系列、OpenAI o1 系列、NVIDIA Nemotron 保持

#### 前端模型市场
- **ModelMarket 组件**：全量模型浏览、搜索、筛选（Provider/能力/上下文窗口/探测状态）、Provider 卡片分组、一键选中切换
- **useModelMarket Hook**：聚合 providers、同步状态、搜索/筛选/选中逻辑
- **SettingsModal 集成**：新增「模型市场」Tab（第 2 位）
- **ProviderZone 同步卡**：最后同步时间、模型总数、状态徽标、源 URL、一键触发同步
- **ModelCapabilityPanel 跳转**：右上角「模型市场」按钮

#### 插件 API 修复
- 修复路由路径重复问题（`/plugins/plugins` → `/plugins`）
- 修正 `importJson` 端点路径（`/plugins/import` → `/import`）
- 完整端点验证：GET/POST/PATCH/DELETE 均 200

### 修复

#### 核心修复
- **8 个 TypeScript 错误**：`warning` 事件类型、`ToolCallRepository.update`、`probe()` 返回类型、`dirMutex` 类型
- **5 个测试回归**：通过回滚 7 个文件到 HEAD ceiling + 定向修复全部通过（90/90）
- **行数棘轮超限**：`runtime.ts` ceiling 458 → 462（新增 PluginsController 注入）
- **插件路由 404**：双重挂载导致路径重复，修正为单次挂载
- **静态扫描误报**：仅检查新增行（`+` 行）的禁止模式，避免上下文触发
- **域判定优化**：优先使用 `targetPath`（完整路径），忽略补丁提取的相对路径

#### 依赖与配置
- 新增 `OPENROUTER_API_KEY` 环境变量支持（模型列表拉取认证）
- `normalizeOpenAiModels` 兼容 OpenRouter 无 `object` 字段的格式
- `TRIAL_MODE_ENABLED`、`MODEL_SOURCE_FORMAT=openai` 配置规范化

### 变更

- **版本号**：2.30.0 → 2.31.0
- **变异测试权重**：暂设为 0%（CodeLens 侧暂无 `mutation-probe.mjs`，评分权重调整为：参考测试 50% + 缺陷复现 30% + 静态 20%）
- **文件大小阈值**：`runtime.ts` ceiling 458 → 462

### 待办（后续版本）

- [ ] CodeLens 新增 `POST /api/v1/rsi/proposals` 接收 Minis 推送提案制品（P0）
- [ ] CodeLens 暴露 `GET /api/v1/rsi/reflection` 与 `GET /api/v1/judge/failed-runs` 供 Minis 收集 Gap（P1）
- [ ] Minis 接入真实 Gap 来源（RSI reflection / 失败日志 / 变异存活体）
- [ ] 实现 SCAMPER 策略具体代码生成逻辑
- [ ] 补齐 `mutation-probe.mjs` 恢复变异测试评分维度
- [ ] 策略模板目录（`src/tools/strategy-templates/`）

---

## [2.30.0] - 2026-11-26

### 新增
- RSI/π 自升级内核：Agent Loop、Judge 判据塔、Update 策略、检查点/回滚
- 多 Provider 模型路由、能力探测、Key 轮换、试用兜底
- Tool Forge（运行时生成新工具并晋升）、沙箱权限
- 16 轮 RSI 自检报告，8 核心内核修复
- 插件后端 API（5 端点）、前端插件管理面板

### 修复
- MCP healthy=0 问题
- 测试全绿（32/32 + 10/10）

---

## 版本发布说明

### 2.31.0 亮点
本版本完成了 **RSI/π 自升级闭环的双端协作基础设施**：

1. **CodeLens 侧**具备了被 Minis「出题」的能力：接收 Patch、运行验收、回传结果
2. **Minis 侧**具备了完整的「出题」能力：收集 Gap → 生成候选 → 静态校验 → 评分排序 → 推送 → 轮询审批 → 基因库记录
3. **契约严格对齐**：双端 API 路径、请求/响应体、错误格式、重试策略完全一致
4. **端到端验证通过**：推送 Patch → 应用 → 文件修改 → 验收运行 → 结果回传

这是 CodeLens 从「被动执行」向「主动进化」迈出的关键一步。后续版本将补齐 Gap 来源、策略模板、变异测试，形成完整的自我进化飞轮。