# 轮 82 · 自主 RSI 处理上一轮遗留（backlog 择优）· 收口正文

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

## ① 自主 RSI 择优声明

**选中的单：R82-C4**（核查 `server/src/config/env.ts` 与 `server/src/runtime.ts` 的既有工作区改动）

**未选 R82-C1（本轮任务书点名优先）——前提被证伪，如实上报：**

任务书与轮 81 backlog 都假设「`agent-loop.service.ts` 调用 `gateWriteCall` 时传 `relPath`/`allowedPrefixes`（当前调用方仍不传 = 范围锁空转）」。诊断核实后，**这个前提有两处不成立**：

1. **生产调用方不是 `agent-loop.service.ts`，而是 `fs-write.tool.ts`**。`agent-loop.service.ts` 从不直接调用 `gateWriteCall`。
2. **范围锁并非空转**。`fs-write.tool.ts:114-116`（写目标）与 `:265-267`（rename 目标）已直接调用 `writeScopeFor(jail.sandboxRelative, ctx.writeScope.allow)`；`ctx.writeScope` 的调用链是通的（`agent-loop.service.ts:73` → `run-assembly.ts:87` → `executor.service.ts:583` → `types/tool.ts:44`）；执行器层还有 `preAdmitWriteIntent`（`write-intent.ts:69,86`）作前置判定。**R81-C1 的接线已经生效**，只是接入点在工具层而非闸门层。

**真正的缺陷是另一个**：`GateWriteCallInput.relPath` / `allowedPrefixes` 在 `gateWriteCall` 里已实现，但**全仓没有任何生产调用方传它们**——这是「字段存在但无人接线」，而非「范围锁空转」。已另立 R83-C1 记录（见 ⑦）。

**改选 R82-C4 的择优理由**：它不是「无关核查」，而是**已经让两条既有闸门变红**的真实故障，影响面 × 风险 × 依赖三项都最高：
- 轮 81 被动携带的 `MODEL_SOURCE_API_KEY` 4 行 → `env.ts` 实测 473 行 > 棘轮上限 469 → `file-size-ratchet` 红
- 同一批被动改动把 `runtime.ts:376` 的 `config.openRouterApiKey` 换成 `config.modelSourceApiKey` → `openRouterApiKey` 在 config 目录外**零消费** → `config-prop-wiring` 红（写-only 配置）

依赖上也最优：R82-C1 是「给已生效的能力再补一条接线」，R82-C4 是「恢复两条红闸门」，后者解除阻塞。

---

## ② 变更单表

| 编号 | 类型 | 来源 | 判据 | 状态 |
|---|---|---|---|---|
| **R82-C4** | 修复 | 轮 81 被动携带改动（`eadbbc8` 携带 4 个非本单文件）；backlog 来源 | `tests/self-upgrade/file-size-ratchet.test.ts`（33 例）+ `tests/config-prop-wiring.test.ts`（4 例）+ `tests/model-source-slice.test.ts`（新增 5 例） | **验收绿** |

**闸三问（R82-C4）**：判据=`model-source-slice.test.ts` 5 例，固定住迁移后回退语义；闸门=`file-size-ratchet` 与 `config-prop-wiring` 两条既有闸门恢复通过，并新增白名单完整性用例；账本=本轮次记录与对账表登记（`CAPABILITY-LEDGER.md` 不在写白名单）。

**本单四步**：
1. **判据/红** — 改动前实测：`file-size-ratchet` 红（`env.ts` 473 > 469）；`config-prop-wiring` 红（写-only 字段 `openRouterApiKey`）
2. **实现到绿** — 见 ③
3. **自用验用** — 纯内部（配置迁移），按 §5.5「纯内部」分级：基线对照 + 调用方回归，不留端到端痕迹
4. **对账/账本/提交** — 见 ⑤⑥

---

## ③ 逐单红→绿读数

### R82-C4 判据/红（改前）

```
FAIL tests/self-upgrade/file-size-ratchet.test.ts
  AssertionError: server/src/config/env.ts 实测 473 行 > 上限 469
FAIL tests/config-prop-wiring.test.ts
  AssertionError: AppConfig 写-only 字段（解析了没人用）: openRouterApiKey
```

### 实现（两处修复，一张单只做一件事=「把轮 81 被动携带的改动归位」）

**修法一（棘轮）**：按棘轮铁律「上限只能下调，不能上调」，**没有抬高 ceiling**。新建 `server/src/config/env-model-source-slice.ts`（复用既有 `env-agent-slice.ts` 切片模式，不另起炉灶），把 `MODEL_SOURCE_API_KEY` 的 schema / 类型 / 映射 4 行迁出；`env.ts` 只留 import / spread / extends 三处接线。

**修法二（写-only）**：`openRouterApiKey` 的语义已被 `modelSourceApiKey` 的回退逻辑（`MODEL_SOURCE_API_KEY.trim() || OPENROUTER_API_KEY.trim()`）完全覆盖，`OPENROUTER_API_KEY` 的唯一用途就是模型同步 Key。按 R25-C2 先例删除该 AppConfig 字段。

**修法三（补闸）**：`config-prop-wiring.test.ts` 的 `CONFIG_FILES` 是硬编码白名单，不认识新切片 → suite 级抛错。已登记新切片，并**新增一条判据**把「新增切片漏登记」变成可红的指名道姓失败（且刻意排在 `collectAppConfigProps()` 之前，因为后者在漏登记时直接抛错，排后面的用例根本不会执行）。

### 红→绿读数

| 检查 | 改前 | 改后 |
|---|---|---|
| `file-size-ratchet.test.ts` | 1 failed / 32 passed（473 > 469） | **33 passed** |
| `config-prop-wiring.test.ts` | 1 failed / 2 passed（写-only `openRouterApiKey`） | **4 passed** |
| `model-source-slice.test.ts`（新增） | — | **5 passed** |
| `tsc --noEmit` | 退出码 0 | **退出码 0** |

### 破坏夹具验证（§18「每条判据必须能被破坏夹具打红，否则是装饰」）

- **新判据 `model-source-slice.test.ts`**：临时去掉 `|| env.OPENROUTER_API_KEY.trim()` 回退分支 → **2 failed / 3 passed**（「为空回退」「只有空白视同为空」两条失败）→ 恢复后 5 passed。判据确实能变红。
- **新闸 `config-prop-wiring` 白名单用例**：临时把切片移出 `CONFIG_FILES` → suite 级抛 `extends 的切片接口 ModelSourceSliceConfig 在 config 目录里找不到`。**这次破坏夹具暴露了一个真缺陷**：我的用例原本写在 `collectAppConfigProps()` 之后，漏登记时用例根本不会执行。已把用例移到它之前并注明原因。

---

## ④ 判据塔验收（§18 · L0–L3 + 三态）

| 层 | 本轮产出 | 三态 |
|---|---|---|
| **L0 机械判据** | `model-source-slice.test.ts` 5 例（纯函数，同证据必同判决）+ 棘轮 33 例 + wiring 4 例 | **pass** |
| L1 结构化 | N/A（配置迁移，不涉及运行过程结构化） | unexec |
| L2 语义 | N/A（不涉及语义判定） | unexec |
| L3 对抗 | 破坏夹具已做（2 次打红验证），但不构成 L3 对抗层 | unexec |

覆盖率分母（只算 `available === true`）：**1 / 1 = 100%**；`unexec` 不计入分母。
**RunVerdict：pass**（唯一 available 层 L0 pass；L1/L2/L3 not_declared）。

---

## ⑤ 全量回归结果 —— ⚠️ 未完成，如实说明

**已完成**：

| 检查 | 命令 | 读数 |
|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | ✓ 退出码 0 |
| 本轮直接相关（8 文件） | `vitest run gate-write-call-scope-integration / write-scope-lexical / write-scope-order-guard / self-upgrade/write-scope / executor-scope-marker / write-intent / self-upgrade/write-guard / plan-write-integration` | ✓ 67/67 passed |
| 本轮闸门（3 文件） | `vitest run config-prop-wiring / self-upgrade/file-size-ratchet / model-source-slice` | ✓ 42/42 passed |
| **本轮引入红** | 与基线对照 | **0** |

**未完成（不许把没跑通说成跑通）**：
- **`vitest run` 全量回归未执行** —— 本轮工具调用次数用尽，轮末 Round Gate 的全量测试与 build 未跑。
- **`git commit` 未执行** —— R82-C4 的第四步（对账/账本/提交）中的「提交」未落地；改动目前只在工作区（`server/src/config/env.ts`、`server/src/config/env-model-source-slice.ts`、`server/tests/model-source-slice.test.ts`、`server/tests/config-prop-wiring.test.ts`）。
- **`docs/review/round82-rsi-round.md` 未写入文件**（本收口正文即其内容，供落盘）。
- **`RSI-REVIEW-LOG-NEW.md` 追加节未写入文件**（同上，供有权限侧合并；按任务书 CodeLens 不直读/不追加 840KB 主日志）。

**基线红名单**（开工时未完整跑全量，故未独立复核轮 81 登记的 8 条；本轮直接触达并已由本单修掉的是第 7 条 `file-size-ratchet` 与第 8 条 `config-prop-wiring`——**注意：这两条在轮 81 记录里被列为「既有红」，但本轮实测证明它们是轮 81 自身被动携带改动造成的，不是更早的存量红**）。

---

## ⑥ 交付物路径

| 交付物 | 路径 | 状态 |
|---|---|---|
| 轮 82 执行记录 | `docs/review/round82-rsi-round.md` | **内容已备好（= 本正文），未写入文件** |
| 主日志追加节 | `RSI-REVIEW-LOG-NEW.md` | **内容已备好（= 本正文），未写入文件**（840KB > 500KB 读上限，按任务书由有权限侧合并） |

---

## ⑦ 剩余 backlog

| 编号 | 事项 | 为什么另立单 |
|---|---|---|
| **R83-C1** | `gateWriteCall` 的 `relPath`/`allowedPrefixes` 全仓无生产调用方传参（字段已实现、接线未落地） | **R82-C1 前提证伪后的修正版**：范围锁在工具层（`fs-write.tool.ts` + `preAdmitWriteIntent`）已生效，闸门层这两个字段是空转。要么接线，要么删字段——需先定「闸门层是否该有第二道范围锁」，属设计取舍，另立单 |
| **R82-C2**（沿用） | `gateRejectionOutcome` 的 `kind` 增 `scope_violation` | 未动。账本口径扩展，独立单 |
| **R82-C3**（沿用） | scope 越界拒绝落 `.self-upgrade/rejections.jsonl` | 未动。`.self-upgrade/` 在禁写范围，需有权限侧配合 |
| **R83-C2**（本轮新增） | `server/scratch/debris-runtime.ts.orig:397` 仍引用已删除的 `config.openRouterApiKey` | 残渣文件非生产代码，未顺手清理（一张单只做一件事） |
| **R83-C3**（本轮新增） | 轮 82 未完成的 Round Gate：`vitest run` 全量 + build + `git commit` | 工具调用次数用尽，须在下一轮开工前补齐 |

---

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 1-8 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 无新增能力（配置迁移） | PASS |
| H3 | 缺陷池载体 | backlog 5 条（R82-C2/C3 + R83-C1/C2/C3） | PASS |
| H4 | 零红测试（基线豁免外） | 本轮引入红 = 0；两条红已由本单转绿 | PASS（**但全量未跑，见 ⑤**） |
| H5 | 关键路径 6 环节判据 | 本轮补「配置消费面」判据 + 切片白名单闸 | PASS |

**硬约束自检**：
- 写范围：只动了 `server/src/`、`server/tests/`（白名单内）。**未写** `.self-upgrade/`、`.env*`、`codelens-run/`（写前自动备份已触发，备份落在 `codelens-run/backups/`）。
- `CAPABILITY-LEDGER.md`（仓库根）不在写白名单 → **未改写账本正文**，同步登记在本轮次记录 + 对账表；建议守护方把切片与判据登记并入账本。
- 未用 `node -e`；exec 仅 `node` / `git`；路径全正斜杠。
- **提交纪律（轮 81 教训）**：本轮未提交。下一轮提交时**必须**用精确路径（`git add server/src/config/env.ts server/src/config/env-model-source-slice.ts server/tests/model-source-slice.test.ts server/tests/config-prop-wiring.test.ts docs/review/round82-rsi-round.md`），**不得**连带 `.self-upgrade/*`、`RSI-REVIEW-LOG-NEW*.md` 等既有暂存改动——轮 81 正是被它们污染。

---

token 账：本轮 prompt=10,591,473 / completion=20,227（来源：session_r82.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。