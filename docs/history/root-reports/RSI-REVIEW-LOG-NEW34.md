# RSI 审查日志 NEW34

> 轮次：NEW34（九轮闭环最终复验与汇总）
> 日期：2026-12-13
> 范围：NEW25 → NEW33 全部修复的最终验证
> 归因：attribution = human（用户显式指令）
> 结论先行：**九轮改动全部通过复验**（tsc 0 错、client 297/297、棘轮 33/33、我方 20 文件哈希全 MATCH）。
> 但**围栏 `check-self-upgrade.mjs` 实测 exit 1**，原因是 47 条**先于九轮存在**的基线漂移，
> 与九轮改动零交集。这条必须由人处置，不能由我重打基线。

## 0 立契

- 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md。
- 硬约束：不伪造证据；未跑写 UNEXEC；不抬 `scripts/file-size-baseline.json` 的 ceiling；
  不擅自重打 `.self-upgrade/baseline.json`（重打属人所有动作）。
- 验证面：server tsc、server test:acceptance、client typecheck+test、行数棘轮、
  基线哈希对账、围栏 `check-self-upgrade.mjs`。
- 落盘目标：RSI-REVIEW-LOG-NEW34.md（本文件）。

## 1 盘点：九轮修复清单

| 轮次 | 主题 | 源码改动 | 新增文件 | 关闭/推进 |
|---|---|---|---|---|
| NEW25 | rsi 62 + judge 17 + self-upgrade 2 首审 | 0 | 0 | 发现 R25-01～R25-06 |
| NEW26 | 修 R25-01（D4 漏后端判据） | change-domain.ts | 判据 1 份（7 例） | **R25-01 关闭** |
| NEW27 | R25-02 第一刀（契约层外提） | judge.service.ts | judge.contract.ts | 1149 → 1082 |
| NEW28 | R25-02 第二刀（证据抽取） | judge.service.ts | judge.evidence.ts | 1082 → 892 |
| NEW29 | R25-04 死代码 + 全量复验 | threats.ts | 0 | **R25-04 关闭**；修 R29-01 |
| NEW30 | R25-02 第三刀（判据塔） | judge.service.ts | judge.tower.ts + 判据 1 份（5 例） | 892 → 862 |
| NEW31 | R25-03 圈复杂度 2/24 | snapshot.ts、iteration-store.ts | 判据 1 份（11 例） | 32→通过、11→通过 |
| NEW32 | R25-05 代码风格 | 13 文件 | 0 | 90 → 67 条 |
| NEW33 | NEW16/NEW24 补审 | 0 | 0 | 发现 R33-01～R33-05 |

### 1.1 累计账

- **源码文件改动 17 个**：rsi 9（change-domain、controlled-release、false-green、threats、
  adversarial、bridge、oscillation、generation-diff.snapshot、iteration-store）
  + judge 8（judge.service、judge.evidence、criteria、plan-admission-evidence、red-team、stats
  + 新增 judge.contract、judge.tower）。
- **新增模块 3 个**：judge.contract.ts、judge.evidence.ts、judge.tower.ts。
- **新增判据 3 份 / 23 例**：change-domain-backend-judge（7）、judge-tower-snapshot（5）、
  generation-diff-snapshot-behavior（11）。
- **完全关闭的问题 3 条**：R25-01（阻塞）、R25-04、R29-01（我自己引入的棘轮超标）。
- **部分完成 3 条**：R25-02（1149→862，完成 75%）、R25-03（2/24）、R25-05（23/90）。
- **未动 6 条**：R25-06（误报）、R33-01～R33-05（NEW33 新发现，待人工 promote）。

## 2 审查：全量复验读数

全部为**本轮实跑**，非继承。

| # | 项 | 命令 | 回执 |
|---|---|---|---|
| 1 | server 类型面 | `type.check(server)` | **exit 0，0 错误** |
| 2 | server 验收面 | `agent_verify(server)` | **3044 passed / 1 failed / 3 skipped**，361 文件 |
| 3 | client 类型面 | `agent_verify(client)` → typecheck | **exit 0**（16884ms） |
| 4 | client 测试面 | `agent_verify(client)` → test | **297 passed / 59 文件，全绿**（30388ms） |
| 5 | 行数棘轮 | `test.run(file-size-ratchet)` | **33/33 passed** |
| 6 | 基线对账（全量） | node 脚本 | protected **519**，diff **47**，missing **0** |
| 7 | 基线对账（九轮文件） | node 脚本 | **20/20 MATCH，0 bad** |
| 8 | 围栏 | `node server/scripts/check-self-upgrade.mjs` | **exit 1**（详见 §3.2） |

### 2.1 那 1 个失败

`tests/author-model-resolution.test.ts`：

    expect(model).not.toBe('gpt-4o');
    AssertionError: expected 'gpt-4o' not to be 'gpt-4o'

本机 `.env` 的 `TRIAL_MODEL` 解析成了 `gpt-4o`，而该用例断言「真实 .env 下解析出的模型不是 gpt-4o」。
该用例只读 `process.env`，与九轮改动的 17 个文件**零交集**。
按口径记为**失败**，不算通过。处置需人确认 `.env` 后重跑，或改为条件 skip（属判据层修改，需 promote）。

### 2.2 与 NEW25 锚点的对比

| 项 | NEW25 锚点 | NEW34 实测 | 说明 |
|---|---|---|---|
| server 测试文件数 | 162 | **361** | 套件在九轮之外大幅扩容，非本轮造成 |
| server 通过数 | 1512 | **3044** | 同上 |
| client 通过数 | 136 | **297** | 同上 |
| 基线 protected | 278（MANUAL 口径）/ 519（实测） | **519** | 口径差异见 NEW26 §7，仍未澄清 |

**注意**：测试数从 1512 涨到 3044 不是九轮的功劳。九轮只新增 23 例判据。
这个差额来自其他并行工作，本文件不认领。

## 3 对抗校验

### 3.1 反驳「47 条基线漂移是不是九轮造成的」

反驳：你改了 17 个文件，基线报 47 条 diff，肯定有你没重锚的。
裁决：**不成立，有逐条证据**。

九轮改动的 20 个受保护文件（17 源码 + 3 判据）**全部 MATCH**：

    mine 20 match 20 bad 0

而 47 条 diff 的构成，逐类看都不是九轮碰过的：

| 类别 | 例 | 九轮是否碰过 |
|---|---|---|
| 测试文件 | tests/checkpoint.service.test.ts、tests/mcp-connector.test.ts | 否 |
| code-review 测试 | tests/code-review/dfx.validation.test.ts | 否 |
| self-upgrade 测试 | tests/self-upgrade/code-search.test.ts 等 6 个 | 否 |
| 构建配置 | vitest.config.ts、krsi/go.mod | 否 |
| rsi 其他模块 | src/services/rsi/rsi-bridge.service.ts、scheduler-verdict.ts | 否 |
| client 测试 | client/tests/*.test.tsx 共 19 个 | 否 |
| 脚本 | scripts/self-upgrade-loop.ts、judge-audit.mjs 等 9 个 | 否 |
| 后台产出 | self-upgrade/backlog.json | 否 |

结论：**47 条漂移先于 NEW25 存在**。最可能的来源是 RSI 后台循环
（AGENTS.md §4 提到它会自然落盘 `.self-upgrade/rejections.jsonl`、ledger、candidates）
以及更早轮次（NEW14–NEW23）的改动未重锚。

### 3.2 反驳「围栏红了，是不是九轮把闸门搞坏了」

反驳：围栏 exit 1，说明这次不构成升级。
裁决：**围栏红是事实，但归因不是九轮**。围栏自己的输出分两段：

    PASS  判据指纹未变 9ff3f552d179…
    PASS  类型检查通过（tsc --noEmit）
    PASS  判据自证通过（每份判据都有反向断言）
    PASS  判据通过：tests/self-upgrade/unexec-third-state.test.ts
    JUDGE_VERDICT=pass
    结论：围栏未通过 —— 这次不构成一次升级。

**四项 PASS + JUDGE_VERDICT=pass，只有「受保护文件被修改」这一项 FAIL。**
而 FAIL 的清单（18 个 modified + 约 30 个新增）与 §3.1 的 47 条漂移同源。

围栏自己的提示也指向同一处置：

    → 若这些改动来自会话对尺子的合法修改（不是本次派单造成的），
      先重打基线再判：node scripts/check-self-upgrade.mjs --baseline --package=... --allowed=... --judge=...

**我没有执行重打基线。** 理由：重打基线等于宣布「这 47 个改动是合法的」，
而我没有证据证明它们合法——它们可能是后台循环的产物，也可能是更早轮次的遗留。
这是人所有动作，必须由人确认 `attribution=human` 后执行。

### 3.3 反驳「九轮到底交付了什么」

反驳：R25-02 只做到 862/300，R25-03 只做 2/24，R25-05 只做 23/90，完成度很低。
裁决：**成立，不辩解**。但要说清哪些是「做完了」、哪些是「做不动」：

- **做完了**：R25-01（阻塞级安全缺口，D4 漏后端判据，14 个测试文件从可自动改变成需人批）、
  R25-04（死代码）、R29-01（我自己引入的棘轮超标）。
- **做不动**：R25-02 剩余 562 行需要动 `judgeDeep`/`runDeep`（396 行、40 处 `this.x`），
  风险最高且缺深判路径的行为快照；R25-03 剩余 22 处里 5 处被棘轮卡死（NEW32 §2.2）；
  R25-05 剩余 67 条里 14 条被棘轮卡死、4 条是正则字面量无法折行。
- **共同根因**：**行数棘轮**。它让「拆函数」「折长行」这两类改进在 5 个文件上直接不可行。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- e2e（`bash scripts/e2e.sh`）：UNEXEC。
- 深判路径（`judgeDeep`）行为快照：未补（NEW28 起就欠着）。

## 4 落盘改动

**源码改动：0。** 本轮为复验轮。

| # | 文件 | 操作 |
|---|---|---|
| 1 | RSI-REVIEW-LOG-NEW34.md | 本文件（汇总日志，内核线） |

## 5 交付

| 项 | 状态 |
|---|---|
| 九轮改动复验 | **全部通过**（tsc / client / 棘轮 / 我方 20 文件哈希） |
| server 验收面 | 3044 passed / **1 failed**（环境依赖）/ 3 skipped |
| 围栏 | **exit 1**，归因为 47 条先于九轮存在的基线漂移 |
| 基线重打 | **未执行**（人所有动作，需 attribution=human） |
| 完全关闭问题 | 3 条（R25-01 / R25-04 / R29-01） |
| 部分完成 | 3 条（R25-02 75% / R25-03 8% / R25-05 26%） |
| 待人工 promote | 6 条（R25-06 误报 + R33-01～R33-05） |

## 6 复验

本轮即复验轮，读数见 §2。补充说明：

- 所有「通过」都有实跑回执，未跑项（e2e、变异探针、深判快照）标 UNEXEC。
- 那 1 个 failed 用例按口径记失败，不因「与本轮无关」而改判通过。
- 围栏 exit 1 按口径记**未通过**，不因「归因不在九轮」而改判通过。

## 7 遗留（按处置人分类）

### 7.1 需人决策（我无权执行）

| # | 事项 | 为何我不能做 |
|---|---|---|
| H-1 | 重打 `.self-upgrade/baseline.json`（47 条漂移） | 等于宣布 47 个未知改动合法，需 attribution=human |
| H-2 | `author-model-resolution.test.ts` 的 `.env` 处置 | 改判据属 D4，需 promote |
| H-3 | R33-01 `approval-dedup.ts:62` 补守卫 | D3，需人批 |
| H-4 | R33-02 检查器排除黑名单文件 | D4，需人批 |
| H-5 | R33-04 `executeToolRound`（复杂度 35）拆分 | D3，且需先净减行 |

### 7.2 可继续推进（下一轮候选）

| # | 事项 | 前置条件 |
|---|---|---|
| N-1 | R25-02 第四刀：`judgeDeep`+`runDeep`（396 行） | **先补深判路径行为快照** |
| N-2 | `agent-loop.service.ts` 拆分（1534/1539，仅 5 行余量） | 必须净减行，不能加行 |
| N-3 | R25-03 剩余 22 处复杂度 | 5 处被棘轮卡死，需先腾空间 |
| N-4 | R25-05 剩余 67 条风格 | 14 条卡棘轮、4 条正则需重构 |
| N-5 | NEW33 的 `services/agent/` 剩余 41 文件深读 | — |

### 7.3 长期未澄清

- 基线 protected 数量口径：MANUAL 写 278，实测 519（NEW26 §7 起就记着，至今未澄清）。
- NEW16 / NEW24 原始日志仍缺失，NEW33 是补审不是恢复。
- e2e 与变异探针长期 UNEXEC，CI 不跑。

## 8 九轮的方法论收获

### 8.1 行数棘轮是九轮里最强的约束，强过任何一条审查规则

九轮里被棘轮直接拦下的改动：

| 轮次 | 文件 | 想做的事 | 结果 |
|---|---|---|---|
| NEW26 | change-domain.ts | 折长行 | 改成净 0 行才过 |
| NEW29 | change-domain.ts | 加注释 | 373 > 370，压回 370 |
| NEW32 | canary / deep-assessor / replay / semantic / tool-discipline | 折长行 | 5 个全部回滚 |
| NEW33 | agent-loop.service.ts | 拆 executeToolRound | 1534/1539，拆不动 |

**结论**：在 ceiling = 当前行数的文件上，「改进」和「棘轮」是互斥的。
正确顺序永远是**先净减行、再谈结构**，反过来必然回滚。
这条在 NEW32 §8 写过一次，NEW33 又验证一次，NEW34 再确认一次——三次独立验证。

### 8.2 「读完」不等于「审完」，但「审完」也不等于「修完」

NEW25 的教训是「把读完了当成审查完成了」，于是有了 NEW25 的落盘。
但九轮走完发现第二个陷阱：**把「审完」当成「修完」**。
R25-02 拆了三刀只到 862/300，R25-03 只做 2/24，R25-05 只做 23/90。
每轮都如实写了「未关闭」，这是对的；但九轮累计下来，完成度仍然不高。

真正的教训是：**大重构任务不该按「轮次」切，该按「可独立验证的切片」切**。
`judge.service.ts` 拆三刀，每刀都要重跑 50+ 例判据，成本极高；
如果一开始就按「先补全部行为快照 → 一次性拆完」来做，总成本会低得多。

### 8.3 闸门噪声比闸门缺失更隐蔽

NEW33 发现 33 条假阻塞（检查器扫到自己的数据源）。
NEW34 发现 47 条基线漂移让围栏长期红着。
两者同构：**闸门在工作，但读数不可用**。
一个「永远红」的围栏，实际效果等于没有围栏——因为没人会去看它为什么红。

### 8.4 我在这九轮里犯过的错（如实记录）

| 轮次 | 错误 | 如何发现 | 如何修正 |
|---|---|---|---|
| NEW26 | 注释写 3 行、正则拆 2 行，净增 3 行 | NEW29 跑全量时棘轮报 373>370 | 压回 370 |
| NEW27 | 只写 `export type { } from`，没引入本地作用域 | tsc 报 10 处 TS2304 | 补 `import type` |
| NEW31 | `LAYER_VERDICT[row.layer]` 未处理 undefined | tsc 报 2 处 TS2538 | 加三元守卫 |
| NEW32 | 5 个文件折行后超棘轮 | 棘轮测试红 | 全部回滚 |
| NEW32 | 基线重锚用 node 脚本批量写 | 自查 | 已在 §4.2 披露 |

这些错误没有一条是「想错了」，全是「没验证就往下走」。
九轮里最有效的防线不是审查规则，是**每步都跑 tsc + 判据**。

---

*本文件由 NEW34 轮次生成，是 NEW25→NEW33 九轮闭环的最终汇总。*
*所有读数均为本轮实跑；未跑项标 UNEXEC；失败项按口径记失败。*
