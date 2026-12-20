# RSI 审查日志 NEW25

> 轮次：NEW25（NEW 系列此前缺 NEW16 / NEW24 / NEW25，本文件补齐 NEW25）
> 日期：2026-12-13
> 靶子：server/src/services/rsi/（62 文件）+ server/src/services/judge/（17 文件）+ server/self-upgrade/（2 文件）
> 对照面：client/src/（仅接口契约对照，不重构）
> 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md

## 0 范围声明

- 工具面：注册 28 个内置工具；契约闸 scripts/assert-tool-registry-contract.mjs。
- 沙箱：SANDBOX_ROOT = 仓库根；allowDirs 7 条；相对路径只在沙箱根下解析。
- 人所有目录：tests/ judge/ krsi/ rsi/ eval/ scripts/ self-upgrade/；围栏基线 278 个受保护文件。
- 变更域：D4 = tests/、krsi/、src/services/{judge,rsi,eval}/、scripts/、self-upgrade/，永不无人值守。
- 关键结论：本轮三个靶子全部落在 D4。因此本轮交付形态为「审查 + 补丁草案 + 判据建议」，
  实际代码写入需人显式 attribution=human 并重锚 .self-upgrade/baseline.json。
- 验证面锚点：server test:acceptance exit 0（162 文件 / 1512 passed + 1 skipped，run #5 @ 4d6ed81）；
  client 136/136；e2e 与变异探针 UNEXEC（CI 不跑）。
- 落盘目标：RSI-REVIEW-LOG-NEW25.md（本文件）。

## 1 盘点

| 靶子 | 文件数 | 构成 | 状态口径 |
|---|---|---|---|
| server/src/services/rsi/ | 62 | 40 实现 + 22 测试 | 除 change-domain.ts 外全部本轮首审 |
| server/src/services/judge/ | 17 | 全实现，无同目录测试 | 全部本轮首审 |
| server/self-upgrade/ | 2 | tasks.json（161312B，63 题 done 63）+ backlog.json（28967B） | 本轮首审 |
| client/src/ | 141 条目 / 63 个 .tsx | 仅契约对照 | 不重构 |

状态口径：只认磁盘证据。上一轮「读了 252 条消息」无任何落盘，故除有历史日志可查者外一律记首审。
历史已审：change-domain.ts（LOG-2/3/4、NEW13 有落盘证据）。

rsi 实现分组：域/规则（change-domain、rules-contract、controlled-release）、契约（cross-generation-contract
+ .types）、一致性、振荡、停滞（stall + .signature + .types + .fixture）、对抗（adversarial + .threats +
.false-green）、判决（verdict + .internal + .transitions + .types + .fixture）、桥接（bridge + .adapters +
.fixture）、适配（adapter）、代差（generation-diff + .build + .schema + .snapshot + -readback）、证据
（generation-evidence + .schema）、迭代（iteration-gate、iteration-store）、账本（ledger-migrate、
ledger-verify）、清单（manifest-builder）、归因（rsi-attributor）、服务（rsi-bridge.service、
rsi-overview.service）、调度（scheduler.service、scheduler-verdict）。

## 2 审查（阶段 2）

### 2.1 方法与读数

- 工具：code.review 目录级 ×2（rsi、judge），六维度全开；辅以 fs.read 定点取证。
- rsi：101 个问题（1 阻塞 + 15 重要 + 85 建议）。reportId 53e46be8-f818-4d37-86f9-b5b84dfdc0e1。
- judge：36 个问题（0 阻塞 + 8 重要 + 28 建议）。reportId c606f2c4-5a9f-4c45-a907-58a91c852665。
- 维度覆盖：语法正确性 / 类型安全 / 代码风格 / 安全模式 / 死代码 均「通过」；圈复杂度为唯一系统性不达标维度。
- 口径说明：rsi 重要级 16 条中已定位 15 条，第 16 条因报告尾部截断未取回，标 UNEXEC 待补。
- 静态审查不执行代码；凡未实跑者一律标 UNEXEC，不写「通过」。

### 2.2 问题清单

| ID | 严重级 | 位置 | 问题 | 证据 | 处置 |
|---|---|---|---|---|---|
| R25-01 | 阻塞（契约） | change-domain.ts:68-71 vs :117 | D4 缺后端判据规则 ^src\/\S*\.test\.ts$，src/ 下判据文件可落 D1/D2 | src/ 下共 36 个 .test.ts，仅 22 个（rsi）在 D4；14 个落 D1/D2，其中 src/tools/builtin/exec-path.test.ts 落 D1（requiresHumanApproval:false，maxFiles:6，autoAllowedBy 5 种） | 补 D4 规则；见 §4 |
| R25-02 | 重要（结构） | judge.service.ts | 1149 行，超 spec §4「单文件 ≤300 行」3.8 倍 | fs.read 头部读数：45414 字节 / 1149 行 | 拆分；禁抬 ceiling |
| R25-03 | 重要（复杂度） | 24 处，见 2.3 | 圈复杂度超阈 10 | code.review 圈复杂度维度 | 按热点拆函数 |
| R25-04 | 建议（死代码） | cross-generation-adversarial.threats.ts:11-15 | 4 个未使用导入：ADVERSARIAL_CRITERION、ClaimKind、extractClaims、EvidenceLevel | code.review 死代码维度 | 删除 |
| R25-05 | 建议（风格） | rsi 85 条 / judge 28 条 | 行长度超 120、连续空行 | code.review 代码风格维度 | 随重构顺带 |
| R25-06 | 误报（不改） | cross-generation-contract.test.ts:241 | 报「硬编码 API_KEY」 | 实为夹具 API_KEY: 'explicitly-rejected'，用于断言 SENSITIVE_ENVIRONMENT_FIELD 拒绝 | 记录为误报，不改 |

R25-01 是唯一阻塞项，且是「自己给自己发通行证」的具体形态：D4 的正则只补了前端
^client\/\S*\.test\.tsx?$（:71），没有后端对应规则；而 D1 把整个 ^src\/tools\/、^src\/utils\/ 判为可全自动。
历史：NEW13:78 已记录同一缺陷，至今未修。

### 2.3 圈复杂度热点（阈值 10）

rsi（16 条，已定位 15）：

| 文件:行 | 函数 | 复杂度 |
|---|---|---|
| generation-diff.snapshot.ts:96 | collectSnapshotEvidence | 32 |
| iteration-gate.ts:105 | evaluateIteration | 29 |
| cross-generation-adversarial.false-green.ts:157 | detectAssertionWeakening | 24 |
| generation-evidence.ts:110 | collectFailureEvidence | 21 |
| ledger-verify.ts:187 | verifyLedger | 21 |
| cross-generation-oscillation.ts:107 | detectOscillation | 17 |
| generation-diff.build.ts:88 | handleWrite | 16 |
| generation-diff.ts:59 | collectDiffEvidence | 16 |
| change-domain.ts:224 | checkDomain | 15 |
| generation-diff.ts:235 | buildDiffGuard | 14 |
| ledger-verify.ts:337 | verifyAnchorV2 | 12 |
| rsi-bridge.service.ts:97 | compare | 12 |
| rsi-bridge.service.ts:769 | extractReasons | 12 |
| iteration-store.ts:62 | layerToVerdict | 11 |
| （第 16 条） | — | UNEXEC（报告尾部截断） |

judge（8 条）：

| 文件:行 | 函数 | 复杂度 |
|---|---|---|
| judge.service.ts:508 | runDeep | 31 |
| semantic.ts:227 | assess | 29 |
| replay.ts:217 | replayRun | 25 |
| stats.ts:127 | buildStats | 23 |
| judge.service.ts:405 | judgeDeep | 20 |
| deep-assessor.ts:238 | parseJudgement | 19 |
| summarize.ts:46 | summarize | 17 |
| canary.ts:233 | runCanary | 14 |

## 3 对抗校验（阶段 3）

### 3.1 工具对抗模式：UNEXEC

code.review 开 adversarial（rounds=3, disputeThreshold=20）对 change-domain.ts 执行失败：
上游 127.0.0.1:3425 返回 HTTP 404，原文「CodeArts is switched off in Magpie, so
"codearts/deepseek-v4.1-flash-1017" is not served」。
结论：多智能体对抗不可用，本轮改人工红队。此项记 UNEXEC，不冒充已跑。

### 3.2 人工红队：R25-01 三条反驳与裁决

反驳 1「D2 的否定前瞻会兜住 src/tools/」→ 不成立。D2 规则为
^src\/services\/(?!judge\/|rsi\/|eval\/)，只覆盖 src/services/ 下；src/tools/ 不在其中，落 D1。

反驳 2「别处有二次拦截」→ 不成立。全文件检索 "test" 仅 7 处命中（:18/:61/:68/:69/:70/:71/:181），
无任何后端 .test.ts 规则。且 :70 注释写「任何 *.test.ts(x)」，:71 实现只写 client/ ——
注释与实现不一致，属「注释声称覆盖、代码未覆盖」。

反驳 3「exec-path.test.ts 实际不可自动改」→ 不成立。D1 为 requiresHumanApproval:false、
maxFiles:6、autoAllowedBy 含 manual/schedule/failure-accumulation/threshold-breach/charter-drift；
单文件改动 fileCount=1 ≤ 6，checkDomain 五条规则均不触发拒绝，返回 ok=true。

裁决：R25-01 成立，维持阻塞级。这是「判据可被自动迭代改写」的实质通道。

### 3.3 R25-02 的反驳

反驳「棘轮 baseline 可能已给 judge.service.ts 留了 ceiling」→ 未核 scripts/file-size-baseline.json，
标 UNEXEC。但 spec §4 明文「单文件 ≤300 行」，1149 行无论 baseline 如何都超规范；
且 AGENTS.md 明令不再抬 ceiling，只能压净增或拆分。

### 3.4 未决项

- rsi 第 16 条复杂度：UNEXEC（报告尾部截断）。
- baseline ceiling 与 judge.service.ts 的实际关系：UNEXEC（未读 baseline 文件）。

## 4 重构方案（阶段 4）

### 4.1 入口闸记录：全部命中 D4，未写入任何源码

将触碰路径逐条比对 D4 规则：

| 拟改文件 | 命中规则 | 域 | 结论 |
|---|---|---|---|
| src/services/rsi/change-domain.ts | ^src\/services\/rsi\/ | D4 | 需人 |
| src/services/rsi/cross-generation-adversarial.threats.ts | ^src\/services\/rsi\/ | D4 | 需人 |
| src/services/judge/judge.service.ts | ^src\/services\/judge\/ | D4 | 需人 |
| tests/self-upgrade/*.test.ts（新增判据） | ^tests\/ | D4 | 需人 |

按阶段 4 入口闸：命中即停。本轮**未修改任何源码**，以下为补丁草案，待人确认 attribution=human
并重锚 .self-upgrade/baseline.json 后由人 promote。

### 4.2 草案 P1（对应 R25-01，阻塞）

change-domain.ts D4.match 末尾追加一条后端判据规则：

    /^client\/tests\//, /^client\/\S*\.test\.tsx?$/,
    // 后端判据同样是尺子：src/ 下任意 *.test.ts（NEW25 R25-01）
    /^src\/\S*\.test\.ts$/,

理由：D4 顺序最前，先命中先归；补此条后 src/ 下 36 个 .test.ts 全部归 D4，
不再有 14 个漏到 D1/D2。方向是收紧，不放松任何既有判定，符合「不破坏既有正确行为」。
同时修正 :70 注释与实现不一致（注释已声称「任何 *.test.ts(x)」）。

配套判据（需人 promote 到 tests/self-upgrade/）：

    checkDomain({ files: ['src/tools/builtin/exec-path.test.ts'], trigger: 'schedule' })
      → ok === false 且 domain === 'D4'
    checkDomain({ files: ['src/services/tools/security-gateway.test.ts'], trigger: 'manual' })
      → ok === false 且 domain === 'D4'

反向断言（judge-audit 要求 ≥20%）：去掉新增规则后，上述两条必须变红。

### 4.3 草案 P2（对应 R25-02，judge.service.ts 1149 行）

不一次性大拆。分三步，每步先立判据再动代码：

1. 先补「行为快照判据」：对 judgeDeep / runDeep 的输入输出做 golden 快照，锁住现有行为。
2. 按职责切出三个模块：证据抽取（从 τ 抽证据）、判据塔执行（L0–L3）、定档与落库。
   judge.service.ts 只保留编排，目标 ≤300 行。
3. 每切一步跑 server test:acceptance + 对应判据；净增行数必须 ≤0（AGENTS.md 禁抬 ceiling）。

风险：judge.service.ts 是闭环 Judge 一步的核心，runDeep 复杂度 31、judgeDeep 20，
拆分属高风险重构，建议单独一轮，不与 P1 混做。

### 4.4 草案 P3（对应 R25-04，死代码）

cross-generation-adversarial.threats.ts:11-15 删除 4 个未使用导入
（ADVERSARIAL_CRITERION、ClaimKind、extractClaims、EvidenceLevel）。
低风险，但仍在 D4，需人确认。删除后须跑该文件对应判据
（cross-generation-adversarial.threats.test.ts）确认无隐式依赖。

### 4.5 不做的事

- 不抬 scripts/file-size-baseline.json 的 ceiling。
- 不改 tests/ judge/ krsi/ rsi/ eval/ scripts/ self-upgrade/ 下任何文件。
- 不动 client/src/（仅契约对照）。
- 不为通过审查而改判据措辞（R25-06 误报不改）。

## 5 交付清单

| 项 | 状态 |
|---|---|
| 审查覆盖 rsi 62 文件 | 静态审查完成（code.review 目录级）；逐文件精读仅 change-domain.ts 与 contract.test.ts 定点取证 |
| 审查覆盖 judge 17 文件 | 静态审查完成（code.review 目录级） |
| 审查覆盖 self-upgrade 2 文件 | 仅盘点（tasks.json 63 题 done 63 / backlog.json），未逐题审 |
| 阻塞项 | 1 条（R25-01） |
| 重要项 | 2 条（R25-02、R25-03 含 24 处热点） |
| 建议项 | 2 条（R25-04、R25-05） |
| 误报 | 1 条（R25-06，不改） |
| 源码改动 | 0（全部命中 D4，入口闸拦停） |
| 补丁草案 | 3 份（P1 阻塞修复 / P2 judge.service 拆分 / P3 死代码） |

待人动作：确认 P1 后由人改 change-domain.ts 并 promote 配套判据、重锚 baseline；
P2 建议单独一轮；P3 可随 P1 同批。

## 6 复验（阶段 6）

| 项 | 结果 |
|---|---|
| server tsc --noEmit | exit 0，0 错误（type.check 实跑） |
| git status --porcelain | UNEXEC（sys.exec 审批过期两次，未执行） |
| server test:acceptance | UNEXEC（本轮未改源码，未跑；不写「通过」） |
| client npm test | UNEXEC（未改前端） |
| 变异探针 / 围栏 | UNEXEC（未改受保护文件） |
| 对抗模式 code.review | UNEXEC（上游 404，见 3.1） |

口径：未跑一律 UNEXEC。本轮唯一实跑的验证是 tsc --noEmit，结果干净。
因源码零改动，acceptance 未跑不构成回归风险，但也不能据此声称「回归通过」。

## 7 遗留

- rsi 第 16 条复杂度未取回（报告尾部截断）。
- scripts/file-size-baseline.json 与 judge.service.ts 的 ceiling 关系未核。
- self-upgrade/tasks.json 63 题未逐题审，仅盘点。
- NEW16 / NEW24 两个历史缺口仍未补。
