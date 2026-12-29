# 轮 104 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 104 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 1/20 轮 · 收口**

**① 自主 RSI 择优声明**

本次选中的单是 **R101-C3** —— 对 `cross-review --gate` 报出的 76 项 P2/P3 新增项没有任何裁决或记录载体，并且债务台账仍是 12-26 的旧快照（79 回归 / 4 阻断；那 4 条 P1 已在轮 102 修完），因此 `--reconcile` 实测 **exit 1**，说明台账已经过期、失去同步。

择优理由（按影响面 × 风险 × 依赖）：其余候选全部无法直接动手——R84-C1 需要人做决策（ADR-023）；R83-C5 / R98-C2 需要权限侧处理（`studio.*` 仍为 `??` 未入库）；R99-C2 / R100-C2 的根因是浅克隆缺少 tag（实测 `check:defects` D6 仍 FAIL 26 处、`check-doc-figures` F3 仍红）；R99-C3 涉及禁止写入 `.env*`（`check-eval-config` 仍红）。R101-C3 没有外部依赖、可以独立完成红→绿闭环，而且如果不裁决，就只剩下「用 `--update-baseline` 把新增项写进基线」这一条错误做法。

诊断实测：`--gate` exit 0 · PASS（P0=0 / **P1=0** / P2=20 / P3=56，阻断 0）；`--reconcile` **exit 1** · added 1 / grown 1 / shrunk 1 / **cleared 4**（被清零的正是轮 102 修完的 3 条 `L2Q-empty-catch` 和 1 条 `X2L-cross-hotspot`，台账仍在报告它们）。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 回滚点/提交 | 状态 |
|---|---|---|---|---|---|
| R101-C3 | 修复 | `docs/review/gate-debt.json`（刷新快照 79→76 / 4→0 阻断）· `gate-debt-history/2026-12-28T03-47-38-455Z.json`（append-only）· `round104-gate-adjudication.json`（裁决书，程序生成）· `round104-gate-baseline.json` · 新判据 `server/tests/scripts/gate-debt-r101c3-adjudication.test.ts`（5 例含 1 反向探针） | 判据 5 例红→绿 + `--reconcile` exit 1→0 + `--gate` 仍 PASS + 基线逐字节不变 + 轮验引入红 0 | `39768f2` · 单提交 `8713d18` | 验收绿 |
| R104-C1（新立） | 修复 | `gate-debt-history/` 4 份旧快照未入库 + `repro/manifest.json` stale 3 键 | 待定 | — | 待办（进 backlog） |

闸三问：判据=新测试 5 例（台账与实测一致 / 基线未被改动 / 判定标准未放宽 / 新增项不丢失 / 裁决书已写入文件）；闸门=typecheck + 行数棘轮（1601 文件 / 0 越线）+ `--gate` + 全量 vitest；账本=本轮记录 + 对账表。本单不写入 `server/src/**`（未触及权限面）。

**③ 逐单红→绿读数**

- 首跑（先写判据）：**exit 1 · 3 failed / 1 passed**（① 台账中 79 条与本轮 76 条不一致 · ③ 旧台账中仍有条目为 blocking=true · ④ 76 项不在台账里；② 反作弊检查通过）；同期 `--reconcile` **exit 1**。
- 实现到绿：**4/4 passed**（刷新台账 + 快照）；`--reconcile` **exit 0 · 0/0/0/0**；`--gate` exit 0 PASS。
- 补第 5 例（裁决书已写入文件，且由程序生成，不手抄）：**5/5 passed**；`--history` 6 份快照，首末 Δ 回归 −15 / Δ 阻断 −16。
- 自用验用 `_r104_dogfood.mjs` → **FAIL=0/6**：真仓对账 exit 0 → `--gate` 仍 PASS → **反向探针**：删除台账 3 条，对账确实报红（exit 1「新增 3」）→ 还原后恢复通过 → `review-baseline.json` 逐字节不变（sha `88d4af2adc62`）→ 台账已还原。痕迹 `docs/review/round104-dogfood.txt`。

**④ 判据塔验收（§18 · L0-L3 三态）**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· `layerCoverage` L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true`；L0 中 5 项 pass，另有 `plan.admission` 为 unexec；L1 金丝雀 pass（0.756）；L2/L3 为 unexec（**UNEXEC ≠ PASS**）。判据塔源码未改动。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **exit 0 · 1601 文件 / 0 越线** · 新判据 **5/5** · 既有相关判据（gate-debt / reconcile / history / coverage×2）**35/35** · `--gate` PASS（回归 76 / 阻断 0）· `repro --check`、`gate-debt --check` exit 0 · 全量 vitest **4540 tests · 4529 passed / 9 failed / 2 pending**（基线 4524 passed / 9 failed，+5 = 新判据）→ **本轮引入红 0**；9 条 failed 与既有基线名单同名同序：`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2（浅克隆缺 tag，属环境事实）→ 基线豁免。抽跑佐证闸全绿：`check-ledger` 8/8 · `check-value` 6/6（含 `--project`）· `check-doc-refs` 9/9 · `check-change-forms` 8/8 · `check-service-writes` 5/5 · `check-version-ssot` 6/6 · `check-arch-drift` PASS。

**⑥ 交付物路径**

记录 `docs/review/round104-rsi-round.md` · 主日志追加节 `docs/review/round104-rsi-round-log-append.md`（主日志 840KB > 500KB，未直读/直写）· 证据 `round104-gate-baseline.json` / `round104-gate-adjudication.json` / `round104-dogfood.txt` / `round104-full-vitest-summary.json` / `round104-gate-dogfood.json` / `round104-gate-timing.json`（`round104-full-vitest.json` 体量大，留在工作区未入库，摘要已入库）· 脚本 `server/scripts/_r104_{probe,probe2,dogfood,vsum,adjudicate}.mjs` · 提交 `8713d18`（单本体 5 文件）+ `67142cc`（记录与证据 11 文件），`git diff --cached --name-only` 逐次核对，没有携带既有未提交文件。

**⑦ 剩余 backlog**

R104-C1（新立）· R84-C1（需人决策）· R83-C5（权限侧）· R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~R101-C3~~ 已闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复类，无新增未接线）· H3 PASS（−1 闭合 / +1 新立）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass）。写入范围仅 `docs/`、`server/tests/`、`server/scripts/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R101-C3 验收绿，轮验绿。**

token 账：本轮 prompt=8481151 / completion=77960（来源：session_r104.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。