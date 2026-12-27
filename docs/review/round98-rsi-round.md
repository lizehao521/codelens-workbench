# 轮 98 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 16/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**基线读数（开工实测）**：typecheck **exit 0** · 全量 vitest **4513 / 4502 passed / 9 failed / 2 pending**（既有红 9 条与轮 97 基线**同名同序**）· 行数棘轮 **1517 文件 / 0 越线** · 文档引用 **9/9** · 账本 **8/8** · 工具契约闸 **exit 0** · **`check:service-writes` S1 FAIL**（本轮新发现的红，见下）。

---

# 收口正文 · 轮 98（自主 RSI 处理上一轮遗留 · 20 轮任务第 16/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R98-C1** —— CI 阻断门禁 **`check:service-writes` S1 红灯**（`server/src/services/studio/studio.pipeline.ts` 是未登记的服务层写点）。

**择优理由（影响面 × 风险 × 依赖）**

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R98-C1**（选中 · 本轮新发现） | **最大**：`check:service-writes` 是 `.github/workflows/ci.yml` `static` job 的**阻断步骤**（`ci.yml:171`）——它红 = CI 红 = 「上一轮未验收绿不开下一轮」（§5 轮间铁律） | **最高**：服务层写点**不登记 = 写范围之外**（闸自身口径：「每个服务层写点必须在登记表有一行」），观测面盲区 | **零**：零权限侧、零契约变更、登记表在 `docs/` 白名单内、可独立红→绿 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策**，本侧不可闭合 | 未选（**连续第 15 轮**） |
| R83-C5 | 低（工作区卫生） | 中 | **需权限侧**（提交/丢弃） | 未选 |
| R87-C3 | 低（执行面口径） | 低 | **需权限侧**（驱动常量） | 未选 |

**为什么不是影响面最大的 R84-C1**：扩 `ToolErrorKind` 是 ADR-023 的**契约变更**，本侧不可单方面做（轮 84 typecheck 实证已钉死）。R83-C5 / R87-C3 的阻塞都在权限侧（驱动常量我改不了）。**任务书给的三个候选全部被人/权限阻塞**，因此按 §5「恢复红闸门优先」从本轮诊断中**新发现**的 CI 红里择优——R98-C1 是唯一「无任何阻塞 + 落在 CI 阻断门禁 + 能独立红→绿」的单。

**实测复核**（`docs/review/round98-facts.json`）：
- R84-C1 仍 **10 值**（`invalid_args,not_found,security,timeout,rate_limit,network,upstream,mcp,circuit_open,internal`）· `error-kind.ts` 文档仍宣称 `LOCKED 10-value enum`
- R83-C5 已跟踪脏文件 **18**（`.self-upgrade/backlog.json` + `RSI-REVIEW-LOG-NEW.md` + `round8[1-9x]-rsi-round.md`）· 未跟踪条目 **645**
- R87-C3 `cwd=""` 仍被 managed loader 拒（`Cannot find module '.../server/node'`）
- **R98-C1**：`check-service-writes` S1 → `1 个未登记写点 + 0 行登记过期（扫描 15 / 登记 14）· 未登记 server/src/services/studio/studio.pipeline.ts` · `studio.pipeline.ts` **git 跟踪 = false（未入库）** · `server/src` 内 `services/studio` 命中 **0**（无生产调用方）· `server/tests/studio` 命中 **2** · `ci.yml` 含 `check:service-writes` = **true**

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R98-C1** | 增强 | 空转#（R98-G1 · CI 阻断门禁 S1 红） | `docs/agent/service-write-points.json`（+1 行 studio 登记）· 新判据 `server/tests/service-write-points-studio.test.ts`（**5 例**，含 2 反向探针 + 1 判别力自证） | 新判据 5 例**红→绿** + 闸本体 **exit 1 → exit 0** + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `cba5ea5` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=5 例（① 登记表含 studio.pipeline.ts 且 guard=internal · ② 该行字段合规（target/constraint 非空 + constraint 含 `:`）· ③ 反向探针「删掉该行 → 闸必须重新变红」· ④ 反向探针「guard 不得写成 jail（该写点不经 jail）」· ⑤ 判别力自证：合规行 = 0 违规 / 违规行 > 0）· 闸门=typecheck + 行数棘轮 + 死导出巡检 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。

**判为增强**：补既有路径的闸缺口（§9「缺闸即补闸」），**不动 LOCKED 枚举、不改运行时判定、不改 jail-first 顺序契约**，**尺子未改**（`scripts/file-size-baseline.json` 未改）。**另立单：R98-C2**（`server/src/services/studio/` 6 文件未入库 = 轮 73 原型的遗留，属权限侧，见 ⑦）。

**关键取舍**：只**登记**写点，**不**给 `studio.pipeline.ts` 补审计行、**不**改它的落盘行为 —— 因为该文件**未入版本库**（轮 73 原型遗留，R83-C5 所述），改它就是「改一个没人提交的文件」。登记行按闸口径给 `guard=internal` + `audit=gap` + `gap_reason` + `expiry`（与既有 2 条 gap 行同款），到期由台账翻出来。

## ③ 逐单红→绿读数

| 状态 | 新判据（5 例） | 读数 |
|---|---|---|
| 首跑 | **exit 1** · **3 failed / 2 passed** | **红** ← 红在 ①②④（登记表缺 studio 行） |
| 修复后 | **exit 0** · **5 passed / 5** | **绿** |
| 闸本体（改前） | **exit 1** · S1 FAIL `未登记 server/src/services/studio/studio.pipeline.ts` | **红** |
| 闸本体（改后） | **exit 0** · **5/5 项通过**（S1 双向一致 15 == 15） | **绿** |
| typecheck | **0** | 绿 |
| 行数棘轮 | **1517 文件 / 0 越线** | 绿 |
| 文档引用闸 | **9/9** | 绿 |

**假绿自纠**：新判据首跑就红（4/5），红得对；修完转绿 → 四态翻转成立（非永真）。用例 ③④ 用**真实源码 + 人为删行 / 人为写错 guard** 双向验证判别力（证明判据不是永真、也不是「只查表里有这行」的弱判据）。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。

**自用验用**（增强类 = 基线对照 + 调用方回归 + 闸本体实跑）：`_r98_dogfood.mjs` → **exit 0**：① 闸本体正跑 **exit 0**（5/5）② 人为删登记行 → 闸 **exit 1**（证明闸**能红也能绿**，非永真）③ 还原 → **exit 0**；痕迹 `docs/review/round98-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ **0** · 行数棘轮 ✓ **1517 文件 / 0 越线**（`file-size-baseline.json` **未改**）· 文档引用 ✓ **9/9** · 账本 ✓ **8/8** · 工具契约 ✓ **exit 0** · **`check:service-writes` ✓ exit 1 → exit 0** · 全量 **4518 / 4507 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（既有红 9 条与基线**同名同序** → 基线豁免；4502→4507 = 新判据 **+5**）。
**提交纪律**：两次 `git diff --cached --name-only` 恰好 **8 / 8** 文件，全部本轮产物；无 `.self-upgrade/*`、无 `RSI-REVIEW-LOG-NEW.md`、无 `server/tests/studio/`、无 `round8[1-9x]-rsi-round.md`（**18 个既有脏文件一个都没被携带**）。提交 `9363e10`（登记表 + 判据 + 脚本）、`cddd1c6`（记录 + 证据）。

**既有红基线（开工实测，与轮 97 同名同序）**：`version-ssot-check` ×3 · `playbook-injection` ×1 · `check-defects` ×2 · `check-doc-figures` ×1（F3 CHANGELOG↔tag 20 处）· `check-review-independence` ×2 = **9 条**。

## ⑥ 交付物路径

`docs/review/round98-rsi-round.md`（记录）· `round98-facts.json` / `round98-base-vitest.json` / `round98-after-vitest.json` / `round98-dogfood.txt` · 新判据 `server/tests/service-write-points-studio.test.ts` · 登记表改动 `docs/agent/service-write-points.json`（**+1 行**）· 脚本 `server/scripts/_r98_{facts,probe_g1,redgreen,dogfood,reconcile,cleanup}.mjs` · `docs/review/_r98_sum.mjs` · **生产行为改动 0** · **`CAPABILITY-LEDGER.md` 未改写**（不在白名单 → 登记在记录 + 对账表）· **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R84-C1**（需人决策 · **连续第 15 轮未选**）· **R83-C5**（权限侧 · 实测 18 已跟踪 + 645 未跟踪）· **R87-C3**（权限侧）· **R98-C2（新立）**：`server/src/services/studio/` 6 文件 + `server/tests/studio/` 1 文件**未入版本库**（轮 73 原型遗留）→ 需权限侧决定提交或丢弃；本轮只登记写点、未提交该目录（**不顺手改**）· ~~**R98-C1**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（−1 闭合 R98-C1 · +1 新立 R98-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 5 例（服务层写点登记闸） | PASS |

写范围仅 `docs/`（登记表 + 记录 + 证据）、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt / completion 由宿主提供（Agent 不可见）—— CodeLens 按 §15.2「拿不到 usage 时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」未填数字，驱动补录。
