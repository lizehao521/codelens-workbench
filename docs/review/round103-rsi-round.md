## ① 自主 RSI 择优声明

**选中的单：R100-C3** —— `metrics-log.jsonl` 的 `active_use` 登记与 `value-check.json` 的 `project.主动自用频次` 口径矛盾：台账 `value="1"`（note 又自述「真实自用次数=0」），项目段为 `无观测`。

择优理由（影响面 × 风险 × 依赖）：其余候选中 R84-C1 需人决策 ADR-023 契约变更、R83-C5/R98-C2 需权限侧决定文件提交或丢弃、R99-C2/R100-C2 根因是浅克隆缺 tag（环境事实）、R99-C3 涉禁写 `.env*`；R101-C3 是 76 项 P2/P3 是否落基线的裁决（当前 `--gate` 为 PASS，非红闸）。R100-C3 是唯一零外部依赖、可独立红→绿闭环的口径漂移项。

**诊断**：三处互不一致——台账 `value=1`、台账 note「窗口内真实自用次数=0」、项目段 `无观测`；本仓无本人交互埋点，统一口径为 `无观测`，并在 V9 补机检钉住 manual 登记值与项目段一致（不放宽 V9 原 manual 契约，不动 telemetry 复算口径）。

## ② 变更单表

| 编号 | 类型 | 位置 | 验收判据 | 回滚点/提交 | 状态 |
|---|---|---|---|---|---|
| R100-C3 | 修复 | `scripts/lib/value-metrics.mjs`（新增 `checkManualProjectConsistency` 纯函数）· `scripts/check-value.mjs`（V9 独立不短路判项）· `docs/review/metrics-log.jsonl`（value→`无观测`、note 同步）· 新判据 `server/tests/scripts/check-value-active-use-consistency.test.ts`（4 例含 1 反向探针）· `check-value-metrics.test.ts` 旧绿例 fixture 1 行同步 | 新判据红→绿 + `--metrics` 闸绿且新增口径一致 PASS + typecheck/棘轮绿 + 全量引入红 0 | 回滚点 `08ea6ec` · 单提交 `512c491` | 验收绿 |

闸三问：判据=新测试 4 例（含反向探针与真仓绿例）；闸门=typecheck + 行数棘轮 + V9 新判项 + 全量 vitest；账本=本轮记录 + 对账表（`CAPABILITY-LEDGER.md` 不在写白名单未改，已登记对账行）。

## ③ 逐单红→绿读数

- 首跑（判据先行）：新判据 **exit 1 · 3 failed / 1 passed**（value=1 vs 无观测未判红、反向探针未判红、真仓实测 `'1' ≠ '无观测'`）；旧闸 `check:value --metrics` exit 0（证实缺闸）。
- 中途打回 1 次（自纠）：首版塞进 `else if` 链短路旧契约分支，旧测试 5 例变红 → 改为独立不短路的 V9 判项，旧绿例夹具 `active_use` 同步 `无观测`。
- 实现到绿：新判据 **4/4 passed**；相关 4 个测试文件 **35/35**；`--metrics --project` **exit 0 · 8/8 PASS**（新增 `[PASS] V9 manual 登记与项目段 active_use 口径一致`）。
- 自用验用 `_r103_dogfood.mjs` → **FAIL=0/3**：真仓绿 → 临时改台账 `value=5` 真跑闸 **exit 1 报「口径矛盾」** → 还原回绿（痕迹 `docs/review/round103-dogfood.txt`）。

## ④ 判据塔验收（§18 · L0-L3 三态）

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass`、`coverage=0.727`（8/11，分母只算 available 层）、`layerCoverage` L0=0.7 / L1=1 / L2=null / L3=null、`l0Trusted=true`；L0 5 pass + `plan.admission` unexec，L1 金丝雀 pass（0.756），L2/L3 unexec（UNEXEC ≠ PASS）。判据塔源码零改动。

## ⑤ 全量回归结果

- typecheck：**exit 0**
- 行数棘轮：**exit 0 · 1595 文件 0 越线**（未改基线清单）
- 全量 vitest：**4524 passed / 9 failed / 596 files**（基线 4520/9/595，+4 新判据全绿）
- 既有红基线名单 9 条同名同序：`version-ssot-check`×3、`playbook-injection`×1、`check-defects`×2、`check-doc-figures`×1、`check-review-independence`×2 → **本轮引入红 0（基线豁免）**

## ⑥ 交付物路径

- 记录：`docs/review/round103-rsi-round.md`（已落盘）
- 主日志追加节（供有权限侧合并，主日志 840KB > 500KB 未直读/直写）：`docs/review/round103-rsi-round-log-append.md`
- 证据：`docs/review/round103-{baseline,full}-vitest.json`、`round103-dogfood.txt`
- 提交：`512c491`（单本体精确路径 5 文件）· `39768f2`（记录与证据 10 文件，无既有脏文件被携带）

## ⑦ 剩余 backlog

R101-C3（76 项 P2/P3 基线裁决）· R84-C1（需人决策）· R83-C5（权限侧脏文件）· R98-C2（权限侧 studio 未入库）· R99-C2 / R100-C2（浅克隆缺 tag，同根因）· R99-C3（`.env` 禁写）。~~R100-C3~~ 已闭合移出。

## ⑧ 自检读数

H1 UNEXEC（非本轮范围）· H2 PASS（无新增未接线能力）· H3 PASS（backlog −1）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass）。写范围仅 `scripts/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`，`codelens-run/` 仅自动备份；exec 仅 `node`/`git` 未用 `node -e` 入口；提交精确路径控制。

token 账：本轮 prompt=3875929 / completion=43674（来源：session_r103.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。