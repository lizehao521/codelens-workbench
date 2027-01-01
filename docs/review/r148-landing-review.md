# R148 人工待办落地收口记录（基于 R147-C1 复核结论 · 人工已确认）

> 日期：2027-01-02 · BASE `3f6a893` · 口径：WIP=1、单不绿不开下一单、每步独立提交（主提交 + 校准提交）、全程不 push、append-only 账本不改写历史行。
> 本文件为 R148 收口记录（T4），不替代 `docs/review/manual-todo-review.md`（只读派生，随五本派生一并重算）。

## 一、T1–T3 完成清单

| 任务 | 提交（主 / 校准） | 结果与实测读数 |
|---|---|---|
| T1 · 9 条核销 + 3 条草案 append-only 落账 | `03a1d0b` / `ca53a4a` | `.self-upgrade/gaps.jsonl` 15→27 行（+12：GAP-02/04/05/07/08/10/11/13/14 共 9 条 `status=resolved` 核销行 + BLK-01、BLK-02、LEDGER-DRIFT 3 条 `kind=draft` 草案行）；新增 `foldGapRecords` 同 id 后写覆盖；`check-demand-necessity --today=2027-01-02` → gaps 18（open 6）\| blocked 6 \| deferred 44；`demand-snapshot` / `demand-refresh` `--check` PASS。 |
| T2 · H2 能力账本真扫刷新 | `2a1b3d7` / `0b0cdd7` | 真跑 `npm run ledger:scan -- --json`；`CAPABILITY-LEDGER.md` 文末追加 2027-01-02 真扫段（2026-12-24 历史段保留不改写）；追加 1 行 LEDGER-DRIFT resolved（gaps.jsonl → 28 行）。真扫读数：工具 30 注册 / 29 文件 / 未注册 0；路由 24/24；调度器 timer 8；CLI 122 / 引用 46；接线巡检目标 534 / 仅测试 5 / 零引用 1；端点 94 / 引用 74 / 未引用 20；死导出扫描 1364 / 死导出 3；类方法 129 / 零引用 0；客户端 339 / 死导出 8。对照 2026-12-24：CLI 74→122、接线 467→534、客户端死导出 25→8、账本漂移 9 天→0 天；H2 判定**未达**（不伪造达标）。 |
| T3-C1 · `server/src/services/eval/suites.ts` | `378b43b` / `0348bb6` | 1038→593 行；抽出 `eval-suite-job-queue.ts`（171 行，`JOB_QUEUE_SUITE`）、`eval-suite-bank-ledger.ts`（294 行，`BANK_LEDGER_SUITE`）；15 套件顺序与 `evalSetFingerprint b3eb02898bc2c9e9` 前后一致；新增 `server/tests/eval-suite-split-wiring.test.ts`（3 例）；定向 6 文件 39 tests 全绿。 |
| T3-C2 · `server/scripts/task-self-upgrade.ts` | `0248238` / `86881b0` | 936→482 行；抽出 `server/scripts/lib/task-builders-codecheck.ts`（234 行）、`task-builders-fs.ts`（239 行）；7 构造器输出 sha 逐字节一致；新增 `server/tests/scripts/task-builders-split-wiring.test.ts`（3 例）。 |
| T3-C3 · `server/src/services/agent/agent-loop.service.ts` | `2047920` / `4f1b6d8` | 1542→1332 行；抽出 `agent-loop-tool-round.ts`（284 行，导出 `executeToolRound` / `ToolRoundParams` / `ToolRoundHost`；主服务保留同名私有 wrapper）；`code-shape` 三项 0 违规；新增 `server/tests/agent-loop-tool-round-split-wiring.test.ts`（2 例）；3 个既有静态测试适配（`attribution=human`，未放宽断言）；定向 13 文件 71 tests 全绿，另跑 14 静态守护测试 153 passed。 |
| T3-C4 · `server/scripts/self-upgrade-loop.ts` | `700ab2f` / `98af0e1` | 1010→763 行；抽出 `server/scripts/lib/self-upgrade-loop.helpers.ts`（271 行；`initLoopHelperPaths` 注入运行期路径）；新增 `server/tests/scripts/self-upgrade-loop-helpers-split-wiring.test.ts`（5 例）；2 个既有测试适配；8 文件 106 tests 全绿。附注：`reissue-diagnosis.test.ts` 顶层 import 主脚本触发 1 条 aborted/UPSTREAM_UNREACHABLE 账本记录，按 append-only 原样保留随校准提交。 |
| T3-C5 · `server/src/services/tx/checkpoint.service.ts` | `45d89d0` / `9b74587` | 914→704 行；抽出 `server/src/services/tx/checkpoint-walk.ts`（252 行，导出 `collectCandidates`，内含纯函数 helper 拆分使新文件 `code-shape` 三项 0 违规）；新增 `server/tests/checkpoint-walk-split-wiring.test.ts`（4 例：静态接线 + 显式文件/目录展开 + 全量遍历跳过 hidden-dir/skipped-dir/blob-dir + 缺失记 missing）；`tsc --noEmit` 0 错；checkpoint 相关 11 文件回归与基线一致（10 通过 / 1 失败，101 passed / 5 failed，5 条均为本机 Windows symlink EBADF 环境既有红）；`check-change-forms --base=3f6a893` PASS 8/8。 |

T3 拆分后回滚点分别为各主提交的直接父提交；全程**未抬** `scripts/file-size-baseline.json` ceiling、**未重建** `.self-upgrade/baseline.json`、**未改松**任何断言。

## 二、H1–H5 终态（按实测，不伪造）

| 门 | 终态 | 读数 / 证据 | 复检命令 |
|---|---|---|---|
| H1 | **UNEXEC** | 本轮未执行 `bash scripts/e2e.sh` 与 spec §12 八步命令序列（Windows 环境 + 任务书未授权真跑端到端）；不伪造退出码与产出 | `bash scripts/e2e.sh` + `docs/agent/spec.md §12` 命令序列 |
| H2 | **未达** | 2027-01-02 真扫（拆分会话后最新一次重算读数）：工具 30/29/未注册 0；路由 24/24；调度器 8；CLI 122/引用 46；接线巡检目标 538 / 仅测试 5 / 零引用 1；端点 94/引用 74/未引用 20；死导出扫描 1368/死导出 3；类方法 129/零引用 0；客户端 339/死导出 8。仅库内 5 / 零引用 1 / 未引用端点 20 / 死导出 3+8 未清零；T1–T3 只落账/拆文件，未改能力接线。 | `npm run ledger:scan -- --json`；`node scripts/h2-capability-refresh.mjs --today=2027-01-02` |
| H3 | **未达** | `node scripts/check-demand-necessity.mjs --today=2027-01-02` → gaps 18（open 5：GAP-01/03/06 + BLK-01/BLK-02 草案）\| blocked 6 \| deferred 44 \| 停滞 1 天；T1 已核销 9 条 + T2 核销 LEDGER-DRIFT，open 6→5。 | `node scripts/check-demand-necessity.mjs --today=2027-01-02` |
| H4 | **达标**（沿用既有读数） | 既有轮末 12 片全量 0 failed 读数保持；R148 每单均跑定向回归并与基线一致（C5 的 5 条失败为本机 Windows symlink EBADF 既有环境红，基线同）；R148 未重跑全量回归。 | 既有全量 runner；各单定向 vitest |
| H5 | **UNEXEC** | 判据塔覆盖率 ≥95% 的覆盖率脚本待立，未执行、无机器可读产出。 | 覆盖率脚本（待立） |

账本对照说明：`CAPABILITY-LEDGER.md` 文末 2027-01-02 真扫段（T2 时点）记接线目标 534 / 死导出扫描 1364；T3 拆分新增 4 个导出/接线目标后最新重算为 538 / 1368（+4），`h2-capability-refresh.md` 与 `manual-todo-review.md` 如实呈现该漂移；账本历史段未改写，H2 仍判未达。

## 三、BLK-01～08 复核

`node scripts/check-blocked-register.mjs --check` → `[PASS] blocked-register：8 条 · 类型 external_value 1 / local_config 1 / network 2 / not_yet_due 1 / permission 1 / target_missing 2 · blocked 6 / recovered 2`。

| 阻塞项 | 类型 | 状态 | 复核依据 |
|---|---|---|---|
| BLK-01 | permission | blocked | 未获 push 授权，v2.88.8 Release 与从零演示维持未恢复；不预填恢复读数。 |
| BLK-02 | target_missing | blocked | 引擎侧靶区文件仍不在本工作根；不预填。 |
| BLK-03 | not_yet_due | blocked | 最早到期 2027-01-08（今日 2027-01-02，剩 6 天）；到期当日跑 `node scripts/check-defects.mjs --today=2027-01-08 --json`。 |
| BLK-04 | local_config | blocked | 本机 `server/.env` 的 `TRIAL_BASE_URL` 与源码内置不一致状态未变；不预填。 |
| BLK-05 | network | blocked | 代理 502 且本轮不 push，未恢复；不预填。 |
| BLK-06 | external_value | blocked | 外部使用方仍为 0；不预填。 |
| BLK-07 | target_missing | **recovered** | 复检日期 2027-01-01：用户恢复 `group/group` 后复算 `group/group` HTTP 200 · 2047ms · 18.1 tok/s · tools stop；`nvidia/qwen/qwen4-35b-a3b` HTTP 200 · 1055ms · 43.6 tok/s · tools stop（`docs/review/model-baseline-20270101.md`）。 |
| BLK-08 | network | **recovered** | 复检日期 2027-01-02：03:29 单次 agent 形态探针（40.9KB system + 33 tools + 流式 + include_usage）→ HTTP 200 · 5.15s · content 2 块 · `[DONE]` · prompt_tokens 11262 / completion_tokens 2；对照 03:23 34.7KB 载荷 90s 0-token。 |

## 四、闸门与派生报告终检（2027-01-02 实跑）

- 四闸：`check-value` PASS（6/6）；`check-file-size` PASS（无越线）；`check-code-shape` PASS（扫描 690 文件、基线条目 215、违规 0；`checkpoint.service.ts` 三项已归零提示可毕业，本轮未执行 `--tighten`）；`check-change-forms --base=3f6a893` PASS 8/8（F6 SKIP）。
- 五本派生 `--check` 全 PASS：
  - `demand-snapshot.md`：2078 文件 / 266262 行 · open 5 · 停滞 1 天；
  - `demand-refresh-proposal.md`：核销候选 0 / 新增草案 2 / 账本漂移 0 天；
  - `code-debt-snapshot.md`：93 个超 300 行 / 0 新增越线 / 最大 1332 行；
  - `h2-capability-refresh.md`：工具 30 / 路由 24/24 / 核销成立 9/9 条；定向 vitest 27/27；H2 判定未达；
  - `manual-todo-review.md`：核销候选确认 0/0 · 草案 2 · top 5 拆分 · H1–H5 不伪造（H4 达标 / H1、H5 UNEXEC / H2、H3 未达）。
- `check-blocked-register --check` PASS（8 条 · blocked 6 / recovered 2）；`check-demand-necessity --today=2027-01-02` 读数如上。

## 五、R148 落地汇总（已完成 / UNEXEC 清单）

- **已完成**：T1（9 条核销 + 3 条草案 append-only）、T2（H2 能力账本真扫刷新 + 账本对照 + LEDGER-DRIFT 核销）、T3-C1～C5（top 5 超 300 行存量逐单拆分，每单独立主提交 + 派生校准提交，新模块均 ≤300 行、新测试均绿/与基线一致）、T4（H1–H5 终态与 BLK-01～08 收口复核，四闸与五本派生 `--check` 全 PASS）。
- **UNEXEC / 未达**：H1 UNEXEC（e2e / spec §12 八步未跑）；H5 UNEXEC（覆盖率脚本待立）；H2 未达（仅库内 5 / 零引用 1 / 未引用端点 20 / 死导出 3+8）；H3 未达（gaps open 5）；BLK-01～06 维持 blocked（不预填）；push 未执行（全程不 push）；R148 未重跑全量回归（H4 沿用既有全量读数）。

R148 落地汇总（已完成 / UNEXEC 清单）完。
