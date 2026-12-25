# R9 · D3 红队 B 路（代码与容量面）评审 · 红队-B

- 靶仓库：`/home/user/Doubao/chats/38461963663103234/codelens`
- 起点：HEAD `27a2b94253981052d8c10bebd52334c611188fa3`（tag v2.86.0，实测一致）
- 评审日期：2026-12-25 ｜ 本路：面① 结构/容量 · 面② 契约与两侧对称 · 面⑤ 异常与安全 · 面⑦ 可维护与成本
- 纪律：全程只读；未改仓库源码/状态文件；未跑写盘/联网/参数扫描命令；复算均为只读闸 / `rg` / `wc` / `git` / 直接 `node scripts/*.mjs`。
- 缺陷口径：只认五类——内部矛盾 / 算术计数错误 / 不可执行 / 名实不符 / 引用失效；其余归增强建议，不计缺陷。严重度：P0 照说的做会出错或给虚假安全感；P1 不可执行 / 名实不符 / 两种相反做法都合规；P2 表述、体例、体量、维护性。

---

## ① 覆盖声明

### 1.1 本路实审面号与对象

| 面 | 候选单 | 实审位置（file:line） |
|---|---|---|
| 面② | B-3（②-3 / A-1 残差收口） | `server/src/services/tools/write-intent.ts`、`server/src/services/tools/executor.service.ts:587-620`、`server/src/tools/builtin/tool-forge-shared.ts:123`、`server/src/services/tools/forged-tool-lifecycle.ts:76`、`server/tests/write-intent.test.ts:35-47` |
| 面② | B-4（②-5 / B-3 残差收口） | `write-intent.ts:64-82`（:75 opaque 兜底）、`executor.service.ts:219-227`、`server/src/types/tool.ts:27-`（ToolExecutionContext） |
| 面⑤ | B-5（⑤-3 env 41 键归 schema，先 4 密钥） | `server/src/config/env.ts:41-193`（:193 envSchema）、`server/src/services/governance/heldout-executor.ts:115`、`server/src/controllers/rsi-verify.controller.ts:155`、`server/src/routes/rsi-apply.routes.ts:36`、`server/src/controllers/judge.controller.ts:264`、`scripts/assert-env-docs.mjs:80-86` |
| 面⑦/① | C-2（⑦-6 运行态外置 1.4MB） | `.self-upgrade/`（20 跟踪件）、`server/scripts/check-self-upgrade.mjs:78,279-284`、`server/src/services/rsi/backlog-store.ts:13-20`、`server/src/services/work/work-proposal.service.ts`、`server/src/services/rsi/defect-registrar.ts` |
| 面①/⑦ | C-1（①-2 闸基座 + ①-1 扫描根补 scripts/） | `scripts/check-*.mjs`（13 个）、`scripts/check-file-size.mjs:23,35-51`、`scripts/lib/mutations.mjs`、`scripts/file-size-baseline.json`（91 件） |
| 面⑤ | 未收口诊断项 | ⑤-1（432 粗口径吞错）、⑤-2（`plugins.controller.ts:125` catch Ignore）、⑤-6（服务层内部写点无审计） |
| 面① | ①-4 Top3 大文件 | `agent-loop.service.ts` 1514 / `tx/checkpoint.service.ts` 1433 / `eval/suites.ts` 1038 |
| 面⑦ | B-6（⑦-1 aggregate 分叉） | `scripts/ci-aggregate.mjs`（7 闸）、`.github/workflows/ci.yml`（22 个 npm run，0 引用 aggregate） |

### 1.2 未审清单（本路不裁、不下结论）

- 面③/④/⑥（乙案）：B-1 行为等价闸（③-N1）、B-2 断言棘轮（③-K4）、C-3 三问指向可达 / clauses 镜像（③-N3/③-N6）、A-1 手册漂移接线（③-K8/④-K4）、A-3 已知红断言步（③-K2）、A-4 测试口径两本账（⑦-5）、C-4 一次性脚本归档（⑦-3）、C-5 豁免 recheck_by / clauses 未引用（①-5/⑦-7）。
- 文档读数类：A-2 README/账本/手册散文数字对齐（⑥-K1/K2/K3/K4）。
- 面⑦ 其余：⑦-2 孤儿闸台账取舍、⑦-4 CI 时长成本基线。
- 候选 A/B/C 的文件数自陈（9 / 26 / 38）未做逐件去重复算。

### 1.3 裁撤说明

本路不裁撤下列红线：体量（新能力带判据 / 单文件 ≤300 行）、分数隔离、门槛与入库五条（evidence + refutation 非空）、状态机必填字段、四道闸门（A/A′/B/C）。上述项不在本路缺陷表内增减。

---

## ② 缺陷表

> 位置列：`file:line` 为代码证据，候选单号为候选-三案.md 行位。性质取五类之一。

### R9-RB-01 ｜ B-3 两种互斥收口路径并列，两条都合规（内部矛盾 · P1）

- **位置**：候选-三案.md:47（B-3）；`write-intent.ts:21-26,72`；`tool-forge-shared.ts:123`；`forged-tool-lifecycle.ts:76`
- **原文摘句**：候选 B-3「两者纳入写范围语义（**或**显式登记"内部固定目录豁免"并写理由）」。
- **性质**：内部矛盾（两种相反做法都合规）。
- **事故场景**：同一写点（events.jsonl 追加 / recycle rm）被两种相反处置覆盖——"纳入写范围语义"= 过前置准入判边界；"显式豁免"= 登记放行。候选未声明开工选哪条，落地时可任选其一，验收也不区分，权限面收口口径悬空。
- **修复方向**：变更单内二选一钉死；若选豁免，须另立豁免登记格式（目标目录 + 约束来源 + 是否审计），不得只写"内部固定目录"。

### R9-RB-02 ｜ "显式豁免"是把现有 internal 兜底换标签留风险（名实不符 · P1）

- **位置**：`write-intent.ts:21`（internal 定义）、`:72`（internal 直接放行）；诊断甲 ②-4；候选:47 验收列
- **原文摘句**：`internal` = "写盘发生在工具内部且已由工具自己按写范围自查，本层只需知道'它写'"；`:72` 对 `internal` 直接 `{ allowed: true }`，不再判一次、不标 `scopeUnverifiable`。
- **性质**：名实不符（豁免变 fail-open 标签）。
- **事故场景**：豁免路线复用的就是既有 `internal` 语义——本层对这类写点本就不判边界。候选验收只要求"扫 services/ 命中写点；`missingWriteIntents()` 返回非空 → 红"，**不要求**豁免件记录"写点 ↔ 目标目录 ↔ 约束来源"对照（②-4 台账）。于是受限写范围 run 内，这两个内部写点是否越界仍无判据可证明，风险留在原地，只是多了一行豁免登记。
- **修复方向**：豁免条目强制带目标目录与约束来源；写路径豁免须挂审计行（对应⑤-6），否则不算收口。

### R9-RB-03 ｜ 扫描面扩到 services/** 会翻出 14–28 个未收口写点，改动面压成 4 文件（不可执行 · P1）

- **位置**：`write-intent.ts:120-129`（`missingWriteIntents` 按 wireName 键）；`write-intent.test.ts:35-47`（扫描目录与 wireName 正则）；`rg` 实测 28 个非-test 服务文件命中写 API
- **原文摘句**：候选 B-3「扫描面从 `builtin/*.tool.ts` 扩到 `services/**`」，改动面列 4 文件。
- **性质**：不可执行 / 改动面低估。
- **事故场景**：
  1. 我宽口径 `rg` 命中 `server/src/services` 下 **28** 个非-test 文件含 `writeFile/appendFile/mkdir/copyFile/rename/rmSync/unlinkSync/writeFileSync`（诊断甲 ②-4 列 14 个落盘点，含 lesson-deposit、propose、merge.service、backlog-store、mcp-config.store、model-sync 等）。候选只收口 events.jsonl + recycle rm 两处，其余服务写点未登记/未豁免 → 闸上线即一片红，或被迫一次性扩单。
  2. `missingWriteIntents(defs, writeCapable)` 以工具 `wireName` 为键（:124-128）；服务文件没有 `wireName` 字段，测试取 wire 正则 `/wireName:\s*'([a-z_]+)'/` 在 services/ 取空。现有登记表模型无法表达"服务内部持久化写点"，候选未说明模型如何改造（新增 internal 条目？独立豁免表？）。
- **修复方向**：先出 ②-4 写点台账（目标目录 + 约束来源 + 审计），再按台账分批登记；扫描面扩 services/ 与登记表模型改造同批落地。

### R9-RB-04 ｜ B-4 漏改执行器调用点：签名/ctx 无运行时 verdict 与 grant（不可执行 · P1）

- **位置**：`write-intent.ts:64-68`（`preAdmitWriteIntent` 签名）；`executor.service.ts:219,587`；`types/tool.ts:27-`（ToolExecutionContext 无 verdict/grant 字段）
- **原文摘句**：候选 B-4「兜底改读运行时授权 verdict（与执行器 `:219-227` 同口径）」，改动面列 `write-intent.ts:75` + 测试（2 文件）。
- **性质**：不可执行 / 改动面低估。
- **事故场景**：
  1. `preAdmitWriteIntent(definition, args, ctx)` 第一参只取 `wireName/category/approvalMode`，`ctx` 类型（`types/tool.ts:27-`）字段为 sessionId/toolCallId/…/writeScope，**无**审批 verdict、**无** session grant。要读运行时授权，必须把 `item.verdict.approvalMode`（executor `:219`）传进来。
  2. 执行器 `:587` 调用 `preAdmitWriteIntent(definition, args, ctx)` 未传 verdict；`:219-227` 同口径还读了 `approvals.hasSessionGrant(...)`，复现该口径也需 grant 句柄。候选位置未列 `executor.service.ts` 调用点改造。
- **修复方向**：B-4 改动面补 `executor.service.ts:587` 调用点（传 verdict.approvalMode + grant 判定）；签名参补运行时授权字段。

### R9-RB-05 ｜ B-5 验收读数自相矛盾：86→90 不能"仍 86=86"（算术计数错误 · P2）

- **位置**：候选:49（B-5 验收）；`scripts/assert-env-docs.mjs:80-85`（missing/extra 判红）；实测 env-docs 86=86
- **原文摘句**：候选「`check:env-docs` 86→90 键仍 **86=86** 对齐」。
- **性质**：算术计数错误。
- **事故场景**：4 键迁入 zod schema 后 schema 键 86→90；`assert-env-docs.mjs:80` 对 schema 有而 README 表无的键判 `missing` 红，README 表必须同步 86→90，对齐态是 **90=90**，不是"仍 86=86"。
- **修复方向**：验收改为"schema 与 README 表同步 86→90，90=90 对齐"。

### R9-RB-06 ｜ 密钥键给默认值与"空串启动期报错"不能同时成立（名实不符 · P1）

- **位置**：`env.ts:42,52,58`（现有键均 `z.string().default('')` 口径）；`heldout-executor.ts:115`、`rsi-verify.controller.ts:155`、`rsi-apply.routes.ts:36`、`judge.controller.ts:264`（均 `?? ''` 消费，无启动抛错）
- **原文摘句**：候选 B-5「含 coerce + **默认值** + 枚举」；验收「4 键非法值（**空串**/非数字）在**启动期报错**而非下游爆」。
- **性质**：名实不符（判据落不到机制）。
- **事故场景**：若给 secret 键 `z.string().default('')`（env.ts 现有 60+ 键全此口径），空串是合法值，schema 解析通过、启动期不报错。要在启动期拒空串，须 `min(1)` / refine 非空，或不给默认值（缺省即解析失败）。"带默认值"与"空串启动期报错"在同一 schema 条款里互斥；当前 4 键消费点全是 `?? ''`，缺省静默为空，没有启动期报错基线。
- **修复方向**：4 个密钥/令牌键不设空串默认，用 refine 非空；flag 类键（`JUDGE_DEEP_ALLOW_CLIENT_KEY`）单列布尔口径。

### R9-RB-07 ｜ B-5 漏列接口/映射改造，且 4 键当前不在 README 表（改动面低估 · P2）

- **位置**：`env.ts:195-313`（AppConfig 接口）、`:380-465`（buildConfig 映射）；README.md 环境变量表 rg 0 命中这 4 键
- **原文摘句**：候选 B-5 位置列 `env.ts`、`config/*.ts`、4 直读点、`README.md`。
- **性质**：不可执行（局部）/ 体量低估。
- **事故场景**：
  1. 让消费点走 config，必须在 `AppConfig` 接口与 `buildConfig` 映射补这 4 键——当前接口与映射均无这 4 键，候选未列该改造。
  2. 4 键当前不在 README 环境变量表（rg 0 命中）；迁入 schema 后 env-docs `missing` 判红，README 必须加 4 行。候选位置虽带 README.md，但验收未点明这 4 行是迁入 schema 的强制配套。
- **修复方向**：改动面补接口/映射；验收写明 README 表 +4 行与 schema 同步。

### R9-RB-08 ｜ C-1 前提落空：`.mjs` 不在棘轮扫描扩展名内，豁免件无约束对象（名实不符 · P1）

- **位置**：`check-file-size.mjs:23`（SCAN_ROOTS）、`:44`（`/\.tsx?$/` 扩展名过滤）；`scripts/lib/mutations.mjs` 869 行；`find scripts` 实测 1 个 .ts / 47 个 .mjs
- **原文摘句**：候选 C-1「扫描根补 `scripts/`，`mutations.mjs` 进豁免表并 write reason」。
- **性质**：名实不符。
- **事故场景**：棘轮扫盘只收 `.ts/.tsx`（`:44`），`.mjs` 不进计数。即便把 `scripts/` 加进 SCAN_ROOTS，`mutations.mjs`（.mjs）仍不被量；豁免表加一条 869 件对它不产生任何约束作用。要让 .mjs 受棘轮约束，须先扩扩展名口径（行为变更），候选未列。
- **修复方向**：要么先把扫描扩展名扩到 `.mjs`（与基座抽取同批），要么明确 scripts/ 的 .mjs 不含量约束并在基线注明；豁免件须对应一个真被扫描的文件。

### R9-RB-09 ｜ mutations.mjs 登记豁免是否破"只缩不涨"：判定与缺口（纪律判定 · P2）

- **位置**：`scripts/file-size-baseline.json`（91 件豁免，全 ceiling>300，max 1543）；`check-file-size.mjs:82`（tighten 上限只降不升）；基线 `_raisedReason` 记归因
- **原文摘句**：候选 C-1「`mutations.mjs` 进豁免表」；候选 §74 自标"C-1 阈值表初始抬限"触数据面。
- **性质**：维护性 / 口径缺口。
- **判定**：**不算破纪律**。现有 91 件豁免本就是 legacy 例外（ceiling>300，理由记在全局 `_raisedReason`），新增一条 legacy 豁免与既有机制一致；"只缩不涨"约束的是既有 ceiling 下调、以及增量 ≤300，不是禁止登记新 legacy 例外。
- **缺口**：候选未写明该豁免 ceiling 封当前实测 **869**（不留上行余量）、未绑定 reason + recheck_by（recheck_by 要到 C-5 才补）。抬限归因须按基线惯例写入 `_raisedReason`，不得静默入表。
- **修复方向**：豁免件写 `ceiling=869`、`_raisedAt/_raisedReason`，后续 C-5 补 `recheck_by`。

### R9-RB-10 ｜ C-2 把闸基线 baseline.json 与运行态产物混批外置，干净 clone 围栏 exit 2（不可执行 · P1）

- **位置**：`check-self-upgrade.mjs:78`（`BASELINE=.self-upgrade/baseline.json`）、`:279-284`（缺失即 exit 2）；`git ls-files .self-upgrade` 20 件；baseline.json 89.7KB / backlog.json 1.42MB
- **原文摘句**：候选 C-2「运行态改 ignored（入库仅留 template/seed 小样本）」；验收「`git ls-files .self-upgrade` 20 → 2（仅 template + 说明）」。
- **性质**：不可执行 / 风险低估。
- **事故场景**：
  1. `check-self-upgrade.mjs` 依赖 `.self-upgrade/baseline.json` 存受保护路径指纹（:78）；该文件在干净 clone 上缺失 → :279-282 `[P2] 前置不可得` **exit 2**，围栏无法跑基线比对。候选把 baseline.json（闸基线/种子）与 backlog.json、ledger.jsonl、各 `*.jsonl`（运行态产物）混在同一批外置，未区分"必须留仓的种子/基线"与"可忽略运行态"。验收只验 backlog.json 被 ignore、`check:ledger` 5/5，未验 baseline.json 留仓。
  2. **旁证（不崩）**：backlog.json 缺失本身不导致回路崩溃——`readBacklogFrom` 缺省返回 `{ entries: [] }`（`backlog-store.ts:14-20`），work-proposal.service 与 defect-registrar 均容错；干净 clone 自升级回路读到空 backlog，非抛错。
- **修复方向**：C-2 拆两类：baseline.json / 种子 exemplars 留仓；backlog/ledger/各 jsonl 与 loop/ 外置。验收补"baseline.json 仍被 git 跟踪、围栏可跑基线"。

### R9-RB-11 ｜ 面⑤ 三条诊断无对应单：吞错分级 / 插件 Ignore / 内部写点审计（未收口 · P2）

- **位置**：`plugins.controller.ts:124-127`（catch Ignore 返回空）、`:141-145`（persist 写盘失败 `console.error` 留痕）；诊断甲 ⑤-1 / ⑤-2 / ⑤-6
- **原文摘句**：候选 B 案只做了 4 密钥归 schema（B-5）与 aggregate 降级（B-6）。
- **性质**：缺陷归类（未收口诊断项）。
- **事故场景 / 归类**：
  - **⑤-2**（`plugins.controller.ts:125`）：加载失败 `catch { // Ignore }` 无留痕，同文件 `:141-145` 写盘失败已改 `console.error`，两条口径不一致 → **精炼缺口**（补 warn 留痕，对齐 :141）。
  - **⑤-1**（432 处粗口径吞错）：缺"写/安全路径吞错必须留痕或降级"的分级判据 → **增强缺口**。
  - **⑤-6**（14 个服务层内部写点无审计行）：lesson-deposit / propose / backlog-store 等写点不进 `tool_calls` 审计（我在这 3 个文件 rg 不到 audit/tool_calls 引用）→ **增强缺口**；B-3 收写范围语义不补审计。
- **判定**：非 P0（不照说做就立即出错），但候选"收口写范围残差"未含审计与吞错分级，存在把已知安全面缺口延后的风险。
- **修复方向**：⑤-2 立精炼单；⑤-1/⑤-6 立增强单（写/安全路径 catch 留痕分级 + 内部写点审计或显式免审计理由）。

### R9-RB-12 ｜ ①-4 Top3 大文件无重构单：结构债本轮未立项（覆盖缺口 · P2）

- **位置**：`agent-loop.service.ts` 1514 / `tx/checkpoint.service.ts` 1433 / `eval/suites.ts` 1038；v4 §7 重构协议 :218-235；§9 无限重构护栏 :308
- **原文摘句**：候选 C 只做闸基座与扫描根；B-1 仅 characterization 快照锁行为。
- **性质**：维护性 / 覆盖缺口。
- **事故场景**：Top3 大文件无圈复杂度/嵌套深度判据（①-4）；三案没有一张对 Top3 分步拆分的重构单。按 §7 重构协议准入（结构债）+ 铁律5（目标度量 + 停止条件），这属"结构债本轮未立项"。
- **判定**：**不判 P0/P1**。playbook 不要求一轮清完诊断项；B-1 快照恰是重构铁律1（基线先行、关键路径无测试先补 characterization）的前置，方向合理。缺口在于：候选未在需求池/账本给 Top3 拆分留跟踪位，结构债无归属。
- **修复方向**：需求池登记 Top3 拆分路线（度量：行数/圈复杂度/嵌套深度；停止条件），待 B-1 快照落地后分批拆。

---

## ③ "声称有但无机制"清单

| # | 候选单 | 声称 | 机制缺口（实测） |
|---|---|---|---|
| M-1 | B-3 | "显式登记内部固定目录豁免并写理由"即可收口 | 豁免复用既有 `internal` 兜底（`write-intent.ts:72` 直接放行），不产生边界来源/审计对照；豁免条目无强制目标目录与约束来源字段，fail-open 换标签。 |
| M-2 | B-5 | 密钥键"带默认值"且"空串启动期报错" | `z.string().default('')` 下空串合法、启动期不报错；启动期拒空串须 min(1)/refine 或不给默认，二者与"默认值"互斥。 |
| M-3 | C-1 | `mutations.mjs` 进豁免表受棘轮约束 | 棘轮扫描扩展名只收 `.ts/.tsx`（`check-file-size.mjs:44`），`.mjs` 不计数；豁免件无真被扫描的约束对象。 |
| M-4 | C-2 | 运行态外置不影响自升级回路 | 未区分 baseline.json（闸基线种子，须留仓）与运行态产物；干净 clone baseline 缺失 → 围栏 exit 2。backlog 缺失容错（entries:[]）已核，不崩。 |
| M-5 | B-3 | 扫描面扩 services/** 即收口漏登记 | 登记表按工具 wireName 键（`write-intent.ts:124-128`），服务内部写点无 wireName 可表达；模型改造未在候选内。 |
| M-6 | B-4 | 兜底改读运行时授权 verdict | `preAdmitWriteIntent` 签名与 ctx 无 verdict/grant 字段；执行器 `:587` 未传 `item.verdict`，调用点改造漏列。 |
| M-7 | B-5 | 4 键非法值"非数字"启动期报错 | 4 键均为字符串/令牌/flag，无数值 coerce 口径；"非数字"判据对这 4 个键无对应字段（`JUDGE_DEEP_ALLOW_CLIENT_KEY` 实为布尔 flag，非令牌）。 |

---

## ④ 复算命令与输出摘要（只读实测，2026-12-25）

| # | 命令 | 输出摘要 |
|---|---|---|
| 1 | `git rev-parse HEAD && git tag \| tail -1` | `27a2b94253981052d8c10bebd52334c611188fa3`；tag `v2.86.0`，与候选起点一致 |
| 2 | `wc -l scripts/check-*.mjs \| tail -1`；`grep -c fileURLToPath scripts/check-*.mjs` 汇总 | 13 个闸脚本，**合计 2037 行**；`fileURLToPath` 样板 **24** 处（与诊断甲 ①-2 / 候选 C-1 evidence 一致） |
| 3 | `node scripts/assert-env-docs.mjs` | `env schema 键数=86，README 表项数=86，独立读取键=1`，exit 0（86=86） |
| 4 | `node scripts/check-ledger.mjs`；`node scripts/check-defects.mjs` | ledger **5/5 PASS**；defects **8/8 PASS**（fixed×14 / deferred×7，K-04 deferred recheck 2027-01-24） |
| 5 | `rg -l "writeFile\|appendFile\|mkdir\|copyFile\|rename\|rmSync\|unlinkSync\|writeFileSync" server/src/services \| grep -v '\.test\.' \| wc -l` | **28** 个非-test 服务文件命中（诊断甲 ②-4 列 14 个落盘点；宽口径含 guard/registry/schema 等非落盘点） |
| 6 | `find scripts -name '*.ts' -o -name '*.tsx' \| wc -l`；`find scripts -name '*.mjs' \| wc -l`；`wc -l scripts/lib/mutations.mjs` | scripts 下 **1** 个 .ts（generate-token-docs.ts）、**47** 个 .mjs；mutations.mjs **869** 行 |
| 7 | `git ls-files .self-upgrade \| wc -l`；`ls -la .self-upgrade/baseline.json .self-upgrade/backlog.json` | **20** 个跟踪件；baseline.json **89,663 B**，backlog.json **1,424,494 B（≈1.42MB）** |
| 8 | `wc -l server/src/services/agent/agent-loop.service.ts server/src/services/tx/checkpoint.service.ts server/src/services/eval/suites.ts` | 1514 / 1433 / 1038（Top3，①-4） |
| 9 | `rg -o "process\.env\.[A-Z0-9_]+" server/src -g '*.ts' -g '!*.test.*' \| sort -u \| wc -l` | 52 个唯一直读键（诊断甲口径 45 直读 / 41 不在 schema；口径差异来自正则，未逐键复核归属） |
| 10 | `grep -oE "npm run [a-z:.-]+" .github/workflows/ci.yml \| sort -u \| wc -l`；`rg "ci-aggregate" .github/workflows/` | ci.yml **22** 个 npm run；aggregate **0** 工作流引用（B-6 分叉前提属实） |

---

## 结论计数

**本路有效缺陷数：P0 0 / P1 7 / P2 5**

（P1：RB-01、RB-02、RB-03、RB-04、RB-06、RB-08、RB-10；P2：RB-05、RB-07、RB-09、RB-11、RB-12）

**本路认为三案里风险最高的一张单：B-3（连带 B-4，写范围残差收口）。**
理由：写范围/审批是权限面安全命门。① 候选把"纳入写范围语义"与"显式豁免放行"两条互斥路径并列且都合规（RB-01）；② 豁免路线复用既有 internal 兜底、不记边界来源与审计，等于在权限面留 fail-open 标签（RB-02）；③ 扫描面一扩 services/** 会翻出 14–28 个未收口写点，改动面却压成 4 文件，且登记表模型按 wireName 键表达不了服务内部写点（RB-03）。若照豁免分支落地，受限写范围 run 内的内部写点越界仍无判据可证明；B-4 同批漏改执行器调用点（RB-04）。相比之下 C-2 的干净 clone exit 2、C-1 的 .mjs 扫描落空均为可修正的局部缺口，而 B-3/B-4 直接压在安全命门上，故列风险最高。
