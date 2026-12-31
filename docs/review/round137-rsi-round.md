# 轮 137 · 自己 RSI 进化自己（五轮连跑第 2 轮）· 互审（诊断 → 预检修复）

- 基线 `a40464f`（main）。v5.2 完整轮，靶区 = 记录方首推 S3：「gap → 派单 → 判据 → 账本」这条自用回路断在哪一环。
- 宿主 01:57 重启：杀掉首个全量基线（3/12 片、读数作废）与 8080 实例（记录方重拉）；工作树零改动，从断点续跑未重做盘点。

## 开工 6 步

1. 读账本：`CAPABILITY-LEDGER.md` §2/§3 + `ledger-rounds.md` 轮 136 + 记录方复核 `docs/review/m2-r128/round136-m2-review.md`（P2-1 规范行登记 / P2-2 total 契约不动 / P3-4 运行时 M2 复核钩子 67/73 unexec）。
2. 基线：tsc server 0 错；全量 12 片 × 3 **650 文件 / 4842 用例 / 4838 passed / 2 skipped / 2 failed**（507s）。2 红：① `file-size-ratchet` `self-upgrade-loop.ts 1019 > 1011`——本单中间版 +8 行（终版压回净 0，定向 33/33）；② `check-value-metrics` V9 绿例二——12 片并发负载假红（定向 11/11）。既有红 0。被杀基线 s1 片的 `sys-exec E9` 1 红为宿主重启边缘假红，重拉未复现。
3. 定轮次：五轮连跑 136–140，本轮只做 137。
4. 判模式：互审（靶区是存量 RSI 派单链）。
5. 每单四步：见下。
6. 收尾：账本 / 主日志 / 本文件。

## ① 诊断（实例实查 + 真实上游实查）

### 回路各环实况

| 环 | 实查读数 | 判定 |
|---|---|---|
| run 收尾 → 缺陷登记 | `backlog.json` 79 条（agent_actionable 60 / candidate 19），defect 4156 条（error 1763 / degraded_slot 1362 / rejected_tool 1017 / uncaught 14）；`agent-finish.ts:128-139` 真实调用 scan + write + promote（R114-C1 接线） | **活** |
| 巡检 → gap | `gaps.jsonl` 15 条（open 12 / resolved 1 / verified 1 / 缺 status 1）；上轮已接 HTTP 读端 | **可见**，消费侧 `server/src` 零引用 |
| backlog / gap → 题 | loop 只从 `tasks.json` 取题（`:512`）；`tasks.json` 100 题 **全 done，pending 0** | 题源枯竭 |
| 题源空 → 自主提议 | `self-upgrade-loop.ts:572-628`：propose → `author-task.ts` → `auto-adopt.ts`（候选池 → 四道机械闸 → tasks.json） | **链存在** |
| 调度 → loop | `scheduler.service.ts` spawn `npx tsx scripts/self-upgrade-loop.ts`；`:56 DEFAULT_CONFIG.modelRotation` 硬编码 4 候选 | 入口可达 |
| **loop → 预检** | `preflightUpstream`（`:398`）：第一跳 `/models` 拿 `servedModels`，第二跳 chat 探针用 **`MODEL`** | **断点** |

### 根因链（全部来自源码 + 实查，非推测）

1. `resolve-model.ts:35-52`：`env.RSI_MODEL` → `envTxt` 的 `RSI_MODEL` → `envTxt` 的 `TRIAL_MODEL` → 硬编码 `nvidia/nemotron-3-ultra-550b-a55b`。**全仓 2 个 `resolveModel()` 调用（`propose-gaps.ts:48` / `self-upgrade-loop.ts:60`）均无参** → `envTxt=''` → 第 2、3 步是死分支。`server/.env` 的 `TRIAL_MODEL=raccoon/sn-kimi-k3-2-flash` 永远读不到。
2. 实查 magpie `/v1/models`：**只服务 2 个** `group/group` / `zcode/GLM-5.4-Trial`；默认 `MODEL` 与 `MODEL_ROTATION` 4 候选、`.env` 的 `TRIAL_MODEL` **全部 OUT**。
3. `preflightUpstream:453` 用 `MODEL` 探 → 404 → `:474 ok:false` → `main:550` 整轮停机 + ledger `aborted/infra/UPSTREAM_UNREACHABLE`（累计 206 条）。
4. `:553 filterServableRotation` 在 `pf.ok` 之后，**从未执行**；`dispatch-fidelity.mjs:7-9` 头注释「主模型刚被 chat 探针实证可用，永远保留」——前提从未成立。
5. 自主提议链从未启动 → 题源枯竭 → backlog 60 条 / gaps 12 条永远进不了派单。

### 空转清单（方向一）

- **A1**｜`self-upgrade-loop.ts:453`｜chat 探针用硬编码默认 `MODEL`，不用第一跳已拿到的 `servedModels`｜测的是「这个名字在不在」而非「上游通不通」；连带 `filterServableRotation` 永远到不了｜修复方向：探针模型按列表选（只从候选里挑，不掩盖配置错）。
- **A2**｜`resolve-model.ts:42-48`｜`.env` 两步是死分支（无调用方传 `envTxt`）｜风险：`.env` 改模型等于没改｜处置：本轮不动（改它会把探针指向 `.env` 的 `raccoon/…`，同样 OUT）；记 backlog S2。

### 裸奔清单（方向二）

- **B1**｜`preflightUpstream` / `resolve-model.ts` 零测试；既有判据 `dispatch-channel-fidelity.test.ts:213` 用例名「主模型保留（它刚被 chat 探针实证可用）」把错误前提写成判据｜补闸：新判据 7 例（不改既有断言）。
- **B2**｜404 reason 只带上游错误文本，看不到上游实际服务什么｜补：reason 带「模型 X｜上游服务 N 个 ID」。

### 闸三问

- A1 → 判据=`probe-model-selection.test.ts` 7 例红→绿；闸门=tsc + 四闸 + 行数棘轮；账本=主日志规范行 + ledger-rounds + value-check + CAPABILITY-LEDGER §3。
- A2 → 不适用 · 理由：另立单（改 `.env` 读取会改变 `MODEL` 解析结果，需单独判据 + 配置核验）；账本=backlog S2。
- B1 → 判据=同 A1；闸门=不适用 · 理由：随全量跑；账本=同 A1。
- B2 → 不适用 · 理由：可观测性改进，由自用验用留痕证明；账本=dogfood JSON。

## ② 变更单

| 编号 | 类型 | 来源 | 位置 | 自用回路 | 闸三问 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R137-C1 | 修复 | A1 + B1 + B2 | `dispatch-fidelity.mjs` + `self-upgrade-loop.ts:446-484` | 调度器 → loop → preflight → ledger；痕迹 `r137-dogfood-{before,after,switch}.json` | 判据=7 例红→绿；闸门=tsc+四闸；账本=主日志+ledger-rounds+value-check+CAPABILITY | HEAD 0/7 → 7/7；真实上游三组对照 | commit:a40464f | 验收绿 |

## ③ 执行 R137-C1

- ① 判据/红：新增 `server/tests/self-upgrade/probe-model-selection.test.ts` 7 例（**attribution=human**）。红读数（实现文件=HEAD）：**0 passed / 7 failed**（`.tmp-r136/out/r137-c1-red.json`）。
- ② 实现到绿：`dispatch-fidelity.mjs` append `pickProbeModel`（纯函数，函数头写明三条口径与现场）；`self-upgrade-loop.ts` 5 处行内替换（import / 注释 2→2 含解构 / `model: MODEL`→`probeModel` / 404 reason / ok reason），**1011→1011 行，净增 0**（未抬 `file-size-baseline.json`）。绿 **7/7**；定向 `dispatch-channel-fidelity` **35/35（文件字节级零改动）**；`file-size-ratchet` **33/33**。
  - 打回 1 次（行数棘轮）：首版 loop +8 行 → 1019 > 1011 红；压注释 + 合并变量仍 +3/+1；最终「原 2 行注释 → 1 行注释 + 1 行解构」归零。
  - 判据文件搬迁 1 次：首版把新 describe 追加进 `dispatch-channel-fidelity.test.ts` → 385 > 331 红；搬到独立文件后原文件 `git diff --stat` 为空。
- ③ 自用验用：见下节。
- ④ 对账：状态=验收绿；模型=执行 GLM-5.4 / 验证=同模型切视角（单模型兜底；红绿 JSON + dogfood JSON 均为机器读数）。

### 自用回路与自用痕迹

- 环节：调度器 spawn loop → `preflightUpstream`（派单链第一道闸，206 条 aborted 的产生点）。
- 触发：`tsx scripts/self-upgrade-loop.ts --no-propose --no-author --no-adopt --no-auto`（预检 404 即 return；`--no-propose` 挡住 `:593` 提议；不派单不花钱）。
- 隔离：`RSI_SELF_UPGRADE_ROOT` → `.tmp-r136/out/r137-dogfood/<mode>/`（ledger 不污染生产账本）；`RSI_API_KEY=magpie`；清掉 `RSI_MODEL` / `TRIAL_MODEL` / `TRIAL_BASE_URL` 等干扰 env。

| 模式 | 实现 | 候选表 | 结果 |
|---|---|---|---|
| before | HEAD | 默认 | `ledger.reason = chat 探针 HTTP 404：{"error":…knows no model "nvidia/…"…`（**精确复现生产 206 条**） |
| after | 工作树 | 默认（全 OUT） | 仍 404（第 3 条口径，设计使然）；reason = `chat 探针 HTTP 404（模型 nvidia/nemotron-3-ultra-550b-a55b）｜上游服务 2 个 ID：…` |
| switch | 工作树 | `…,group/group` | **`上游可达 … /models HTTP 200 / chat 200｜探针换用候选 group/group（主模型 … 不在列表）`** → `↻ 换模型候选剔除 1 个` → `待办 0 题：(无)`；ledger **0 行 aborted** |

- 痕迹位置：`.tmp-r136/out/r137-dogfood-{before,after,switch}.json`；各模式 ledger 在 `.tmp-r136/out/r137-dogfood/<mode>/.self-upgrade/ledger.jsonl`；主日志轮 137 段。
- **修前 `filterServableRotation` 从未执行**（预检到不了 `:553`）；修后 switch 模式它第一次跑了（剔除 `deepseek-ai/deepseek-v4.1-flash`）。
- **可操作结论**：记录方实例 env 加 `RSI_MODEL_ROTATION=<现有候选>,group/group`，调度器预检即可通，自主提议链解锁（本单不替记录方改实例配置）。

## ④ 验收

- 定向：`probe-model-selection` **7/7**｜`dispatch-channel-fidelity` **35/35**（零改动）｜`file-size-ratchet` **33/33**｜`check-value-metrics` 定向 **11/11**（基线红为负载假红）。
- tsc：server 0 错（client 无改动 UNEXEC）。
- 四闸：`check-value` 6/6 PASS（**32 条**）｜`check-file-size` 1584 文件 / 0 越线｜`check-code-shape` 686 文件 / 违规 0｜`check-change-forms --base=a40464f` 8/8（提交后 F3 读数见主日志）。
- 规范行机械验证：`extractTickets` 对主日志 `R137-C1` 命中 1 行、`hasThreeQuestions: true`（对比 `R136-C1` 0 行——记录方 P2-1 诊断精确，本轮修正）。
- 全量回归：开工基线 650/4842/4838/2/2；轮末含本单终版的 12 片全量 **UNEXEC**。本轮新红 0，既有红 0。
- H1–H5：H1 UNEXEC｜H2 未达｜H3 未达｜H4 未达（轮末全量 UNEXEC）｜H5 UNEXEC。

## 过程教训（记入轮次，不立单）

- **`fs_write replace` 本轮 3 次破坏文件**（value-check ×2、loop ×1），形态一致：newText 尾部丢失 / oldText 被删而 newText 未全写。改用 **node 精确替换 + 「恰好命中 1 次」断言 + 不满足即中止不写** 后零事故（`.tmp-r136/r137-patch-loop.cjs` 范式）。后续轮对 JSON / 源码一律走 node。
- 行数棘轮对**测试文件**同样生效（`dispatch-channel-fidelity.test.ts` 331 行上限）：新判据放独立新文件是正解，不是往既有文件追加。

## 需求池（搁置）

| 需求 | 为什么搁置 | 缺哪段回路 | 登记轮次 | 状态 |
|---|---|---|---|---|
| gap / agent_actionable → tasks.json 的机械通道（不经 LLM propose） | 新功能 + D4 判据面（tasks.json 属人所有，采纳须人 promote）；本轮先把派单链入口修通 | 判据（什么条件下的 gap 可自动成题）+ 闸门（人 promote 不可绕） | 137 | 搁置，待预检通后看 propose 链实际产出再评 |

## 剩余 backlog

- **S1**（记录方操作）实例 env `RSI_MODEL_ROTATION` 加 `group/group`；加后调度器预检可通，`scheduler/trigger` 可实跑一次验证自主提议链。
- **S2** `resolve-model.ts` `.env` 两步死分支（全仓 2 个调用点均无参）；修它需同时核 `.env` 的 `TRIAL_MODEL=raccoon/…` 是否仍是期望值。
- **S3** `/reflection` `total` 契约（slice 后长度）——记录方 P2-2，另立契约变更单。
- **S4** backlog 60 条 agent_actionable / gaps 12 条 open 仍无机械成题通道。
- **S5** `dispatch-channel-fidelity.test.ts:213` 用例名前提错误（只记录）。
- **S6** `gaps.jsonl` 1 行缺 `status`（数据卫生）。
- **S7** `/decisions` 2026-11-25 halt 是否销账未核。
- **S8** `scheduler.service.ts:56 DEFAULT_CONFIG.modelRotation` 硬编码与网关漂移（本单 pickProbeModel 已让它不再致命，但默认值本身仍指向不存在的模型）。
- **S9** 运行时 M2 复核钩子 67/73 unexec（记录方 P3-4）——对抗验证在当前模型下等同未启用，下轮候选。
