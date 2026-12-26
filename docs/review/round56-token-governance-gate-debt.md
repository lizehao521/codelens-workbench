# 轮 56 · tooken 治理 + 治理：gate 债务只读台账（差距 5 落地）+ 复现判据复检（差距 4 回看）

> 主题方向：**tooken / 治理**（+ 对标产品对照学习：Semgrep · Graphite，2026-12 检索素材）。
> 轮次：**56**。模式：**互审诊断 → 2a 增强（R56-C1）→ 2c 新功能（R56-C2）→ 增强回填（R56-C3）**。
> 本轮口径（用户点名）：差距 4 回看优先（复现判据有没有被真实用起来）；差距 5 候选立项（gate 债务台账）；差距 6/7/8 续诊；差距 9/10 新（finding→修复 hint / 实践学习回填）。
> 写范围：`server/tests`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、根 `package.json`（**未写** `server/src` / `.self-upgrade/` / `.env*` / `codelens-run/`（仅备份）/ `server/candidates` / `client`）。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标差距 4-10 三查）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| 全量测试 | **544 文件 / 1637 suites / 4180 用例全绿** | `docs/review/round56-baseline-vitest.json` |
| D4 尺子 | 基线 **789** / 现扫 789（drift 0 / missing 0 / added 0） | `node scripts/reanchor-baseline.mjs --check` |
| 行数棘轮 | 1279 / 1279 达标 / 0 越线（豁免 91 件） | `node scripts/check-file-size.mjs` |
| 扫描器自证 | 12/12 PASS（CLI **75**） | `node scripts/review/scan-capabilities.mjs --selfcheck` |
| env 文档闸 | schema 86 = README 86 | `node scripts/assert-env-docs.mjs` |
| 架构漂移 | PASS（2.78.0） | `node scripts/check-arch-drift.mjs` |
| 偏好注册表 | **14 条 / 4 主题** | `node scripts/governance/replay-preferences.mjs --check` |
| cross-review `--gate`（本轮实跑） | **FAIL exit 1**：**91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55；byRule 15 个） | `docs/review/round56-gate-probe.json` |
| repro manifest（R55 产物） | 12 条 / 全 `red`（生成时刻快照） | `docs/review/repro/manifest.json` |

### 1. 对标差距 4-10 → 开工三查（查存量 / 查接线 / 查使用）

| 差距（对标） | 存量（自己有没有） | 接线（自己能不能用） | 使用（自己用没用） | 本轮处置 |
|---|---|---|---|---|
| **差距 4 回看**（优先）· finding → 复现判据（Greptile TREX / Sonar AI CodeFix） | `scripts/review/repro-test.mjs` + `lib/repro-spec.mjs` + 10 例判据（R55）；`docs/review/repro/` 15 个 `.repro.mjs` + manifest | **只有生成入口**（`review:repro`）；manifest 的 `state` 是**生成时刻快照** —— 无复检入口。想答「上一轮 12 条 RED 现在还在吗」要么重跑全量 cross-review（664 文件 / 1.3 MB），要么手工逐条跑 | R55 自用 1 次（生成 + 先红确认）；**R56 复检：12/12 仍 red**（见 §③） | **立项 R56-C1（增强）**：`repro-test.mjs --verify` 只读复检（读 manifest 逐条重跑 → still-red / fixed / error；exit 0/1/2） |
| **差距 5** · gate 债务 / risky releases 台账（Sonar 合规监控 · Semgrep Autotriage） | `cross-review --gate` 产 `gate.regressions[]`（rule/severity/file/base/now/delta）；R55 落了 `round55-gate-probe.json`（证据） | 有读数、**无台账**：stdout 即全部记录；无快照时间、无轮次对账 | 「欠多少、比上轮多了少了」靠记忆 | **立项 R56-C2（新功能）**：gate 债务**只读**台账（按 gate 自己的口径 rule+file 聚簇 + snapshotAt + compare；不改基线、不改 gate） |
| **差距 6** · 指令文件族自动读取（Copilot `--sync-from`） | 偏好注册表 16 条（本轮 +2）；`--check` 自证 source | 无 `--sync-from`；注册表只能人改 | 本轮 +2 条 = 4 行手工（成本≈0） | **登记**（维持）：等手工确有成本 / 出现第二份指令文件 |
| **差距 7** · 自适应审查强度（Copilot Adaptive / Sonar agentic 闸） | `--fail-on P0,P1` 严重级分层；五道硬闸 | 无「按风险选强度」机制 | — | **不立项（立场不变）**：不因风险降级门禁 |
| **差距 8** · 上下文 / token 预算（Sonar Vortex） | 偏好回放（R54-C1）14 → 16 条 / 4 主题 | `preferences:replay` / `preferences:check` | 本轮回放：**命中 9/16 条**（改动 7 文件，见 §③ 末）；R55-C1 产物 ~38 KB 自动化 vs 手工 ≈3h | **回看**（无实现变更）+ 回填注册表（→ R56-C3） |
| **差距 9（新）** · finding → 修复建议闭环（Semgrep Autofix 30 min/finding · Graphite 1-click fix） | cross-review finding **已带 `suggestion`**（rule.fix 人读文本）；repro spec 无 hint 字段 | 无「机器可读修复 hint」消费链 | — | **立场 + 登记**：CodeLens 是诊断/验证侧（**诊断/修复分离是刻意设计**，防越权写码；修复由 workbench 执行 agent 做）；可做的只读增强 = repro spec 透传 `suggestion`（登记，下轮可立） |
| **差距 10（新）** · 实践学习回填（Semgrep Memories / Graphite 自然语言规则） | 偏好注册表 JSON 手工 16 条；`replay` / `--check` | 无「从判据 / 评审记录提取新偏好」入口 | 手工成本≈0（每条 4 行 JSON） | **登记**：无「学习回填」数据源（判据命中/修复采纳记录尚未沉淀成库）；等真实痛点 |

### 2. 双清单

#### 方向一：以代码逻辑审代码质量（外循环 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `scripts/review/repro-test.mjs`（R55-C1） | manifest 的 `state` 是**生成时刻快照**，没有复检入口：下一轮无从回答「上一轮 12 条 RED 现在怎么样了」（不重跑全量 cross-review 就没答案） | 复现判据退化成一次性快照 = 空转（R55 交付的判据没有后续轮次的消费环节） | R56-C1：`--verify` 只读复检（差距 4 回看） |
| **A2** | `scripts/review/cross-review.mjs --gate` + `docs/review/round55-gate-probe.json` | 91 回归 / 16 阻断只在 stdout / 一次性 JSON：无台账、无快照时间、无轮次对账 | 债务靠记忆；「基线重锚 vs 逐条清债」辩论文档没有可对账的输入 | R56-C2：gate 债务只读台账（差距 5） |
| **A3** | `scripts/governance/review-preferences.json`（16 条手工） | 无 `--sync-from`（差距 6） | 手工维护漂移（已由 `--check` 把住 source / 结构） | 登记（维持） |
| **A4** | 五道硬闸 / `--fail-on` 分层 | 无「按风险选强度」机制（差距 7） | 照抄 = 放宽闸门 | 立场：不因风险降级门禁 |
| **A5** | token 预算（差距 8） | R55-C1 自动化产物的增量成本没人算过 | 不知道这钱花得值不值 | 回看：产物 ~38 KB（15 个 .repro.mjs + manifest 10 KB）/ 一次运行；手工 12 条判据 ≈ 12 × 20–40 行 + 逐条跑确认（≈3h） |
| **A6** | cross-review finding 的 `suggestion`（rule.fix 人读文本）；repro spec 无 hint 字段（差距 9） | 无「机器可读修复 hint」；但 CodeLens 的定位是诊断/验证侧 | 越权写码 = 把「诊断 agent」变成「改码 agent」 | **立场**：诊断/修复分离是刻意设计；登记可做只读透传（下轮） |
| **A7** | 偏好注册表 16 条手工（差距 10） | 无「从判据 / 评审记录自动学习回填」入口 | 「学习回填」没有真实数据源（判据命中/修复采纳尚未成库） | 登记 |

#### 方向二：以代码质量审代码逻辑（内循环 · 抓裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `docs/review/repro/manifest.json` | `state` 只有生成时刻值：**没有 verifiedAt、没有复检** → 假台账（会陈旧） | 判据「有效」是过去时；漂移了也不知道 | R56-C1 |
| **B2** | `gate.regressions[]`（91 条） | 无 schema、无 `snapshotAt`、无 compare：是「读数」不是「账」 | 下一轮 stdout 一冲就没 | R56-C2 |
| **B3** | `--verify` 的 `fixed` 语义 | 若把 green 自动当「已修复 → 销账」= 静默洗绿（可能只是行号漂移，见 R55 剩余风险 1） | 假绿 | R56-C1 口径：**fixed 不自动销账，exit 1 要人确认** |
| **B4** | gate 台账的 `--out` 无护栏 | 若台账写 `review-baseline.json` = 变相 `--update-baseline`（把存量回归合法化） | 洗绿 | R56-C2：`--out` 指向基线 → **exit 2 拒绝**（判据断言基线逐字节不变） |
| **B5** | `--verify` 的只读性 | 复检若写盘（改 manifest / 写 .repro.mjs）→ 复检污染证据 | 证据链断裂 | R56-C1 判据： manifest 逐字节不变 + 目录文件列表不变 |

### 3. 闸三问

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| A1 / B1 / B3 / B5（→ R56-C1） | 新 `server/tests/scripts/repro-verify.test.ts`（8 例：纯函数 / 先红后绿 / error 不冒充 / CLI 退出码 / 只读 / 接线 / 真 manifest 全覆盖） | `repro-test.mjs --verify` exit 0/1/2（全红 0 · 有 fixed/error 1 · manifest 缺 2） | 本轮 doc §③ + `docs/review/repro/manifest.json`（未改）+ `CAPABILITY-LEDGER.md §4` |
| A2 / B2 / B4（→ R56-C2） | 新 `server/tests/scripts/gate-debt.test.ts`（7 例：聚簇口径 / no-gate / compare 四类 / CLI 自动对账 / 基线护栏 / 退出码 / 接线 + 真台账） | `gate-debt.mjs --check` + `--out` 基线护栏（exit 2） | `docs/review/gate-debt.json`（本轮真产物 91/16）+ `CAPABILITY-LEDGER.md §4` + 本 doc |
| A3（差距 6 · 登记） | 不适用 · 无代码变更 | `preferences:check` 既有 | 本 doc 登记 |
| A4（差距 7 · 立场） | 不适用 · 无代码变更 | 不适用 | 本 doc 登记 |
| A5（差距 8 · 回看） | 不适用 · 无代码变更 | `preferences:replay` 既有（本轮实跑命中 9/16） | 本 doc §③ 末 |
| A6（差距 9 · 立场 + 登记） | 不适用 · 无实现变更 | 不适用 | 本 doc 登记 |
| A7（差距 10 · 登记） | 不适用 · 无代码变更 | `preferences:check` 既有 | 本 doc 登记 |

### 4. 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路（新功能必填） | 闸三问 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|---|
| **R56-C1** | 增强（差距 4 回看） | 空转 A1 / 裸奔 B1·B3·B5 | `scripts/review/lib/repro-spec.mjs`（+`verifyManifest`）· `scripts/review/repro-test.mjs`（+`--verify`/`--manifest`）· 根 `package.json`（`review:repro:verify`）· 新判据 `server/tests/scripts/repro-verify.test.ts` | （增强不强制；自用验用：`repro-test.mjs --verify` 对真 manifest） | 判据=repro-verify.test.ts；闸门=`--verify` exit 0/1/2 + 只读；账本=本 doc + ledger §4 | 8 例（见 §②）；真 manifest 12 条可复检（entries 全覆盖） | `codelens-run/backups/…repro-spec.mjs.bak` / `…repro-test.mjs.bak` / `…package.json.bak`；新文件可删 |
| **R56-C2** | 新功能（差距 5） | 需求（差距 5）/ 空转 A2 / 裸奔 B2·B4 | 新 `scripts/review/lib/gate-debt.mjs` · 新 `scripts/review/gate-debt.mjs` · 新 `docs/review/gate-debt.json` · 根 `package.json`（`review:debt`）· 新判据 `server/tests/scripts/gate-debt.test.ts` | 环节=**评审收口 / 债务对账** → 触发=每轮跑完 `cross-review --gate --json` → 调用链 `gate-debt.mjs --report <probe> --out docs/review/gate-debt.json` → 产出=只读台账（totals/byRule/items/snapshotAt/compare）→ 痕迹=`docs/review/gate-debt.json` + 本 doc §③ | 判据=gate-debt.test.ts；闸门=`gate-debt.mjs --check` + 基线护栏 exit 2；账本=`docs/review/gate-debt.json` + ledger §4 | 7 例（见 §②）；真跑台账 91 回归 / 16 阻断；幂等对账 0/0/0/0 | 新文件可删（无存量改动）；`…package.json.bak` |
| **R56-C3** | 增强（治理口径回填） | 差距 8 回看 + 口径沉淀 | `scripts/governance/review-preferences.json` 14 → 16 条 | —（治理账本） | 判据=既有 protected `preference-replay.test.ts`（不改）；闸门=`preferences:check`；账本=注册表 + 本 doc | `--check` → `[OK] 16 条 / 4 主题 / source 全部存在`；`--files=…` 命中新条目 | `codelens-run/backups/…review-preferences.json.bak` |

---

## ② 执行（逐张单红 → 绿）

### R56-C1（增强 · 复现判据复检 `--verify` · 差距 4 回看）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/repro-verify.test.ts`（8 例）→ `vitest run tests/scripts/repro-verify.test.ts` | **8 failed**（`verifyManifest is not a function` + `未知参数: --verify`）= 红 |
| ② 实现 lib | `scripts/review/lib/repro-spec.mjs` 增 `VERIFY_SCHEMA` + `verifyManifest(manifest, {root})`：读 entries → 逐条 `runReproSpec(spec)` → `still-red / fixed / error`；`ok` 仅当「全仍红且无 error」 | — |
| ③ 实现 CLI | `scripts/review/repro-test.mjs` 增 `--verify` / `--manifest`：默认 `docs/review/repro/manifest.json`；`--json` 机读（schema `codelens-repro-verify/v1`）；exit 0 = 全仍红 / 1 = 有 fixed 或 error / 2 = manifest 缺 / 结构不对 | — |
| ④ 接线 | 根 `package.json` 新增 `"review:repro:verify": "node scripts/review/repro-test.mjs --verify"` | — |
| ⑤ 首次回归 | `vitest run tests/scripts/repro-verify.test.ts` | 5 passed / **3 failed**（夹具 spec 缺 `metric` 字段 → `fixed` 判不出） |
| ⑥ 修口径 | ① 判据夹具 `specFor` 补 `metric{name,thresholdKey,threshold:16,op}`；② `verifyManifest` 的 `bad` 增「metric 返回无 threshold → error」（spec 坏了不冒充 still-red） | — |
| ⑦ 复跑 | 同上 + `repro-test.test.ts`（R55 10 例） | **18 passed**（8 + 10）= 绿 |

**自用验用（真 manifest 复检 · 差距 4 回看结论）**
- `node scripts/review/repro-test.mjs --verify --json` → **exit 0**：
  `{ "schema": "codelens-repro-verify/v1", "manifest": "docs/review/repro/manifest.json", "counts": { "entries": 12, "stillRed": 12, "fixed": 0, "error": 0 } }`
- 结论：R55 生成的 12 条复现判据在 R56 **仍 12/12 RED** = 复现成立（finding 还在、判据未漂移、没有被静默修掉）。
  → 「手动运行口径」**不成立**（缺复检环节）→ 本轮补了 `--verify`（只读、幂等、先红后绿语义不变）。

### R56-C2（新功能 · gate 债务只读台账 · 差距 5）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/gate-debt.test.ts`（7 例）→ `vitest run tests/scripts/gate-debt.test.ts` | **7 failed**（`Cannot find module … gate-debt.mjs`）= 红 |
| ② 实现 lib | 新 `scripts/review/lib/gate-debt.mjs`：`DEBT_SCHEMA` / `buildGateDebt(report)`（rule+file 聚簇 → totals / byRule / items；blocking 按 failOn，默认 P0,P1；`no-gate` 如实拒绝）/ `compareDebt(prev,next)`（added / grown / shrunk / cleared） | — |
| ③ 实现 CLI | 新 `scripts/review/gate-debt.mjs`：`--report` / `--out`（默认 `docs/review/gate-debt.json`）/ `--compare` / `--json` / `--check`；**`--out` 指向 `review-baseline.json` → exit 2 拒绝**；`--out` 已存在 → 自动与上一份快照对账（首次 = `compare.first`） | — |
| ④ 接线 | 根 `package.json` 新增 `"review:debt": "node scripts/review/gate-debt.mjs"` | — |
| ⑤ 真跑（自用） | `cross-review.mjs --gate --quiet --json docs/review/round56-gate-probe.json` → **exit 1**（gate FAIL，与 R55 同：91 回归 / 16 阻断）；`gate-debt.mjs --report … --out docs/review/gate-debt.json` → exit 0 | — |
| ⑥ 复跑（幂等对账） | 同上再跑一次 | `对账（上一份 docs/review/gate-debt.json）：新增 0 / 增长 0 / 缩小 0 / 清零 0` |
| ⑦ 跑判据 | `vitest run tests/scripts/gate-debt.test.ts` | **7 passed** = 绿 |

**自用验用输出（台账真产物 `docs/review/gate-debt.json`）**
- `gate 债务台账：91 条回归 / 16 阻断（P1 16 / P2 20 / P3 55）→ docs/review/gate-debt.json`
- byRule Top：`[阻断] L2Q-empty-catch 11 条 +14` / `[阻断] X2L-cross-hotspot 5 条 +5` / `Q2L-high-cyclomatic 11 条 +12` / `Q2L-non-null-assertion 10 条 +22` / `Q2L-long-line 9 条 +19` …
- 与 R55 的 91 / 16 逐字一致 → 债务未变（可对账）；台账带 `snapshotAt` / `commit` / `failOn` / `compare`。
- `gate-debt.mjs --check` → `[OK] gate 债务台账：schema codelens-gate-debt/v1 · 只读（不写 review-baseline.json）`（exit 0）。

### R56-C3（增强 · 偏好注册表 14 → 16 条）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 改注册表 | `review-preferences.json` 新增 2 条：`review-repro-verify-readonly`（verify 只读 + 退出码口径）与 `review-gate-debt-readonly`（台账只读 + 基线护栏） | — |
| ② 自检 | `node scripts/governance/replay-preferences.mjs --check` | 见 §④ 门禁表 |
| ③ 既有 protected 判据 | `vitest run tests/scripts/preference-replay.test.ts`（文件未改） | 仍绿（见 §③） |

---

## ③ 测试备注

- **新判据文件 1**：`server/tests/scripts/repro-verify.test.ts`（8 例 / 188 行 ≤300 棘轮）。
  - 目的：钉死复检口径 —— 全仍红 = exit 0（一致）；fixed = exit 1（不自动销账）；spec 坏 / 未知规则 = error（不冒充 still-red）；只读（manifest 逐字节不变）；接线 `review:repro:verify`；真 manifest entries 全覆盖。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/repro-verify.test.ts`。
  - 预期：8 passed；红 → 绿对照已实测（实现前 8 failed）。
- **新判据文件 2**：`server/tests/scripts/gate-debt.test.ts`（7 例 / 161 行 ≤300 棘轮）。
  - 目的：钉死台账口径 —— rule+file 聚簇（与 gate 同口径）/ blocking 按 failOn / no-gate 如实 / compare 四类 / CLI 自动对账 / 基线护栏 exit 2（基线逐字节不变）/ 退出码 / 接线 `review:debt` + 真台账 schema。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/gate-debt.test.ts`。
  - 预期：7 passed；红 → 绿对照已实测（实现前 7 failed）。
- **夹具**：临时目录写 `report.json`（gate.regressions 2–3 条）+ 两次运行验证 compare；护栏用例读真 `scripts/review/review-baseline.json` 前后逐字节比对。
- **重放/回放（差距 8 回看）**：`replay-preferences.mjs --files=<本轮 7 个改动文件> --json` → **命中 9/16 条**：`review-no-silent-green` / `criteria-red-before-green` / `criteria-d4-proposal-only` / `review-repro-criteria-machine-readable` / `scope-repro-out-dir` / `review-repro-verify-readonly` / `review-gate-debt-readonly` / `scope-line-ratchet` / `scope-write-waterline`（本轮两条新口径当场生效）。
- **R55-C1 增量成本（差距 8 回看数字）**：15 个 `.repro.mjs`（~1.9 KB/条）+ `manifest.json` 10.0 KB ≈ **38 KB** 产物，一条命令生成；手工写 12 条判据 ≈ 12 ×（20–40 行 + 逐条跑确认）≈ **3h**。
- **全量回归**：见 §④ 门禁表（本轮新红 0）。

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R56-C1 | 56 | 增强（差距 4 回看 · 复现判据复检） | 空转 A1 / 裸奔 B1·B3·B5 | `repro-spec.mjs` +`verifyManifest`；`repro-test.mjs` +`--verify`/`--manifest`；`package.json` `review:repro:verify`；新判据 `repro-verify.test.ts` | **自用中（验用）**：真 manifest `--verify --json` → 12/12 still-red / 0 fixed / 0 error，exit 0 | **验收绿**（8 例：红 8 → 绿 8） |
| R56-C2 | 56 | 新功能（差距 5 · gate 债务只读台账） | 需求（差距 5）/ 空转 A2 / 裸奔 B2·B4 | 新 `lib/gate-debt.mjs` + `gate-debt.mjs` + `docs/review/gate-debt.json` + `package.json` `review:debt`；新判据 `gate-debt.test.ts` | **自用中（验用）**：真跑 `cross-review --gate`（exit 1）→ 台账 91/16 落盘；二跑幂等对账 0/0/0/0；`--check` OK | **验收绿**（7 例：红 7 → 绿 7） |
| R56-C3 | 56 | 增强（偏好注册表 14 → 16） | 差距 8 回看 + 口径沉淀 | `review-preferences.json` +2 条（`review-repro-verify-readonly` / `review-gate-debt-readonly`） | —（治理账本） | **验收绿**（`--check` 16 条 OK；protected 8 例仍绿） |
| 登记 | 56 | — | 差距 6（指令文件族 `--sync-from`） | 手工成本≈0 → 维持登记 | — | 已登记 |
| 立场 | 56 | — | 差距 7（自适应审查强度） | 不因风险降级门禁（不变） | — | 已记录 |
| 回看 | 56 | — | 差距 8（token 预算） | 回放命中 9/16 条；R55-C1 产物 ~38 KB 自动化 vs 手工 ≈3h | — | 已完成 |
| 立场 + 登记 | 56 | — | 差距 9（finding → 修复 hint） | 诊断/修复分离是刻意设计（不越权写码）；finding 已有 `suggestion` 人读文本；机器可读 hint 透传登记 | — | 已记录 |
| 登记 | 56 | — | 差距 10（实践学习回填） | 无真实数据源；注册表手工成本≈0 → 登记 | — | 已登记 |

## 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错误 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错误 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round56-vitest.json`（cwd=server） | **546 文件 / 1644 suites / 4195 用例全绿**（新红 0；基线 544·1637·4180，+2 文件 / +15 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1281 / 1281 达标 / 0 越线**（新判据 188 行 / 161 行 ≤300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（CLI **76**） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **789** / 现扫 **791**；drift 0 / missing 0 / **added 2**（`tests/scripts/gate-debt.test.ts` · `tests/scripts/repro-verify.test.ts`，**只提案**交 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 16 个改动文件>` | **0/16 命中 protected**（baseline 789） | **0** |
| 偏好注册表自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 16 条 / 4 主题 / source 全部存在` | **0** |
| 复现判据复检（自用） | `node scripts/review/repro-test.mjs --verify --json` | **12 entries / 12 still-red / 0 fixed / 0 error** | **0** |
| gate 债务台账（自用） | `cross-review.mjs --gate --quiet --json docs/review/round56-gate-probe.json`（**exit 1** = gate FAIL）→ `gate-debt.mjs --report … --out docs/review/gate-debt.json` | 台账 **91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55）；二跑幂等对账 0/0/0/0；`--out review-baseline.json` → exit 2 拒绝 | **0** |

## 能力账本更新（`CAPABILITY-LEDGER.md`）

- 文首「最近扫描」→ **轮 56**（gate 债务只读台账 + 复现判据复检 + 偏好注册表 16 条）；全量读数 544/1637/4180 → **546/1644/4195**；CLI 75 → **76**。
- §4 新增两行：**复现判据复检（R56-C1）** —— 入口 `repro-test.mjs --verify`（`npm run review:repro:verify`），自用 `12/12 still-red`，状态 **自用中（验用）**；**gate 债务只读台账（R56-C2）** —— 入口 `gate-debt.mjs`（`npm run review:debt`）+ 台账 `docs/review/gate-debt.json`，自用 `91 回归 / 16 阻断` + 幂等对账，状态 **自用中（验用）**。
- §4 既有行更新：复现判据生成器行补 `--verify` 复检；偏好回放行 12 → **16 条** + 轮 56 回放 **9/16 条命中**。
- §5 新增「轮 56 段」；§6 新增三条维护口径（复现判据复检 / gate 债务台账 / 注册表 16 条）。
- 写盘方式：`docs/review/_r56_apply_ledger.mjs`（**10 处 patch，每处锚点唯一命中**；写前备份 `codelens-run/backups/2026-12-24T10-29-01-455Z__CAPABILITY-LEDGER.md.bak`）。

## 收口总结

1. **差距 4 回看（优先项）有了答案**：R55 的 12 条复现判据在 R56 复检 **12/12 仍 RED**（复现成立、判据未漂移）；并补上缺失的复检环节 `repro-test.mjs --verify`（只读 · exit 0/1/2 · fixed 不自动销账）。
2. **差距 5 落地**：gate 债务**只读台账**（`gate-debt.mjs` → `docs/review/gate-debt.json`）：91 回归 / 16 阻断按 gate 自己的口径（rule+file）聚簇，带 `snapshotAt`/`commit`/`failOn`/`compare`；**不改基线**（`--out` 指向 `review-baseline.json` → exit 2）、不改 gate 口径；二跑幂等对账 0/0/0/0。
3. **差距 6/7/8/9/10 全部有处置**：6 登记；7 立场不变；8 回看（回放 9/16 命中 + 增量成本数字）；9 立场（诊断/修复分离）+ 登记；10 登记。
4. **判据先行**：2 个新判据文件（8 + 7 = 15 例）先红（8 failed + 7 failed）→ 实现 → 绿（8 passed + 7 passed）；全量回归新红 0。
5. **尺子只提案**：D4 `--check` 报 added 2（两个新判据文件）→ 只提案交 guardian `--apply`；本轮改动文件 0 命中 protected。

## 剩余风险

1. **`--verify` 的 fixed 不销账**：fixed 只能说明「复现不成立」（可能修好，也可能行号漂移）→ exit 1 强制人看；不自动改 manifest（只读）。
2. **台账快照覆盖**：`gate-debt.json` 每次写覆盖上一份（compare 字段里保留了 prev 的计数与明细）；历史多轮快照不留档（需要时把 `--out` 指新文件或用 `--compare`）。
3. **gate 债务仍红**：91 回归 / 16 阻断未清（`--gate` 仍 exit 1）；台账只记录、不修复 —— 「重锚 vs 清债」辩论仍待立文档（R55 已登记，本轮台账为其输入）。
4. **compare 的键是 rule+file**：与 gate 基线口径一致（rule+file 计数），但行级增减看不到（delta 是计数差不是行）。
5. **repro manifest 与 gate 债务未打通**：blocking 条目 ↔ 已有复现判据的覆盖度未算（下轮可考虑 `gate-debt --repro-manifest` 只读关联）。
