# 轮 98 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 16/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

提交后复核通过：闸本体 **exit 0 · 5/5**，靶区 **14 passed / 14**。本轮循环已跑完。

---

# 收口正文 · 轮 98（自主 RSI 处理上一轮遗留 · 20 轮任务第 16/20 轮）

## ① 自主 RSI 择优声明

**选中的单：R98-C1** —— CI 阻断门禁 **`check:service-writes` S1 红灯**（`server/src/services/studio/studio.pipeline.ts` 是未登记的服务层写点）。

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R98-C1**（选中 · 本轮新发现） | **最大**：`ci.yml:171` `static` job 的**阻断步骤** —— 它红 = CI 红 = §5 轮间铁律「上一轮未验收绿不开下一轮」被卡 | **最高**：服务层写点不登记 = **写范围之外**（观测面盲区） | **零**：零权限侧、零契约变更、登记表在 `docs/` 白名单内 | **本轮闭合** |
| R84-C1 | 中 | 高（ADR-023 契约变更） | **需人决策** | 未选（**连续第 15 轮**） |
| R83-C5 | 低（工作区卫生） | 中 | **需权限侧**（提交/丢弃） | 未选 |
| R87-C3 | 低（执行面口径） | 低 | **需权限侧**（驱动常量） | 未选 |

**任务书给的三个候选全部被人/权限阻塞**（R84-C1 需人决策；R83-C5 / R87-C3 需权限侧），因此按 §5「恢复红闸门优先」从本轮诊断中**新发现**的 CI 红里择优。实测复核（`round98-facts.json`）：R84-C1 仍 10 值 · R83-C5 18 已跟踪 + 656 未跟踪 · **R98-C1**：S1 `1 个未登记写点 + 0 行登记过期（扫描 15 / 登记 14）` · studio.pipeline.ts **git 跟踪 = false** · `server/src` 内 `services/studio` 命中 **0** · `ci.yml` 含该闸 = **true**。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R98-C1** | 增强 | 空转#（R98-G1 · CI 门禁 S1 红） | `docs/agent/service-write-points.json`（+1 行）· 新判据 `server/tests/service-write-points-studio.test.ts`（**5 例**，含 2 反向探针 + 1 判别力自证） | 新判据 5 例红→绿 + 闸本体 exit 1→0 + typecheck 0 + 棘轮 0 越线 + 全量引入红 0 | `cba5ea5` + `codelens-run/backups/` | **验收绿** |

闸三问：判据=5 例 · 闸门=typecheck + 行数棘轮 + 死导出巡检 + 判据塔 + 全量 vitest · 账本=本轮记录 + 对账表。
**判为增强**：补既有路径的闸缺口，**不动 LOCKED 枚举、不改运行时判定、不改 jail-first 契约**，尺子未改。
**关键取舍**：只**登记**、不补审计行 —— 该文件未入版本库，改它就是改一个没人提交的文件；登记行走 `audit=gap` + `gap_reason` + `expiry`（观测缺口**显式登记**而非静默放行）。**另立单 R98-C2**（studio 目录未入库，权限侧）。

## ③ 逐单红→绿读数

| 状态 | 新判据（5 例） | 闸本体 |
|---|---|---|
| 首跑 | **exit 1** · **3 failed / 2 passed** ← 红在 ①②④ | **exit 1** · S1 FAIL `未登记 server/src/services/studio/studio.pipeline.ts` |
| 修复后 | **exit 0** · **5 passed / 5** | **exit 0** · **5/5 项通过**（S1 双向一致 15 == 15） |

typecheck **0** · 棘轮 **1519 文件 / 0 越线** · 文档引用 **9/9** · 账本 **8/8**。**假绿自纠**：首跑即红、红得对，修完转绿 → 四态翻转成立（非永真）；用例 ③④ 用真实源码 + 人为删行/写错 guard 双向验证判别力。

## ④ 判据塔验收（§18）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：**L0 = pass**（5 条 pass，`plan.admission` unexec）· **L1 = pass**（canary 好 1 / 坏 0.244 / **差距 0.756**）· **L2/L3 = unexec**（`assessor_not_wired`）· **coverage = 8/11 = 0.727 ≥ 0.6** → **RunVerdict = pass**，`reasons=[]`。分母只算 `available===true`，**UNEXEC ≠ PASS**。

**自用验用**：`_r98_dogfood.mjs` → **exit 0 · FAIL=0/3**（正跑 exit 0 → 删登记行 → 闸 exit 1 → 还原 exit 0，证明闸**能红也能绿**）；痕迹 `docs/review/round98-dogfood.txt`。

## ⑤ 全量回归结果

typecheck ✓ **0** · 棘轮 ✓ **1519 文件 / 0 越线**（`file-size-baseline.json` 未改）· 文档引用 ✓ **9/9** · 账本 ✓ **8/8** · 工具契约 ✓ exit 0 · **`check:service-writes` ✓ exit 1 → exit 0** · 全量 **4518 / 4507 passed / 9 failed / 2 pending** · **本轮引入红 = 0**（对账 `newRed: []` / `goneRed: []` / `sameOrder: true`；既有红 9 条同名同序 → 基线豁免；4502→4507 = 新判据 +5）。
**提交纪律**：两次 `git diff --cached --name-only` 恰好 **8 / 8** 文件；提交 `9363e10`（登记表+判据+脚本）、`cddd1c6`（记录+证据）、`12d39d2`（记录修正）。**18 个既有脏文件一个都没被携带**（轮 81 教训未重演）。

## ⑥ 交付物路径

`docs/review/round98-rsi-round.md`（记录）· `round98-{facts,base-vitest,after-vitest,red-newjudge,green-newjudge,reconcile}.json` / `round98-dogfood.txt` · 新判据 `server/tests/service-write-points-studio.test.ts` · 登记表 `docs/agent/service-write-points.json`（+1 行）· 脚本 `server/scripts/_r98_{facts,probe_g1,dogfood,reconcile,facts_dump}.mjs` + `docs/review/_r98_sum.mjs` · **生产行为改动 0** · **`CAPABILITY-LEDGER.md` 未改写**（不在白名单 → 登记在记录 + 对账表）· **主日志追加节内容备好（= 本正文），未直读/未追加（840KB > 500KB）**。

## ⑦ 剩余 backlog

**R84-C1**（需人决策 · **连续第 15 轮未选**）· **R83-C5**（权限侧 · 实测 18 已跟踪 + 656 未跟踪）· **R87-C3**（权限侧）· **R98-C2（新立）**：`server/src/services/studio/` 6 文件 + `server/tests/studio/` 1 文件**未入版本库**（轮 73 原型遗留）→ 需权限侧决定提交或丢弃；本轮只登记写点、未提交该目录（**不顺手改**）· ~~**R98-C1**~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围 | UNEXEC |
| H2 | 本轮无新增未接线 | 增强类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | 沿用（−1 闭合 · +1 新立 R98-C2） | PASS |
| H4 | 零红测试（基线豁免外） | **引入红 0**；既有红 9 同名同序 | **PASS** |
| H5 | 关键路径 6 环节判据 | 沿用 + 新判据 5 例 | PASS |

写范围仅 `docs/`、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。

token 账：本轮 prompt / completion 由宿主提供（Agent 不可见）—— CodeLens 按 §15.2「拿不到 usage 时写『由宿主提供（Agent 不可见）』，不许估算、不许编造」未填数字，驱动补录。

token 账：本轮 prompt=10225522 / completion=26886（来源：session_r98.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。
