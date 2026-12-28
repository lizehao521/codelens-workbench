# 轮 106 · 自主 RSI 处理上一轮遗留（backlog 择优）· 20 轮任务第 3/20 轮

> 主日志 `RSI-REVIEW-LOG-NEW.md` 840KB > 500KB，按任务书不直接读；本轮节记录落于此文件，供主日志合并 / 引用。

**① 自主 RSI 择优声明**

选中的单是 **R105-C2**（上轮新立进 backlog）的实质根因面：`docs/review/repro/manifest.json` 5 条 `L2Q-empty-catch` 复现判据**永久假红**。诊断实测：`--coverage` 报 `stale 3`（manifest 键不在债务 items 里），而 `repro-test.mjs --verify` 报**仍红 5 / 已转绿 0**（exit 0 = 「复现成立」）。根因不是 manifest 该删，而是 **R101-C1 的口径只落在 `cross-review.mjs` 一侧**：`L2Q-empty-catch` 的 `check()` 对「catch 体写明理由」给 `silenced: true`，`cross-review` 把 `silenced === true` 摘出 active findings（`gate-debt.json` 里该规则已 0 条）；但 `scripts/review/lib/repro-spec.mjs` 的 `runReproSpec` 仍只看 `rule.check` 的原始命中，不看 `silenced` → 同一口径两本账给出相反读数（判据塔放行 / 复现判据永不转绿 = 假红 · 判据空转，属 §18「判据必须能被破坏夹具打红，否则不是判据」。

择优理由（按影响面 × 风险 × 依赖）：R84-C1 需人决策（ADR-023）；R83-C5、R98-C2 属权限侧（`studio.*` 仍为 `??`）；R99-C2 / R100-C2 根因浅克隆缺 tag（环境事实）；R99-C3 涉及禁止写入 `.env*`；R105-C2 的 stale 3 键在本次诊断里被证明是**同一根因的下游症状**（不是删 manifest 就能消）。R106-C1 零外部依赖、可独立红→绿，且影响面最大——它决定 5 条复现判据是真判据还是恒红装饰。**同一单一件事**：让复现判据口径与 R101-C1 对齐；`manifest.json` 本身不动（删键 = 顺手改，另立单）。

**② 变更单表**

| 编号 | 类型 | 位置 | 验收判据 | 提交 | 状态 |
|---|---|---|---|---|---|
| R106-C1 | 修复 | `scripts/review/lib/repro-spec.mjs::runReproSpec`（rule-hit 分支尊重 `silenced`）；新判据 `server/tests/scripts/repro-silenced.test.ts`（5 例，含 2 个反向探针） | 5 例红→绿 · 有据静默 → 复现不成立 · 无据空 catch 仍 RED · otherLines 只算 active · 真 manifest `--verify` stillRed 0 / fixed 5 / error 0 · 既有 7 判据文件 50/50 不退 · 引入红 0 | 见 §⑥ | 验收绿 |
| R105-C2（承接） | 修复 | `docs/review/repro/manifest.json` stale 3 键（键已 `fixed`，但 manifest 未销账） | 待定 —— 销账须人工确认，本单只除假红不自行动 manifest | — | 待办（降级：不再是「永久假红」） |
| R106-C2（新立） | 修复 | `docs/review/repro/manifest.json` 5 条已 `fixed` 条目的销账（`--verify` 现 exit 1） | 待定 | — | 待办 |

闸三问：判据=5 例新测试（含「无据空 catch 仍 RED」反向探针，防放水）+ 真 manifest CLI 读数；闸门=typecheck + 行数棘轮 + `repro --check` + `gate-debt --check` + `--gate` + 全量 vitest；账本=本轮记录 + `docs/review/round106-dogfood.txt`（`CAPABILITY-LEDGER.md` 在写白名单外，未改）。本单不改 `review-baseline.json`、不改 `gate-debt.json` 台账口径、不改 `manifest.json`（销账另立 R106-C2）、不触碰 `server/src/**`。

**③ 逐单红→绿读数**

首跑（先写判据，未改码）**exit 1 · 4 failed / 1 passed**：① 有据静默判 `ok=false`（假红成立）· ③ mixed 的 `ok=false` · ④ `verifyManifest` 报 `stillRed 1 / fixed 0` · ⑤ 真 manifest `stillRed 5`；负例 ②（无据空 catch 仍 RED）**先绿** = 反探针有效（红线本就在）。

实现到绿：`runReproSpec` rule-hit 分支过滤 `silenced !== true` 得 `active`，`hit` 与 `otherLines` 都只看 active；该行命中但 `silenced === true` 时 detail 写「已判有据静默（R101-C1 口径）→ 复现不成立」。→ **5/5 passed**；既有相关 7 个判据文件 **50/50** 不退（`repro-test` 10 · `repro-verify` 8 · `repro-drift` 7 · `repro-prompt-closure` 6 · `debt-repro-coverage` 8 · `debt-coverage-cap` 6 + 新 5）。

自用验用 `server/scripts/_r106_dogfood.mjs` **FAIL=0/7**（痕迹 `docs/review/round106-dogfood.txt`）：`--verify` exit 1 · stillRed 0 · fixed 5 = entries 5 / error 0 · `closure.readyToClose=true` 但 fixed 5（**不自动销账口径不变**）· **反向探针**（临时无据空 catch spec → 仍 still-red，证明放行只对有据生效）· 5 个 `.repro.mjs` 单独跑 5/5 GREEN · `--coverage` 仍 exit 0（stale 3 未动）。

**④ 判据塔验收（§18 · L0-L3 三态）**

`node --import tsx scripts/_r92_tower.mjs`（cwd=server）→ **exit 0**：`verdict=pass` · `coverage=0.727`（8/11，分母只算 available 层）· `layerCoverage` L0=0.7 / L1=1 / **L2=null / L3=null** · `l0Trusted=true` · `towerCoverage=0.615`；L1 金丝雀 pass（score 0.756，好 1 / 坏 0.244）；L0 中 5 项 pass、`plan.admission` 为 unexec；L2/L3 unexec（**UNEXEC ≠ PASS**）。判据塔源码未改动。

**⑤ 全量回归结果**

typecheck **exit 0** · 行数棘轮 **exit 0 · 1605 文件 / 0 越线**（+2 = 新判据 + 新 dogfood 脚本，均在 300 行内）· `repro-test --check` exit 0（4 度量 / 25 规则命中 / 2 不支持）· `gate-debt --check` exit 0（4 常量 / 5 导出 / 只读护栏对 baseline 生效）· `--gate` exit 0 PASS（新增违规 76 项 / 阈值 P0,P1 / 阻断 0，与轮 104-105 逐条同读）· `--coverage` exit 0（stale 3）· `repro-test --verify` **exit 1**（有 fixed：仍红 0 / 已转绿 5 / 漂移 0 / 错误 0 —— 口径变化 = 本单成果，非回归）· 全量 vitest **4549 tests · 4538 passed / 9 failed / 2 pending**（基线 4544 / 4533 / 9，+5 = 新判据）→ **本轮引入红 0**；9 条 failed 与既有基线名单同名同序（`version-ssot-check`×3 · `playbook-injection`×1 · `check-defects`×2 · `check-doc-figures`×1 · `check-review-independence`×2，均为浅克隆缺 tag / 版本 SSOT 环境事实）→ 基线豁免。

**⑥ 交付物路径**

`docs/review/round106-rsi-round.md`（本记录）· `docs/review/round106-rsi-round-log-append.md`（主日志合并节，主日志 840KB > 500KB 未直读 / 未直写）· 证据 `round106-gate-probe.json` / `round106-full-vitest-summary.json` / `round106-dogfood.txt` / `round106-cross-review-probe.json` · 脚本 `server/scripts/_r106_dogfood.mjs` / `_r106_sum.mjs` · 判据 `server/tests/scripts/repro-silenced.test.ts` · 改码 `scripts/review/lib/repro-spec.mjs` · 提交 `852d2b3`（单本体 2 文件）+ `82fda98`（记录与证据 8 文件），`git diff --cached --name-only` 逐次核对，未携带既有 23 项脏改动。

**⑦ 剩余 backlog**

R105-C2 / R106-C2（`repro/manifest.json` 5 条 fixed 销账，须人工确认；stale 3 键随之消失）· R84-C1（需人决策 ADR-023）· R83-C5 / R98-C2（权限侧 `studio.*` 未入库）· R99-C2 / R100-C2（浅克隆缺 tag 环境事实）· R99-C3（`.env` 禁写）。~~「复现判据假红（R101-C1 口径未对齐）」~~ 已由 R106-C1 闭合移出。

**⑧ 自检读数**

H1 UNEXEC（非本轮范围）· H2 PASS（修复类，无新增未接线，无账本状态漂移）· H3 PASS（+1 新立 R106-C2 / −1 闭合 R105-C2 根因半单，活跃持平；R105-C2 降级为「症状项」）· H4 PASS（引入红 0）· H5 PASS（判据塔实测 pass，L2/L3 unexec 已如实登记）。写入范围仅 `scripts/review/lib/`、`server/tests/`、`server/scripts/`、`docs/`；未写 `.self-upgrade/`、`.env*`、`codelens-run/`（仅工具自动备份）、`review-baseline.json`、`manifest.json`；exec 仅 `node` / `git`，未用 `node -e`，args 无元字符。**本轮结论：R106-C1 验收绿，轮验绿。**

token 账：本轮 prompt=由宿主提供 / completion=由宿主提供（Agent 不可见 usage；按 §15.2「拿不到时写『由宿主提供』，不估算不编造」，由驱动补录）。
