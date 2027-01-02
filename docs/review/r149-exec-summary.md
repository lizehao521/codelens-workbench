# R149 执行收口汇总（2027-01-02）

- 工作根：`C:\Users\Admin\Desktop\codelens-workbench`；BASE `7bcffce`；全程 **不 push、不 amend、不改版本**（`package.json` 版本 **2.88.8** 未变）；Node **v24.13.0** 实跑全部验证。
- 用户裁定（2027-01-02 10:44）：三候选「全要，B→C→A 串行」；WIP=1，单不绿不开下一单；每单主提交 + 派生校准提交。
- 本轮 BASE 之上共 **19 笔提交**（B/C/A 18 笔 + 本收口提交）；本地 `main` 领先 `origin/main` 58 → 59 笔，未 push。

## 1. 完成清单（每单提交哈希 + 实测读数）

### 阶段 B · 结构债第二批（行为等价重构，5/5 完成）

| 单 | 主提交 | 校准提交 | 改动 | 实测读数 |
|---|---|---|---|---|
| B1 | `85f392e` | `b779d02` | `scripts/lib/mutations.mjs` 按条目切 3 个数据分片 `mutations-part{1,2,3}.mjs`；入口 `MUTATIONS` 同名拼接导出 | 870 → **35 行**；分片 293/287/286 行（≤300）；92 条 = 30+31+31；`sha256(JSON.stringify(MUTATIONS))` 前后一致 `24edc645…`；新增 `server/tests/scripts/mutations-split-wiring.test.ts` 4 例 |
| B2 | `7dc76f9` | `46517c4` | `server/scripts/author-task.ts` 函数群抽到 `server/scripts/lib/author-{prompt,inspect,llm,precheck,finalize}.ts`（126/183/139/61/137 行）；主脚本保留同名 re-export | 852 → **261 行**（check-file-size 读数）；路径常量 `ROOT`/`PROPOSALS`/`OUT_DIR` 口径不变；新增 `server/tests/scripts/author-task-split-wiring.test.ts` 5 例；任务书列的 `runProbe` 实为 `authorPrompt` 模板字符串内示例文本、非顶层函数（见 §6） |
| B3 | `d754c2f` | `6829d19` | `server/src/services/rsi/rsi-bridge.service.ts` 拆 `rsi-bridge.{types,parse,anchor,evidence,rows}.ts`；类对外签名保留，私有方法保留同名 wrapper | 832 → **479 行**；新增 `server/tests/rsi-bridge-split-wiring.test.ts` 9 例；定向 6 文件 **62 tests** 全绿（9 新 + 53 基线）+ 追加 4 文件 **28 tests** 全绿；server typecheck ✓ |
| B4 | `7d6de27` | `745b350` | `client/src/types/index.ts` 按领域切 `client/src/types/{core,session,tools,run-report,run-audit,message,approvals,settings,sse,chat}.ts`；`index.ts` 保留 10 条 `export *` + 2 条显式 `export type` 契约引用 | 800 → **19 行**；80 个导出声明零重复守恒；新增 `client/tests/types-split-wiring.test.ts` 3 例；client `npm test` **87 文件 507 tests** 全绿、tsc exit 0 |
| B5 | `c516e55` | `a196186` | `client/src/components/kernel/RsiDashboardModal.tsx` 抽同目录 7 文件（helpers / Blocks / Summary / PassRate / Suite / Generation / Rules） | 765 → **80 行**；`RsiDashboardModal` 导出与 props 不变；新增 `client/tests/rsi-dashboard-split-wiring.test.ts` 3 例；client `npm test` **88 文件 510 tests** 全绿、tsc exit 0 |
| B 合计 | — | — | 每单跑 `check-file-size` / `check-code-shape` / 四闸 → 全绿 | 派生读数：B1 后 2082 文件/266340 行 → B5 后 **2113 文件/267130 行；超 300 行 89 个**；未抬 `scripts/file-size-baseline.json` ceiling、未重锚 `.self-upgrade/baseline.json` |

### 阶段 C · H1 / H5 实测（2/2 完成，终判按实测）

| 单 | 提交 | 交付 | 实测读数 |
|---|---|---|---|
| C1 | `4cc951b` | `docs/review/r149-h1-e2e.md` | ① `E2E_PORT=8091 bash scripts/e2e.sh`（Git Bash + Node24 包装）：**22 PASS / 1 FAIL**；唯一 FAIL = Playwright 缺浏览器 `chromium_headless_shell-1255`（环境红，6 条浏览器用例同因失败），其余构建/health/providers/无 Key SSE/400/plan/goal/sessions/tools/SPA/4 UI 产物/停服/agent-loop budget vitest 全 PASS。② 指定 Edge 补测：**4 passed / 1 skipped / 1 failed**（失败 = 缺 `client/e2e/__screenshots__/win32/visual-baseline.spec.ts/task-input-empty.png`，仓库只有 linux 基线；环境红；win32 截图已删未入库）。③ `docs/agent/spec.md §12` 八步在 8092 实跑：步1 构建 exit 0（prepare-dist 414 文件）；步2 启动 pid 31256；步3 health 200（`status=ok, version 2.88.8, gitCommit a196186, toolCount 32, db.ok=true tables 39/35 missing [], sandbox writable=true, mcp 1/1`）；步4 tools 200 count 32；步5 sessions 201；步6 无 Key SSE 200 `event: error` + `MISSING_API_KEY`；**步7 calc 最小闭环 UNEXEC（无可用上游 Key，未用占位 Key、未发外部计费请求）**；步8 `/` 200；停服后无 8092 LISTENING。**H1 终判：未达标**（7/8 步通过） |
| C2 | `b332064`（主）/ `0f57140`（校准）/ `0882dc9`（H5 对照修订） | `scripts/lib/judge-coverage.mjs`、`scripts/judge-coverage.mjs`、`server/tests/scripts/judge-coverage.test.ts`、`docs/review/judge-coverage.md` | judge 目录 **24 文件**；行覆盖 **908/1049 = 86.55% < 95%（未达标，差 8.45pp）**；语句 1013/1204=84.13%、函数 83.05%、分支 68.43%；缺口 **11 文件**（0%：phase-criteria.ts；21.42%：plan-admission-evidence.ts；53.65%：tool-discipline.ts 等，逐文件未覆盖行见报告）；测试范围 = judge 相关 **21 文件**，`Test Files 21 passed (21) · Tests 247 passed (247)`，vitest 实跑 30.5–31.2s；判据 5 例全绿；`--check` 3 项 PASS（读数一致 / 阈值一致 / 报告逐字节一致）。H5 原文口径：六环节按官方载体 `phase-criteria.ts` 静态 **6/6** 有判据+smoke 且文件存在（`phase-criteria-h5.test.ts` 在 scope 内实跑绿）；smoke 用例实跑 **UNEXEC**；**H5 终判：未达标**（覆盖率 86.55% < 95%） |

### 阶段 A · H2 能力欠账清零（4/4 完成；H2 终判按实测未达）

| 单 | 提交 | 处置 | 实测读数 / 依据 |
|---|---|---|---|
| A1 | `0d9135e` | 客户端死导出 8 条**全部删除**（逐条实查 `client/src` 非测试引用 = 0，无真实 UI/流程消费方；不造空壳调用）：`groupDurationMs`、`ARTIFACT_BYTE_THRESHOLD`、`patchMcpServer`、`getProviderCapabilities`、`planRsiDomain`、`refreshSessionSummary`、`selectMessageCalls`、`isTerminal`（连带清未用类型导入 `ToolCallStatus`） | `cd client && npm test` **88 文件 510 tests 全绿**、typecheck exit 0；四闸 6/6、无越线、0 违规、8/8；A4 真扫 `clientDeadExports.dead` = **[]（8 → 0）** |
| A2 | `61e59d1` | 仅库内 5 + 零引用 1 复核：**全部为测试判据支撑，归档说明保留、零代码改动**（说明性空提交）：3 个 `cross-generation-*.fixture.ts` 仅被同目录 `*.test.ts` 引用且文件头已注「测试共用夹具」；`process-death-config.ts` / `process-death-verdict.ts` 仅被 `tests/self-upgrade/*.test.ts` 与 `server/candidates/process-death-verdict.guard.candidate.ts` 引用、无运行时调用方（接 `process-tree` 属行为变更另立单）；`phase-criteria.ts` 零 import 是设计约束（不导出符号，由 `phase-criteria-h5.test.ts` 读文本核验） | 全仓引用实查（grep import/路径）；A4 真扫 `wiring.testOnly` 5 / `zeroRef` 1 名单与 R148-T2 一致；账本已标「测试基础设施（归档），不计产品能力欠账」 |
| A3 | `f9807f1` | 未引用端点 20 逐条复核：**20/20 判「后端外部面（无前端消费方）」保留，无裁撤、不硬塞 client 调用**；`CAPABILITY-LEDGER.md` 末尾追加复核表（旧 §7 保留） | 依据：checkpoints 管理面 2（`managementGuard` + 确认头；UI 主路径走 `runs/:runId/rollback`）、rsi-apply 2（`pushGuard`，RSI 后台/运维）、proposals/generation-diff/reflection/failed-runs 5（Minis 推送/查询 + RSI 观测）、scheduler 3（含真实运维脚本 `server/scripts/rsi-async-trigger.ts` 消费 `trigger-async`）、contract/decisions 2（看板/一致性脚本）、runs 2（RunState 运维自查面，UI 走 SSE）、sandbox-grants 3（管理面；decision 经 `SandboxGrantBar.tsx:27` 模板字面量真实调用，属静态扫描近似漏计）、skills DELETE 1（管理 API，UI 只读）。`check-ledger.mjs` PASS 8/8 |
| A4 | `dc961bb` | 真跑 `npm run ledger:scan -- --json`（`2027-01-02T03:43:12.450Z`）；`CAPABILITY-LEDGER.md` append 真扫段（旧段保留不改）；重算 `h2-capability-refresh` 等五本派生 | 工具 **30** 注册/29 文件（未注册 0）；路由 **24/24**；调度器 **8**；CLI **127**/引用 46；接线巡检 **543** 文件 → 仅库内 **5**、零引用 **1**；HTTP 端点 **94 / 引用 72 / 未引用 22**（A1 删 2 个死客户端包装后 `GET /providers/capabilities` 与 `POST /sessions/:id/summary` 新增未引用，均判后端外部面）；死导出扫描 1386 → **3 条全 protected**（`baseline-audit.writeAuditLog` / `cross-generation-adversarial.RISK_LEVEL_JUSTIFICATION` / `generation-diff.build.SHELL_WRITE_COMMANDS`）；类方法级 129/零引用 0；**客户端死导出 166 文件 / 342 导出 → 0**。**H2 终判：未达** —— 余项 = 3 条受保护死导出（不可删）+ 仅库内 5/零引用 1（测试基础设施已归档说明）+ 未引用端点 22（后端外部面保留）；不写达标 |

## 2. H1–H5 终态（按实测，不伪造）

| 门 | 终判 | 实测读数 / 证据 |
|---|---|---|
| H1 | **未达标** | spec §12 七步通过、第 7 步 calc 最小闭环 UNEXEC（无可用上游 Key）；`e2e.sh` 22 PASS / 1 FAIL（Playwright 缺浏览器，环境红）；Edge 补测 4 passed / 1 skipped / 1 failed（缺 win32 像素基线，环境红）。见 `docs/review/r149-h1-e2e.md` |
| H2 | **未达** | 真扫：客户端死导出 8 → 0；仍有死导出 3（protected）+ 仅库内 5 / 零引用 1（测试基础设施归档）+ 未引用端点 22（后端外部面）。见本账本 A4 真扫段与 `docs/review/h2-capability-refresh.md` |
| H3 | **未达**（沿用既有读数） | `docs/review/manual-todo-review.md` 照抄既有读数「H1、H5 UNEXEC / H2、H3 未达」；本轮未触及缺陷池 / `gene-pool.md`，未改状态、未编造读数 |
| H4 | **达标**（既有读数；本轮已跑定向套件全绿） | client `npm test` 88 文件 510 tests 全绿（exit 0）；C2 judge scope 21 文件 247 tests 全绿；`judge-coverage.test.ts` 5/5；B3 定向 62 + 28 tests、B4 507 tests、B5 510 tests 全绿。**全量 `server npm run test:acceptance` 本轮未重跑 → UNEXEC**（见 §6） |
| H5 | **未达标** | 判据塔行覆盖率 86.55% < 95%（908/1049，差 8.45pp，缺口 11 文件）；H5 六环节官方载体静态 6/6（判据+smoke 文件存在，`phase-criteria-h5.test.ts` 绿），smoke 用例实跑 UNEXEC。见 `docs/review/judge-coverage.md` |

## 3. BLK-01～08 复核（`check-blocked-register --check` PASS：8 条 · blocked 6 / recovered 2）

本轮未触发任何 blocked 项的恢复条件，**未恢复项保持 blocked、不预填**：

| 编号 | 类型 | 现状 | 复核说明 |
|---|---|---|---|
| BLK-01 | permission | blocked | 需用户授权 push 创建 Release / 从零演示；本轮不 push、未动 |
| BLK-02 | target_missing | blocked | 引擎侧靶区仍不在工作根；未迁入 |
| BLK-03 | not_yet_due | blocked | 最早到期 2027-01-08，今日 2027-01-02 未到期 |
| BLK-04 | local_config | blocked | 本机 `server/.env` TRIAL_BASE_URL 未改，`check:config` 仍不一致；未预填恢复 |
| BLK-05 | network | blocked | 代理 502 + 用户未授权 push；本轮全程不 push，本地领先 origin/main 继续累积（58 → 59 笔） |
| BLK-06 | external_value | blocked | 外部使用方=0（仅本人）；无真实外部读数，不预填 |
| BLK-07 | target_missing | recovered（2027-01-01） | `group/group` 恢复后复算 HTTP 200 · tools stop（既有读数，原样保留） |
| BLK-08 | network | recovered（2027-01-02） | 2027-01-02 03:29 agent 形态探针 HTTP 200 · 5.15s（既有读数，原样保留） |

## 4. §0.5 外部价值三问（每单一组：谁用 / 30 天调用次数 / 替代成本）

| 单 | 谁用 | 30 天调用次数 | 替代成本 |
|---|---|---|---|
| B1 | 仅本人（RSI 变更单数据维护） | 无观测 | 低（不拆则 870 行靠豁免，账本维护成本上升） |
| B2 | 仅本人（作者任务 CLI 维护） | 无观测 | 低（不拆则 852 行超 300 线） |
| B3 | 仅本人（RSI 内核维护） | 无观测 | 低（不拆则 832 行超 300 线） |
| B4 | 仅本人（前端类型维护） | 无观测 | 低（不拆则 800 行超 300 线） |
| B5 | 仅本人（RSI 看板维护） | 无观测 | 低（不拆则 765 行超 300 线） |
| C1 | 仅本人（发布前端到端自检） | 无观测 | 低（可手工重启逐条 curl，但无留痕报告） |
| C2 | 仅本人（H5 覆盖率自检） | 无观测 | 低（可手跑 vitest coverage，但无复算脚本/报告） |
| A1 | 仅本人（前端代码维护） | 无观测 | 零（删死导出，无替代） |
| A2 | 仅本人（测试判据维护） | 无观测 | 零（无行为改动，仅归档说明） |
| A3 | 仅本人（运维面登记；既有运维脚本消费端点不变） | 无观测 | 零（账本登记，无替代成本） |
| A4 | 仅本人（账本自检） | 无观测 | 零（已有 `ledger:scan` / `h2-capability-refresh` 脚本） |

## 5. 四闸与五本派生 `--check` 真读数（收口时实跑，Node24）

- 四闸：`check-value.mjs` **PASS 6/6**（SKIP/INFO/WARN 3 项不影响）；`check-file-size.mjs` **PASS 行数棘轮无越线**；`check-code-shape.mjs` **PASS 违规 0**（扫描文件 712 / 基线条目 215）；`check-change-forms.mjs --base=7bcffce` **PASS 8/8**。
- 五本派生（`--today=2027-01-02` 重算后 `--check`）：
  - `demand-snapshot.mjs --check` → **PASS**：2116 文件 / 267595 行 · open 5 · 停滞 1 天；
  - `demand-refresh.mjs --check` → **PASS**：核销候选 0 / 新增草案 2 / 账本漂移 0 天；
  - `code-debt-snapshot.mjs --check` → **PASS**：超 300 行 89 个 / 0 个新增越线 / 2116 文件 267595 行；
  - `h2-capability-refresh.mjs --check` → **PASS**：工具 30 / 路由 24/24 / 核销成立 9 条（H2 未达读数：仅库内 5 / 零引用 1 / 未引用端点 22 / 死导出 3+0）；
  - `manual-todo-review.mjs --check` → **PASS**：核销候选确认 0/0 · 草案 2 · H1–H5 不伪造（H4 达标 / H1、H5 UNEXEC / H2、H3 未达）。
- 附带：`check-ledger.mjs` PASS 8/8；`scripts/judge-coverage.mjs --check` 3/3 PASS；`check-blocked-register.mjs --check` PASS（8 条 · blocked 6 / recovered 2）。

## 6. UNEXEC / SKIP 清单（如实登记，不写成通过）

- **B2 `runProbe` 未抽取**：实查为 `authorPrompt` 模板字符串内的示例文本而非顶层函数，无此可抽取对象（非 UNEXEC/SKIP 失败，属任务书清单校正）。
- **C1 spec §12 第 7 步 UNEXEC**：calc 工具最小闭环需可用上游 Key；未使用 `server/.env` 占位 Key、未发外部计费请求。
- **C1 Playwright 环境红**：`e2e.sh` 唯一 FAIL 为缺 chromium headless shell 二进制；Edge 补测 1 FAIL 为仓库只有 linux 视觉基线、缺 win32 基线文件；两条均为环境红，未放宽断言、未把截图入库。
- **C2 H5 未达标 + smoke 实跑 UNEXEC**：行覆盖率 86.55% < 95%，只写未达标并列出缺口文件/未覆盖行；六环节 smoke 仅验证官方载体声明与文件存在，未在本轮执行 smoke 用例（scope 仅 judge 相关 21 文件）；报告中 `phase-criteria.ts` 0% 行覆盖因其为不导出的数据文件（被测试读文本），非死代码。
- **A2 无删除**：6 条「仅库内 5 + 零引用 1」均实查为测试判据支撑（3 fixture + 2 process-death 纯函数 + 1 H5 清单载体），归档说明保留，不计产品能力欠账；未接运行时（接 `process-tree` 属行为变更，另立单）。
- **A3 无裁撤**：20 条未引用端点全部判后端外部面保留（其中 `POST /sandbox-grants/:id/decision` 实为 UI 模板字面量调用的静态扫描漏计）；A1 后新增未引用 2 条（`GET /providers/capabilities`、`POST /sessions/:id/summary`）同样判后端外部面。
- **H2 未达标余项**：3 条受保护死导出不可删；仅库内 5 / 零引用 1 与未引用端点 22 保留并说明；不写达标。
- **全量 `server npm run test:acceptance` 本轮未重跑（UNEXEC）**：本轮按单跑定向/受影响调用方测试（B3 62+28 tests、C2 21 文件 247 tests、judge-coverage 5 tests）与 client `npm test` 88 文件 510 tests，全绿；未跑全量回归不冒充全量通过。
- **无 SKIP 单**：B1–B5 / C1–C2 / A1–A4 全部执行并落提交。

R149 落地汇总（已完成 / UNEXEC 清单）：B1–B5、C1–C2、A1–A4 全部落地并提交（18 笔 + 本收口提交）；H1 未达标（第 7 步 UNEXEC + Playwright 环境红）、H2 未达（3 protected 死导出 + 测试基础设施 6 + 后端外部面 22 保留）、H3 未达（沿用既有读数）、H4 达标（既有读数 + 本轮定向全绿，全量 server acceptance UNEXEC）、H5 未达标（86.55% < 95%，smoke 实跑 UNEXEC）；BLK-01～06 保持 blocked 未预填、BLK-07/08 既有 recovered。

## 7. M2 独立复核补记（2027-01-02 12:10，守护方）

- 独立复跑：四闸 `value 6/6` / `size 无越线` / `shape 0 违规` / `forms 8/8`；`check-version-ssot 6/6`；五本派生 + `judge-coverage --check` + `check-ledger 8/8` + `blocked-register` + `manual-drift` + `defects 10/10` + `deferred-queue` 全 PASS。
- M2 修复两笔：`ed815ad`（C1 报告 `r149-h1-e2e.md` 第 111 行引 health JSON 含 `"version":"2.88.8"` 字面量触发 `check-version-ssot` V1 手写定义点漂移 → 引文脱敏，不改版本号）；`113e6e4`（全量 server 验收暴露的两处 R149 回归：B4 拆 `types/index.ts` 后 `check-api-contract` 找不到 `AgentSSEEventType` → `api-contract-syntax.mjs::readSseClientType` 按 `index.ts`→`types/*.ts` 解析；A1 清零客户端死导出后 `scan-capabilities-client-exports` 判据② `dead>0` 断言失效 → 改断言目标状态 `dead=[]`，`attribution=human`；附派生重算）。
- 全量 `cd server && npm run test:acceptance`（M2 实跑）：测试 **570/572 文件通过，4040 passed / 3 failed / 2 skipped**；3 条失败全部是 **BASE `7bcffce` 即已存在的既有红**（`check-review-independence*.test.ts`：v2.88.8 CHANGELOG 独立性声明不合规 + 测试写死 30 轮/4 权限面；`git worktree` @BASE 复现同样 R3/R4 FAIL，R149 未改 `CHANGELOG.md` 与 `docs/review/d2`）。`check:suite-floor` 在本机环境 UNEXEC（`krsi.exe` 未构建，`KRSI_BIN_PATH` 未设）；`check:task-metadata` / `check:tool-contract` / `check:runtime-view` / `check:terminal-returns` / `check:self-upgrade-staged` 均 OK。
- 收口后读取：2116 文件 / **267606 行**；超 300 行 **89 个 / 0 新增越线**；本地 `main` 领先 `origin/main` 61 笔（未 push）。
