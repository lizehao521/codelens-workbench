# R150 收口 · 既有红修复 + H5 覆盖率 + krsi 工具链 + H1 第 7 步（2027-01-02）

- 工作根：`C:\Users\Admin\Desktop\codelens-workbench`；BASE `5a51f74`（R149 收口）；全程不 push、不 amend、不改版本号、不抬 `scripts/file-size-baseline.json` ceiling、不重建 `.self-upgrade/baseline.json`。
- 提交（`5a51f74..HEAD` 共 5 笔：4 单 + 本收口）：`bd6ee3e`(T1) · `df9d3a5`(T2) · `c12fe72`(T3) · `b3724f3`(T4) · 本文件所在提交(R150-T5 收口，含五本派生校准)。
- 运行环境：Windows；默认 node v20.20.2，vitest/coverage/e2e 用本机 Node v24.13.0（`C:\Program Files (x86)\Ecloud AI Assist\resources\node\node.exe`）；上游本机 magpie `http://127.0.0.1:3425/v1`（`group/group`，react 通道 degraded）。

## 1. 完成清单（每单提交哈希 + 实跑读数）

| 单 | 提交 | 类型 | 内容 | 实跑读数 |
|---|---|---|---|---|
| T1 既有红修复 | `bd6ee3e` | 修复 | 补 `docs/review/d2/v2.88.8.md`（五段齐全：红队身份 / 红队结论 / 蓝军结论 / 裁决 / 权限面清单；红队=独立实例 M2 会话、非生产者、只读 diff 审阅、未做动态对抗，「分数：74」；蓝军自评「分数：8.2（自评，不作背书）」；裁决 6 条含修/不改+理由；权限面清单逐文件列全 8 个）；`CHANGELOG.md` 该段声明由「无判据改动」改合规 D2 声明；同步 `server/tests/scripts/check-review-independence.test.ts` 写死读数（31 轮 / 5 个权限面轮 / 31 条声明 / rounds=31 / surfaceRounds=5 / d2Records 11 张含该轮） | `node scripts/check-review-independence.mjs` → **7/7 PASS**（R1 31 轮 / R2 5 权限面轮 / R3 / R4 / R5 11 张 / R6 11↔11）；`npx vitest run` 两测试文件（含 crlf）**11 passed**，crlf 文件无写死数字无需改 |
| T2 H5 覆盖率 | `df9d3a5` | 增强 | `scripts/judge-coverage.mjs` scope 21→25 文件（补入原漏列的模块直属测试 `tests/tool-discipline.test.ts`、`tests/tool-discipline-mutation.test.ts`、`tests/plan-admission-evidence.test.ts`；新增 `tests/judge-deep-target.test.ts`，因 `judge-deep.test.ts` 近 300 行棘轮）；`scripts/lib/judge-coverage.mjs` 报告渲染补 scope 理由句 + §4 结论按实测条件渲染；新增真实用例：`judge-evidence-run-scope.test.ts`（evidenceToolCalls exitCode join：数字透传含 0 / 字符串 / 坏 JSON / 空 preview 回落 undefined / 非 exec 无 exit_code）、`judge-insight.test.ts`（aggregateInsight deepUsage：无 deep 块 / 零 token rowsWithoutUsage / failures `{none:2}` / avgLatencyMs / byModel 降序）、`phase-criteria-h5.test.ts`（动态 import phase-criteria 零导出符号）、`rsi-suite-floor.test.ts`（evalPassRateGate 未跑→null / total=0→unexec / failing→fail 点名 / 全过→pass；readSuiteScores 缺 id 与 null 行） | Node24 `node scripts/judge-coverage.mjs` → 24 文件 · 行覆盖 **95.32%（1000/1049）** · 阈值 95% **达标** · Test Files 25 passed · Tests **297 passed** · H5 环节 判据 6/6 · smoke 6/6；`--check` **3/3 PASS**。未用 `v8 ignore`、未改分母 / 阈值 / 删语句。残留缺口：`deep-assessor.ts` 93/108、`replay.ts` 65/74、`judge.service.ts` 85/101 仍 <95%（整体已达标） |
| T3 krsi 工具链 | `c12fe72` | 增强 | 探测确认本机无 Go（`go version` 失败、`C:\Go` / `~/sdk/go` 不存在）；从 `https://golang.google.cn/dl/?mode=json` 得 go1.27.5，`curl.exe -L` 下载 `go1.27.5.windows-amd64.zip` 到 `%TEMP%\r150-go`（79174232 字节，sha256 `d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847` 核对 OK），`tar.exe -xf` 解压；`GO_BIN` / `GOCACHE` 均指 `%TEMP%`（仓外，工作区未落 Go 产物）；报告 `docs/review/r150-krsi-toolchain.md` | `server/` 下 `node scripts/run-krsi-conformance.mjs` → **10/10 通过 `KRSI_RESULT=PASS`**（产物 `%TEMP%\krsi.exe` 4464128 字节）；`node scripts/check-suite-floor.mjs` → **3/3 PASS，exit 0**（`check:suite-floor` 由 UNEXEC 转实跑 PASS） |
| T4 H1 第 7 步 + e2e | `b3724f3` | 修复 | 上游 agent 形态探针（33 tools 载荷 → 200，prompt 11262 / completion 2，有 token 产出）；独立端口 8093 + 独立 DB `.tmp-r150/calc.db` 真跑 `POST /api/v1/agent/stream`；`playwright install chromium`（补 `chromium-1255` / `chromium_headless_shell-1255` / `ffmpeg-1013` / `winldd-1007`）后 `E2E_PORT=8091 bash scripts/e2e.sh`；报告 `docs/review/r150-h1-e2e.md` | 第 7 步：第 1 次（普通指令）模型心算 `56088`、**无 tool_call**（如实记录）；第 2 次（显式要求调用工具）事件 `{stage:4, meta:1, delta:7, tool_call:3, tool_result:3, done:1, run_report:1}`：`tool_call(calc.evaluate, {"expression":"123 * 456"})` → `tool_result(status=success, summary:"123 * 456 = 56088", decimal:56088)` → `delta` → `done`（finishReason=aborted, toolCallCount=3, 循环中止注记）→ **通过（带循环中止注记）**，共试 2 次（上限 2）。e2e：**22 PASS / 1 FAIL**（§9 Playwright 4 passed / 1 skipped / 1 failed；唯一红=`e2e\visual-baseline.spec.ts:7` 缺 win32 像素基线 `task-input-empty.png`，环境红，不改基线不造假；R149 的缺浏览器红已消除）；跑后 8091/8092/8093/8124 无 LISTENING 残留，生成的 `client/e2e/__screenshots__/win32/` 已清理未入库 |

## 2. H1 / H5 终态（按实测，不伪造）

- **H5 判据塔覆盖率：达标** —— 95.32%（1000/1049），阈值 95%，`--check` 3/3 PASS；报告 `docs/review/judge-coverage.md` §2 读数已随之更新；缺口残留 3 文件（`deep-assessor.ts` 93/108、`replay.ts` 65/74、`judge.service.ts` 85/101），三数实为 93.52% / 87.84% / 84.16%。
- **H1 Spec §12 八步：8/8 通过（第 7 步带循环中止注记）** —— 第 1/2/3/4/5/6/8 步沿用 R149 实测通过（见 `docs/review/r149-h1-e2e.md`）；第 7 步由 R149 的 UNEXEC → **通过（带注记）**（本文件 §1 T4 行与 `docs/review/r150-h1-e2e.md` §2/§4）。
- **`e2e.sh`：22 PASS / 1 FAIL（唯一红 = win32 像素基线缺失，环境红）**，H1 未达「8 步命令全绿、退出码 0」的机械口径，如实记 H1 未全绿。
- 其余硬门槛（本轮未在范围内推进，如实沿用读数）：**H2 未达**（`h2-capability-refresh` 真扫读数：**仅库内 6 / 未引用端点 22 / 死导出 3+0 未清零**）；**H3 未达**（缺陷池未清零）；**H4**：本轮 T1/T2 新增/同步测试全绿，无本轮新红（既有红清单：win32 像素基线 1 条）。

## 3. §0.5 外部价值三问（逐单）

| 单 | 谁用 | 30 天调用次数 | 不用会怎样（替代成本） |
|---|---|---|---|
| T1 | **仅本人**（CodeLens 仓库自检流程） | **无观测**（无遥测；静态可达：scripts/check-review-independence.mjs 由仓库检查调用） | **低**：人工 `git diff` 逐轮核权限面 + 手写 D2 证据（每轮重复劳动，易漏） |
| T2 | **仅本人**（判据塔回归护栏） | **无观测**（静态可达：`scripts/judge-coverage.mjs` 产出 `docs/review/judge-coverage.md`） | **高**：约 89 行未覆盖分支靠人工审阅，后续改动无机器护栏 |
| T3 | **仅本人**（`check:suite-floor` 门禁） | **无观测**（静态可达：`server/scripts/check-suite-floor.mjs`） | **高**：无 Go 则套件地板门禁长期 UNEXEC，退出测试套件数量下限不可知 |
| T4 | **仅本人**（H1 端到端验收） | **无观测**（静态可达：`scripts/e2e.sh` + `/api/v1/agent/stream`） | **高**：手工 curl 目视核对 SSE、手工点 UI，无回归基线 |

## 4. 四闸 + 五本派生 `--check` 真读数（2027-01-02 实跑）

| 检查 | 读数 | 结果 |
|---|---|---|
| `node scripts/check-value.mjs` | V2 15 张变更单三问齐备 / V3 35 条 / V4 2 组豁免（到期 2027-01-25）/ V6 WARN 1 条历史存量（R37-C4 type=复核，不回溯打红）/ V7 / V8 PASS；V9 SKIP（未启用 `--metrics`）；V5 INFO 主动自用频次=无观测 / 维护成本=未测 / 外部使用方=0（仅本人，未声明不做对外），最大连续不达标窗口=1，未触发冻结 | **PASS 6/6**（exit 0） |
| `node scripts/check-file-size.mjs` | 1665 文件 / 1665 未超自身上限 / 0 越线（存量豁免 94 件，其中 90 实际超 300 行） | **PASS**（exit 0） |
| `node scripts/check-code-shape.mjs` | 扫描 712 文件 / 基线条目 215 / 违规 0 | **PASS**（exit 0） |
| `node scripts/check-change-forms.mjs --base=5a51f74` | F1 需求池 5 条 / F2 七列对账表 2 张 / F5 13 张回滚点合规 / F4 本次 0 src 改动 PASS；F3（0 张新单）、F6（无重构单）、F7（0 src）SKIP | **PASS 8/8**（exit 0） |
| `node scripts/demand-snapshot.mjs --today=2027-01-02 --check` | 2117 文件 / 267892 行 · open 5 · 停滞 1 天 | **PASS** |
| `node scripts/code-debt-snapshot.mjs --today=2027-01-02 --check` | 89 个超 300 行 / 0 个新增越线 / 2117 文件 267892 行 | **PASS** |
| `node scripts/demand-refresh.mjs --today=2027-01-02 --check` | 核销候选 0 / 新增草案 2 / 账本漂移 0 天 | **PASS** |
| `node scripts/h2-capability-refresh.mjs --today=2027-01-02 --check` | 工具 30 / 路由 24/24 / 核销成立 9 条（生成输出：核销成立 9/9；定向 27/27；H2 判定未达：仅库内 6 / 未引用端点 22 / 死导出 3+0） | **PASS**（需 Node24：`node:sqlite`，Node20 跑崩） |
| `node scripts/manual-todo-review.mjs --today=2027-01-02 --check` | 核销候选确认 0/0 · 草案 2 · top 5 拆分 · H1–H5 不伪造（脚本自述口径：H4 达标 / H1、H5 UNEXEC / H2、H3 未达——本脚本文字未改，H1/H5 本轮实测终态以 §2 为准） | **PASS** |
| `node scripts/check-blocked-register.mjs --check` | 8 条 · external_value 1 / local_config 1 / network 2 / not_yet_due 1 / permission 1 / target_missing 2 · blocked 6 / recovered 2 | **PASS** |
| `node scripts/check-review-independence.mjs` | 逐轮读数含补记段；7/7 | **PASS** |
| `node scripts/check-version-ssot.mjs` | 六项 PASS（SSOT=package.version，未改） | **PASS** |
| Node24 `scripts/judge-coverage.mjs --check` | 覆盖率读数一致（24 文件 · 95.32% · 达标）/ 阈值一致 / 报告逐字节一致 | **PASS 3/3** |

## 5. BLK 复核

- `docs/review/blocked-register.md` 未新增条目：T3 便携 Go 下载 / 校验 / 构建 / 实跑全部成功（非阻塞）；T4 第 7 步第 2 次达到期望序列（非 404/429/0-token 空转，未触发 blocked 追加）；e2e 唯一红为 win32 像素基线缺失（环境红，R149 已记录口径，不改基线）。
- `check-blocked-register --check` PASS（8 条，blocked 6 / recovered 2）。
- 既有 BLK 状态未变动，本轮无 BLK 新增 / 无 BLK 关闭。

## 6. UNEXEC / SKIP 清单

- **UNEXEC（本轮新增）：无** —— T1–T4 全部实际执行并留痕（T1 闸+vitest、T2 覆盖率实跑、T3 构建+实跑、T4 探针+第 7 步+e2e）。
- **SKIP**：`check-value` V9（未传 `--metrics`）；`check-change-forms` F3（base 后 0 张新单）/ F6（无重构单）/ F7（0 src 改动）；e2e Playwright 1 skipped（既有 skip）。
- **环境红（非 UNEXEC）**：`e2e.sh` 唯一 FAIL = `visual-baseline.spec.ts` win32 像素基线缺失；不影响 §12 第 1–8 步读数，按约定不改基线。
- **口径注记**：`docs/review/r150-h1-e2e.md` 中第 7 步「通过」带循环中止注记（上游模型重复发同一 tool_call 触发循环闸，`finishReason=aborted`），不写成无条件全绿。

## 7. R150 落地汇总

- 四单全部提交：`bd6ee3e`(T1) · `df9d3a5`(T2) · `c12fe72`(T3) · `b3724f3`(T4)；T5 收口（本文件 + 五本派生校准）为末笔独立提交；五本派生 `--check` 全 PASS、四闸全 PASS、`check-blocked-register` / `check-review-independence` / `check-version-ssot` / `judge-coverage --check` 全 PASS。
- H5：**95.32%（1000/1049）达标**；H1：**八步 8/8 通过（第 7 步带循环中止注记；e2e 22 PASS / 1 FAIL = win32 像素基线环境红）**，H1 机械全绿仍未达（如实）；H2/H3 未达（沿用）。
- 全程未 push、未 amend、未改版本号、未抬 file-size ceiling、未重建 `.self-upgrade/baseline.json`、未改松断言；`attribution=human` 已写进每单提交说明。
- **R150 落地汇总：T1 补 D2 7/7 PASS（11 passed）· T2 H5 86.55%→95.32% 达标（297 passed）· T3 krsi 10/10 + suite-floor 3/3 exit 0 · T4 第 7 步 calc 闭环通过（带注记）+ e2e 22 PASS/1 FAIL（环境红）· T5 收口报告已落盘，派生与四闸全 PASS。**

## 8. M2 独立复核补记（2027-01-02 13:26，守护方）

- 独立复跑（HEAD `5d629fd` + 本节工作树改动）：四闸 `change-forms 8/8` / `value 6/6` / `file-size PASS` / `code-shape PASS`；`version-ssot 6/6`、`manual-drift PASS`、`defects 10/10`、`ledger 8/8`、`review-independence 7/7`（R3/R4 已闭）、`deferred-queue PASS`、`blocked-register PASS`；六本派生 `--check` 全 PASS。
- 全量 `cd server && npm run test:acceptance`（M2 实跑）：`typecheck` 通过；`test:unit` **573/573 文件全绿**（R149 遗留的 3 条 review-independence 红已闭）；`test:integration` 11 文件 / 22 测试红，逐条归因后**全部为环境红或陈旧尺子，非 R150 引入**：
  - ① 本机沙箱 safe-delete 批量确认守卫（`rm`/`rmSync` 清理临时目录被 shim 拦：`count 50/52 > threshold 50`，涉及 fs-write/fs-list/fs-read/probe-selftest 等）——宿主机 shim 行为，非代码红。
  - ② 宿主环境 `HTTPS_PROXY=127.0.0.1:56298` 泄漏进 `test.run` 环境隔离夹具（C8/probe D），并因失败残留 `.mode-env/.mode-fail/.mode-slow` marker 级联到 probe 夹具；`env -u HTTPS_PROXY -u HTTP_PROXY` 后 `file-size-ratchet / test-run / test-run-scaffold / probe` 四文件 **56/56 通过**；残留 marker 已清。
  - ③ `scripts/file-size-baseline.json` 留 4 条 R149 拆分后的陈旧豁免（`RsiDashboardModal.tsx` 81 行 ceiling 765、`client/src/types/index.ts` 20/800、`scripts/lib/mutations.mjs` 35/870、`server/scripts/author-task.ts` 261/853）→ 棘轮对账测试红。**M2 已删除这 4 条（收紧，非放宽；entries 94→90，attribution=human）**，`file-size-ratchet.test.ts` 33/33 转绿，`check-file-size` 仍 PASS。
- M2 派生校准：`manual-todo-review.md` 按依赖顺序（先 `h2-capability-refresh` 再 `manual-todo-review`）重生成——T5 在 h2 重算前生成导致 `仅测试 5 / 零引用 1` 落后于真扫 `仅测试 6 / 零引用 0`；`code-debt-snapshot.md` 同步 baseline 条数 94→90。
- 遗留观察（不属 R150 引入，未改）：`test.run` 的子进程环境清洗未覆盖 `HTTPS_PROXY`（C8 用例建议把 HTTPS_PROXY 纳入剥离名单）；`tests/self-upgrade/file-size-ratchet.test.ts` 内留有 `[TEST DEBUG]` 调试输出；integration 阶段的 safe-delete shim 拦截在宿主关闭守卫后可复跑。
