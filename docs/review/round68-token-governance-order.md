# 轮 68 · token 治理 × 治理闸（v4.1 首次执行）· 执行单

> **用户指令（原文）**：「继续完成，codelens 缺少对标产品，由你俩互相交流学习，把执行任务把剩下的交给 codelens 进行，提示词内容再推进 1 轮，以 tooken、治理为主题方向完整闭环一轮」
> **协议版本**：v4.1 修订稿（`CODELENS-EVOLUTION-PLAYBOOK-v4.1`，491 行，sha256 `9fbd5615…7066`）—— 本轮是 v4.1 新增四闸的**首次落地**。
> **模式**：混合（诊断对账 → 精炼/增强 → 验收）；固定顺序，前一子阶段验收绿才开下一子阶段。
> **授权**：用户长期授权（自动推进 · 每期授权 · 不遗留任务）；人工决策项由 CodeLens 自拟后记录，不阻塞。

---

## 一、开工基线（守护方实测 · 轮 67 收口值，CodeLens 须自行复跑核对）

| 项 | 读数 | 出处 |
|---|---|---|
| X2L-cross-hotspot | **8**（= protected 7 + desktop 1，只登记不豁免） | `_guardian67-gate-probe.json` |
| gate | **PASS 70 回归 / 0 阻断** · 674 文件 / 1241 finding（P1 70 / P2 227 / P3 944） | 同上 |
| 全量测试 | server **556 / 1673 / 4258** · client **70 / 184 / 360**（0 failed） | `_guardian67-vitest.json` / `-client-vitest.json` |
| 行数棘轮 | **1301 扫 / 1301 达标 / 0 越线**（豁免 89 件） | `scripts/check-file-size.mjs` |
| D4 基线 | **801 / 801 · drift 0 / missing 0 / added 0** | `scripts/reanchor-baseline.mjs --check` |
| env / arch / scan | 86=86 · 2.78.0 · 12/12 | `assert-env-docs` / `check-arch-drift` / `scan-capabilities --selfcheck` |
| 仓库 | **无 `.git`**，回滚按 `codelens-run/backups/*.bak` | 环境事实 |

---

## 二、靶区（token 链 9 + 治理闸 7 = 16 文件；只在本清单内立项）

### A. token 计量与预算链（`server/src/services/agent/`）

| # | 文件 | 关注点 |
|---|---|---|
| T1 | `token-estimator.ts` | 估算口径是否可观测（估算 vs 实测差异是否留痕） |
| T2 | `slot-usage.ts` | 槽位用量记账是否落盘可查 |
| T3 | `run-recall-slot.ts` | 召回槽预算与 token 的关系 |
| T4 | `loop-budget.ts` | 循环预算上限与超限动作 |
| T5 | `output-budget.ts` | 输出预算（截断/降级）是否可观测 |
| T6 | `run-budget-caliber.ts` / `run-budget-copy.ts` | 预算口径与文案是否一致 |
| T7 | `budget-downgrade.ts` / `budget-kind-evidence.ts` | 降级证据链 |

### B. 治理闸（`server/src/services/governance/`）

| # | 文件 | 关注点 |
|---|---|---|
| G1 | `budget-authority.ts` | 预算权威（谁能改预算 / 变更是否审计） |
| G2 | `budget-gate.ts` / `budget-guard.ts` | 闸与守卫是否重复（重复即精炼候选） |
| G3 | `contract-gate.ts` / `contract-authority.ts` | 合同闸判据是否可观测 |
| G4 | `permission-contract.ts` | 权限合同（gate 已有 `Q2L-boolean-chain` ×3 存量） |
| G5 | `session-governance.ts` | 会话级治理（token 归属是否可追溯） |
| G6 | `decision-audit.ts` | 决策审计（token 相关决策是否留痕） |
| G7 | `revocation-registry.ts` | 撤销登记（治理闭环） |

**诊断口径**：每个文件先跑 `cross-review --files <本组>` 拿现状 findings（P1/P2/P3 + X2L），再判「空转 / 裸奔 / 重复 / 越界」四类；**不为凑数改码**——无问题的文件在诊断表写「一致，无动作」。

---

## 三、v4.1 新增四闸的落地要求（本轮硬指标）

### 闸 V1 · §0.5 外部价值校验（每张待立单先答三问）

| 问 | 写法 |
|---|---|
| 谁用 | 「仅本人」或写第二个使用方（人/系统/流程） |
| 用多少 | `N 次`（有遥测）或 `无观测`（无遥测，须写静态可达性依据） |
| 不用会怎样 | 替代成本 `零 / 低 / 高`（口径：零=照原样干活；低=30 秒内补回；高=只能放弃） |

**判断句（写死）**：自用回路写不出 → 不立项；**替代成本=零 → 也不该立项**（属废弃候选）。

### 闸 V2 · §8.1 账本两列（新行先行，老行等 R11）

本轮新登记的能力行走**八列口径**，补 `30 天调用次数`（`N 次` / `无观测`）与 `替代成本`（零/低/高）。
三条写死规则：① 替代成本=零 且 30 天=0 次 → 状态直接「废弃」；② 无遥测填「无观测」，**不得**因此填「自用中」；③ 两列任一为空 → 该行状态不予采信（不得作为「已有能力」抵扣立项）。
**R11（老行 107 行批量补两格 + `check:ledger` L1 六列断言迁移）本轮只做判定、不搬数据**；若 CodeLens 认为可做，另立 deferred 单并写 `recheck_date`。

### 闸 V3 · §13.1 止损判据落成可查条目

三项读数（主动自用频次 ≥8 次/30 天 · 维护成本 ≤3 小时/周 · 外部使用方 ≥1 或明确写「不做对外」）必须落成**带 `recheck_date` 的可查条目**（`docs/review/defects.jsonl` 追加 `status=deferred` 行，或项目备忘带日期）。
**没有 `recheck_date` 的判据视为未生效。** 本轮至少落 1 条（建议：外部使用方 = 「不做对外」+ recheck_date = 2027-01-25，与 R11 同期）。

### 闸 V4 · 手册入库（治理侧交付）

`CODELENS-EVOLUTION-PLAYBOOK-v4.1` 目前**只在会话附件**，仓库内无载体（`find` 实测 0 命中）。本轮须入库：
- 路径：`docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md`（附录 A 的下游相对引用 `../../PERSONA-CODELENS-V1.md` 以此路径为基准）；
- 正文逐行原样（含 meta 与附录），**不改一字**；
- 同步 `npm run check:doc-refs`（若该机检扫 `docs/prompt-book/`，须让引用表与文件一致；不一致 → 修引用表，不改手册正文）；
- 账本新增一行「v4.1 手册入库（轮 68）」并填 §8.1 两列。

---

## 四、对标交流协议（用户要求：CodeLens 缺对标产品，双方互喂）

**分工**：守护方（商汤小浣熊）给「对标基线」，CodeLens 给「本项目现状 + 差距判定 + 本轮是否处理」，双向各出一次，形成一张表。

### 4.1 守护方对标基线（token 治理 5 个对标物 · 供 CodeLens 比对）

| # | 对标物 | 对标做法（事实层） | 可迁移点 |
|---|---|---|---|
| 1 | OpenAI Usage/Costs API | 按 `project_id` / `api_key_id` / `model` 聚合 token 与美元；`bucket_width` 分桶；成本与用量分离两个端点 | 「用量」与「成本」两本账分开记；按主体（项目/密钥/模型）聚合 |
| 2 | Anthropic Token Counting API | 请求前**预演**计数（`messages.count_tokens`），不消耗配额；用于预算前置判定 | 预算判定应在**发请求前**（预演），不是事后记账 |
| 3 | LiteLLM Proxy | 每 key/team 的 `max_budget` + `budget_duration`（日/月）+ 超限拒绝；`spend` 落库可查 | 预算要带**时间窗**与**超限动作**（拒绝/降级），不是只有累计值 |
| 4 | Helicone / Langfuse | 逐请求 span（prompt/completion token、cache hit、延迟、成本）；可按 session 追溯 | token 归属要能追到 **session/run**，否则无法定位超支来源 |
| 5 | OpenTelemetry GenAI semconv | 标准属性：`gen_ai.usage.input_tokens` / `output_tokens` / `gen_ai.request.model` / `gen_ai.operation.name` | 计量字段用**标准名**，便于导出与跨工具比对 |

### 4.2 CodeLens 须产出（`docs/review/round68-token-governance-benchmark.md`）

表格列：`对标物 | 对标做法 | 本项目现状（文件:行） | 差距（有/无/部分） | 本轮处理（改 / 立单 / 不处理+理由）`。
**规则**：差距必须落到 `文件:行` 证据；「不处理」必须写替代成本档位；**禁止**把「我们也有个 budget 文件」当成「已对标」。

### 4.3 双向提问（各 ≤3 问，答不出写「无结论」）

CodeLens 在收口正文里向守护方提 ≤3 个对标问题（例：「我们的 token 估算是估算值，是否该引入 provider 侧 count API？」）；守护方在复验回执里逐条回答，答不出的标注「无结论 · 需外部信息」。

---

## 五、变更单上限与验收

- **变更单 ≤6 张**（防发散）：建议配额 = 治理侧（V1–V4 四闸）≤4 张 + 工程侧（token 链/治理闸）≤2 张；超出 → 记 deferred 带 `recheck_date`。
- **每张单**必须写：判据（红→绿）· 闸门（怎么验）· 账本（登记到哪）。
- **收口验收（全部实跑，逐项输出 exit）**：
  `typecheck ×2` · `build` · `server vitest → docs/review/round68-vitest.json` · `client vitest → round68-client-vitest.json` · `assert-env-docs` · `check-arch-drift` · `check-file-size` · `scan-capabilities --selfcheck` · `reanchor-baseline --check` · `check-protected <本轮改动>` · `cross-review --gate` · `cross-review --files <靶区>`（scoped）· `npm run check:doc-refs`（手册入库后必跑）。
- **落盘**：`CAPABILITY-LEDGER.md`（v4.1 手册行 + 本轮能力行，八列口径）· `RSI-REVIEW-LOG-NEW.md` 轮 68 节 · 对标表文档。

---

## 六、硬约束（守护方复核口径，违反即阻断）

1. **写范围**：`server/src/`、`server/tests/`、`server/scripts/`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、`client/src/`、根配置。**禁止写**：`.self-upgrade/`、`.env*`/密钥、`codelens-run/`、`desktop/`。
2. **行数**：存量只许缩不许涨；增量 ≤300 行；缩到 ≤300 须从 `scripts/file-size-baseline.json` 移除豁免（棘轮收紧 89 → 88 …）。
3. **protected**：X2L 8 中 protected 7 + desktop 1 **只登记不豁免**；本轮 0 触碰。
4. **D4**：改判据文件会 drift → 只提案，交守护方重锚。
5. **零行为变化**（精炼/重构）：外部可观察行为逐字不变；要改公共契约 → 单独立「契约变更单」。
6. **`L2Q-await-in-loop`**：不改并发语义；**`L2Q-async-without-await`** 保持 1/文件。
7. **回滚**：每批写前 `.bak`（`codelens-run/backups/`）。

---

## 七、交付物清单

| # | 交付物 | 路径 |
|---|---|---|
| 1 | v4.1 手册入库 | `docs/prompt-book/CODELENS-EVOLUTION-PLAYBOOK-v4.1.md` |
| 2 | token 治理对标差距表 | `docs/review/round68-token-governance-benchmark.md` |
| 3 | §13.1 止损条目（带 recheck_date） | `docs/review/defects.jsonl`（或项目备忘） |
| 4 | 账本新行（八列口径） | `CAPABILITY-LEDGER.md` |
| 5 | 逐轮流水 | `RSI-REVIEW-LOG-NEW.md` 轮 68 节 |
| 6 | 门禁证据 | `docs/review/round68-*.json` |
| 7 | 收口正文 | 四拍 + 对标表 + 双向提问 + 剩余风险 |
