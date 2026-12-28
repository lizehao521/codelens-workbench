# 轮 103 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读、不直接追加；本轮节内容备于 `docs/review/round103-rsi-round-log-append.md`，供记录方/有权限侧合并。

## ① 自主 RSI 择优声明

**选中的单：R100-C3** —— `metrics-log.jsonl` 的 `active_use` 登记与 `value-check.json` 的 `project.主动自用频次` 口径矛盾（台账 `value="1"` 且 note 自述「真实自用次数=0」，项目段却为 `无观测`）。

| 候选 | 影响面 | 风险 | 依赖 | 处置 |
|---|---|---|---|---|
| **R100-C3**（选中） | 中（§13.1 止损判据两个数据面同指标两种读数；CI `check:value:metrics` 台账面） | 中（口径漂移长期存在；**可独立红→绿**） | **零阻塞**（纯仓库数据面 + 只读闸内校验，写范围全白名单） | **本轮闭合** |
| R101-C3 | 中（`--gate` 76 项 P2/P3 判是否落基线） | 中（非当前闸红，`--gate` 现 PASS） | 需逐条判定基线取舍，属基线裁决非修复 | 未选 |
| R84-C1 | 中 | 高（ADR-023 LOCKED 枚举扩值） | **需人决策**（连续第 19 轮） | 未选 |
| R83-C5 / R98-C2 | 低 | 中/低 | **需权限侧**决定脏文件 / studio 未入库文件的提交或丢弃 | 未选 |
| R99-C2 / R100-C2 | 中（CI 阻断红） | 中 | **环境事实**：浅克隆缺 tag（`shallow=true`），需权限侧拉全历史；非数据缺陷 | 未选 |
| R99-C3 | 低 | 低 | **禁写 `.env*`** | 未选 |

**诊断实测**：开工基线 typecheck exit 0、行数棘轮 1591/0 越线、全量 vitest 4520 passed / 9 failed（9 条全为既有基线红）。`node scripts/check-value.mjs --metrics --project` exit 0（7/7 PASS），但同一窗口同一指标：`metrics-log.jsonl` 首行 `active_use value="1"（runs）`，而 `value-check.json` `project.metrics['主动自用频次'].value="无观测"`，且该台账 note 自己写明「该 run 为 R11 假 upstream 取证所致…窗口内真实自用次数 = 0」——轮 100 的 R100-C1 只缓解了 basis/CI 复算问题，把 `value=1` 留下并声称「口径一致」，实际三处（台账 value / 台账 note / 项目段）互不一致。

**目标口径**：无埋点 ⇒ 两载体统一为 **`无观测`**（不编数、不把「无观测」改成 0 或 1）；并在 V9 补一条机检钉住：**manual** 登记的 `active_use` value 必须与项目段 `主动自用频次` value 一致（telemetry 行仍走 V9 复算，不与项目段人工读数混比；不放宽 V9 manual 原有契约）。

## ② 变更单表

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| **R100-C3** | 修复 | 空转#（台账与项目段口径矛盾 + 台账 note 自述矛盾） | `scripts/lib/value-metrics.mjs`（`checkManualProjectConsistency` 纯函数）· `scripts/check-value.mjs`（V9 独立判项，不短路原分支）· `docs/review/metrics-log.jsonl`（value→`无观测` + note 同步）· 新判据 `server/tests/scripts/check-value-active-use-consistency.test.ts`（4 例，含 1 反向探针）· 旧绿例 fixture 1 行同步 | 新判据 3 failed→4 passed + `--metrics` 闸绿且新增口径一致 PASS + typecheck/棘轮绿 + 全量引入红 0 | `08ea6ec`（提交 `512c491`） | **验收绿** |

闸三问：判据=`check-value-active-use-consistency.test.ts` 4 例（2 红例含反向探针 + 1 夹具绿例 + 1 真仓绿例）· 闸门=typecheck + 行数棘轮 + V9 新判项 + 全量 vitest · 账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单未改）。

## ③ 逐单红→绿读数

| 阶段 | 新判据（4 例） | `check:value --metrics --project` |
|---|---|---|
| 首跑（判据先行，未改实现） | **exit 1 · 3 failed / 1 passed**（红例一 value=1 vs 无观测未判红；红例二反向探针未判红；真仓绿例实测 `'1' ≠ '无观测'`） | exit 0 · 7/7（旧闸不报口径矛盾，证实缺闸） |
| 中途打回 1 次（自纠） | 实现首版把口径对账塞进原 `else if` 链短路了旧契约分支，并多加一条 V9 PASS 导致旧绿例 `PASS：x/y` 计数变化（旧 5 例红）→ 改为**独立不短路判项**，旧绿例夹具 `active_use` 的 `value` 同步 `'无观测'` | — |
| 实现到绿 | **exit 0 · 4 passed / 4**；相关 4 个测试文件 35/35 全绿 | **exit 0 · PASS 8/8**（原 7/7 + 新增 `[PASS] V9 manual 登记与项目段 active_use 口径一致`） |

**自用验用**（`_r103_dogfood.mjs` → `docs/review/round103-dogfood.txt`）→ **FAIL=0/3**：① 真仓 `--metrics` exit 0 且 `--project` 表读数为 `无观测`；② 临时把台账 value 改为 `5` 真跑闸 → **exit 1 且输出「口径矛盾」**（证明新闸不是装饰）；③ 恢复原文件回绿 exit 0。

## ④ 判据塔验收（§18 · L0-L3 三态）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass` · `coverage=0.727`（executed 8/11；分母只算 available 层）· `layerCoverage` L0=0.7 · L1=1 · L2=null · L3=null · `l0Trusted=true`。L0 5 pass + `plan.admission` **unexec**；L1 金丝雀 pass（score 0.756）；L2/L3 **unexec**（assessor_not_wired）。UNEXEC 未计作 pass。本轮判据塔源码零改动。

## ⑤ 全量回归结果

| 门禁 | 读数 |
|---|---|
| typecheck（`tsc --noEmit`） | **exit 0** |
| 行数棘轮（`check-file-size.mjs`） | **exit 0** · 1595 文件 / 0 越线（基线 1591/0 越线；未改 `file-size-baseline.json`） |
| 相关 4 个 value 测试文件 | **exit 0** · 35 passed / 35 |
| `check:value --metrics --project` | **exit 0** · 8/8 PASS（新增口径一致 PASS） |
| 判据塔 | **exit 0** · pass · coverage 0.727 |
| 全量 vitest | **4524 passed / 9 failed / 596 files**（基线 4520/9/595 → 新判据 +4 全绿，**本轮引入红 0**） |

**既有红基线名单 9 条**（与开工基线同名、顺序一致，基线豁免）：`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2。

## ⑥ 交付物路径

- 改动：`scripts/lib/value-metrics.mjs` · `scripts/check-value.mjs` · `docs/review/metrics-log.jsonl` · `server/tests/scripts/check-value-metrics.test.ts`（仅旧绿例 active_use fixture `value:'无观测'`，测试断言未改）· 新判据 `server/tests/scripts/check-value-active-use-consistency.test.ts`。
- 证据：`docs/review/round103-{baseline,full}-vitest.json` · `round103-dogfood.txt` · 辅助脚本 `server/scripts/_r103_*.mjs`。
- 提交：`512c491`（单本体 5 文件，精确路径 `git add --`，`git diff --cached --name-only` 核对无既有脏文件被携带）；记录与证据另提交。
- 记录：`docs/review/round103-rsi-round.md`；主日志追加节内容备于 `docs/review/round103-rsi-round-log-append.md`（主日志 840KB > 500KB 未直读/未直写）。
- 未落盘/未改：`RSI-REVIEW-LOG-NEW.md`（超 500KB 不直写）· `CAPABILITY-LEDGER.md`（根目录不在写白名单，账本同步登记于本节与对账表：R100-C3 无新增能力、无接线变化）。

对账表（本轮行）：`R100-C3 | 轮 103 | 修复 | 空转#（active_use 两载体口径矛盾） | metrics-log active_use value 统一为「无观测」并补 V9 manual 与项目段一致性判据 | —（内部闸/台账，无新增生产能力） | 验收绿`。

## ⑦ 剩余 backlog

R101-C3（`--gate` 76 项 P2/P3 是否落基线）· R84-C1（需人决策 · 连续第 20 轮）· R83-C5（权限侧脏文件）· R98-C2（权限侧 studio 未入库）· R99-C2 / R100-C2（同根因浅克隆缺 tag，需权限侧拉全历史或裁决口径）· R99-C3（`.env` 禁写）。~~R100-C3~~（本轮闭合 → 移出）。

## ⑧ 自检读数

| # | 门槛 | 读数 | 结论 |
|---|---|---|---|
| H1 | Spec §12 端到端 | 非本轮范围（1/20 轮） | UNEXEC |
| H2 | 无新增未接线 | 修复类，无新增生产能力 | PASS |
| H3 | 缺陷池载体 | backlog 净 −1（−1 闭合 R100-C3） | PASS |
| H4 | 零红测试（基线豁免外） | 全量 4524 passed / 9 failed（全在基线名单）· 引入红 0 | PASS |
| H5 | 关键路径 6 环节判据 | 沿用（判据塔源码零改动，tower 实测 pass） | PASS |

写范围仅 `scripts/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node`/`git`，未用 `node -e` 作为 exec 入口，args 无元字符；提交精确路径控制未携带既有暂存/脏文件。版本入账（§17.5）：执行/验证均为宿主本轮驱动模型（Agent 不可见具体 model id，如实标未记录，未编造）。

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（来源：Agent 不可见 usage，按 §15.2 不估算不编造，请驱动侧按 session_r103.jsonl summary 补录）。
