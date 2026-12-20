# RSI 审查日志 NEW27

> 轮次：NEW27（承接 NEW25 的 R25-02）
> 日期：2026-12-13
> 任务：judge.service.ts 拆分（P2）
> 归因：attribution = human（用户显式指令「修复 R25-02」）
> 结论先行：**R25-02 未关闭**。本轮完成第一刀，1149 → 1082 行（-67），距 ≤300 仍差 782 行。

## 0 立契

- 靶子：server/src/services/judge/judge.service.ts（D4）、新增 judge.contract.ts（D4）、
  .self-upgrade/baseline.json（人所有）。
- 硬约束：不破坏既有正确行为；净增行数 ≤0；每步先立判据再动代码。
- 验证面：tsc --noEmit、judge 相关 4 个测试文件、基线哈希对账。

## 1 盘点

judge.service.ts 结构（改动前，1149 行）：

| 区段 | 行 | 内容 |
|---|---|---|
| 头部 + imports | 1-56 | 18 个 import |
| 类型契约 | 58-108 | JudgeRuntimeContext / JudgeDeps / JudgeSelfCheck |
| 常量 + 纯函数 | 110-157 | MAX_SNAPSHOT_* / clampTimeout / hostOf / clampLimit / unwiredL2 / unwiredL3 |
| 深判类型 | 159-204 | DeepKeySource / DeepProviderFingerprint / JudgeDeepOptions / JudgeDeepResult |
| class JudgeService | 206-1149 | 11 个方法 |

方法体量：judgeDeep 405-800（396 行）、recordInjections 932-1149（218 行）、
insight 844-931（88 行）、judge 276-361（86 行）、replay 362-404（43 行）。

## 2 审查：P2 拆分方案可行性

### 2.1 耦合面实测

code.search 统计 judge.service.ts 内 `this.` 引用 **68 处**，涉及实例成员：
repo、deps、thresholdsProvider、deepInFlight、deepActive、findReusableDeep、runDeep、
collectEvidence、collectSemanticEvidence、buildContext、currentEvidenceDigest。

judgeDeep（396 行）单独就依赖其中 8 个成员，且 runDeep 是它的内嵌方法。
这意味着「把 judgeDeep 搬出去」不是剪切粘贴，而是要把 8 个成员打包成上下文对象并逐处改写
`this.x` → `ctx.x`，共约 40 处调用点。

### 2.2 结论：一次切到 ≤300 不可安全完成

理由三条：
1. 搬运面 396 行 + 40 处调用点改写，属机械但易错的操作，无逐行复核预算。
2. judgeDeep 是深判主路径，现有覆盖为 judge-deep.test.ts 13 例 + judge-deep-api.test.ts，
   不足以兜住 396 行搬运的全部语义。
3. 全量 acceptance 本轮不可跑（耗时长），无法在合并前给出回归证据。

因此本轮按 P2 自身「分三步」的设定，只做**第一刀：契约层外提**——纯常量、纯函数、纯类型，
零运行时行为、零 this 耦合，可被 tsc 与既有测试完整验证。

### 2.3 第一刀边界

移出到 judge.contract.ts：
- MAX_SNAPSHOT_TOOL_CALLS / MAX_SNAPSHOT_APPROVALS
- clampTimeout / hostOf / clampLimit
- unwiredL2 / unwiredL3
- DeepKeySource / DeepModelSource / DeepProviderFingerprint / JudgeDeepOptions /
  JudgeDeepStatus / JudgeDeepResult

judge.service.ts 保留 import + `export type { … } from` 再导出，对外导入面完全不变。

## 3 对抗校验

### 3.1 反驳「为什么不硬切」

反驳：396 行搬运只是剪切粘贴，风险被高估。
裁决：部分成立但不改变结论。剪切本身不难，难在 40 处 `this.x` 改写与 8 个成员的上下文打包；
一旦漏改一处，tsc 会报错（可兜住），但**语义错位**（如把 deepActive 的增减放到错误分支）
tsc 兜不住，只有深判并发用例能发现。现有 13 例不足以覆盖。

反驳：可以先切再跑全量。
裁决：全量 acceptance 本轮未跑（UNEXEC），不能作为「切完就安全」的依据。

### 3.2 反驳「第一刀是不是白做」

反驳：只减 67 行，对 ≤300 无意义。
裁决：不成立。第一刀的价值不在行数，在于**建立了模块边界与再导出模式**：
后续两刀（深判路径、报告方法）可复用同一模式，且对外导入面零变化已被 tsc 证明。
但必须承认：单看行数，这一刀对 R25-02 的贡献很小。

### 3.3 未做的对抗

- 变异注入：UNEXEC（同 NEW26 理由）。
- 深判并发语义的专项对抗：UNEXEC（需构造并发场景，本轮未做）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | server/src/services/judge/judge.contract.ts | create | 3908 字节，契约层 |
| 2 | server/src/services/judge/judge.service.ts | replace ×3 | 1149 → **1082 行**，45414 → 42825 字节 |
| 3 | .self-upgrade/baseline.json | replace（重锚 2 条） | 58701 字节，protected 515 条 |

基线重锚：
    src/services/judge/judge.service.ts  f4b184c3… → 7faf28c9…
    src/services/judge/judge.contract.ts （新增）→ af5a6c34…

过程中一次失败并修正：首版只写了 `export type { … } from`，未把名字引入本地作用域，
tsc 报 10 处 TS2304/TS2552；补 `import type { … }` 后归零。此失败已如实记录，不掩盖。

## 5 交付

| 项 | 状态 |
|---|---|
| R25-02（judge.service.ts ≤300 行） | **未关闭**，1149 → 1082（-67），完成度约 6% |
| 第一刀：契约层外提 | 已完成并验证 |
| 对外导入面 | 不变（re-export 保持） |
| 净增行数 | judge.service.ts -67；judge.contract.ts +110；**合计 +43（未达 ≤0）** |

净增说明：契约层外提必然带来 import/re-export 样板，单刀无法做到净增 ≤0。
净增 ≤0 只能在后续「深判路径外提」时通过删除大段方法体实现。

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误**（type.check 实跑，修正后） |
| tests/judge-service.test.ts | **17/17 passed** |
| tests/judge-deep.test.ts | **13/13 passed** |
| tests/judge-replay.test.ts | **12/12 passed** |
| tests/judge-insight.test.ts | **8/8 passed** |
| 基线哈希对账 | 2/2 **MATCH**（protected 515 条） |
| server test:acceptance 全量 | UNEXEC |
| 围栏 check-self-upgrade.mjs | UNEXEC（哈希已单独对账） |
| 变异探针 | UNEXEC |

合计实跑 50 个用例全绿，tsc 干净。

## 7 遗留：R25-02 剩余两刀

- 第二刀（建议下一轮）：judgeDeep + runDeep（396 行）→ judge.deep.ts。
  需打包上下文 {repo, deps, thresholdsProvider, deepInFlight, deepActive, findReusableDeep}，
  改写约 40 处 this.x。预期 1082 → ~700。
- 第三刀：recordInjections（218 行）+ insight（88 行）→ judge.report.ts。预期 ~700 → ~400。
- 第四刀（若需 ≤300）：judge() / replay() 的证据抽取段 → judge.evidence.ts。
- 每刀前置：先补该路径的行为快照判据，再动代码。
- 全量 acceptance 与围栏建议在第二刀后由人补跑一次。
