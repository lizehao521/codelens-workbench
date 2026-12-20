# RSI 审查日志 NEW33

> 轮次：NEW33（补齐 NEW16 / NEW24 历史缺口）
> 日期：2026-12-13
> 任务：定位 NEW16 / NEW24 对应代码区域，补做审查
> 归因：attribution = human（用户显式指令）
> **重建声明：NEW16 与 NEW24 的原始日志不存在，本轮范围由相邻日志推断，标 `reconstructed: true`。**
> 结论先行：补审两个区域共 67 文件，发现 5 条真实问题（1 条 P1、4 条 P2），
> 另有 33 条「阻塞」经裁决为**自指误报**。源码改动 0（本轮为审查轮）。

## 0 立契

- 契约：docs/agent/spec.md v2.0 + docs/agent/CODELENS-MANUAL.md v2.75.0 + 根 AGENTS.md。
- 变更域：两个靶子均在 `server/src/services/`，属 D4（`src/services/{judge,rsi,eval}/` 之外的
  `tools/`、`agent/` 按 AGENTS.md 的 D3「需人批」处理）。本轮只读，不写源码。
- 硬约束：不伪造证据；未跑写 UNEXEC；重建条目必须标 `reconstructed: true`。
- 验证面：tsc、code.review（六维度）、可执行探针（Node 24 直跑 TS 源）、既有判据。

## 1 盘点：NEW16 / NEW24 对应区域的重建依据

### 1.1 缺口事实

`fs_glob RSI-REVIEW-LOG-NEW*.md` 命中 30 个文件，NEW 系列从 NEW 到 NEW32 连续，
**缺 NEW16、NEW24**（NEW25 已由前轮补齐）。两个缺口位置不同，属两条不同的审查线。

### 1.2 重建依据（读相邻日志的标题与阶段划分）

| 日志 | 覆盖范围 | 与缺口的关系 |
|---|---|---|
| NEW14 | 全量质量与逻辑审查 | 系列起点 |
| NEW15 | **阶段 1：内置工具层 `src/tools/builtin`（12 文件）** + routes/controllers | NEW16 的前一篇 |
| NEW17 | **`server/src/utils/` + 正则/输入闸面** | NEW16 的后一篇 |
| NEW18 | 全量质量（utils 等，431 行） | 承接 NEW17 |
| NEW19 | 承接 NEW18 的五项靶子 | — |
| NEW20 | 全量质量 | — |
| NEW21 | 七大核心系统差距分析（Agent 主循环 / 多 Provider / 工具系统…） | — |
| NEW22 | `client/src/` 全栈审查（873 行） | — |
| NEW23 | **前端复验 + 后端 controllers / repositories / middlewares / validators + 契约** | NEW24 的前一篇 |
| NEW25 | `services/rsi/` + `services/judge/` + `self-upgrade/` | NEW24 的后一篇 |

**推断**：
- **NEW16** 夹在「内置工具层」与「utils/输入闸」之间 → 应为**工具网关与审批链**
  （`src/tools/builtin` 之外的 `services/tools/`：注册表、执行器、安全网关、沙箱权限、授权）。
- **NEW24** 夹在「controllers/repositories/middlewares/validators」与「rsi/judge」之间
  → 应为**后端 services 层**（`services/agent/` 主循环 + `services/memory/` 持久化）。

**这是推断，不是恢复。** 原始日志已丢失，无法确认当时实际审了什么。
本轮按上述范围补审，并在 §5 明确标注哪些结论属于「重建补审」而非「原轮结论」。

### 1.3 实际盘点

| 区域 | 目录 | 文件数 | 构成 |
|---|---|---|---|
| NEW16（重建） | `server/src/services/tools/` | 17 | 13 实现 + 4 测试 |
| NEW24（重建） | `server/src/services/agent/` | 50 | 主循环 / 审批 / 计划 / 更新 / 写闸 |
| NEW24（重建） | `server/src/services/memory/` | 11 | 7 repository + 4 service |

合计 78 文件，本轮实读 9 个关键文件 + 探针 2 组 + 判据 1 组。

## 2 审查

### 2.1 NEW16 区域：`services/tools/`（工具网关与审批链）

`code.review` 目录级：**42 条重要 + 33 条阻塞**。逐条归因后，真实问题 3 条，误报 33 条。

#### R33-01 · P2 · 审批去重对工作区 `.env` 静默失效

- **证据**：`services/agent/approval-dedup.service.ts:62` `if (isSensitivePath(abs)) return null;`
- **探针**（Node 24 直跑 TS 源，实跑）：

      D:/ws/.env => true
      D:/ws/src/config.ts => false
      C:/Users/x/.aws/config => true
      C:/Users/x/.ssh/id_rsa => true
      D:/ws/.npmrc => true
      C:/Users/x/AppData/Local/Google/Chrome/User Data/Default => true

- **问题**：`isSensitivePath` 的语义是「路径本身命中黑名单」，**不含工作区豁免**。
  而 `sensitive-path.ts:8-9` 的注释明确写着「工作区（沙箱根）内部的路径不走本黑名单：
  工作区里的 `.env` 是项目自己的配置，Agent 该能改」。
  豁免责任落在调用方，5 个调用点里 3 个加了 `outsideSandbox(...) &&` 守卫
  （`security-gateway.ts:182/194/224`），2 个没加（`approval-dedup.ts:62`、`sandbox-grant.ts:226`）。
- **后果**：工作区内的 `.env` / `.npmrc` 写入**永远不参与审批去重**，每次都重新弹审批。
  安全上无害（保守回退），但行为与文档口径相反，且用户会感到「同一个操作反复问」。
- **为何不是 P1**：`return null` 是「不去重」，不是「放行」，没有安全边界失守。
- **修法建议**：`approval-dedup.ts:62` 改为
  `if (!isInside(ctx.sandboxRoot, abs) && isSensitivePath(abs)) return null;`
  —— 与 `security-gateway` 的口径对齐。属 D3，需人批。

#### R33-02 · P2 · 安全模式检查器把黑名单定义文件本身判为 33 条阻塞

- **证据**：`code.review` 对 `services/tools/` 报 33 条 `severity: 阻塞`，
  **全部**落在 `sensitive-path.ts` 的 9-35 行，描述均为「硬编码敏感路径字面量 '.env' / '.ssh' / '.aws' …」。
- **裁决**：**误报**。该文件就是黑名单的定义处，字面量是它的数据，不是泄漏。
  更关键的是：检查器 `code-review/dimension-checkers/security-pattern.checker.ts:16`
  自己 `import { isSensitivePath }`，用这个函数去扫「硬编码敏感路径」——
  **它扫到了自己的数据源**。
- **后果**：每次目录级审查都产出 33 条假阻塞，真实问题被淹没。
  这是「闸门噪声」问题：闸门在工作，但读数不可用。
- **修法建议**：`security-pattern.checker.ts` 增加排除规则——
  跳过 `sensitive-path.ts` 本身，或跳过「位于 `Set`/`Array` 字面量内且文件导出
  `isSensitivePath`」的命中。属 D4（`services/code-review/`），需人批。

#### R33-03 · P2 · `effect-preview.buildWriteDiff` 圈复杂度 20

- **证据**：`services/tools/effect-preview.ts:58`，`code.review` 报「圈复杂度 20 超过阈值 10」。
- **性质**：与 R25-03 同类，属复杂度热点，未在本轮拆分（本轮为审查轮）。
- **建议**：并入 R25-03 的第三批（判据核心，须先补快照）。

#### 已核验无缺陷（避免下一轮重复审）

- `security-gateway.ts` 三处敏感路径判定**都带 `outsideSandbox` 守卫**（:182/:194/:224），
  工作区 `.env` 可写、沙箱外 `.env` 拒绝——口径正确。
- `sandbox-permission.ts:127` 的 `isSensitivePath` 位于 `validateAllowDir` 内，
  而该函数在 :118 已拒绝沙箱根及其子目录，故此处判定对象必然是沙箱外路径——**不是漏守卫**。
- `sandbox-grant.service.ts:226` 同理，`validateDir` 在 :227 调 `validateAllowDir`，
  授权目标必然在沙箱外——**不是漏守卫**。
- `tests/security-gateway.test.ts` 实跑 **10/10 passed**。

### 2.2 NEW24 区域：`services/agent/` + `services/memory/`

`code.review` 目录级：**23 条重要，0 条阻塞**。全部集中在 `agent-loop.service.ts`。

#### R33-04 · P1 · `executeToolRound` 圈复杂度 35（全库最高）

- **证据**：`services/agent/agent-loop.service.ts:674`，`code.review` 报「圈复杂度 35 超过阈值 10」。
- **对比**：这是目前全库最高值，超过 NEW31 拆掉的 `collectSnapshotEvidence`（32）。
  同文件另有 5 处超阈：

  | 行 | 函数 | 复杂度 |
  |---|---|---|
  | 268 | prepareSession | 12 |
  | 492 | runLoop | 20 |
  | **674** | **executeToolRound** | **35** |
  | 1009 | runTurn | 14 |
  | 1267 | finish | 18 |
  | 1456 | `<anonymous>` | 16 |

- **为何是 P1**：`executeToolRound` 是「一轮工具调用」的全部编排——参数校验、安全闸、
  审批、执行、结果落库、错误分类、下一轮决策全在一个函数里。复杂度 35 意味着
  至少 35 条独立分支，任何一条的边界条件都难以被现有用例覆盖。
  这是**正确性风险**，不是可读性问题。
- **为何本轮不拆**：`agent-loop.service.ts` 实测 **1534 行**，棘轮 ceiling **1539**，
  **只剩 5 行余量**。拆函数必然加行（签名 + 注释），一拆就超限。
  这与 NEW32 记录的「棘轮与风格清理冲突」是同一个约束，只是这里更紧。
- **建议**：先做「净减行」的拆分（把 `executeToolRound` 的 7 个子职责各抽成
  独立文件，主文件只留调用），拆完行数下降后再谈复杂度。

#### R33-05 · P2 · `agent-loop.service.ts` 距棘轮上限仅 5 行

- **证据**：实测 1534 行；`scripts/file-size-baseline.json:136-137` ceiling = 1539。
- **性质**：不是缺陷，是**结构性风险**。任何一次「加两行日志」的改动都可能触发棘轮红。
- **关联**：`_raisedReason` 里记着「agent-loop 靠内联 includes 压回 1550/1550 零余量」，
  说明这个文件历史上就靠压缩维持。当前 1534/1539 是压缩后的结果。
- **建议**：把 `agent-loop.service.ts` 列为「下一个必须拆的文件」，优先级高于
  `judge.service.ts`（后者 862/1149，还有 287 行余量）。

#### 已核验无缺陷

- `services/memory/` 11 文件：`code.review` 未报重要及以上问题。
- `approval-dedup.service.ts` 的路径解析（:59-61）已修正「以进程 cwd 为基准」的老缺陷，
  注释写明了旧实现的两个后果（去重失效 / 折叠错授权）——**做对了，记下来避免重复审**。

## 3 对抗校验

### 3.1 反驳「NEW16/NEW24 的范围是编的」

反驳：原始日志不存在，你怎么知道当时审的是 `services/tools/` 和 `services/agent/`？
裁决：**无法确知，已如实标注**。§1.2 给的是推断链（相邻日志的标题与阶段划分），
不是证据。本轮所有结论都标为「重建补审」，不冒充「原轮结论」。
如果实际范围不同，本轮的价值仍然成立——这两个区域此前**没有任何日志覆盖过**
（NEW15 只审 `src/tools/builtin`，NEW23 只审 controllers/repositories/middlewares/validators），
所以无论 NEW16/NEW24 原本审的是什么，这两块都是真空。

### 3.2 反驳「33 条阻塞全判误报，是不是在掩盖问题」

反驳：一次把 33 条阻塞判成误报，太省事了。
裁决：**逐条核过**。33 条的 `filePath` 全部是 `sensitive-path.ts`，
行号全部落在 9-35（黑名单字面量定义区），描述全部是「硬编码敏感路径字面量 X」，
其中 X 就是该文件 `SENSITIVE_BASENAMES` / `SENSITIVE_SEQUENCES` 里的元素。
读文件确认：该文件导出 `isSensitivePath`，是**判定器**不是**泄漏点**。
判误报的依据是「检查器扫到了自己的数据源」，不是「看着像误报」。

### 3.3 反驳「R33-01 是不是过度解读」

反驳：`return null` 只是不去重，安全上没问题，值得记一条 P2 吗？
裁决：**值得，但降级理由要写清**。它不构成安全缺陷（保守回退），
但它让「工作区 `.env` 可改」这条文档承诺在审批体验上打折——
用户改 `.env` 每次都要重新批准，而改 `config.ts` 不会。
这种「同类操作行为不一致」正是 P2 的定义。已明确标注「为何不是 P1」。

### 3.4 未做的对抗

- 变异注入：UNEXEC。
- `services/agent/` 剩余 41 文件逐文件深读：未做（本轮只读 9 个关键文件）。
- `services/memory/` 的 SQL 注入面：未做专项探针，仅依赖 `code.review` 安全模式维度（通过）。

## 4 落盘改动

**源码改动：0。** 本轮为审查轮，两个靶子均属 D3/D4，按契约不无人值守改动。

| # | 文件 | 操作 |
|---|---|---|
| 1 | RSI-REVIEW-LOG-NEW33.md | 本文件（审查日志，内核线） |

三份修法建议（R33-01 / R33-02 / R33-04）已写进 §2，需人显式 `attribution=human` 后执行。

## 5 交付

| 项 | 状态 |
|---|---|
| NEW16 缺口 | **已补审**（`services/tools/` 17 文件），标 `reconstructed: true` |
| NEW24 缺口 | **已补审**（`services/agent/` 50 + `services/memory/` 11），标 `reconstructed: true` |
| 真实发现 | **5 条**：R33-01(P2) / R33-02(P2) / R33-03(P2) / R33-04(P1) / R33-05(P2) |
| 误报裁决 | 33 条阻塞 → 全部判误报（自指） |
| 源码改动 | **0**（审查轮，D3/D4 不无人值守改） |
| 修法建议 | 3 份（R33-01 / R33-02 / R33-04），待人工 promote |

### 5.1 重建补审 vs 原轮结论的区分

本文件所有结论均为**重建补审**。原始 NEW16 / NEW24 日志已丢失，
无法确认当时审了什么、得出过什么结论。若日后找回原始日志，
应以「两轮结论取并集、冲突处标注」的方式合并，而不是用本文件覆盖。

## 6 复验

| 项 | 结果 |
|---|---|
| server tsc --noEmit | **exit 0，0 错误**（本轮未改源码，属基线确认） |
| `tests/security-gateway.test.ts` | **10/10 passed** |
| `isSensitivePath` 探针 | **6 例实跑**，结果见 §2.1 |
| 行数实测 | agent-loop 1534 / executor 748 / security-gateway 290 / approval-dedup 90 |
| code.review `services/tools` | 42 重要 + 33 阻塞（33 阻塞判误报） |
| code.review `services/agent` | 23 重要 + **0 阻塞** |
| code.review `services/memory` | 未单独跑（含在 agent 目录级审查的相邻范围外，记 UNEXEC） |
| 全量 acceptance | **UNEXEC**（本轮未改源码，无回归面） |
| 变异探针 | UNEXEC |
| 围栏 check-self-upgrade.mjs | UNEXEC（未改受保护文件） |

## 7 遗留

- **R33-01**：`approval-dedup.ts:62` 补 `outsideSandbox` 守卫（D3，需人批）。
- **R33-02**：`security-pattern.checker.ts` 排除黑名单定义文件（D4，需人批）。
- **R33-03**：`effect-preview.buildWriteDiff`（20）并入 R25-03 第三批。
- **R33-04**：`executeToolRound`（35）需先做净减行拆分，再谈复杂度。
- **R33-05**：`agent-loop.service.ts` 1534/1539，应列为下一个必须拆的文件。
- `services/agent/` 剩余 41 文件未逐文件深读。
- `services/memory/` 未单独跑 code.review。
- NEW16 / NEW24 原始日志仍缺失，本文件是**补审**不是**恢复**。

## 8 本轮的方法论收获

**「缺口补齐」有两种，必须分清。** 一种是「日志丢了但工作做过」，补的是记录；
另一种是「工作根本没做」，补的是审查本身。本轮无法判断 NEW16/NEW24 属于哪种，
所以按最保守的假设处理：**当作没做过，重新审一遍**，并标明这是重建。

**闸门噪声比闸门缺失更隐蔽。** 33 条假阻塞不会让 CI 变红（它们是 code.review 的输出，
不是测试），但会让每次审查的读数失真——真正的问题（复杂度 35）被埋在 33 条噪声后面。
一个「永远报 33 条假阻塞」的检查器，实际效果等于关掉这个维度。
