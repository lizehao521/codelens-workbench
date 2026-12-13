# RSI 审查日志 NEW30

> 轮次：NEW30（R25-02 第三刀）
> 日期：2026-12-13
> 任务：切出判据塔执行模块 judge.tower.ts；先补行为快照判据再动代码
> 归因：attribution = human（用户显式指令）
> 结论先行：judge.service.ts **892 → 862 行（-30）**，累计 1149 → 862（-287）。
> 行为快照判据已补（5 例），搬运前后一字未改地通过。R25-02 仍未关闭，距 ≤300 差 562 行。

## 0 立契

- 靶子：server/src/services/judge/judge.service.ts（D4）、新增 judge.tower.ts（D4）、
  新增 tests/self-upgrade/judge-tower-snapshot.test.ts（D4）、.self-upgrade/baseline.json。
- 硬约束：不破坏既有正确行为；先立判据再动代码；净增行数 ≤0。
- 验证面：tsc、行为快照判据、judge 相关测试、全量 acceptance、基线哈希对账。

## 1 盘点

judge.service.ts 改动前 892 行，方法分布：

| 方法 | 行 | 行数 | 职责 |
|---|---|---|---|
| judge | 215-293 | 79 | 编排：抽证据 → 跑塔 → 装配快照 → 落库 |
| replay | 301-328 | 28 | 复算，委托 replayRun |
| judgeDeep | 344-716 | 373 | 深判（下一刀目标） |
| findReusableDeep | 717-739 | 23 | 深判复用查找 |
| selfCheck / effectiveness / stats | 740-782 | 43 | 只读报告 |
| insight | 783-870 | 88 | 洞察聚合 |
| recordInjections | 871-890 | 20 | 注入记录 |

第三刀目标：judge() 内的塔执行段（原 223-257，35 行）——金丝雀自证、L0 判据、
工具纪律闸、代码修复族读数、L2 语义、L3 声明-证据一致性、汇总定档。

## 2 审查：第三刀方案

### 2.1 先补判据（本轮补上了 NEW28 欠的那笔）

新建 tests/self-upgrade/judge-tower-snapshot.test.ts，5 个用例，在**未改动任何源码**时先跑通：

1. 正常任务：塔输出确定且可重复——同一 fixture 连跑两次，判据序列（layer:criterion）、
   状态序列、verdict/score/coverage/towerExecuted/towerTotal 逐字段一致。
2. 塔结构不变式：层名 ∈ {L0,L1,L2,L3}、判据名非空、判据键唯一、状态 ∈ {pass,fail,unexec,skip}。
3. 失败任务：必须产出 fail，且 verdict === 'fail'（fail 优先于覆盖率）。
4. 空任务：无工具调用时不得判 pass，coverage < 1。
5. L2 未注入语义评估器时如实记 unexec，不冒充 pass。

设计取舍：不写死「判据条数 = N」这类常量。理由是常量会随判据增删而变，
变成「改判据就得改快照」的耦合；而「两次运行一致 + 结构不变式 + 语义事实」三条
已经能锁住搬运是否改变行为，且不会因合法增删判据而假红。

### 2.2 切分边界

judge.tower.ts 导出 `runTower(input: TowerInput): TowerOutcome`：

    TowerInput  = { thresholds, evidence, semanticEvidence, semantic?, profiles }
    TowerOutcome = { canary, l0Trusted, l0, l2, l3, discipline, evalRate, verdicts, summary }

边界原则：**只做「给定证据与阈值，产出判据与摘要」，不碰 DB、不写库、不读时钟。**
落库（insertRun / insertVerdicts）与快照装配（buildContext）仍留在 judge.service.ts，
那是编排职责，不是塔的职责。

### 2.3 为什么不是「把 judge() 整个搬走」

judge() 里混了三件事：抽证据（已搬）、跑塔（本轮搬）、装配快照 + 落库（留）。
把整个 judge() 搬走等于把「写库」也搬进塔模块，会让塔从纯函数退化成有副作用的服务，
replay 复用塔时就得绕开写库分支——那正是 replay.js 当初独立成文件要避开的坑。

## 3 对抗校验

### 3.1 反驳「快照判据是不是自证」

反驳：判据是在改动前写的，但断言是「两次运行一致」，任何确定性实现都能过，
锁不住具体行为。
裁决：部分成立。确定性断言确实锁不住「值变了但依然确定」的情形。
但本轮同时加了三条语义事实断言（正常任务 pass、失败任务 fail、空任务非 pass、
L2 恒 unexec），这些是行为契约而非实现细节，值若漂移会红。
残余风险：判据条数与具体 detail 文本未锁。已记入 §7。

### 3.2 反驳「净增行数是否达标」

反驳：judge.service.ts -30，但 judge.tower.ts +85、快照判据 +110，总量是增的。
裁决：**成立，必须承认未达标**。实测：
- judge.service.ts：892 → 862（-30）
- judge.tower.ts：新建 3644 字节 / 约 85 行
- judge-tower-snapshot.test.ts：新建 4751 字节 / 约 110 行
- 合计约 +165 行

净增 ≤0 在「纯搬运 + 加样板 + 补判据」模式下不可能达成。本轮选择保留判据与注释，
不为凑行数删知识。此项记为**未达标**，与 NEW28 同性质。

### 3.3 反驳「删导入会不会删错」

反驳：runCanary / L0_CRITERIA / adversarialClaimEvidence 看起来也该删。
裁决：**差点删错**。code.search 复核发现这三个符号在 judgeDeep 内仍被使用
（:549 / :551 / :615 / :718），只有 runToolDisciplineGates、evalPassRateGate、
buildSemanticEvidence、unwiredL2、unwiredL3 是真未使用。
这条记下来：**删导入前必须全文件检索，不能凭「刚搬走了」的印象删。**

### 3.4 未做的对抗

- 变异注入：UNEXEC（需改受保护文件再还原，风险高于收益）。
- 深判路径专项对抗：UNEXEC（judgeDeep 未动）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | tests/self-upgrade/judge-tower-snapshot.test.ts | create + append | 4751 字节，5 用例 |
| 2 | server/src/services/judge/judge.tower.ts | create + append | 3644 字节，runTower |
| 3 | server/src/services/judge/judge.service.ts | replace ×4 | 892 → **862 行**，35023 → 33595 字节 |
| 4 | .self-upgrade/baseline.json | replace（重锚 3 条） | 59045 字节，protected 518 条 |

judge.service.ts 的 4 处替换：
1. 塔执行段（35 行）→ runTower 调用 + 解构（7 行）
2. 加 `import { runTower } from './judge.tower.js'`
3. 合并 canary/semantic 两行导入，去掉 runToolDisciplineGates / evalPassRateGate / buildSemanticEvidence
4. 去掉 contract 导入里的 unwiredL2 / unwiredL3

基线重锚：
    src/services/judge/judge.service.ts  a20f7458… → 5d560b5d…
    src/services/judge/judge.tower.ts    （新增）→ d05a9bdc…
    tests/self-upgrade/judge-tower-snapshot.test.ts （新增）→ 6ad4b2e4…

## 5 交付

| 项 | 状态 |
|---|---|
| R25-02（judge.service.ts ≤300 行） | **未关闭**，累计 1149 → 862（-287），完成度约 33% |
| 第三刀：判据塔执行模块外提 | 已完成并验证 |
| 先补行为快照判据 | **已完成**（补上 NEW28 欠的那笔） |
| 净增行数 ≤0 | **未达标**（合计约 +165，见 3.2） |

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误**（两次，删导入前后各一次） |
| 行为快照判据（改动前） | **5/5 passed** —— 先立判据 |
| 行为快照判据（改动后） | **5/5 passed** —— 一字未改，证明行为未变 |
| tests/judge-service.test.ts | **17/17 passed** |
| tests/judge-deep.test.ts | **13/13 passed** |
| tests/judge-replay.test.ts | **12/12 passed** |
| tests/judge-layer-coverage.test.ts | **9/9 passed** |
| tests/judge-canary.test.ts | **9/9 passed** |
| server test:acceptance 全量 | **3033 passed / 1 failed / 3 skipped**，360 文件 |
| 行数棘轮 | **通过**（全量中未报棘轮失败） |
| 基线哈希对账 | **5/5 MATCH**（protected 518 条） |
| 变异探针 | UNEXEC |
| 围栏 check-self-upgrade.mjs | UNEXEC（哈希已单独对账） |

### 6.1 那 1 个失败

仍是 tests/author-model-resolution.test.ts「真实 .env 下解析出的模型不是 gpt-4o」，
`expected 'gpt-4o' not to be 'gpt-4o'`。与 NEW29 同一用例、同一原因（本机 .env 的
TRIAL_MODEL 解析为 gpt-4o），与本轮改动零交集。按口径记为**失败**，不算通过。

## 7 遗留

- **R25-02 剩余 562 行**。第四刀：judgeDeep + runDeep（373 行）→ judge.deep.ts，
  预期 862 → ~490。这是风险最高的一刀：8 个实例成员、约 40 处 this.x 改写。
- 第五刀：insight（88）+ recordInjections（20）+ 只读报告（43）→ judge.report.ts，
  预期 ~490 → ~340。
- 第六刀（若需 ≤300）：judge() 剩余编排段与 replay() 收口。
- 快照判据残余风险：未锁判据条数与 detail 文本，值漂移但保持确定时不会红。
- 删导入的教训：必须全文件检索，本轮差点误删 judgeDeep 仍在用的三个符号。
- 全量 acceptance 仍有 1 个环境依赖失败，需人确认 .env 后重跑或改为条件 skip。
- NEW16 / NEW24 历史缺口仍未补。
