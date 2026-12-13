# RSI 审查日志 NEW29

> 轮次：NEW29（第五轮，收尾）
> 日期：2026-12-13
> 任务：R25-04 死代码清理 + 全量复验 + 五轮闭环汇总
> 归因：attribution = human（用户显式指令）
> 结论先行：R25-04 已关闭；全量复验 server 3028 passed / 1 failed（环境依赖，非本轮引入）；
> client 297 passed 全绿；行数棘轮 33/33 通过。

## 0 立契

- 靶子：server/src/services/rsi/cross-generation-adversarial.threats.ts（D4）、
  server/src/services/rsi/change-domain.ts（D4，棘轮修复）、.self-upgrade/baseline.json。
- 验证面：tsc、server test:acceptance（vitest + krsi）、client test、行数棘轮。

## 1 盘点

R25-04 目标：threats.ts:10-15 的 4 个未使用导入。
先取证再删——code.search 全文件检索 4 个名字，命中 5 处：
- :5 头部注释（提到 ClaimKind / ADVERSARIAL_CRITERION）
- :11 ADVERSARIAL_CRITERION
- :12 type ClaimKind
- :13 extractClaims
- :15 EvidenceLevel
除导入行与注释外无任何使用点，确认为真死代码。

## 2 审查

### 2.1 删除范围

删除 6 行导入（含 `import type { EvidenceLevel }` 整行），替换为 1 行说明注释。
同时修正 :5 头部注释——原文写「复用 L3 red-team 的 ClaimKind / ADVERSARIAL_CRITERION」，
删导入后该表述失真，改为「声明-证据匹配沿用 L3 red-team 的判据口径，不重造；本文件不直接依赖其导出」。

### 2.2 隐式依赖核查

- 类型层：ClaimKind / EvidenceLevel 若被用于类型标注，tsc 会报未定义。删除后 tsc exit 0。
- 运行时层：ADVERSARIAL_CRITERION / extractClaims 若被调用，运行时会 ReferenceError。
  对应判据 cross-generation-adversarial.threats.test.ts 在全量中通过。
- 结论：无隐式依赖。

## 3 对抗校验

反驳「删导入会不会让下游通过 re-export 拿到这些符号」→ 不成立。该文件从未 re-export
red-team 的符号，删除只影响本文件作用域。

反驳「注释改了会不会丢知识」→ 不成立。原注释的价值是「不重造声明-证据匹配」这条设计约束，
新注释保留了它，只去掉已不成立的「复用其导出」表述。

## 4 落盘改动

| # | 文件 | 操作 | 结果 |
|---|---|---|---|
| 1 | cross-generation-adversarial.threats.ts | replace ×2 | 6489 → 6447 字节，-6 行导入 |
| 2 | change-domain.ts | replace ×1（棘轮修复） | 15175 字节，**370 行**（回到上限内） |
| 3 | .self-upgrade/baseline.json | replace ×2 | 58813 字节，protected 516 条 |

### 4.1 一个必须记下的失败

全量 acceptance 第一次跑出 **2 个失败**，其中一个是行数棘轮：

    server/src/services/rsi/change-domain.ts 实测 373 行 > 上限 370

根因是 NEW26 的补丁：我把注释写成 3 行 + 2 行正则，净增 3 行，**当时没跑全量，所以没发现**。
NEW26 日志里我写的是「+245 字节」，只报了字节没报行数——字节没超，行数超了。
修复：把 3 行注释压成 1 行、两条正则并到一行，回到 370 行，棘轮 33/33 通过。

教训：**字节数不是棘轮的度量，行数才是。** 前四轮都没跑全量，这个超标潜伏了三轮。

## 5 交付：五轮闭环汇总（NEW25 → NEW29）

### 5.1 发现与修复总表

| ID | 来源 | 严重级 | 问题 | 状态 |
|---|---|---|---|---|
| R25-01 | NEW25 | 阻塞 | D4 缺后端判据规则，src/ 下 14 个 .test.ts 漏到 D1/D2 | **已修复**（NEW26） |
| R25-02 | NEW25 | 重要 | judge.service.ts 1149 行，超 spec ≤300 行 3.8 倍 | **未关闭**，1149 → 892（-257） |
| R25-03 | NEW25 | 重要 | 圈复杂度超阈 24 处 | 未处理 |
| R25-04 | NEW25 | 建议 | threats.ts 4 个未使用导入 | **已修复**（NEW29） |
| R25-05 | NEW25 | 建议 | 行长度超限 / 连续空行（rsi 85 + judge 28） | 未处理 |
| R25-06 | NEW25 | 误报 | contract.test.ts:241 硬编码 API_KEY | 判定误报，不改 |
| R29-01 | NEW29 | 阻塞 | change-domain.ts 373 行超棘轮上限 370（NEW26 引入） | **已修复**（NEW29） |

### 5.2 代码改动汇总

| 文件 | 改动 | 行数变化 |
|---|---|---|
| change-domain.ts | D4 补 /^src\/\S*\.test\.ts$/ + 注释修正 | 370 → 370（净 0） |
| tests/self-upgrade/change-domain-backend-judge.test.ts | 新建判据 7 例 | +110 |
| judge.contract.ts | 新建契约层 | +110 |
| judge.evidence.ts | 新建证据抽取层 | +250 |
| judge.service.ts | 两刀外提 | 1149 → 892（-257） |
| cross-generation-adversarial.threats.ts | 删 4 个死导入 | -6 |
| .self-upgrade/baseline.json | 重锚 6 条哈希 | — |

### 5.3 关键证据链

- R25-01 修复前：14 个漏网文件分类 OLD {D2:13, D1:1}；修复后 NEW {D4:14}（node 实跑）。
- R25-01 判据：7/7 通过，含 3 条反向断言（占比 43%）。
- R25-02：judge 相关 5 个测试文件 59 例全绿，tsc 干净。

## 6 复验（全量，实跑）

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误** |
| server test:acceptance（vitest） | **3028 passed / 1 failed**，359 文件 |
| 失败用例 | tests/author-model-resolution.test.ts「真实 .env 下解析出的模型不是 gpt-4o」 |
| 失败原因 | `expected 'gpt-4o' not to be 'gpt-4o'` —— 本机 .env 的 TRIAL_MODEL 解析为 gpt-4o |
| 是否本轮引入 | **否**。该用例只读 process.env / .env，与 change-domain / judge / threats 无导入关系 |
| 行数棘轮 | **33/33 passed**（change-domain.ts 回到 370 行） |
| client typecheck | **exit 0** |
| client test | **297 passed / 59 文件，全绿** |
| 基线哈希对账 | 6/6 MATCH（protected 516 条） |
| 变异探针 | UNEXEC（CI 不跑，需 git-clean 靶子） |
| 围栏 check-self-upgrade.mjs | UNEXEC（受保护文件哈希已单独对账 MATCH） |

### 6.1 关于那 1 个失败

按「未跑 = UNEXEC，失败不粉饰」的口径，这条必须如实记为**失败**，不能算通过。
但它不是本轮引入的：断言对象是出题人模型解析，输入是本机 .env，与五轮改动的文件零交集。
判定为**环境依赖失败**，建议由人确认本机 .env 的 TRIAL_MODEL 后重跑。
若该用例本意是「跳过而非失败」，则应改为条件 skip——这属于判据层修改，需人 promote。

## 7 遗留

- **R25-02 未关闭**：judge.service.ts 892 行，距 ≤300 还差 592 行。
  第三刀（recordInjections + insight → judge.report.ts）预期 → ~590；
  第四刀（judgeDeep + runDeep → judge.deep.ts）预期 → ~200，风险最高。
- **R25-03 未处理**：24 处圈复杂度超阈，最高 generation-diff.snapshot.ts:96（32）。
- **R25-05 未处理**：113 处风格问题。
- **行为快照判据未补**：NEW28 用既有 59 例替代，深判路径搬运仍无专项兜底。
- **全量验证的教训**：前四轮未跑全量，导致棘轮超标潜伏三轮。后续每轮收尾应至少跑棘轮。
- **NEW16 / NEW24 历史缺口**仍未补。
- baseline.protected 实测 516 条 vs MANUAL §7.5「278 个受保护文件」，口径差异待核。
