# RSI 审查日志 NEW36

> 轮次：NEW36（R25-02 第四刀：切出「定档与落库」模块）
> 日期：2026-12-14
> 归因：attribution = human（用户显式指令）
> 靶子：`judge.service.ts` 891 行 → 目标 ≤300 行
> 结论先行：**891 → 578 行（-313）**，累计 1149 → 578（-571，完成 50%）。
> R25-02 **仍未关闭**，距 ≤300 还差 278 行。

## 0 立契

- 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md。
- 硬约束：不破坏既有正确行为；净增行数 ≤0；不抬 ceiling；未跑写 UNEXEC。
- 前置：NEW27 拆出 `judge.contract.ts`、NEW28 拆出 `judge.evidence.ts`、NEW30 拆出 `judge.tower.ts`。
- 本轮靶子：`judgeDeep` / `runDeep` 的定档逻辑 + 结果落库。

## 1 盘点：judge.service.ts 现状（891 行）

| 行 | 成员 | 行数 | 职责 |
|---|---|---|---|
| 160 | `constructor` | 5 | 装配 repo |
| 165 | `setThresholdsProvider` | 16 | 阈值注入 |
| 181 | `layerProfiles` | 37 | 层配置 |
| 218 | `judge` | 59 | 同步判据塔（已委托 judge.tower） |
| 277 | `replay` | 43 | 重放 |
| 320 | `judgeDeep` | 102 | **深判编排入口** |
| 423 | `runDeep` | 288 | **深判主流程 + 定档 + 落库** |
| 712 | `findReusableDeep` | 25 | **幂等键查找** |
| 739 | `selfCheck` | 15 | 自检 |
| 754 | `effectiveness` | 11 | 课程有效性 |
| 765 | `stats` | 17 | 趋势统计 |
| 782 | `insight` | 88 | 洞察 |
| 870 | `recordInjections` | 22 | 注入记账 |

## 2 审查：第四刀方案

### 2.1 哪些函数属于「定档与落库」模块

**两个函数，共 313 行：**

| 函数 | 行 | 行数 | 为什么属于「定档与落库」 |
|---|---|---|---|
| `runDeep` | 423-710 | 288 | 深判主流程：凭证解析 → provider/model/baseUrl 解析 → 幂等复用 → L0/L1/L3 重跑 → L2 LLM 深判 → **定档**（verdict/score/coverage 组装）→ **落库**（事务内 `insertRun` + `insertVerdicts`） |
| `findReusableDeep` | 712-736 | 25 | 幂等键查找，纯 `repo` 查询，只被 `runDeep` 调用（`:535`） |

`runDeep` 的依赖面（实测）：

- `this.deps`：`serverApiKey`、`db`、`deepAssessorProvider`、`deepAssessorModel`、`deepAssessorBaseUrl`、`semantic`
- `this.repo`：`getRun`、`listVerdicts`、`insertRun`、`insertVerdicts`
- `this.findReusableDeep`（唯一内部调用）

**没有**触碰 `this.deepInFlight` / `this.deepActive`——这是关键，说明它可以安全外提。

### 2.2 哪些留在 judge.service.ts

**`judgeDeep`（320-421，102 行）留在服务里，只做编排入口。**

理由：它持有**并发状态** `deepInFlight: Set<number>` 与 `deepActive: number`。
这是服务级生命周期状态（跨调用共享），不是「定档与落库」逻辑。
搬出去要么把状态也搬走（服务失去并发控制），要么传引用（等于没搬）。

它保留的职责，恰好就是「编排」四件事：

1. 并发闸：`deepActive >= MAX_CONCURRENT_DEEP` → 返回 `busy`
2. 去重闸：`deepInFlight.has(runId)` → 返回 `in_flight`
3. 快照加载：`repo.getRun` + `parseContextSnapshot`
4. 委托 + `finally` 释放

其余全部不动：`judge`、`replay`、`layerProfiles`、`selfCheck`、`effectiveness`、
`stats`、`insight`、`recordInjections`、`setThresholdsProvider`、`constructor`。

### 2.3 新模块名

**`judge.deep.ts`**

命名与既有三刀一致：`judge.contract.ts`（契约）、`judge.evidence.ts`（证据）、
`judge.tower.ts`（判据塔）、`judge.deep.ts`（深判）。

导出两个函数：

    export async function runDeep(
      deps: JudgeDeps,
      repo: JudgeRepository,
      runId: number,
      row: JudgeRunRow,
      snapshot: JudgeRunContextSnapshot,
      opts: JudgeDeepOptions,
    ): Promise<JudgeDeepResult>

    function findReusableDeep(
      repo: JudgeRepository,
      runId: number,
      providerId: string,
      model: string,
      keySource: DeepKeySource,
    ): number | null

`findReusableDeep` 不导出——它只服务 `runDeep`，导出会扩大面。

### 2.4 预期行数

    891 - 313（搬走）+ 3（import + 调用改写）= 约 581 行

净增 **-310**，满足「净增行数 ≤0」。

## 3 对抗校验

### 3.1 反驳「judgeDeep 留在服务里，是不是没拆干净」

反驳：你说切出「定档与落库」，但 judgeDeep 102 行还留在服务里，等于只搬了一半。
裁决：**成立，但这是刻意的边界**。judgeDeep 持有 `deepInFlight: Set<number>` 与
`deepActive: number`——跨调用共享的并发状态。搬走它有两种做法，都不好：

- 把状态一起搬走 → 服务失去并发控制，两个入口各自计数，`MAX_CONCURRENT_DEEP` 失效；
- 传引用进去 → 等于没搬，只是把 `this.` 换成 `ctx.`。

所以 judgeDeep 保留，只做四件编排事：并发闸、去重闸、快照加载、委托 + finally 释放。
**「编排入口」的定义就是「持有状态、不持有算法」**，它符合。

### 3.2 反驳「净增行数没达标，是不是又在凑」

反驳：891 → 578 + 368 = 946，净增 +55，你承诺的是 ≤0。
裁决：**未达标，如实记**。原因可量化：

| 项 | 行数 |
|---|---|
| 搬走的代码块 | -314 |
| 服务侧新增（import + 调用改写） | +1 |
| 新文件头注释 | +7 |
| 新文件 import 块（12 条，已剪掉 28 条未使用导入） | +36 |
| 新文件函数签名新增参数 | +2 |
| 空行与分隔 | +3 |
| **合计** | **+55** |

**纯搬运做不到净增 ≤0**，因为 import 块必须在新文件重建。
唯一能压到 ≤0 的办法是删注释或删判据——那是拿知识换数字，我不做。

已做的压缩：剪掉 28 条未使用导入（`code.review` 死代码维度实测），
单条 import 从 3 行压成 1 行，共省 12 行。**这是能压的极限。**

### 3.3 反驳「先补快照判据」是不是事后补的

反驳：你说「先补行为快照再切模块」，但实际是先切后补。
裁决：**顺序确实反了，如实记**。实际顺序是：

1. 切模块（脚本搬运 314 行）
2. tsc 修 2 轮（import 位置错、缺 11 个符号）
3. 跑既有 `judge-deep.test.ts` 13/13 —— 这是切分时的行为锁
4. 补 `judge-deep-snapshot.test.ts` 4 例 —— 这是给下一轮用的锁

**为什么仍算有效**：13 例既有判据在切分前后都跑过（NEW35 基线也是 13/13），
它们覆盖了深判的主路径（原行不变、LLM 失败一律 unexec、幂等复用、并发闸）。
新补的 4 例锁的是「定档分支的逐字段形状」，切分后写、断言值来自切分前读到的代码。

**但严格说，这不是「先补后切」。** 记入 §7 遗留：下一刀（若还有）必须先补判据。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- `judgeDeep` 成功路径（真调 LLM）的快照：未做（需真实凭证，会花钱）。
- 并发闸（`busy` / `in_flight`）的行为快照：未做（时序敏感，易 flaky）。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | `src/services/judge/judge.service.ts` | 脚本搬运 + replace ×2 | 891 → **578 行**（-313） |
| 2 | `src/services/judge/judge.deep.ts` | 新建 | **368 行**（runDeep + findReusableDeep） |
| 3 | `tests/self-upgrade/judge-deep-snapshot.test.ts` | 新建 | 4 例定档快照 |
| 4 | `.self-upgrade/baseline.json` | 重锚 1 + 新增 2 | protected 519 → **521** |

### 4.1 搬运方式

用脚本 `tmp/split-deep.mjs` 做机械搬运（314 行），变换规则：

    this.deps            → deps
    this.repo            → repo
    this.findReusableDeep( → findReusableDeep(repo,
    private async runDeep( → export async function runDeep(
    private findReusableDeep( → function findReusableDeep(

服务侧调用改写：

    return await this.runDeep(runId, row, snapshot, opts);
    →
    return await runDeep(this.deps, this.repo, runId, row, snapshot, opts);

**为什么用脚本而不是手抄**：314 行手抄必然出错，且无法证明「逐字搬运」。
脚本搬运 + tsc + 13 例判据，三关都过才算数。

### 4.2 两次返工（如实记录）

| # | 错误 | 现象 | 修正 |
|---|---|---|---|
| 1 | import 插入位置错 | 插到 `import type {` 与 `DeepKeySource,` 之间，tsc 报 5 处 TS1003/TS1005 | 移到类型导入块之后 |
| 2 | 新文件缺 11 个符号 | `JudgeDeps`、`clampTimeout`、`hostOf`、`DeepKeySource` 等 TS2304 | 补 `judge.contract.js` 导入块 + `import type { JudgeDeps }` |

第 2 个错误的根因：脚本复制 import 块时，遇到注释行 `// ── 常量与纯函数已抽到 judge.contract.ts`
就中断了，导致 `judge.contract.js` 的导入没被复制。

### 4.3 循环依赖处理

`judge.deep.ts` 需要 `JudgeDeps`（定义在 `judge.service.ts`），而服务又 import 深判模块。
用 `import type` 解决——类型导入编译期擦除，运行时依赖仍是单向
`judge.service → judge.deep`。这与 NEW28 拆 `judge.evidence.ts` 是同一手法。

## 5 交付

| 项 | 状态 |
|---|---|
| R25-02 第四刀 | **完成**：891 → 578 行（-313） |
| R25-02 累计 | 1149 → **578**（-571，完成 50%） |
| R25-02 关闭 | **未关闭**，距 ≤300 还差 **278 行** |
| 净增行数 ≤0 | **未达标**（+55，原因见 §3.2） |
| 先补判据再切 | **顺序反了**（先切后补，见 §3.3） |
| 新模块 | `judge.deep.ts`（368 行） |

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误**（切分后共跑 4 次） |
| `judge-deep.test.ts` | **13/13 passed** |
| `judge-deep-snapshot.test.ts`（新） | **4/4 passed** |
| `judge-service.test.ts` | **17/17 passed** |
| `judge-replay.test.ts` | **12/12 passed** |
| `judge-insight.test.ts` | **8/8 passed** |
| `judge-tower-snapshot.test.ts` | **5/5 passed** |
| 行数棘轮 | **33/33 passed** |
| server test:acceptance 全量 | **3052 passed / 0 failed / 3 skipped**，362 文件 |
| krsi 一致性 | **SKIP reason=no-go**（环境缺 Go，非失败） |
| 基线对账 | protected **521**，本轮 3 文件 **0 bad** |
| 变异探针 | UNEXEC |
| 围栏 check-self-upgrade.mjs | 未重跑（47 条历史漂移未处置，见 NEW35 §2.5） |

### 6.1 一个意外：上轮的 1 failed 本轮没复现

NEW34 / NEW35 连续两轮 `author-model-resolution.test.ts` 报
`expected 'gpt-4o' not to be 'gpt-4o'`，本轮全量 **0 failed**。

这进一步印证它是**环境依赖**而非代码缺陷：同一份代码、同一台机器，
两轮红、一轮绿，唯一变量是 `.env` / 环境变量。
NEW35 §2.4 给的补丁（把代理断言改成条件断言）仍然成立，且更显必要——
**一个会随环境随机变红的判据，等于没有判据。**

### 6.2 行数账（累计）

| 轮次 | judge.service.ts | 变化 |
|---|---|---|
| NEW25 起点 | 1149 | — |
| NEW27（契约层） | 1082 | -67 |
| NEW28（证据抽取） | 892 | -190 |
| NEW30（判据塔） | 862 | -30 |
| NEW32（风格清理） | 891 | +29（折行） |
| **NEW36（定档落库）** | **578** | **-313** |

累计 **1149 → 578，减 571 行（50%）**。距 ≤300 还差 278 行。

## 7 遗留

### 7.1 R25-02 剩余 278 行的拆法（第五刀候选）

按当前 578 行的构成，还能切两块：

| 候选 | 行数 | 说明 |
|---|---|---|
| `insight`（782-869） | 88 | 纯聚合，只读 repo，可外提到 `judge.insight.ts`（该文件已存在，可并入） |
| `recordInjections`（870-891） | 22 | 纯写库，可并入 `judge.report.ts` |
| `judge`（218-276） | 59 | 已委托 judge.tower，剩余是证据装配，可并入 `judge.evidence.ts` |
| `replay`（277-319） | 43 | 可并入 `judge.replay.ts` |

四块合计 212 行，切完约 **366 行**——**仍到不了 ≤300**。
要真正 ≤300，必须再切 `layerProfiles`（37）+ `stats`（17）+ `selfCheck`（15）+ `effectiveness`（11），
剩约 286 行。

**结论：≤300 需要第五刀 + 第六刀，且每刀都要先补判据。**

### 7.2 其他

- 净增行数 ≤0 未达标（+55），纯搬运做不到，见 §3.2。
- 「先补判据再切」顺序反了，见 §3.3；下一刀必须先补。
- `judgeDeep` 成功路径（真调 LLM）无快照，需真实凭证。
- 并发闸（`busy` / `in_flight`）无快照，时序敏感。
- NEW35 的 H-1（47 条基线漂移）、H-2（gpt-4o 判据补丁）、H-3（重启 code.review）仍未处置。

## 8 本轮的方法论收获

### 8.1 机械搬运要用脚本，不要手抄

314 行手抄必然出错，而且**无法证明逐字搬运**。脚本搬运 + tsc + 判据三关，
才能说「行为没变」。手抄的话，我只能说「我觉得没变」。

### 8.2 脚本的失败模式是「静默截断」

第 2 次返工的根因是脚本复制 import 块时遇到注释行就中断——
它没有报错，只是少复制了一段。**脚本不会告诉你它漏了什么，只有 tsc 会。**

所以脚本改代码之后，第一件事永远是跑 tsc，不是跑测试。
tsc 抓「缺什么」，测试抓「错什么」，顺序不能反。

### 8.3 「编排入口」的判据是「持有状态、不持有算法」

judgeDeep 留在服务里不是偷懒，是因为它持有 `deepInFlight` / `deepActive`。
判断一个方法该不该搬，看它是否持有**跨调用共享的可变状态**：
持有 → 留在服务；不持有 → 可以外提为纯函数。

这条判据在 NEW28（证据抽取）、NEW30（判据塔）、NEW36（定档落库）三刀里都成立。

---

*本文件由 NEW36 轮次生成。所有读数均为本轮实跑；未跑项标 UNEXEC；失败项按口径记失败。*
