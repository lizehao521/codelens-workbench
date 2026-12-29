# 轮 106 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 3/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**轮 106 · 自主 RSI 收口**

**① 自主 RSI 择优声明**

选中的变更单是 **R106-C1**，解决 R105-C2 背后的根因：`docs/review/repro/manifest.json` 里的 5 条 `L2Q-empty-catch` 复现判据始终显示为失败（假红）。诊断实测：`repro-test.mjs --verify` 报「仍红 5 / 已转绿 0」（exit 0 表示复现成立），而 R101-C1 已经在 `cross-review.mjs` 一侧落实「空 catch（catch 块）中写明理由就放行」的规则。`check()` 会对这类命中标记 `silenced: true`，`cross-review` 会把它从 active findings 中移除（`gate-debt.json` 里该规则已归零），但 `scripts/review/lib/repro-spec.mjs::runReproSpec` 仍然只检查原始命中，不看 `silenced`。因此同一套规则在两处账本里给出了相反的读数：判据塔侧放行，复现侧却始终为红（判据空转）。`--coverage` 的 `stale 3` 是同一根因导致的下游症状。

择优理由：R84-C1 需要人决策；R83-C5、R98-C2 属于权限侧；R99-C2、R100-C2 的根因是浅克隆缺少 tag（环境事实）；R99-C3 涉及 `.env*` 禁写。R106-C1 不依赖外部条件，可以独立完成从失败测试到通过的验证，而且它决定这 5 条复现判据是真判据，还是永远无法通过、只是装饰。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R106-C1 | 修复 | `scripts/review/lib/repro-spec.mjs::runReproSpec`（rule-hit 分支过滤 `silenced`）；新判据 `server/tests/scripts/repro-silenced.test.ts`（5 例含 2 个反向探针） | 5 例从失败到通过 · 有据静默 → 复现不成立 · 无据空 catch 仍红 · `otherLines` 只算 active · 真 manifest `--verify` stillRed 0 / fixed 5 / error 0 · 既有 7 判据文件 50/50 不退 · 引入红 0 | `852d2b3` | 验收绿 |
| R105-C2（承接） | 修复 | manifest stale 3 键 | 降级为症状项（根因已修） | — | 待办 |
| R106-C2（新立） | 修复 | manifest 5 条 `fixed` 销账（`--verify` 现 exit 1，须人工确认） | 待定 | — | 待办 |

闸三问：判据=5 例新测试 + 真 manifest CLI 读数；闸门=typecheck + 行数棘轮 + `repro --check` + `gate-debt --check` + `--gate` + 全量 vitest；账本=本轮记录 + `round106-dogfood.txt`（`CAPABILITY-LEDGER.md` 在写白名单之外，未改）。本单未改动 `manifest.json`、`gate-debt.json`、`review-baseline.json`，也未改动 `server/src/**`。

**③ 逐单红→绿读数**

首跑 **exit 1 · 4 failed / 1 passed**（负例②「无据空 catch 仍红」先通过，说明反向探针有效）→ 实现到绿后 **5/5 passed**；既有 7 个判据文件 **50/50** 不退。自用验用 `_r106_dogfood.mjs` **FAIL=0/7**：`--verify` exit 1 · stillRed 0 · fixed 5=entries 5 / error 0 · `readyToClose=true`（不自动销账口径不变）· 反向探针（临时无据空 catch 仍 still-red）· 5 个 `.repro.mjs` 单跑 5/5 GREEN · `--coverage` 仍 exit 0（stale 3 未动）。痕迹 `docs/review/round106-dogfood.txt`。

**④ 判据塔验收**

`node --import tsx scripts/_r92_tower.mjs` → **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true` · 金丝雀 0.756；`plan.admission` unexec，L2/L3 unexec（**UNEXEC ≠ PASS**）。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **1605 文件 / 0 越线** · `repro --check` 0 · `gate-debt --check` 0 · `--gate` exit 0 PASS（76 项 / 阻断 0，与轮 104-105 同读）· `repro --verify` **exit 1**（仍红 0 / 转绿 5 / 漂移 0 / 错误 0 —— 本单成果，非回归）· 全量 vitest **4549 tests · 4538 passed / 9 failed / 2 pending**（基线 4544 / 4533 / 9，+5=新判据）→ **引入红 0**；9 条 failed 与既有基线同名同序（浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round106-rsi-round.md` · `docs/review/round106-rsi-round-log-append.md`（主日志合并节，840KB 未直读 / 未直写）· 证据 `round106-gate-probe.json` / `round106-full-vitest-summary.json` / `round106-dogfood.txt` / `round106-cross-review-probe.json` · 脚本 `server/scripts/_r106_dogfood.mjs` / `_r106_sum.mjs` · 判据 `server/tests/scripts/repro-silenced.test.ts` · 提交 `852d2b3`（单本体 2 文件）+ `84b9196`（记录与证据 8 文件），逐次核对未携带既有 23 项脏改动。

**⑦ 剩余 backlog**

R105-C2 / R106-C2（manifest 5 条 fixed 销账，须人工确认）· R84-C1（需人决策）· R83-C5 / R98-C2（权限侧）· R99-C2 / R100-C2（浅克隆缺 tag）· R99-C3（`.env` 禁写）。~~复现判据假红（R101-C1 口径未对齐）~~ 已闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS · H3 PASS（+1 新立 / −1 根因闭合）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `scripts/review/lib/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R106-C1 验收绿，轮验绿。**

token 账：本轮 prompt=4633588 / completion=26429（来源：session_r106.jsonl summary；CodeLens 按 §15.2「拿不到时写『由宿主提供』，不许编造」未填数字，驱动补录）。