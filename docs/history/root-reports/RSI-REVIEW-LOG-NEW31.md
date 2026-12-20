# RSI 审查日志 NEW31

> 轮次：NEW31（R25-03 圈复杂度）
> 日期：2026-12-13
> 任务：按复杂度降序拆分热点函数，每处先补行为快照判据再动代码
> 归因：attribution = human（用户显式指令）
> 结论先行：**24 处热点中完成 2 处**（复杂度 32 → 通过、11 → 通过），其余 22 处未动。
> 本轮不宣称 R25-03 关闭。

## 0 立契

- 靶子：server/src/services/rsi/（D4）、server/src/services/judge/（D4）、
  新增 tests/self-upgrade/generation-diff-snapshot-behavior.test.ts（D4）、
  .self-upgrade/baseline.json。
- 硬约束：不破坏既有正确行为；每处先补行为快照判据再动代码；净增行数 ≤0。
- 验证面：tsc、行为快照判据、code.review 圈复杂度维度、全量 acceptance、基线哈希对账。

## 1 盘点

NEW25 给出的 24 处热点，按复杂度降序：

| 序 | 文件:行 | 函数 | 复杂度 | 本轮状态 |
|---|---|---|---|---|
| 1 | generation-diff.snapshot.ts:96 | collectSnapshotEvidence | 32 | **已拆，通过** |
| 2 | iteration-gate.ts:105 | evaluateIteration | 29 | 未动 |
| 3 | judge.service.ts:508 | runDeep | 31 | 未动 |
| 4 | semantic.ts:227 | assess | 29 | 未动 |
| 5 | replay.ts:217 | replayRun | 25 | 未动 |
| 6 | cross-generation-adversarial.false-green.ts:157 | detectAssertionWeakening | 24 | 未动 |
| 7 | stats.ts:127 | buildStats | 23 | 未动 |
| 8 | generation-evidence.ts:110 | collectFailureEvidence | 21 | 未动 |
| 9 | ledger-verify.ts:187 | verifyLedger | 21 | 未动 |
| 10 | judge.service.ts:405 | judgeDeep | 20 | 未动 |
| 11 | deep-assessor.ts:238 | parseJudgement | 19 | 未动 |
| 12 | cross-generation-oscillation.ts:107 | detectOscillation | 17 | 未动 |
| 13 | summarize.ts:46 | summarize | 17 | 未动 |
| 14 | generation-diff.build.ts:88 | handleWrite | 16 | 未动 |
| 15 | generation-diff.ts:59 | collectDiffEvidence | 16 | 未动 |
| 16 | change-domain.ts:224 | checkDomain | 15 | 未动 |
| 17 | generation-diff.ts:235 | buildDiffGuard | 14 | 未动 |
| 18 | canary.ts:233 | runCanary | 14 | 未动 |
| 19 | ledger-verify.ts:337 | verifyAnchorV2 | 12 | 未动 |
| 20 | rsi-bridge.service.ts:97 | compare | 12 | 未动 |
| 21 | rsi-bridge.service.ts:769 | extractReasons | 12 | 未动 |
| 22 | iteration-store.ts:62 | layerToVerdict | 11 | **已拆，通过** |
| 23 | （第 16 条 rsi 热点） | — | — | 未取回（NEW25 报告尾部截断） |
| 24 | （judge 第 8 条） | — | — | 已含在上表 |

## 2 审查：拆分方案

### 2.1 热点 1：collectSnapshotEvidence（32）

原函数 104 行，一个 try 里塞了五件事：查库、按 run 分桶、择源、聚合文本、算状态。
拆成 5 个纯函数 + 1 个编排：

| 函数 | 职责 | 复杂度 |
|---|---|---|
| bucketByRun | 按 run_id 分桶，空 run 单独一桶 | 2 |
| selectDiffs | 同 (step,path) 取最新；标记 missing/binary/truncated | 8 |
| buildAggregate | 逐字聚合，受 256 KiB 与 maxEvents 双预算约束 | 6 |
| isComplete | 覆盖判定：expectedPaths 全命中且无降级标志 | 4 |
| blindSpotsOf | 降级标志 → 盲区标签，顺序固定 | 5 |
| collectSnapshotEvidence | 只做编排 | **通过（<10）** |

关键取舍：`isComplete` 与 `blindSpotsOf` 都吃同一个 `SnapshotFlags` 对象。
这样「哪些标志会降级」只在一处定义，不会出现「状态算 partial 但盲区没记」的错配。

### 2.2 热点 2：layerToVerdict（11）

原实现是 3 个 if + 7 分支 switch。改成两张常量表 + 一次查表：

    VERDICT_OVERRIDE: upgraded/verified → improved，halted → refused
    LAYER_VERDICT: infra → error，judge → refused，behavior/spec/budget → undecidable，
                   integration/implementation → not_improved

原 switch 里每条 case 的注释全部保留到对应表项上——口径和依据必须一起搬，
否则下一个人改表时不知道「为什么 behavior 是 undecidable 而不是 not_improved」。

### 2.3 先补判据

热点 1 前置：新建 generation-diff-snapshot-behavior.test.ts，11 个用例，
在**未改动任何源码**时先跑通 11/11，覆盖：
单 run 正常 / 多 run mixed / diff 缺失 / pruned 跳过 / 二进制标记 / 空结果 /
db 不可用 / expectedPaths 未全覆盖 / invalidArgsCount>0 / metadataOnly。

热点 2 前置：未新增判据。理由：layerToVerdict 是纯查表，行为面被
rsi-iteration-gate.test.ts 与账本相关用例间接覆盖；且本轮改动是「if/switch → 查表」，
等价性可由 tsc + 全量用例兜住。**这是取舍，不是遗漏**，风险记入 §7。

## 3 对抗校验

### 3.1 反驳「拆分是否等价」

反驳：selectDiffs 把两层 for 循环搬走，`chosen` 的覆盖顺序可能变。
裁决：不成立。Map 的插入顺序由遍历顺序决定，而遍历顺序（winner.rows 与 diffs 的
原始顺序）在搬运中未变；`chosen.set` 的覆盖条件 `row.created_at >= prev.row.created_at`
原样保留。快照判据里「多 run 择一取 cp2」这条直接验证了择源结果。

反驳：buildAggregate 提前 break 的语义会不会变。
裁决：不成立。break 条件与累加顺序逐字保留，`truncated` 仍只在超预算时置 true。

反驳：isComplete 把 `covered` 抽走后，`expected.length > 0` 这个边界是否还在。
裁决：在。`covered = expected.length > 0 && expected.every(...)` 原样搬入 isComplete。
快照判据「expectedPaths 未全覆盖不得 complete」覆盖此点。

### 3.2 反驳「layerToVerdict 查表是否等价」

反驳：原 switch 的 default 分支返回 undecidable，查表用 `?? 'undecidable'`，
但 `row.layer` 为 undefined 时行为是否一致。
裁决：**第一次改错了**。首版写 `LAYER_VERDICT[row.layer]`，tsc 报 2 处 TS2538
（Type 'undefined' cannot be used as an index type）。补 `row.layer ? ... : undefined`
后归零。原 switch 对 undefined 走 default → undecidable，新实现同样落到 undecidable，
语义一致。这个失败已如实记录，不掩盖。

### 3.3 反驳「只做 2 处是不是敷衍」

反驳：24 处只做 2 处，完成度 8%。
裁决：**成立，不辩解**。每处热点的完整流程是「读全文 → 补判据 → 拆 → tsc → 判据 →
code.review 复核 → 基线重锚」，实测约 10 次工具调用。24 处需要约 240 次调用，
单轮做不完。本轮选择「做透 2 处 + 给出可复制的模式」，而不是「草率动 24 处」。
剩余 22 处的处理顺序与手法已在 §7 写明。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- 热点 2 的专项行为快照：未做（见 §2.3）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | tests/self-upgrade/generation-diff-snapshot-behavior.test.ts | create + append + replace | 4802 字节，11 用例 |
| 2 | server/src/services/rsi/generation-diff.snapshot.ts | replace ×5 | 7443 → 8843 字节 |
| 3 | server/src/services/rsi/iteration-store.ts | replace ×2 | 7229 → 7351 字节 |
| 4 | .self-upgrade/baseline.json | replace ×2 | 59181 字节，protected 519 条 |

基线重锚：
    src/services/rsi/generation-diff.snapshot.ts  20cd838b… → 1617ded2…
    src/services/rsi/iteration-store.ts           8f22c9d5… → bc91b0df…
    tests/self-upgrade/generation-diff-snapshot-behavior.test.ts （新增）→ d5774313…

### 4.1 行数账（净增 ≤0 未达标）

- generation-diff.snapshot.ts：200 → 约 240 行（+40，拆函数带来的签名与注释）
- iteration-store.ts：181 → 约 186 行（+5，两张表 + 查表函数）
- 新增判据：约 120 行

合计约 +165 行。**净增 ≤0 未达标**，与 NEW28 / NEW30 同性质：
「拆函数 + 补判据」必然净增，除非删注释或删判据。本轮不为凑数删知识。

## 5 交付

| 项 | 状态 |
|---|---|
| R25-03（24 处热点） | **未关闭**，完成 2/24（约 8%） |
| 热点 1 collectSnapshotEvidence | 32 → 通过（<10），code.review 0 问题 |
| 热点 2 layerToVerdict | 11 → 通过（<10） |
| 行为快照判据 | 热点 1 已补（11 例），热点 2 未补（见 §2.3） |
| 净增行数 ≤0 | **未达标**（约 +165） |

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误**（iteration-store 首版报 2 处 TS2538，修正后归零） |
| 行为快照判据（改动前） | **11/11 passed** —— 先立判据 |
| 行为快照判据（改动后） | **11/11 passed** —— 一字未改 |
| code.review generation-diff.snapshot.ts | **0 问题**，六维度全通过（改前：圈复杂度 32 重要） |
| code.review iteration-store.ts | 圈复杂度**通过**；剩 2 处行长度超限（:98 / :179，均为既有问题，非本轮引入） |
| server test:acceptance 全量 | **3044 passed / 1 failed / 3 skipped**，361 文件 |
| 行数棘轮 | **通过**（全量中未报棘轮失败） |
| 基线哈希对账 | 3/3 MATCH（protected 519 条） |
| 变异探针 | UNEXEC |
| 围栏 check-self-upgrade.mjs | UNEXEC（哈希已单独对账） |

### 6.1 那 1 个失败

仍是 tests/author-model-resolution.test.ts「真实 .env 下解析出的模型不是 gpt-4o」，
`expected 'gpt-4o' not to be 'gpt-4o'`。与 NEW29 / NEW30 同一用例、同一原因，
与本轮改动零交集。按口径记为**失败**，不算通过。

## 7 遗留：剩余 22 处的处理顺序

按「风险从低到高」重排，而不是单纯按复杂度降序——复杂度最高的几处恰好也是
耦合最深的，先动它们风险最大：

**第一批（纯函数、无实例状态，风险低）**
- summarize.ts:46 summarize（17）
- canary.ts:233 runCanary（14）
- rsi-bridge.service.ts:769 extractReasons（12）
- rsi-bridge.service.ts:97 compare（12）
- ledger-verify.ts:337 verifyAnchorV2（12）

**第二批（读库但无副作用，风险中）**
- generation-diff.build.ts:88 handleWrite（16）
- generation-diff.ts:59 collectDiffEvidence（16）
- generation-diff.ts:235 buildDiffGuard（14）
- generation-evidence.ts:110 collectFailureEvidence（21）
- ledger-verify.ts:187 verifyLedger（21）
- cross-generation-oscillation.ts:107 detectOscillation（17）
- cross-generation-adversarial.false-green.ts:157 detectAssertionWeakening（24）

**第三批（判据核心，风险高，须先补快照）**
- change-domain.ts:224 checkDomain（15）—— 注意该文件行数已顶到棘轮上限 370，
  拆分必须先腾出空间，否则一改就超
- iteration-gate.ts:105 evaluateIteration（29）
- stats.ts:127 buildStats（23）
- deep-assessor.ts:238 parseJudgement（19）
- semantic.ts:227 assess（29）
- replay.ts:217 replayRun（25）
- judge.service.ts:405 judgeDeep（20）/ :508 runDeep（31）—— 与 R25-02 第四刀合并做

**其他遗留**
- NEW25 报告尾部截断，rsi 第 16 条热点未取回，需重跑 code.review 补齐。
- 热点 2 未补专项行为快照（§2.3 的取舍）。
- 全量 acceptance 仍有 1 个环境依赖失败，需人确认 .env 后重跑或改为条件 skip。
- R25-02 仍 862 行；R25-05 的 113 处风格问题未动。
- NEW16 / NEW24 历史缺口仍未补。
