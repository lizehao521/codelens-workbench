# 轮 136 · 自己 RSI 进化自己（五轮连跑第 1 轮）· 互审（诊断 → 接线修复）

- 基线 `1c7ba46`（main）。v5.2 完整轮，主题「Dogfooding First 最硬形态」：靶区不是业务代码，而是 CodeLens 自身 RSI 内循环的自用回路（派单 / 判据 / 账本 / 调度 / verify / reflection 的入口可达性与真实使用痕迹）。
- 开工前插曲：8080 实例两次以 detached 方式拉起，子进程通道 exit 5（git / node / tsc / agent-verify 四路径同症），那段「宿主 ACCESS_DENIED / 立 sys-exec 诊断单」的诊断与落盘计划**全部作废**，记录方以受管后台进程重拉后重跑；被误替换搞坏的 `value-check.json` 由记录方 `git checkout --` 还原。本文件只记录重跑后的真实读数。

## 开工 6 步

1. 读账本：`CAPABILITY-LEDGER.md` 头部（工具 30 注册 / 路由 24/24 挂载 / 仅库内 5 / 零引用 0 / HTTP 端点消费方 74/94）+ `docs/review/ledger-rounds.md` 轮 130–135。
2. 基线：tsc server 0 错；全量 12 片 × 3 并发 **649 文件 / 4838 用例 / 4835 passed / 2 skipped / 1 failed**（569s，`.tmp-r136/out/base.summary.json`）。唯一 1 failed = `rsi-reflection-controller.test.ts` 第 1 例——那是本单开发中间版（`limit` 未显式传）被基线扫到的快照，HEAD 不含该文件，**非仓库既有红**；最终版定向 7/7。既有红名单：0。
3. 定轮次：五轮连跑 136–140，本轮只做 136。
4. 判模式：互审（靶区是存量 RSI 入口，先诊断）。
5. 每单四步：见下。
6. 收尾：账本 / 主日志 / 本文件。

## ① 诊断（实例实查，非只读代码）

| 入口 | 实查读数（8080，pid 161236） | 判定 |
|---|---|---|
| `GET /api/v1/rsi/scheduler/status` | `running:false`、`lastRun:null`、cron `0 */6`、`enabled:true`（进程 env `RSI_SCHEDULER_ENABLED=false`） | 入口可达；本实例从未跑过（配置态） |
| `GET /api/v1/rsi/reflection` | **`{"reflections":[],"total":0}`** | **A1 空转**（见下） |
| `GET /api/v1/rsi/decisions` | 1 条（2026-11-25 `fs-list-symlink-follow` halt） | 有痕迹 |
| `GET /api/v1/rsi/failed-runs` | 1 条（run 188 judge fail 0.585） | 有痕迹 |
| `GET /api/v1/rsi/product/generation-diff` | 400 `MISSING_SESSION` | 入口可达，需 `?session=` |
| `GET /api/v1/rsi/contract` | 7910B，`rsi-rules-contract-v1`，R1… | 入口可达 |
| CLI `rsi:propose/code/auto/verify`、`check:rsi-contract` | `server/package.json` 均在册 | 本轮未触发（需上游模型，见 backlog S1） |

账本实查（`.self-upgrade/ledger.jsonl` 607 行，0 坏行）：有 `type` 字段仅 9 行（verify 5 / apply-patch 2 / proposal-stored 2），**`type:'reflection'` 0 行**；无 type 的 598 行按 `verdict/layer/code` 计：`aborted/infra/UPSTREAM_UNREACHABLE` 206、`failed/implementation/BEHAVIOR_WRONG` 30、`failed/spec/EXPLORATION_ONLY` 26 等。最近 3 条均为 `UPSTREAM_UNREACHABLE`：magpie 不认 `nvidia/nemotron-3-ultra-550b-a55b`（调度器 `modelRotation` 首项）。

### 空转清单（方向一：以逻辑审质量）

- **A1**｜`server/src/controllers/rsi-reflection.controller.ts:61`｜`GET /reflection` 只过滤 `entry.type === 'reflection'` 的 ledger 条目；该 type 全历史 0 条、`server/src` 该字面量仅 2 处且都在 controller 自身（无写入者）。真实反思数据在 `.self-upgrade/gaps.jsonl`（15 条：open 12 / resolved 1 / verified 1；severity high 8 / medium 3 / info 4），`server/src` 对 `gaps.jsonl` **零引用**｜风险：RSI 自己发现的 12 条 open gap 喂不回派单，「自己进化自己」的回路在这一环断了；端点注册 + 路由挂载（`routes/index.ts:101`）让它看起来是活的｜修复方向：接线单——controller 改读 `gaps.jsonl`，保留 ledger 旧读法兼容。
- **A2**｜调度器｜`lastRun:null`，本实例 `RSI_SCHEDULER_ENABLED=false` 手动态｜风险：无（配置如此），但意味着「自动派单 → 判据 → 账本」这条自动链在本实例无真实痕迹｜处置：记需求池，不立单（无触发条件写不出自用回路）。

### 裸奔清单（方向二：以质量审逻辑）

- **B1**｜`GET /reflection` 端点在 `server/tests` **0 判据**（`rsi/reflection`、`getReflection` 均 0 命中）｜风险：A1 这种「端点恒空」的死功能能活到今天，正因为没有任何判据钉它的产出形状｜补闸：R136-C1 补 7 例判据。
- **B2**｜调度器 `modelRotation` 含网关目录不存在的模型，ledger 已记 206 条 `UPSTREAM_UNREACHABLE`｜风险：调度器一跑就 abort，自动链空转｜处置：配置漂移非代码缺陷，记 backlog S1。

### 闸三问

- A1 → 判据=`server/tests/rsi-reflection-controller.test.ts`（7 例，红→绿）；闸门=四闸 + tsc；账本=主日志本节 + `ledger-rounds.md` 轮 136 段 + `value-check.json` R136-C1。
- A2 → 不适用 · 理由：配置态（手动触发模式），不是代码缺口；无触发条件写不出自用回路，记需求池。
- B1 → 判据=同 A1（判据本身就是补闸）；闸门=不适用 · 理由：测试文件随全量跑，无独立闸；账本=同 A1。
- B2 → 不适用 · 理由：外部网关目录漂移，本轮不改码；账本=backlog S1。

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R136-C1 | 修复 | 空转 A1 + 裸奔 B1 | `rsi-reflection.controller.ts` | 账本→派单输入面 → `GET /reflection?limit=100` → 路由 → controller → `gaps.jsonl` → 12 条 open gap 可见；痕迹 `.tmp-r136/out/c1-dogfood.json` | 判据=7 例红→绿；闸门=四闸+tsc；账本=主日志+ledger-rounds+value-check | HEAD 旧实现 1/7 → 新实现 7/7；HTTP 实打 total 0→12 | commit:1c7ba46 | 验收绿 |

## ③ 执行 R136-C1 · 修复 · 空转 A1 / 裸奔 B1

- ① 判据/红：新增 `server/tests/rsi-reflection-controller.test.ts` 7 例（**attribution=human**；tests/ 属人目录，本轮按判据先行补红判据，不改任何既有断言）。红读数（`git show HEAD:` 旧 controller + 最终版判据）：**1 passed / 6 failed**，6 条失败全为 `AssertionError: expected +0 to be N`——精确对应「端点恒空」；唯一通过例为「文件缺席→空」（回归锚点）。证据 `.tmp-r136/out/c1-red.json`。
- ② 实现到绿：`server/src/controllers/rsi-reflection.controller.ts`——新增 `readJsonl()` 与 `RsiReflectionSources`（gapsPath / ledgerPath 可注入，缺省与原路径一致）；`getReflection` 合并两源（gaps.jsonl 按 `status` 过滤、默认 open；ledger `type:'reflection'` 旧读法保留）按 `at` 倒序取 limit；`ReflectionQuerySchema` 加 `status` 枚举；响应外壳与 `limit` 缺省 1 **不变**；`getFailedRuns` 零改动。绿读数 **7/7，rc 0**（`.tmp-r136/out/c1-green.json`，终跑 `c1-final.json`）。tsc server 0 错（构造签名加可选第二参，`app.ts:142` 调用方零改动）。
  - 打回 1 次（实现期自查）：首版构造函数误写 `void db` 丢掉 `private readonly db`，会让 `getFailedRuns` 读 `this.db` 为 undefined；编译前自查发现并修正。
  - 过程教训（记入轮次，不立单）：同一测试文件的两次 `replace` 并行执行，后者基于前者之前的快照写入，覆盖掉了前者的改动并制造了一个悬空函数体（vitest 报 `149:1 Unexpected token }`）。**同文件 replace 必须串行**。
- ③ 自用验用：见下节。
- ④ 对账：状态=验收绿；模型=执行 GLM-5.4（account:bigmodel-start-plan）/ 验证=同模型切视角（单模型兜底，证据先落盘再判：红绿 JSON + dogfood JSON 均为机器读数）；账本更新=主日志轮 136 段 + `ledger-rounds.md` + `value-check.json`。

### 自用回路与自用痕迹

- 环节：账本 → 派单的输入面（RSI 巡检产出的 gap 要能被看到才会被派）。
- 触发：`GET /api/v1/rsi/reflection?limit=100`（CodeLens 自身 HTTP 入口，`sys.exec` 起 node fetch 真实请求）。
- 调用链：`routes/rsi-proposals.routes.ts:29` → `RsiReflectionController.getReflection` → `readJsonl('.self-upgrade/gaps.jsonl')`。
- 产出：

| 请求 | HTTP | 改前 | 改后 | 首条 |
|---|---|---|---|---|
| `limit=100` | 200 | total 0 | **total 12** | `iteration` / high / 「π 空转根因定位到三层…」 |
| `limit=100&status=resolved` | 200 | 0 | 1 | observability / info |
| `limit=100&status=verified` | 200 | 0 | 1 | observability / info |
| `limit=2` | 200 | 0 | 2 | 最新在前 |

  12 条按 area：iteration×3 / observability×4 / baseline / policy / rsi-live / judge / infra——与 `gaps.jsonl` 的 status 分布（open 12 / resolved 1 / verified 1）逐项吻合。
- 痕迹位置：`.tmp-r136/out/c1-dogfood.json`（4 请求 + 响应摘要）+ `.tmp-r136/out/c1-dogfood.log`；主日志轮 136 段。验用实例：临时 18080 / 独立 DB `codelens-dogfood-18080.db` / 验完已杀（18080 已 down），不碰记录方的 8080。
- 8080 主实例仍是旧代码（tsx 启动态加载），下次重启后 `GET /reflection?limit=100` 应回 12（backlog S2）。

## ④ 验收

- 定向：`rsi-reflection-controller.test.ts` **7/7**（rc 0）。
- tsc：server 0 错（client 本轮无改动，UNEXEC）。
- 四闸：`check-value` 6/6 PASS（31 条）｜`check-file-size` 1583 文件 / 0 越线｜`check-code-shape` 686 文件 / 违规 0｜`check-change-forms --base=1c7ba46` 8/8 PASS（登记前跑的读数：F3 显示 0 张单；登记后再复跑见主日志）。
- 全量回归：开工基线 649/4838/4835/2/1（见上）；轮末含本单改动的 12 片全量 **UNEXEC**——本轮只在定向 + 四闸 + tsc 层面验收。本轮新红 0，既有红 0。
- H1–H5：H1 UNEXEC｜H2 未达（仅库内 5 / 端点未引用 20）｜H3 未达（gaps open 12）｜H4 未达（轮末全量 UNEXEC）｜H5 UNEXEC。不进入 §14.2。

## 需求池（搁置）

| 需求 | 为什么搁置 | 缺哪段回路 | 登记轮次 | 状态 |
|---|---|---|---|---|
| 调度器自动派单走通一轮（A2） | 本实例 `RSI_SCHEDULER_ENABLED=false` 手动态，且 `modelRotation` 含网关不存在模型（B2），一跑即 abort | 触发（无可用上游）→ 调用链在 probe 就断 | 136 | 搁置，待 B2 修后重评 |

## 剩余 backlog

- **S1** 调度器 `modelRotation` 与 magpie `/v1/models` 目录漂移（ledger 206 条 `UPSTREAM_UNREACHABLE`）：触发调度前先核模型目录，或改 `modelRotation` 指向网关真实存在的模型。下轮候选（修复/配置）。
- **S2** 8080 主实例重启后复验 `GET /reflection?limit=100` = 12（接线生效的最终确认）。
- **S3** `gaps.jsonl` 12 条 open gap 本轮只接线可见、未派单；下轮按 area/severity 挑 1–2 条立单——这才是「自己 RSI 进化自己」的完整闭环（gap → 派单 → 判据 → 账本）。
- **S4** 轮末全量 12 片含本单改动的回归 UNEXEC；下轮开工基线自跑即为补数。
- **S5** `/decisions` 的 `fs-list-symlink-follow` halt 决策（2026-11-25）仍挂着，是否已人工销账未核。
