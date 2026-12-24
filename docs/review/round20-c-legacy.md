# 轮 20 · C 节遗留项择优适配（D4 重锚工具 / 合并 JSON 护栏 / env 模板脱敏 / run-health 截断读数 / 命名拼写 / cron 不支持面）

> 轮次：20（2026-12-22）· 模式：混合（诊断 → 修复 / 增强 / 精炼 / 新功能）
> 指令：「本轮只处理 C 节（轮 15-19 收口登记的遗留项），不重复已收口的 A/B 节」。
> 靶区（自主确定）：C-01..C-04 + C-02 名下 P-10/P-15/P-16/P-17/P-21
> （实测定位：P-15/P-16 在 `server/src/services/work/work-proposal.*`，R10 登记写作 `rsi/*` — 以实测为准）。
> 未写 `.self-upgrade/`（D4 只提案 + 提供可执行工具，guardian 执行）；未改任何 protected 文件（14 个改动路径逐一核对 **0 命中**）。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R20-Q1 | 高 | C-01 · `.self-upgrade/baseline.json` D4 重锚 | 历史提案写的 `.self-upgrade/guardian.mjs --baseline` **不存在**；`server/scripts/check-self-upgrade.mjs --baseline` 是整表重写（要 `--allowed/--judge/--package`，还会覆盖 allowed/allowedHashes/preexistingDirty）→ 「只重锚 protected」无执行者。实测 baseline 624 条 vs 现扫 712 条 = **5 漂移 + 88 added**（轮 16 提案时记的 53 已过期） | 提案空转：待人工对账永远停在纸面 | C1：写 `scripts/reanchor-baseline.mjs`（与 check-self-upgrade 同口径：前缀/key/latin1+CRLF→LF sha256） |
| R20-Q2 | 高 | C-03 · `adapt-merge.service.ts` collectWriteEntries | R19-Q7 复核：`description`（中文建议句）被当文件内容写入 `filePath`；配置一致性/依赖对齐维度输出 `package.json`/`tsconfig.json`（实测 checker）→ merge 覆盖工程 JSON；merge 的「读回校验」只验「写进去了」，不验「写的是不是能用的 JSON」 | 合并即毁工程配置（假绿：读回通过） | C2：**已存在的 .json 目标**内容必须能 JSON.parse（对象/数组）——fail-closed 回滚 |
| R20-Q3 | 中 | C-04 · `fullstack-adversary.service.ts` prompt 组装 | `.env.example` 自 R19-C4 进 sources 后，adversary 两处 prompt 直接拼 `${f.content}` 送 LLM；模板约定不含真密钥，但真实工程里「就地填好 .env.example」常见 | 敏感值随 prompt 外发 | C3：`.env.example` 敏感键**值**脱敏（键名/注释保留），两处共用 `buildAdversarySourceBlock` |
| R20-Q4 | 中 | C-02/P-15 · `work-proposal.signals.ts` scanRunHealth | `LIMIT 50` 后把 `rows.length` 当「近 14 天 N 次 run」写进 why：窗口内 60 次 run 时 why 实测报 **「近 14 天 50 次 run 里」**（数字撒谎），无判据 | 读数失真（证据自带假数） | C4：另查 COUNT(*) 得真窗口总数，越上限注明「共 N 次 / 仅最近 50 次参与聚合」 |
| R20-Q5 | 低 | C-02/P-16 · `work-proposal.{residue,signals,legacy}.ts` 导出面拼写 | `assesResidue` / `finichReasonOf` / `RUN_MIN_FALURE` / `TRANSINTE_PATTERNS` / `ResiduePatterun` / `residu` 字段 / `upstreem-*` 标签 / `transiente:` 前缀。R16 裁决「导出面契约，接受现状」——**复核不成立**：全仓引用只有本模块 3 文件 + 2 个**非 protected** 测试（无 HTTP/跨组件契约） | 命名与语义不一致（低） | C5：精炼改名（零行为变化，判据与阈值逐项一致） |
| R20-Q6 | 低 | C-02/P-17 · `rsi/cron.ts` 头注 | 头注只列「支持语法」，未显式写「不支持 L/W/#、6/7 段」与 DST 语义；`cron.test.ts` 无负例钉住（R16 说「文档已声明」——实测只是「没列出来」） | 已声明边界不可验证 | C6：头注显式声明 + 负例判据（L/W/#/6 段 → invalid cron） |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R20-L1 | 高 | C-01 | 重锚提案不可证伪：没有工具能给出「drift 哪 5 条 / added 哪些」的机器读数；干跑/落盘/备份/审计全无 | 改尺子无闸 | C1（+ selftest 接入 `gate-self-tests` 接线判据） |
| R20-L2 | 高 | C-03 | merge 对 .json 目标无任何内容合法性护栏（写入前不看目标类型） | 裸奔写 | C2（`assertJsonTargetContent` 纯函数 + 4 条判据） |
| R20-L3 | 中 | C-04 | adversary prompt 组装处无脱敏闸；两处复制粘贴 `f.content` 拼接（改一处漏一处） | 裸奔外发 | C3（单一入口 `buildAdversarySourceBlock` + 静态接线闸） |
| R20-L4 | 中 | C-02/P-15 | run-health 截断无判据、无 truncated 语义 | 读数不可证伪 | C4（+2 判据：越限 / 未越限） |
| R20-L5 | 低 | C-02/P-16 | 拼写错误固化为导出面（裸奔：命名不表意） | 可读性 | C5（+ 判据先红：新名导入失败） |
| R20-L6 | 低 | C-02/P-17 | cron 不支持面不可验证 | 静默近似风险无闸 | C6（负例判据 + 对照正例） |
| R20-L7 | 低 | C-02/P-10 · `artifact.service.ts` list | `listBySession` 无 LIMIT（`tr.*` 全查）。复核：响应只映射 9 个元数据字段（**不含 inline_preview / 正文**），单条约 100B 级；客户端面板按全量时间线展示 | 万级 tool_results/会话才可见 | **裁决：接受现状**（加 limit 属响应契约扩展 + 需产品定义分页 UI；理由登记） |
| R20-L8 | 低 | C-02/P-21 · `governance/*` | `issueRoot/issueBudget/delegateFor/delegateBudget` 无生产调用点；未签契约会话 `gateFor()` 返回 undefined（闸默认休眠） | 启用=每个工具调用准入行为变化 | **裁决：维持默认休眠**（向后兼容红线，需产品签发；与 R16 裁决一致并复核通过） |

### 咬合对账（空转 ↔ 裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | 重锚提案无执行者（空转）↔ 无机器读数/无闸（裸奔）→ C1：工具 + selftest + gate 接线（改前红） |
| Q2 ↔ L2 | 读回校验只验「写进去了」（假绿）↔ .json 无内容合法性护栏（裸奔）→ C2 |
| Q3 ↔ L3 | templates 进 prompt 无脱敏（空转：声明「不含密钥」≠ 保证）↔ 两处裸拼（裸奔）→ C3 |
| Q4 ↔ L4 | 截断数字冒充窗口总量（假读数）↔ 无 truncated 判据（裸奔）→ C4 |
| Q5 ↔ L5 | 「导出面契约」名义下的接受（裁决不成立）↔ 拼写固化（裸奔）→ C5 |
| Q6 ↔ L6 | 「已声明」实测只是「没列出」（空转）↔ 无负例（裸奔）→ C6 |
| L7 / L8 | 复核后裁决接受现状 / 维持休眠（理由入册） |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R20-C1 | `gate-self-tests` 新增 reanchor-baseline 项（红→绿）；脚本 `--self-test` 6 项断言；dry-run 读数 5/0/88 | `--apply` 必须带 `--reason`；missing 存在拒绝重锚；写前备份 | `baseline-audit.jsonl`（ReanchorAudit 同构 + reason/backupPath） |
| R20-C2 | `tests/fullstack-adapt-merge-json-guard.test.ts`（4 用例，红→绿） | 已存在 .json 目标非 JSON → 快照恢复 → 已回滚 | progress `校验失败已回滚`；plan.status=已回滚 |
| R20-C3 | `tests/fullstack-adapt-env-source-redaction.test.ts`（5 用例，红→绿，含静态接线闸） | 敏感键值 → `***`（只对 .env.example） | prompts 实参（脱敏发生在组装处） |
| R20-C4 | `work-proposal-sources.test.ts` +2 用例（红→绿） | 越 LIMIT 明说截断 | why 文本（真窗口总数 + 参与聚合数） |
| R20-C5 | 两个 work-proposal 判据文件更新（红→绿：新名导入失败→通过） | —（精炼，零行为变化） | — |
| R20-C6 | `cron.test.ts` +1 负例（characterization）+ 对照正例 | 不支持语法一律 `invalid cron` | — |

### 变更单表（阶段一立项 · 6 张）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|
| R20-C1 | 新功能 | C-01 · 空转 Q1 / 裸奔 L1 | 新 `scripts/reanchor-baseline.mjs` + `server/tests/scripts/gate-self-tests.test.ts`（+1 清单项） | 重锚无工具 → 可执行：dry-run 体检 / `--check` / `--apply --reason`（备份+审计）/ `--self-test` | gate 接线判据首跑 **2 failed** → 写脚本后 **7/7 绿**；selftest PASS；dry-run 5/0/88；临时副本 apply 5+88→712 且 allowed/judge 不动 | 写前 `.bak` + 新文件可删 | **验收绿** |
| R20-C2 | 增强 | C-03 · 空转 Q2 / 裸奔 L2 | `adapt-merge.service.ts`（+`assertJsonTargetContent`/`existsAt`）+ 新判据 | description 覆盖现有 package.json/tsconfig.json → 非法 JSON fail-closed 回滚 | 首跑 **1 failed \| 2 passed**（已合并→应已回滚）→ 改后 **4/4 绿**；protected merge-atomicity 6/6、e2e 2/2、orchestration 4/4 | `.bak` | **验收绿** |
| R20-C3 | 增强 | C-04 · 空转 Q3 / 裸奔 L3 | 新 `source-redaction.ts` + `fullstack-adversary.service.ts`（两处改调） + 新判据 | sources 全文裸拼进 prompt → `.env.example` 敏感值打码（键名保留），两处共用一口径 | 首跑 suite failed（Cannot find module，模块未建）→ 改后 **5/5 绿**；fullstack 关联 19 文件 73 用例全绿 | `.bak` | **验收绿** |
| R20-C4 | 修复 | C-02/P-15 · 空转 Q4 / 裸奔 L4 | `work-proposal.signals.ts` + `work-proposal-sources.test.ts`(+2) | 60 次 run 报成「50 次 run 里」→ 报「共 60 次 run（…仅最近 50 次参与聚合）」 | 首跑 **1 failed \| 9 passed** → 改后 **10/10 绿** | `.bak` | **验收绿** |
| R20-C5 | 精炼 | C-02/P-16 · 空转 Q5 / 裸奔 L5 | `work-proposal.{residue,signals,legacy}.ts` + 2 个判据文件（同改） | 导出面 6 处拼写错误 → 修正（零行为变化） | 首跑 **6 failed \| 10 passed**（新名不存在）→ 改后 **16/16 绿**；关联 5 文件 39/39 绿 | `.bak` | **验收绿** |
| R20-C6 | 精炼 | C-02/P-17 · 空转 Q6 / 裸奔 L6 | `rsi/cron.ts`（头注）+ `cron.test.ts`(+1) | 不支持面「没列出来」→ 显式声明 + 负例钉住 | 判据首跑 **8/8 绿**（characterization，红=文档未声明，如实登记） | `.bak` | **验收绿** |

> 裁决类（无代码改动，理由入册）：P-10（接受现状）、P-21（维持默认休眠）。

---

## 阶段二 · 执行（逐张单红→绿 · 实跑）

| 单 | 红（实跑） | 实现（关键改动） | 绿 |
|---|---|---|---|
| R20-C1 | `gate-self-tests` 先改清单 → **2 failed \| 5 passed**：`Cannot find module scripts/reanchor-baseline.mjs` + 清单 expected 5 got 4 | `scripts/reanchor-baseline.mjs`：PROTECTED_PREFIXES 与 `check-self-upgrade.mjs` 逐项一致；key=仓库相对 posix；sha256=latin1 往返+CRLF→LF；`analyze()` 产 drift/missing/added；`applyReanchor()` 只改 protected（allowed/judge/allowedHashes/preexistingDirty 原样）、写前备份 `.bak.<ts>`、追加 ReanchorAudit 同构审计行（含 reason/backupPath/anomaly 如实标注）；`--apply`/`--apply-drift-only`/`--apply-added-only` 必须带 `--reason`；missing>0 拒绝落盘；`--self-test` 用 tmpdir 夹具（读数/拒绝/备份/审计/allowed 不动/收敛） | selftest **PASS**（exit 0）；gate-self-tests **7/7**；dry-run 624/712 → **5 drift / 0 missing / 88 added**；临时副本 apply → 712 条 + 备份 + 审计（`magnitude={allowedDelta:0,protectedDelta:88,hashDelta:93}`） |
| R20-C2 | **1 failed \| 2 passed**：`expected '已合并' to be '已回滚'` | `assertJsonTargetContent(path, content, targetExists)`（纯函数，导出）：`targetExists && .json` → 必须 JSON.parse 且对象/数组；merge 写循环里每条目先 `existsAt(targetJail.absolutePath)` 再断言。**中途诚实记录**：首版护栏覆盖全部 .json → protected `e2e` 1 failed（adapt(client) 会建议新建 `client/package.json`，e2e 钉住合并成功）→ 收窄为「**已存在**的 .json 目标」+ 新增第 4 条判据显式钉住该收窄（剩余风险入册） | 新判据 **4/4**；protected `merge-atomicity` 6/6、`e2e` 2/2、`adapt-orchestration` 4/4 |
| R20-C3 | suite failed：`Cannot find module '../src/services/fullstack-adapt/source-redaction.js'`（0 test） | 新 `source-redaction.ts`：`isSensitiveEnvKey`（`_`/`-` 分词命中 KEY/APIKEY/TOKEN/SECRET/PASSWORD/PASSWD/CREDENTIAL/SIGNATURE/AUTH/PRIVATE）、`redactEnvTemplateContent`（逐行映射；敏感键值→`***`；注释/空值/非敏感键原样）、`sanitizeSourceForPrompt`（仅 basename `.env.example`）、`buildAdversarySourceBlock`（primary/challenger 共用）；`fullstack-adversary.service.ts` 两处 `st` 改调它（298→**299 行**，棘轮上限 300 未越） | 新判据 **5/5**；`fullstack-adapt` 目录 + 相关 19 文件 **73/73** |
| R20-C4 | **1 failed \| 9 passed**：`expected '近 14 天 50 次 run 里，…' to contain '共 60 次 run'` | `scanRunHealth` 增 `windowTotal = COUNT(*) WHERE started_at >= since`；`truncated = windowTotal > total`；why 越限时 `近 N 天 共 X 次 run（统计上限 50 条，仅最近 50 次参与聚合），…`，未越限保持逐字原样 | **10/10 绿**（含负例：未越限不加注记） |
| R20-C5 | **6 failed \| 10 passed**（5× `assessResidue is not a function` + 1× `RUN_MIN_FAILURE undefined`） | 三源文件改名：`ResiduePatterun→ResiduePattern`、`TRANSINTE_PATTERNS→TRANSIENT_PATTERNS`、`assesResidue→assessResidue`、`residu→residue`、`RUN_MIN_FALURE→RUN_MIN_FAILURE`、`finichReasonOf→finishReasonOf`、`patterun→pattern`、标签 `upstreem-*→upstream-*`、前缀 `transiente:→transient:`；两判据文件同步改引用与字段 | **16/16 绿**；关联 `proactive-*` 3 文件 39/39 绿；全仓 grep 旧名只余「改名记录」注释 |
| R20-C6 | 文档级红（头注只列支持语法，未声明不支持面；R16 「已声明」实测不成立） | `cron.ts` 头注显式：不支持 L/W/#/秒段/年字段（直接抛 `invalid cron`，不静默近似）+ 本地时区钟面 / DST 语义；`cron.test.ts` 加负例 5 条 + 对照正例 | **8/8 绿** |

### 文件 / 备份 / 清理

- 源码（9）：`server/src/services/fullstack-adapt/{adapt-merge.service.ts, fullstack-adversary.service.ts, source-redaction.ts(新)}`、
  `server/src/services/work/{work-proposal.signals.ts, work-proposal.residue.ts, work-proposal.legacy.ts}`、`server/src/services/rsi/cron.ts`。
- 判据（5）：`server/tests/fullstack-adapt-merge-json-guard.test.ts`(新)、`server/tests/fullstack-adapt-env-source-redaction.test.ts`(新)、
  `server/tests/work-proposal-sources.test.ts`(+2)、`server/tests/work-proposal-residue.test.ts`(改名同步)、
  `server/src/services/rsi/cron.test.ts`(+1)、`server/tests/scripts/gate-self-tests.test.ts`(+1 清单项)。
- 脚本（1）：`scripts/reanchor-baseline.mjs`（新，根 scripts，非 protected）。
- 文档（2）：`docs/review/round20-c-legacy.md`（本文件）、`docs/review/round20-vitest.json`。
- 备份：每次写前自动备份在 `codelens-run/backups/20261222-19*/…`。未写 `.self-upgrade/`；未动 `codelens-run/` 自动化脚本。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R20-C1 | `tests/scripts/gate-self-tests.test.ts`（7） | 新闸 `scripts/reanchor-baseline.mjs --self-test` 有自动化执行者（接线闸） | `… run tests/scripts/gate-self-tests.test.ts` | 7/7 |
| R20-C1 | `scripts/reanchor-baseline.mjs --self-test`（6 断言） | drift/added 读数、missing 拒绝、备份+审计、allowed 不动、重锚收敛 | `node scripts/reanchor-baseline.mjs --self-test`（cwd=根） | exit 0，`[PASS] 基线重锚工具自证` |
| R20-C2 | `tests/fullstack-adapt-merge-json-guard.test.ts`（4） | 非法 JSON 覆盖已存在 package.json → 回滚；合法 JSON 照写；非 .json 不误伤；新建 .json 不拦（e2e 钉住） | `… run tests/fullstack-adapt-merge-json-guard.test.ts` | 4/4 |
| R20-C3 | `tests/fullstack-adapt-env-source-redaction.test.ts`（5） | 敏感值打码 / 分键盘 / 只对 .env.example / prompt 实参 / 静态接线闸（两处都走共用入口、不再 `${f.content}`） | `… run tests/fullstack-adapt-env-source-redaction.test.ts` | 5/5 |
| R20-C4 | `tests/work-proposal-sources.test.ts`（10） | 越 50 上限报真窗口总数 + 注记；未越限逐字不变 | `… run tests/work-proposal-sources.test.ts` | 10/10 |
| R20-C5 | `tests/work-proposal-residue.test.ts`（6）+ sources | 改名后行为逐项一致（阈值/标签/字段） | `… run tests/work-proposal-residue.test.ts tests/work-proposal-sources.test.ts` | 6/6 + 10/10 |
| R20-C6 | `src/services/rsi/cron.test.ts`（8） | L/W/#/6 段 → invalid cron；对照正例 `0 0 15 * *` 仍解析 | `… run src/services/rsi/cron.test.ts` | 8/8 |
| 关联回归 | `tests/fullstack-adapt/*`(9 文件 36)、`fullstack-adapt-*` 8 份、`proactive-*` 3 份 | 保护既有正确行为 | `… run tests/fullstack-adapt` 等 | 全绿 |

- 全量：`node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=<tmp>` → **469 文件 / 3808 用例全绿**（1447/1447 suites；failed=0，pending=0）。基线（轮 19）467/3795 → **+2 文件、+13 用例**（C1 +1、C2 +4、C3 +5、C4 +2、C6 +1）。

---

## 阶段四 · 验收对账表（本轮 6 张单）

| 编号 | 轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R20-C1 | 20 | 新功能 | C-01 · 空转 Q1 / 裸奔 L1 | `scripts/reanchor-baseline.mjs`（dry-run/`--check`/`--apply --reason`/`--self-test`）+ gate 接线判据 | **验收绿** |
| R20-C2 | 20 | 增强 | C-03 · 空转 Q2 / 裸奔 L2 | 已存在 .json 目标非法 JSON 拒写（快照恢复 → 已回滚） | **验收绿** |
| R20-C3 | 20 | 增强 | C-04 · 空转 Q3 / 裸奔 L3 | `.env.example` 敏感值脱敏 + 两处 prompt 共用 `buildAdversarySourceBlock` | **验收绿** |
| R20-C4 | 20 | 修复 | C-02/P-15 · 空转 Q4 / 裸奔 L4 | run-health 截断读数诚实化（COUNT(*) + 注记） | **验收绿** |
| R20-C5 | 20 | 精炼 | C-02/P-16 · 空转 Q5 / 裸奔 L5 | work-proposal 导出面 6 处拼写修正（零行为变化） | **验收绿** |
| R20-C6 | 20 | 精炼 | C-02/P-17 · 空转 Q6 / 裸奔 L6 | cron 不支持面显式声明 + 负例判据（characterization） | **验收绿** |

### C 节逐项裁决表

| 编号 | 处置 | 结论 |
|---|---|---|
| C-01 | **已实现工具（R20-C1）** | guardian 实跑：`node scripts/reanchor-baseline.mjs --apply --reason="<逐条核对 5 漂移已理解>"`（写前备份 + 审计行）。当前读数：5 drift + 88 added + 0 missing → 712 条 |
| C-02 / P-10 | **裁决：接受现状** | list 响应只含 9 个元数据字段（不含正文/inline_preview），单条约 100B；加 limit 属响应契约扩展 + 需产品定义分页 UI（客户端现按全量时间线展示） |
| C-02 / P-15 | **已修（R20-C4）** | 上限保留 50，但 why 如实报窗口总数并注明「仅最近 50 次参与聚合」 |
| C-02 / P-16 | **已修（R20-C5）** | R16「导出面契约」理由核查不成立（引用仅本模块 + 2 个非 protected 测试）→ 改名为零行为变化精炼 |
| C-02 / P-17 | **已闭合（R20-C6）** | 不支持面显式声明（文档）+ 负例判据；DST 语义文档化（按本地钟面，不补跑/不补时） |
| C-02 / P-21 | **裁决：维持默认休眠** | 未签契约会话 `gateFor()` 返回 undefined；启用=改变每个工具调用的准入行为（向后兼容红线），需产品签发流程；复核 R16 裁决一致 |
| C-03 | **收窄闭合 + 剩余风险** | 已存在 .json 目标受护栏（C2）；非 .json 的 description 即内容、新建 .json 不拦，均被 protected 用例钉住 → 契约红线维持，剩余风险入册 |
| C-04 | **已修（R20-C3）** | `.env.example` 敏感键值脱敏；`.env`/`.env.local` 仍 UNSUPPORTED（R19 判据负例仍在） |

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server，JSON 计数） | **469 文件 / 3808 用例全绿**（1447/1447 suites；failed=0，pending=0；基线 467/3795 → +2 文件 +13 用例） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1199 文件 / 1199 达标 / 0 越线（上限 300；存量豁免 91 件；轮 19 为 1196 → +3 新源：source-redaction.ts + 2 新判据） | 0 |
| 重锚工具自证 | `node scripts/reanchor-baseline.mjs --self-test`（根） | `[PASS] 基线重锚工具自证…` | 0 |
| 重锚体检 | `node scripts/reanchor-baseline.mjs`（根，dry-run） | 基线 624 / 现扫 712；drift 5 / missing 0 / added 88 | 0 |
| 重锚 `--check` | `node scripts/reanchor-baseline.mjs --check`（根） | 报 5 漂移（**设计如此**：待 guardian 重锚） | 1（预期） |
| D4 核对 | `.self-upgrade/baseline.json`（624 protected；latin1+CRLF→LF sha256） | 14 个改动路径逐一核对 **0 命中 protected**；真实 baseline 未写（仍 624 条） | — |

### D4 提案（模型只提案 + 提供工具；guardian 执行）

1. **guardian 执行命令（写前备份 + 审计行）**：`node scripts/reanchor-baseline.mjs --apply --reason="轮 20：5 条既有漂移已逐条核对（post-sync-verify.e2e/unit、judge eval-rate/tool-discipline、rsi iteration-gate）+ 88 条 added 判据纳入"`
   - 等价拆步：`--apply-drift-only --reason=…`（只重锚 5 漂移）或 `--apply-added-only --reason=…`（只纳入 88 added）。
2. **5 条漂移**（与轮 16-19 完全一致，本轮未触碰）：`tests/post-sync-verify.e2e.test.ts`、`tests/post-sync-verify.unit.test.ts`、`src/services/judge/eval-rate.ts`、`src/services/judge/tool-discipline.ts`、`src/services/rsi/iteration-gate.ts`。
3. **88 条 added**（轮 16 记的 53 已过期，现读数）：含轮 11-19 判据 + 本轮 2 份新判据（`tests/fullstack-adapt-merge-json-guard.test.ts`、`tests/fullstack-adapt-env-source-redaction.test.ts`）+ `src/services/rsi/{cron.ts,cron.test.ts,cross-generation-contract.identity.ts,iteration-gate.rollback-headline.test.ts}` + 6 份 `client/tests/*` + 3 份 `tests/scripts/*` 等；完整清单见 dry-run 输出（脚本直接打印）。
4. 本轮改动命中 protected 的清单：**空**（无需还原）。
5. 未写 `.self-upgrade/`（apply 仅在临时副本验证：5+88→712，备份+审计，allowed/judge/allowedHashes 原样）。

---

## 收口结论与剩余风险

- **收口结论**：轮 20 处理 C 节遗留项，产出 **6 条空转/假绿 + 8 条裸奔**（其中 2 条复核后裁决接受现状），立项 6 张单 **6/6 红→绿验收绿**：
  C1 D4 重锚从「提案空转」变为可执行工具（dry-run 5/0/88、`--apply --reason` 备份+审计、selftest 接入 gate 接线判据）；C2 merge 对已存在 .json 工程的建议句覆盖从「无闸」变为 fail-closed 回滚（不破坏 protected 钉住的 .tsx/新建 .json 行为）；C3 `.env.example` 进 adversary prompt 前敏感值打码且两处共用一个入口；C4 run-health 截断读数不再把 50 冒充窗口总量；C5 work-proposal 导出面 6 处拼写修正（零行为变化）；C6 cron 不支持面显式声明 + 负例判据。
  全量 469 文件 / 3808 用例、typecheck、env 闸、arch-drift、棘轮 1199/1199 全绿；D4 零新增漂移（0 protected 命中）；`.self-upgrade/` 未写。
- **剩余风险**：
  1. **C-03 剩余面（契约红线）**：`description` 即内容对**非 .json** 目标（protected `merge-atomicity` 钉死）与**尚未存在**的 .json 目标（protected `e2e` 钉死，会新建 `client/package.json` 并写入建议句）维持现状；新增第 4 条判据显式钉住收窄边界。彻底修需给 `AdaptChange` 加「待写内容」字段（契约变更，另立单）。
  2. **C-01 仍待 guardian 执行**：本工具未自动改 `.self-upgrade/baseline.json`；5 漂移 + 88 added 在 `--apply` 前仍处漂移/未保护态（`--check` 会红，设计如此）。重锚后建议再跑一次全量确认。
  3. **C-04 收窄**：脱敏只覆盖 `.env.example` 的敏感键**值**；`.env.example` 里的**键名**、非敏感配置（URL/HOST）仍送 LLM（分析所需）；若用户把密钥写进注释行或非敏感键，不打码（按行首 `#` 判定注释）。多行引号值的 .env 语法不在支持面。
  4. **C-02/P-15 遗留**：上限仍 50（只修读数诚实性）；若窗口内失败模式被 50 条上限「挤出」（最早那批），仍可能漏报 → 如需更高上限属产品裁决（每 tick 成本）。
  5. **C-02/P-16 兼容面**：旧名无 alias（全仓仅内测引用，已全改）；若仓库外有脚本 import 旧名会断（仓库内 grep 确认 0 引用）。
  6. **C-02/P-10 / P-21**：接受现状/维持休眠（理由见裁决表）。
  7. **gate-self-tests 接线**：新增 —— 每次全量测试都会 `spawn` 4 个自证脚本（含本工具 `--self-test`，用 tmpdir 夹具，hermetic）；若不想要该成本可移入 KNOWN_UNWIRED 并写理由。
  8. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在 `docs/review/round20-c-legacy.md`（本文件）；计数在 `docs/review/round20-vitest.json`。
