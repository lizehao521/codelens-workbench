# R151 · CodeLens主动自动RSI自治闭环实测

> 工作基线：`36a5377`（本地 `main` 领先 `origin/main` 1 笔，本轮串行 WIP=1，不 push、不改版本号）。运行时 8080 未重启/未杀；C 阶段另起独立 8094/独立 DB。

## 阶段 A · 补链

状态：代码补链已落地并单测绿；真实上游提名未形成可解析提议，原状态记为 BLK/UNEXEC，不美化为成功。

- 提名预算：目标 ≤28000 字符；消息硬上限 32000；组装后实际消息长度 `8322` 字符（修复前 `.self-upgrade/loop/propose-sse.txt` 原文有 VALIDATION_ERROR，修复前精确长度未落日志，因此原值记 UNEXEC，不猜数）。
- 实跑命令：`cd server && UPGRADE_BASE=http://127.0.0.1:8080 RSI_MODEL=group/group npx tsx scripts/propose-gaps.ts`
- 实跑方式：经受限进程包裹传入等价环境变量；`PROMPT_LENGTH=8322 target=28000 hard=32000`，随后等待上游；60 秒硬超时被终止，未出现 VALIDATION_ERROR，未得到 RESULT 行；因此状态为上游未完成，不伪造 accepted/rejected。
- 另外一次独立 8099 loop 实跑：`npx tsx scripts/propose-gaps.ts`；组装长度 `8322`，上游返回 `nvidia/nemotron-3-ultra-550b-a55b` 不认识（HTTP 404），结果 `no-proposal`；它证明预算不再触发参数校验，但不能证明模型正常提名。
- 提名最多调用上限：本阶段实际外部提名调用两次（8099 404、8080 60 秒超时）；以当前证据停止，不继续密集重试。
- 定向判据：`tests/scripts/propose-guard.test.ts + tests/propose-d1-target.test.ts`，修复后 `29/29`。
- 源码：`server/scripts/lib/propose-prompt.ts` 新增预算纯函数；`server/scripts/propose-gaps.ts` 改为复用预算入口并保留导出兼容；主文件最终行数 563（净减少，不新增行数棘轮）。
- 提交哈希：`53f0399`。
- §0.5 外部价值三问：仅本人；30 天调用次数无观测；替代成本低（不修会持续撞 32000 参数校验，替代需人工拼短提示或维护提名）。

## 阶段 B · 造血

状态：代码落地、单测与 typecheck 绿；真实仓库 `--dry` 派生 0 条（唯一残留缺口的靶子已被结题任务覆盖，按规则滤掉），不伪造「派生 ≥1 条」。

- 新增 `server/scripts/rsi/gap-seed.ts`（257 行，≤300，attribution=human）：只读 `.self-upgrade/ledger.jsonl` 失败归因、`.self-upgrade/rejections.jsonl`、`server/self-upgrade/tasks.json`（done id + done 靶子）、`server/candidates/` 既有 id，产出 ≤3 条 D1 域（`server/src/tools/`、`server/src/utils/`）候选草案三件套（`.spec.json` / `.candidate.ts` / `.probe.ts`）；不写 `tests/`、不改 `tasks.json`、不写判据。
- 新增 `server/tests/scripts/gap-seed.test.ts`（115 行，5 用例）：D1 靶过滤、done/proposal/rejected/候选池四类去重、上限 3 + 结构完整（真实断言恰好 3 条，不再是 0 条空转）、靶子被结题任务覆盖不重产、落盘幂等。
- 接线 `server/scripts/self-upgrade-loop.ts`（763 → 776 行，净增 13，上限 1011）：`pending.length === 0` 分支先跑机械派生；`--dry` 只打印计划、零写盘、不调模型；派生 >0 时跳过模型提名直接出题/采纳，派生 0 才走原 propose 路径。
- 去重规则（真实仓库实跑可见）：`done` / `proposal` / `rejected` / `candidate` / `no-d1-target` / `target-covered-by-done`。
- 实跑：`cd server && node --no-warnings node_modules/tsx/dist/cli.mjs scripts/rsi/gap-seed.ts --dry`，退出码 0、833ms、1165 B 输出，`SEEDED=0 DRY_PLAN=0` + 23 条过滤明细：19 条 `done`、2 条 `proposal`（`glob-depth-silent-truncate`、`code-search-pattern-trim`）、1 条 `no-d1-target`（`criterion-isolation-selfcheck-rsi54`）、1 条 `target-covered-by-done`（`code-search-glob`：靶子 `src/tools/builtin/code-search.tool.ts` 已被 `fs-glob` 题（`status=done`）覆盖，且该候选此前已被人工删净，不复活）。
- 演练：`node --no-warnings node_modules/tsx/dist/cli.mjs scripts/self-upgrade-loop.ts --dry` 输出 `题源为空 → 机械缺口派生 0 条草案（无新缺口，均已去重）` 后 return；随后 `git status --short` 无新增候选文件＝`--dry` 零副作用实测。
- 定向判据：`tests/scripts/gap-seed.test.ts` 5/5、`tests/scripts/propose-guard.test.ts` 22/22；`cd server && npm run typecheck` 干净（0 error）。
- §0.5 外部价值三问：仅本人；30 天调用次数无观测（本轮 1 次演练调用）；替代成本低——不修则题源枯竭后只能人工翻账本找缺口，机械派生把这一步变成一次命令。
- UNEXEC-B2：真实仓库未派生 ≥1 条新候选（唯一残留缺口被上面的去重规则滤除），因此「产出真实候选 + 幂等复跑」只在单测 fixture 上验证，不对真实仓库记成功。

## 阶段 C · 常开

状态：代码落地；独立 8094/独立 DB 真跑一轮内置调度（非外部 driver）：调度器自己 spawn self-upgrade-loop，整轮约 49.5s 落 `scheduler_runs` 1 条记录，ok=0（BLK-C1：调度默认 modelRotation 把提名模型换成上游不服务的 ID → no-proposal；不是调度器没跑）。健康读数在该真实失败上读到 `consecutiveFailures=1`、`tripped=false`。

- 改动文件与行数：
  - `server/src/services/rsi/scheduler-health.ts`（新，46 行）：`countConsecutiveFailures` / `evaluateHealth` / `readSchedulerHealth` —— 按 `scheduler_runs ORDER BY id DESC LIMIT 50` 数尾部连续 ok=0；达 `maxConsecFailures` 只 `tripped=true` + console.warn，**不自动停 cron**；读 DB 失败按 0 处理，不影响 status 可用。
  - `server/src/config/scheduler-config.ts`（+33 行）：`SchedulerDisabledReason` / `SchedulerGate` / `resolveSchedulerGate({dbEnabled, envEnabled, started})`：env 显式 `'false'` → `env-off`；DB enabled=false → `db-disabled`；否则 null。
  - `server/src/services/rsi/scheduler.service.ts`（334→329 行）：`getStatus` / `getStatusAsync` 改为展开 `statusBase()` + `healthAndGate()`，透出 `started / effectiveEnabled / disabledReason / consecutiveFailures / tripped / maxConsecFailures`；`nextInterval` 语义不变。
  - `server/tests/scheduler-health.test.ts`（新，58 行，9 用例）：空表 / 连败 2 / 连败 3 / 成功清零 / 非法上限回落 3 + env kill-switch / db-disabled / 都开 / 无 DB 行默认开。
  - `server/src/routes/rsi-scheduler.routes.ts`（71 行）已原样 `res.json(await scheduler.getStatusAsync())`，无需改动。
- 开关口径（env vs DB）：**DB 是真相源**（`scheduler_config` 行持久化 enabled 等，首次启动由 env 种子写入）；**env 显式 `RSI_SCHEDULER_ENABLED=false` 为本次强制关（kill-switch，优先级最高）**；status 的 `disabledReason` 说明是谁关的（`env-off` / `db-disabled` / null）；`started` = 定时器是否真挂上，`effectiveEnabled` = 合成值。`server/src/app.ts` 启动判定保持 `process.env.RSI_SCHEDULER_ENABLED !== 'false'`，与 `resolveSchedulerGate` 语义一致（本轮未改 app.ts）。
- 独立实例实测（不碰 8080 pid 18628 与主库）：
  - 实例：`PORT=8094` / `HOST=127.0.0.1` / 独立 DB `.tmp-r151/r151c.db` / 日志 `.tmp-r151/8094.out.log`、`8094.err.log` / pid 34004；`RSI_MAX_AUTO_WALL_MS=600000`、`RSI_SCHEDULER_ENABLED=true`、`TRIAL_BASE_URL=http://127.0.0.1:3425/v1`、`TRIAL_MODEL=group/group`、`RSI_MODEL=group/group`（中继键不写字面量）。
  - 启动读数：health `status=ok`；DB 迁移 22 版 / 37 表；调度器日志 `[RSI] Scheduler started { cron: '0 */6 * * *', nextRunAt: ... }`。
  - 触发：`POST /api/v1/rsi/scheduler/trigger-async`，body `{"reason":"r151-c-builtin-round"}` → HTTP 202 `{"ok":true,"accepted":true,"runId":"async-1798878581133-i5cq3u","reason":"r151-c-builtin-round","statusUrl":"/api/v1/rsi/scheduler/status"}`。
  - `scheduler_runs` 实测（独立 DB 查询）：id=1 / session_id=`scheduler-manual-1798878630629` / trigger=`manual` / ok=`0` / duration_ms=`NULL`（logRun 现写 NULL，耗时按 created_at − 受理时间戳 = 49496ms ≈ 49.5s）/ created_at=1798878630629 / output 长度 2055 字节。
  - 输出摘要：预检通过（`/models HTTP 200 / chat 200`）→ 换模型候选剔除 3 个上游不服务 ID → 待办 0 题 → 机械缺口派生 0 条（无新缺口，均已去重）→ 起 loop 服务 8099 → 提名 `PROMPT_LENGTH=8322 target=28000 hard=32000`，但 propose-gaps 实际模型是 `nvidia/nemotron-3-ultra-550b-a55b`（来自调度默认 modelRotation[0]，盖过 `RSI_MODEL=group/group`）→ 上游回 `knows no model` → `RESULT:{"status":"no-proposal"}` → 自动出题全跳过（已完成）→ 自动采纳 `ADOPTED=0` → 终判 `verdict=failed:命中 ⛔ 提议未落盘` → ok=0。
  - `GET /api/v1/rsi/scheduler/status` 实调返回（脱敏，lastRun.output 略去；完整原件在 `.tmp-r151/status-after-trigger.json`，不入库）：

```json
{"running":false,"config":{"cron":"0 */6 * * *","enabled":true,"maxWallMs":5400000,"maxAutoRounds":3,"maxAutoWallMs":600000,"maxConsecFailures":3,"dispatch":"sse","modelRotation":"nvidia/nemotron-3-ultra-550b-a55b,deepseek-ai/deepseek-v4.1-flash,moonshotai/kimi-k2.6,nvidia/nemotron-3-super-120b-a12b","baseUrl":""},"lastRun":{"ok":false,"at":"2027-01-02T08:30:30.629Z","output":"…（2055 字节，略）"},"nextInterval":"2027-01-02T10:01:14.491Z","started":true,"effectiveEnabled":true,"disabledReason":null,"consecutiveFailures":1,"tripped":false,"maxConsecFailures":3}
```

- 收尾：只停了自己的 8094 pid 34004（停后 8094 无 LISTENING），8080 pid 18628 仍在；未写主库 `server/data/codelens.db`。
- BLK-C1 根因与后继：调度器 `DEFAULT_CONFIG.modelRotation` 默认表不含当前受服务的 `group/group`，而 `self-upgrade-loop` 在题源为空路径给 propose-gaps 的 `RSI_MODEL` 取 `MODEL_ROTATION[0]`；于是即使 env 指定 `TRIAL_MODEL/RSI_MODEL=group/group`，提名仍打到上游不服务的 ID。故本轮「内置循环真跑起来了，但本轮未完成成功采纳」；下一轮建议：把当前模型并入 rotation 首位（或允许 modelRotation 为空跟随 RSI_MODEL）。本轮按单不顺手改。
- 定向判据：`npm run typecheck` 0 error；`vitest run tests/scheduler-health.test.ts tests/scheduler-config-migration.test.ts tests/scripts/gap-seed.test.ts` = **21/21**（9 + 7 + 5）；`check-file-size` PASS（1671 文件、0 越线）；`check-code-shape` PASS（713 文件、0 违规）；`check-change-forms --base=36a5377` PASS（8/8）。注：vitest 须用仓库同款 Node 22 运行（PATH 默认 Node 20 无 `node:sqlite`，会报 `No such built-in module: node:sqlite`）。
- 提交哈希：待 C 提交后补。
- §0.5 外部价值三问：仅本人；30 天调用次数无观测（本轮 8094 实跑 1 次触发 + 实调 status 观测）；替代成本低——不修则 status 只有 running/lastRun，看不见被谁关（env kill-switch vs DB 关闭）与连续失败几轮，连败只能人工翻 `scheduler_runs` 数 ok=0；替代是每次人工查表/翻日志。

## 四闸（当前阶段逐阶段追加）

- `node scripts/check-value.mjs`：PASS（A 阶段当前 38 条数据面、V2 15 张变更单三问齐备）。
- `node scripts/check-file-size.mjs`：PASS（A 阶段实跑：1666 个文件、0 越线）。
- `node scripts/check-code-shape.mjs`：PASS（0 违规）。
- `node scripts/check-change-forms.mjs --base=36a5377`：PASS（A 阶段代码脚本/测试归类为无 src 改动，判据先行不适用但已记录）。

## 派生校准（A 阶段受源码/测试量影响）

- `demand-snapshot --today=2027-01-02` + `--check`：PASS，2117 文件 / 267858 行。
- `code-debt-snapshot --today=2027-01-02` + `--check`：PASS，89 个超 300 行 / 0 个新增越线。
- `demand-refresh --today=2027-01-02`：初次并行生成后复核红；串行重生成后 `--check` PASS。
- `h2-capability-refresh --today=2027-01-02` + `--check`：PASS。
- `manual-todo-review --today=2027-01-02` + `--check`：PASS。

## UNEXEC / SKIP / BLK 清单

- BLK-A1：8080 上游在本轮 60 秒窗口未正常返回提名，未做第二次模型重试。
- BLK-A2：8099/8099-loop 实跑使用的模型名未被上游接受，HTTP 404，属于上游模型名不认识，不是提示词大小校验。
- UNEXEC-C1：C 独立实例尚未启动、触发、轮询或杀进程（待 C 代码提交后执行）。
- UNEXEC-B1：B 机械缺口派生尚未实现。

R151 落地汇总
