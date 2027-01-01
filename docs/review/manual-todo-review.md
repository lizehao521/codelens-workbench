# 人工待办复核（只读派生 · 待人工确认）

> 口径日期 today=2027-01-02 · 复算命令 `node scripts/manual-todo-review.mjs --check` · attribution=human。
> 只读派生：**不自动改写 `gaps.jsonl`、`CAPABILITY-LEDGER.md`、`defects.jsonl`、`blocked-register.md`**（writes=[]）；
> 所有结论均为待人工确认的建议，未执行项写 UNEXEC，不伪造；只出拆分建议，**不实际重构、不抬 `scripts/file-size-baseline.json` 的 ceiling**。

## ① 来源账本读数（只读引用，五本账本/报告）

| 来源 | 真实读数 |
|---|---|
| `docs/review/demand-snapshot.md` | 代码文件 2066 / 265556 行；gaps 15（open 12 / 停滞 13 天）；blocked 6 / deferred 44 |
| `docs/review/demand-refresh-proposal.md` | 核销候选 9 条 / 新增草案 3 条 / 账本漂移 9 天 |
| `docs/review/h2-capability-refresh.md` | 工具 30 注册 / 路由 24/24 / 端点 94（未引用 20）/ 死导出 3+8；定向 vitest 27/27 |
| `docs/review/code-debt-snapshot.md` | 超 300 行 93 个（baseline 94 条）/ 新增越线 0 / 最大 1542 行 |
| `docs/review/blocked-register.md` | 8 条（blocked 6 / recovered 2）；`check-blocked-register --check` PASS |

## ② R144 九条核销候选 + 三条新增草案逐条复核

### 2.1 核销候选（9 条，逐条给结论与证据定位）

| gap_id | area | 结论 | 证据定位（判据文件 · 命令 · 读数） | 动作 |
|---|---|---|---|---|
| GAP-02 | policy | 确认 | 判据文件 server/tests/policy-empty-spin-gate.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/policy-empty-spin-gate.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-04 | iteration | 确认 | 判据文件 server/tests/scripts/deferred-queue.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-05 | judge | 确认 | 判据文件 server/tests/scripts/check-target-preflight.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/check-target-preflight.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-07 | observability | 确认 | 判据文件 server/tests/rsi-reflection-controller.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-08 | observability | 确认 | 判据文件 server/tests/rsi-reflection-controller.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-10 | observability | 确认 | 判据文件 server/tests/rsi-reflection-controller.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-11 | observability | 确认 | 判据文件 server/tests/rsi-reflection-controller.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/rsi-reflection-controller.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-13 | iteration | 确认 | 判据文件 server/tests/scripts/deferred-queue.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |
| GAP-14 | iteration | 确认 | 判据文件 server/tests/scripts/deferred-queue.test.ts（存在）；命令 cd server && node node_modules/vitest/vitest.mjs run tests/scripts/deferred-queue.test.ts --reporter=json；读数 定向 vitest 27/27 绿（h2 证据成立） | 待人工确认后核销（不自动写 gaps.jsonl） |

汇总：确认 9 / 驳回 0 / 需补证据 0（共 9 条；均待人工确认，不自动写入 gaps.jsonl）。

### 2.2 新增草案（3 条，逐条给结论与证据定位）

| 草案 id | 结论 | 证据定位（判据/账本 · 命令 · 读数） | 动作 |
|---|---|---|---|
| BLK-01 | 确认 | blocked-register 现存 BLK-01（类型 permission，状态 blocked）；复检命令 `node scripts/check-blocked-register.mjs --check`；读数 8 条登记 PASS | 待人工确认（不自动写 gaps.jsonl / CAPABILITY-LEDGER.md） |
| BLK-02 | 确认 | blocked-register 现存 BLK-02（类型 target_missing，状态 blocked）；复检命令 `node scripts/check-blocked-register.mjs --check`；读数 8 条登记 PASS | 待人工确认（不自动写 gaps.jsonl / CAPABILITY-LEDGER.md） |
| LEDGER-DRIFT | 确认 | CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 9 天；复检命令 `npm run ledger:scan -- --json`；读数 漂移 9 天（未跑新扫描，不伪造） | 待人工确认（不自动写 gaps.jsonl / CAPABILITY-LEDGER.md） |

汇总：确认 3 / 驳回 0 / 需补证据 0（共 3 条；均待人工确认，不自动落账）。

## ③ 超 300 行存量 top 5 拆分建议（只出建议，不实际重构）

来源：`docs/review/code-debt-snapshot.md`（超 300 行 93 个 / 新增越线 0）；按行数降序取 top 5。
**本报告不修改任何源码、不抬 ceiling、不重构存量**；是否立项拆分须人工确认，并按重构单纪律另立 characterization 基线。

| 路径 | 行数 / ceiling | 拟拆分边界（行号区间 → 新文件） | 依赖/导入影响 | check:file-size 风险 | 净增估算 |
|---|---:|---|---|---|---|
| server/src/services/agent/agent-loop.service.ts | 1542 / 1543 | L823–L1043（executeToolRound（私有方法），221 行）→ `server/src/services/agent/agent-loop-tool-round.ts` | 主文件 import 1 个新 helper；新模块只 import 类型/工具函数，以显式 context 传入 this.deps/LoopState（禁止反向 import 主文件成环）；约 35 处引用（含 agent-loop-e2e 测试）需回归。 | 中：新模块 221 行正文（含模块头约 235 行 ≤300）；主文件 1542→1322 行 ≤1543 ceiling；check:file-size 低风险，私态抽取需 characterization 基线。 | 约 +15～+25 行（模块头/import/export；主文件净减约 220 行） |
| server/src/services/eval/suites.ts | 1038 / 1039 | L250–L412（job_queue 套件项，163 行）→ `server/src/services/eval/eval-suite-job-queue.ts`；L630–L915（bank_ledger 套件项，286 行）→ `server/src/services/eval/eval-suite-bank-ledger.ts` | 纯数据项：新模块仅 import type { EvalSuite } from './suites.js'（type-only 无运行时环）；EVAL_SUITES 按原顺序 spread 聚合，findSuite/allSuites 导出不变。 | 低：新模块 163 行 / 286 行正文均 ≤300（后者含 import/export 约 292 行，余量紧但合规）；主文件 1038→711 行 ≤1039 ceiling。 | 约 +10～+16 行（两个模块头与主文件聚合 import） |
| server/scripts/self-upgrade-loop.ts | 1010 / 1011 | L144–L397（quoteArg / run / fenceArgs / diagnose / ledger / parseFence / readLedger / upgradedSet，254 行）→ `server/scripts/lib/self-upgrade-loop.helpers.ts` | helper 移入新模块：child_process/fs 及 lib/* 依赖随迁；ROOT/LEDGER/TASKS_FILE 等顶层常量改参数传入或抽 config 模块（主脚本顶层有 main() 副作用，禁止反向 import）；保留 loadPriorDiagnosis re-export。 | 中：新模块 254 行正文（含头约 265 行 ≤300）；主文件 1010→756 行 ≤1011 ceiling；需回归 self-upgrade 相关测试与 CLI 启动。 | 约 +15～+25 行（import/export 拆分） |
| server/scripts/task-self-upgrade.ts | 936 / 937 | L124–L356（buildTask / buildCodeCheckTask / buildCodeCheckFixTask，233 行）→ `server/scripts/lib/task-builders-codecheck.ts`；L357–L587（buildCodeCheckColumnTask / buildFsReplaceTask / buildFsReplaceFixTask / buildTestRunScaffoldTask，231 行）→ `server/scripts/lib/task-builders-fs.ts` | 纯字符串构造器：TARGET 常量以参数传入；main 侧 import 两个 builder，输出文本逐字保持；无 fs/http 依赖迁入。 | 低：新模块 233 行 / 231 行正文（含头约 240 行 ≤300）；主文件 936→472 行 ≤937 ceiling。 | 约 +20～+30 行（两模块 import/export 与调用参数） |
| server/src/services/tx/checkpoint.service.ts | 914 / 915 | L717–L913（collectCandidates / isSafeDir / pushDirOrSkip / walk / resolveSafeSource，197 行）→ `server/src/services/tx/checkpoint-walk.ts` | fs/promises、path、Dirent/Stats 与 bump/toPosix/CheckpointPathError/SKIP_DIR_NAMES 等依赖迁入新模块；this.blobRoot 改显式参数；CheckpointService 保留同名委托以零行为变化。 | 中：新模块 197 行正文（含头约 210 行 ≤300）；主文件 914→717 行 ≤915 ceiling；路径越界/软链判定安全语义须基线对照（checkpoint.service.test.ts 572 行）。 | 约 +15～+25 行（模块头/import/委托签名） |

复核：top 5 原文行数 1542 / 1038 / 1010 / 936 / 914；拟拆新模块正文均 ≤300 行 = 是（含模块头/import 后仍需重跑 `node scripts/check-file-size.mjs`）；`refactorApplied=false`。

## ④ H1–H5 收敛门槛与能力账本刷新复核

### 4.1 CAPABILITY-LEDGER 与 H2 真扫对比（不伪造新扫描）

CAPABILITY-LEDGER 最近扫描 2026-12-24，距 2027-01-02 漂移 **9 天**；复检命令 `npm run ledger:scan -- --json`（未跑新扫描，不改历史行）。

| 维度 | 账本（2026-12-24） | 真扫（2027-01-02） | 差异 |
|---|---|---|---|
| 最近扫描 | 2026-12-24 | 2027-01-02 | 漂移 9 天 |
| 工具 | 注册 30 / 文件 29 / 未注册 0 | 注册 30 / 文件 29 / 未注册 0 | 一致 |
| 路由 | 挂载 24/24 | 挂载 24/24 | 一致 |
| 调度器 | timer 文件 8 | timer 文件 8 | 一致 |
| CLI | 74 个 / 引用 27 | 122 个 / 引用 46 | CLI 数 74 → 122 (+48)；引用 27 → 46 (+19) |
| 接线巡检 | 目标 467 / 仅测试 5 / 零引用 0 | 目标 534 / 仅测试 5 / 零引用 1 | 目标 467 → 534 (+67)；零引用 0 → 1 (+1) |
| HTTP 端点 | 引用 74/94 / 未引用 20 | 引用 74/94 / 未引用 20 | 一致 |
| 死导出 | 扫描 1173 / 死导出 3 | 扫描 1364 / 死导出 3 | 扫描 1173 → 1364 (+191) |
| 类方法级 | 129 方法 / 零引用 0 | 129 方法 / 零引用 0 | 一致 |
| 客户端死导出 | 320 导出 / 零引用 25 | 339 导出 / 零引用 8 | 导出 320 → 339 (+19)；死导出 25 → 8 (-17) |

### 4.2 H1–H5 门槛（照抄既有读数，不伪造达标）

| 门 | 当前状态 | 读数/差距 | 复检命令 | 人工可确认 / 阻塞分类 |
|---|---|---|---|---|
| H1 | UNEXEC | 跑通 spec §12 八步命令并落读数 | `bash scripts/e2e.sh` + §12 命令序列 | 人工可立即复检（本单未执行：UNEXEC 不伪造） |
| H2 | 未达 | `CAPABILITY-LEDGER.md` 重新扫描并核销仅库内/未引用项 | `npm run ledger:scan -- --json` | 可由人立即刷新账本（当前未达：仅库内 5 / 零引用 1 / 未引用端点 20 / 死导出 3+8；账本 2026-12-24 漂移 9 天） |
| H3 | 未达 | `.self-upgrade/gaps.jsonl` open 项逐条核销或转 deferred | `node scripts/check-demand-necessity.mjs` | 可由人立即确认（核销候选确认 9/9 + 草案 3 条待人工落账；当前未达：open 12 / 停滞 13 天） |
| H4 | 达标 | 轮末 12 片全量 0 failed（已达标，保持） | `node .tmp-r136/runner.cjs shards <tag> 12 3` | 保持达标（本单不重跑全量回归，沿用既有读数） |
| H5 | UNEXEC | 判据塔覆盖率 ≥95% 可复算读数 | 覆盖率脚本（待立，当前 UNEXEC） | 受阻塞：覆盖率脚本待立，当前 UNEXEC（不伪造） |

### 4.3 可由人立即确认 vs 受外部条件阻塞

- **可由人立即确认**：① 核销候选确认 9/9 条（待人工写入 gaps.jsonl）；② 新增草案 3 条（待人工确认）；③ 能力账本刷新（`npm run ledger:scan -- --json`，当前漂移 9 天）；④ H1 复检（`bash scripts/e2e.sh` + spec §12）；⑤ top 5 拆分是否立项（仅建议）。
- **受外部条件阻塞**（blocked-register 未恢复，不改写状态）：BLK-01 permission / BLK-02 target_missing / BLK-03 not_yet_due / BLK-04 local_config / BLK-05 network / BLK-06 external_value；H5 受内部条件阻塞（覆盖率脚本待立，当前 UNEXEC）。

## ⑤ BLK-01～08 恢复条件复核（逐条）

| 阻塞项 | 类型 | 状态 | 恢复条件是否变化 / 核对 | 复检读数 / 日期 | 复检命令 |
|---|---|---|---|---|---|
| BLK-01 | permission | blocked | 维持 blocked（恢复条件未变） | —（未恢复，不预填） | gh release view v2.88.8 -R lizehao521/codelens-workbench |
| BLK-02 | target_missing | blocked | 维持 blocked（恢复条件未变） | —（未恢复，不预填） | git ls-files \| grep -E "check_engine\.py\|pattern-00[56]\.md\|audits/baseline\.jsonl" |
| BLK-03 | not_yet_due | blocked | 维持 blocked（恢复条件未变）；未到期（2027-01-08，还剩 6 天） | —（未恢复，不预填） | node scripts/check-defects.mjs --today=2027-01-08 --json |
| BLK-04 | local_config | blocked | 维持 blocked（恢复条件未变） | —（未恢复，不预填） | npm run check:config |
| BLK-05 | network | blocked | 维持 blocked（恢复条件未变） | —（未恢复，不预填） | git ls-remote origin HEAD |
| BLK-06 | external_value | blocked | 维持 blocked（恢复条件未变） | —（未恢复，不预填） | node scripts/check-value.mjs --project |
| BLK-07 | target_missing | recovered | 已满足（复检日期 2027-01-01，复检读数已记录） | 复检日期 2027-01-01：2027-01-01 21:37 用户恢复 group/group 后复算：`group/group` HTTP 200 · 2047ms · 18.1 tok/s · tools stop；`nvidia/qwen/qwen4-35b-a3b` HTTP 200 · 1055ms · 43.6 tok/s · tools stop（docs/review/model-baseline-20270101.md） | node scripts/model-baseline.mjs --models=<新模型id> --out=docs/review/model-baseline-20270101.md |
| BLK-08 | network | recovered | 已满足（复检日期 2027-01-02，复检读数已记录） | 复检日期 2027-01-02：2027-01-02 03:29 单次 agent 形态探针（40.9KB system + 33 tools + 流式 + include_usage）→ HTTP 200 · 5.15s · content 2 块 · `[DONE]` · prompt_tokens 11262 / completion_tokens 2；对照 03:23 34.7KB 载荷 90s 0-token | node codelens-run/round133-driver.mjs --prompt=codelens-run/demand-h2-prompt.md --model=group/group --channel=native --base=http://127.0.0.1:8080 --log=codelens-run/h2-recheck.log --answer=codelens-run/h2-recheck-answer.md --summary=codelens-run/h2-recheck-summary.json |

汇总：blocked 6 条 / recovered 2 条；recovered 合规 **2/2**（复检读数 + 日期齐备，不悬空）；`node scripts/check-blocked-register.mjs --check` PASS。

## ⑥ 只读边界与待人工动作

- `writes=[]`：未改写 `gaps.jsonl`、`CAPABILITY-LEDGER.md`、`defects.jsonl`、`blocked-register.md` 的任何历史行。
- 待人工确认：9 条核销候选与 3 条新增草案落账；CAPABILITY-LEDGER 刷新；top 5 拆分是否立重构单；H1/H5 复检与 H2/H3 核销推进。
- 不声称任何硬门槛新达标：H4 达标（既有），H1/H5 UNEXEC，H2/H3 未达。
