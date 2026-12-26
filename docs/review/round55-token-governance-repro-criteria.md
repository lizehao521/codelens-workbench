# 轮 55 · tooken 治理 + 治理：finding → 复现判据（对标差距 4 落地）+ 差距 5-8 诊断

> 主题方向：**tooken / 治理**（+ 对标产品对照学习：Greptile TREX · Sonar AI CodeFix · GitHub Copilot code review）。
> 轮次：**55**。模式：**互审诊断 → 2c（新功能）**。
> 本轮口径（用户点名）：finding 的「具体规则 + 触发代码路径」→ **最小复现判据（先红后绿）**；**只对可机读 finding**（有 rule / file / line）生成；**不污染 `rsi-tick` 候选计数**（不写 `server/candidates`、不产 `.spec.json`）。
> 写范围：`server/src`、`server/tests`、`server/scripts`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、根 `package.json`；**未写** `.self-upgrade/` / `.env*` / `codelens-run/` / `server/candidates` / `client`。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标差距 4-8 三查）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| 全量测试 | **543 文件 / 1632 suites / 4170 用例全绿** | `docs/review/round55-baseline-vitest.json` |
| D4 尺子 | 基线 **788** / 现扫 788（drift 0 / missing 0 / added 0） | `node scripts/reanchor-baseline.mjs --check` |
| cross-review 全量 | 664 文件 / **1509 findings**（P0 0 · P1 194 · P2 283 · P3 1032）→ **1285 簇**（合并 224 条复读 / 156 簇同行多规则） | `docs/review/round55-cross-review.json`（本轮实跑） |
| cross-review `--gate` | **FAIL（exit 1）**：**91 回归 / 16 阻断**（16 条全为 P1 `L2Q-empty-catch`：`mcp-capabilities.ts` 0→3、`path-jail.ts` 0→2、`device-store.ts` 4→5 …） | `docs/review/round55-gate-probe.json`（本轮实跑） |
| 偏好回放（R54-C1 自用） | 计划改动 5 文件 → 命中 **5/12 条**（`review-no-silent-green` / `criteria-red-before-green` / `criteria-d4-proposal-only` / `scope-line-ratchet` / `scope-write-waterline`）；对应来源文档 24,091 + 13,010 = **37.1 KB 不必重读** | `replay-preferences.mjs --files=… --json` |

### 1. 对标差距 4-8 → 开工三查（查存量 / 查接线 / 查使用）

| 差距（对标） | 存量（自己有没有） | 接线（自己能不能用） | 使用（自己用没用） | 本轮处置 |
|---|---|---|---|---|
| **差距 4** finding → 捕获测试（Greptile TREX 沙箱跑 PR 分支 / Sonar AI CodeFix 附可应用修复） | `server/candidates/*.spec.json` 34 份 + `*.candidate.ts`（是**候选题**，不是 finding 的复现）；`scripts/rsi-tick.mjs` + `scripts/lib/candidate-stats.mjs`（候选统计）；**`scripts/` 里 grep `repro` = 0 命中**（4 命中全在 judge 域，与评审复现无关） | cross-review 产出 finding（rule/file/line/symbol/evidence 五项机读）后**没有下游消费者**：finding → 判据 0 接线 | 修复/回潮都无判据可判 —— 1509 条/轮 的读数是「被读一次就丢」 | **立项 R55-C1（新功能）**：口径 =「规则 + 触发路径 → 最小复现判据（先红后绿）」，只对机读 finding 生成，产物落 `docs/review/repro`，**永写 `server/candidates` = 禁止** |
| **差距 5** gate 债务 / risky releases 台账（Sonar 质量闸合规监控） | `cross-review --gate` 已能出 `gate.regressions[]`（rule / severity / file / base / now / delta）；本轮实跑 **91 回归 / 16 阻断** | 有读数、无台账：每次跑的 stdout 就是全部记录（本轮落成 `round55-gate-probe.json`） | 「闸红仍推进」的历史债务靠记忆 | **登记**（不立项）：与 R53 已登记的「`review-baseline.json` 基线重锚辩论单」是同一件事的两面 —— 先定「91 条逐条清 vs 重锚合法化」，台账字段已在 gate JSON 里（`gate.regressions`），不需要新工具。下一轮开辩论文档可直接消费 `docs/review/round55-gate-probe.json` |
| **差距 6** 指令文件族自动读取（Copilot：AGENTS.md / REVIEW.md / *.instructions.md，从 head 分支读） | 本仓有 `AGENTS.md`（2,206 B，给别的 agent 的入口说明）+ `PERSONA-CODELENS-V1.md`（6,024 B，魂）；偏好注册表 `scripts/governance/review-preferences.json`（12 条手工 JSON）；**无 `--sync-from`** | R54-C1 的 `--check` 能自证 source 存在，但注册表只能人改 | 本轮新增 2 条偏好 = 4 行手工 JSON（成本≈0） | **登记**（不立项）：本仓没有第二份「评审口径指令文件」；等注册表增长到手工确有成本、或出现独立指令文件，再立 `--sync-from`（只读解析 + 结构校验） |
| **差距 7** 自适应审查强度 / 风险分级（Copilot Adaptive；Sonar agentic 质量闸） | `cross-review --fail-on P0,P1` 的严重级分层；五道硬闸（不因风险降级） | 无「按改动面选强度」的机制 | — | **不立项（立场）**：**不因风险降级门禁**（R53 口径「不得静默洗绿」）；可对照的只有「诊断精读量分级」（流程建议，不是代码能力），不记为技术债 |
| **差距 8** 上下文 / token 预算（Sonar Vortex token −36%） | R54-C1 偏好回放 = 「喂已收口口径」的雏形（12 条 / 4 主题） | `npm run preferences:replay` / `preferences:check` | 本轮诊断**实跑回放**：命中 5/12 条，省下 37.1 KB 重读（见 §0 末行）；5 条命中全部在本轮直接生效（写范围 / 行数棘轮 / D4 只提案 / 判据先行 / 不得静默洗绿） | **回看**（无实现变更）：真实节省 = 命中 5 条 / 37.1 KB 未重读；并把 R55 的新口径回填注册表（→ R55-C2） |

### 2. 双清单

#### 方向一：以代码逻辑审代码质量（外循环 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `scripts/review/cross-review.mjs`（finding 产出）+ `docs/review/round55-cross-review.json`（1509 条 / P1 194） | finding 有五项机读字段，但**没有下游消费者**：修没修、有没有回潮，没有任何 check 能回答；下一轮重跑还是同一条 | 「评审收口」停在读数层 = 空转风险（读数不落成可判定的事实）；R53/R54 两轮都靠人读 md 拍板 | 新功能：finding → 最小复现判据（先红后绿）；只对机读 finding 生成 |
| **A2** | `scripts/governance/replay-preferences.mjs`（R54-C1） | 回放器没有「开工必跑」的挂点（R54 只做过一次验用）→ 容易写成装饰 | 口径记忆退化回「每轮重读大段文本」（R50→R53 同病反复就是证据） | 本轮诊断**实跑回放**并写进诊断（§0 末行）= 自用痕迹；**不立新单** |
| **A3** | `scripts/review/cross-review.mjs --gate` vs `scripts/review/review-baseline.json` | 本轮实跑 exit 1：91 回归 / 16 阻断（全 P1 `L2Q-empty-catch`）；「红在哪、欠多少、谁欠的」只在 stdout | 历史债务靠记忆；「闸红仍推进」的合法化（`--update-baseline`）没有归属规则 | 登记（差距 5）∶ 与 R53 基线重锚辩论单合并处理 |
| **A4** | `scripts/governance/review-preferences.json`（12 条手工）+ `AGENTS.md`（2.2 KB） | 没有「从仓库指令文件自动同步」入口（Copilot 指令文件族） | 手工维护漂移（已由 `--check` 把住 source / 结构，但仍要人改） | 登记（差距 6） |
| **A5** | 五道硬闸 / `--fail-on` / 本轮精读预算（≤12 文件） | 没有「按风险调强度」的机制（Copilot Adaptive / Sonar agentic 闸） | 若照抄会变成「按风险降级门禁」= 放宽闸门 | **立场：不因风险降级门禁**；不立项 |

#### 方向二：以代码质量审代码逻辑（内循环 · 抓裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `scripts/review/`（无 repro 生成器；`scripts/` grep `repro` = 0） | 1509 条 finding 每一条都是「**不可验证的可疑逻辑**」：没有任何 check 能说「这条现在没了」 | 修了不知道、没修也不知道；重跑结果一样 → 判据为零 | R55-C1（新功能） |
| **B2** | `scripts/rsi-tick.mjs`（`server/candidates/*.spec.json` → 候选计数）+ `scripts/lib/candidate-stats.mjs` | 新生成器若把产物（尤其 `.spec.json`）写进 `server/candidates`，会被计成「待采纳候选」（候选 28 会虚增）；题集被污染 | 假候选进题集 → 采纳流程空转（题面 ≠ 真缺口） | 并入 R55-C1 的**硬护栏**：out-dir 在 `server/candidates` → 拒绝（exit 2）；产物后缀 `.repro.mjs` / `manifest.json`，永不 `.spec.json` |
| **B3** | `scripts/review/rules/quality-to-logic.mjs` 的 `THRESHOLDS`（16 / 4 / 90 / 6）vs 复现判据模板阈值 | 模板若硬编码 16/4/90/6，规则改阈值后复现判据仍按旧阈值 → 假红 / 假绿 | 两处事实源漂移 | 并入 R55-C1：模板**引用** `THRESHOLDS` 同源常量 + `--check` 防漂移（阈值不等 → exit 1） |
| **B4** | `X2L-cross-hotspot`（80 条 P1，`cross-review.mjs` main() 里综合生成）+ `Q2L-import-cycle`（`analyzeImportCycles` 项目级） | 这两类 finding 的 check 不在单文件规则表里，硬生成 = 假判据 | 「有判据」是假的 | 并入 R55-C1：`buildReproSpec` 显式返回 `unsupported-rule`；CLI 如实报「跳过 N 条不支持」 |

### 3. 闸三问

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| A1 / B1（→ R55-C1） | 新判据 `server/tests/scripts/repro-test.test.ts`（机读口径 / 模板 / 红→绿 / CLI / 护栏 / 接线） | `repro-test.mjs --check`（模板 ↔ 引擎阈值）+ out-dir 护栏（`server/candidates` → exit 2）+ 生成脚本自身 exit 0/1/2 | `docs/review/repro/manifest.json` + `CAPABILITY-LEDGER.md §4` 新行 + 本 doc |
| B2 / B3 / B4（→ R55-C1 内） | 同上（同一张单内的护栏项，各 1 例判据） | 同上 | 同上 |
| A2（回看 · 无变更） | 不适用 · 无代码变更 | 不适用 · `preferences:check` 既有 | 本 doc §0 末行（命中 5/12 · 省 37.1 KB） |
| A3（差距 5 · 登记） | 不适用 · 无实现变更 | `cross-review --gate` 既有（本轮实跑 FAIL exit 1） | `docs/review/round55-gate-probe.json` + 本 doc 登记 |
| A4（差距 6 · 登记） | 不适用 · 无实现变更 | `preferences:check` 既有 | 本 doc 登记 |
| A5（差距 7 · 立场） | 不适用 · 无实现变更 | 不适用 | 本 doc 登记 |

---

## ② 立项（变更单）

### R55-C1

- **类型**：新功能（治理 · finding → 复现判据 · 对标差距 4）
- **来源**：需求（轮 55 差距 4）+ 空转 A1 / 裸奔 B1·B2·B3·B4
- **位置**：新 `scripts/review/lib/repro-spec.mjs`、新 `scripts/review/repro-test.mjs`、根 `package.json`（`review:repro`）、新判据 `server/tests/scripts/repro-test.test.ts`
- **现状 → 目标**：cross-review 出 1509 条 finding 但只有「指出」（无下游、不可验证）→ 目标：finding（rule + file + line + symbol + evidence）→ **最小复现判据**（`node:assert` 脚本；现在 RED / 修好 GREEN），可批量生成 + `--run` 跑红确认 + `manifest.json` 台账；**只对机读 finding 生成**、**不碰 `server/candidates`**、**不改 gate 口径**
- **自用回路**：环节=**评审收口 / 修复派单**（finding 产出后的下一步）→ 触发=拿到 cross-review JSON 里的机读 finding → 调用链=`cross-review.mjs --json` → `repro-test.mjs --report … --run` → 生成 `docs/review/repro/<rule>__<file>_<line>_<hash>.repro.mjs` + `manifest.json` → 产出=可执行的复现判据（先红后绿）→ 自用痕迹=本轮实跑输出 + `docs/review/repro/manifest.json` + 本 doc
- **验收判据（逐条可测）**：
  1. **机读口径**：缺 rule / file / line（或 line ≤ 0 / 非整数）→ `not-machine-readable`，不生成；
  2. **度量族模板**（4 条：`Q2L-high-cyclomatic` / `Q2L-deep-nesting` / `Q2L-long-function` / `Q2L-many-params`）→ `kind='metric'`，阈值 = 引擎 `THRESHOLDS`（**同源常量**，`--check` 防漂移）；
  3. **规则命中族**（其余 25 条单文件规则）→ `kind='rule-hit'`（重跑该规则，仍命中该行 = 红）；
  4. **项目级综合规则**（`X2L-cross-hotspot` / `Q2L-import-cycle`）→ `unsupported-rule`（如实跳过，不假装）；
  5. **先红后绿**：夹具 finding → RED；夹具「修复版」→ GREEN（测试内双跑）；
  6. **不污染 rsi-tick**：out-dir 落在 `server/candidates` → 拒绝（exit 2）；产物后缀 `.repro.mjs` / `manifest.json`（永不 `.spec.json`）；本轮实跑前后 `rsi-tick` 候选数不变；
  7. **CLI**：`--report … --run` 真跑 → 生成 + `[RED]` 确认，exit 0；无命中可生成 → exit 1；
  8. **接线**：根 `package.json` 的 `review:repro` 指向 `scripts/review/repro-test.mjs`
- **闸三问**：判据=`server/tests/scripts/repro-test.test.ts`；闸门=`repro-test.mjs --check`（模板↔引擎阈值）+ out-dir 护栏 + 生成脚本 exit 0/1/2；账本=`docs/review/repro/manifest.json` + `CAPABILITY-LEDGER.md §4` 新行 + 本 doc
- **基线（改动前）**：typecheck 0；全量 543/1632/4170 全绿；行数棘轮（本轮验收实跑）；D4 788=788；cross-review 1509 findings / 1285 簇
- **等价或新增证据**：新增（新功能）——判据先行（先落红测试：模块不存在 → import 失败 = 红）
- **回滚点**：`codelens-run/backups/` 写前 `.bak`；新增文件可直接删（无存量改动）
- **状态**：进行中

### R55-C2

- **类型**：增强（治理 · 偏好注册表补 R55 两条口径）
- **来源**：空转 A2（回看）+ 治理口径沉淀
- **位置**：`scripts/governance/review-preferences.json`（12 → 14 条）
- **现状 → 目标**：注册表 12 条不含 R55 复现判据口径 → 新增 2 条：`review-repro-criteria-machine-readable`（只对机读 finding 生成 / 不改 gate / 不丢 finding）与 `scope-repro-out-dir`（产物落 `docs/review/repro`，**不得写 `server/candidates`**）
- **自用回路**：环节=下一轮诊断（开工三查）→ 触发=改动 `scripts/review/repro-*` → 调用链=`preferences:replay --files=…` → 产出=命中 R55 口径 → 痕迹=本轮 `replay-preferences.mjs --json` 输出
- **验收判据**：`replay-preferences.mjs --check` → `[OK] 14 条 / 主题 … / source 全部存在`（exit 0）；`--files=scripts/review/repro-test.mjs --json` 命中新条目；既有 **protected** 判据 `server/tests/scripts/preference-replay.test.ts`（8 例，不改它）保持全绿
- **闸三问**：判据=既有 protected `preference-replay.test.ts`（`validateRegister` 全量校验 + ≥10 条 + 四主题齐）；闸门=`replay-preferences.mjs --check`（source 存在性）；账本=注册表本身 + 本 doc
- **基线（改动前）**：`--check` → `[OK] 12 条 / 4 主题`（exit 0）
- **回滚点**：`codelens-run/backups/…review-preferences.json.bak`
- **状态**：进行中

### 登记 / 维持（不立单）

- **差距 5** gate 债务台账（91 回归 / 16 阻断）→ 与 R53 基线重锚辩论单合并；证据 `docs/review/round55-gate-probe.json`
- **差距 6** 指令文件族 `--sync-from` → 手工成本≈0，等第二份指令文件
- **差距 7** 自适应审查强度 → **立场：不因风险降级门禁**
- **差距 8** token 预算 → 回看已完成（命中 5/12，省 37.1 KB）

---

## ③ 执行（逐张单红 → 绿）

### R55-C1（新功能 · finding → 复现判据）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/repro-test.test.ts`（10 例）→ `vitest run tests/scripts/repro-test.test.ts` | **10 failed**（`Cannot find module … scripts/review/lib/repro-spec.mjs`）= 红 |
| ② 实现 lib | 新 `scripts/review/lib/repro-spec.mjs`（`isMachineReadable` / `buildReproSpec` / `slugFor` / `renderReproScript` / `runReproSpec` / `selectFindings` / `checkTemplates`；模板阈值引用引擎 `THRESHOLDS`） | — |
| ③ 实现 CLI | 新 `scripts/review/repro-test.mjs`（`--report/--rule/--severity/--limit/--out-dir/--run/--json/--check`；out-dir 护栏；manifest） | — |
| ④ 接线 | 根 `package.json` 新增 `"review:repro": "node scripts/review/repro-test.mjs"` | — |
| ⑤ 首次回归 | `vitest run tests/scripts/repro-test.test.ts` | 9 passed / **1 failed**（`counts.skipped` 口径：不可机读被前置过滤） |
| ⑥ 修口径 | `selectFindings` 增 `notMachineReadable`；CLI counts 增同名字段；判据改为断言 `skipped=1` + `notMachineReadable=1` | — |
| ⑦ 复跑 | 同上 | **10 passed** = 绿 |

**自用验用（真报告 · 先红确认）**
- `node scripts/review/repro-test.mjs --report docs/review/round55-cross-review.json --limit 12 --run`
  → 选中 12 / 机读 1509 / 不可机读 0 / 不可生成 80（= `X2L-cross-hotspot` 80 条，如实跳过）→ **RED 12 / GREEN 0 / ERROR 0**；产物 12 个 `.repro.mjs` + `manifest.json`。
- `node scripts/review/repro-test.mjs --report … --rule Q2L-high-cyclomatic --limit 3 --run`
  → `JudgePanelModal.tsx:61` cyclomatic=23 ／ `:186` cyclomatic=26 ／ `:368` cyclomatic=16 → **3 条全 RED**（判据 `<16`）。
- `node scripts/review/repro-test.mjs --check` → `[OK] 复现判据模板：4 度量 / 25 规则命中 / 2 不支持（项目级 · 如实跳过）`（exit 0）。
- `node scripts/rsi-tick.mjs --json`（自用后）：`candidateSpecFiles 34 / candidates 0 / rejected 2 / done 29 / unknown 3 (adopted)` —— 与生成前一致（生成器只写 `docs/review/repro`；`server/candidates` 一个文件都没动）。

### R55-C2（增强 · 偏好注册表补 R55 两条口径）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 改注册表 | `scripts/governance/review-preferences.json` 12 → 14 条（`review-repro-criteria-machine-readable` / `scope-repro-out-dir`） | — |
| ② 自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 评审偏好注册表：14 条 / 主题 review, token, criteria, scope / source 全部存在`（exit 0） |
| ③ 既有 protected 判据 | `vitest run tests/scripts/preference-replay.test.ts`（文件未改） | **8 passed** 仍绿 |

## ③ 测试备注

- **新判据文件**：`server/tests/scripts/repro-test.test.ts`（10 例 / 217 行，≤300 行棘轮内）。
  - 目的：钉死「finding → 复现判据」的口径（机读口径 / 模板同源 / 先红后绿 / CLI / 护栏 / 接线）。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/repro-test.test.ts`。
  - 预期：10 passed；红→绿对照已实测（实现前 10 failed）。
  - 红线：**不改** protected 判据（`preference-replay.test.ts` / `cross-review-merge.test.ts` 命中 PROTECTED 一律不动）。
- **夹具**：临时目录里造 `fat.ts`（16 个 if → cyclomatic 17）与 `swallow.ts`（空 catch 在 4 行）；RED → 改写为「修复版」→ GREEN（同一 spec 双跑 = 先红后绿的直接证据）。
- **generated repro**：`docs/review/repro/*.repro.mjs` 是**产物**（不是判据），不进 vitest 收集（`.repro.mjs` 不匹配 `*.{test,spec}.*`）。
- **全量回归**：544 文件 / 1637 suites / 4180 用例全绿（`docs/review/round55-vitest.json`）；本轮新红 **0**。

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R55-C1 | 55 | 新功能（治理 · finding → 复现判据 · 对标差距 4） | 需求（差距 4）/ 空转 A1 · 裸奔 B1·B2·B3·B4 | 新 `scripts/review/lib/repro-spec.mjs` + 新 `scripts/review/repro-test.mjs` + 根 `package.json` `review:repro`；只对机读 finding 生成（度量族 4 / rule-hit 25 / unsupported 2）；产物 `docs/review/repro/*.repro.mjs` + `manifest.json`；**out-dir 落 `server/candidates` → exit 2**；不改 gate 口径 | 自用中（验用：真报告 `--limit 12 --run` → RED 12 / GREEN 0；度量族 3 条 RED；`--check` OK；`rsi-tick` 候选数未变） | **验收绿**（10 例：红 10 → 绿 10） |
| R55-C2 | 55 | 增强（治理 · 偏好注册表补 R55 口径） | 空转 A2（回看） | `scripts/governance/review-preferences.json` 12 → 14 条（`review-repro-criteria-machine-readable` / `scope-repro-out-dir`） | —（治理账本，无新入口） | **验收绿**（`--check` 14 条 OK；protected 8 例仍绿） |
| 登记 | 55 | — | 差距 5（gate 债务 · 91 回归 / 16 阻断） | 与 R53 基线重锚辩论单合并；证据 `docs/review/round55-gate-probe.json` | — | 已登记 |
| 登记 | 55 | — | 差距 6（指令文件族同步） | 手工成本≈0，等第二份指令文件 | — | 已登记 |
| 立场 | 55 | — | 差距 7（自适应审查强度） | **不因风险降级门禁** | — | 已记录 |
| 回看 | 55 | — | 差距 8（token 预算） | 回放命中 5/12、省 37.1 KB 重读 | — | 已完成 |

## 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错误 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错误 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round55-vitest.json`（cwd=server） | 544 文件 / 1637 suites / **4180 用例全绿**（新红 0） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | 1279 / 1279 达标 / 0 越线（新判据 217 行） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（CLI 75 / 引用 28） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 788 / 现扫 789；drift 0 / missing 0 / **added 1**（`tests/scripts/repro-test.test.ts`，**只提案**交 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 12 个改动文件>` | **0/12 命中 protected** | **0** |

## 能力账本更新（`CAPABILITY-LEDGER.md`）

- 文首「最近扫描」→ 轮 55（finding → 复现判据 + 偏好注册表 14 条）；全量读数 543/1632/4170 → **544/1637/4180**；CLI 74→**75**（引用 27→**28**）。
- §4 新增行：**复现判据生成器（R55-C1）** —— 入口 `scripts/review/repro-test.mjs`（`npm run review:repro`）+ `repro-spec.mjs`，自用证据（RED 12 / 度量族 3 RED / rsi-tick 未变），状态 **自用中（验用）**；「其余 CLI」72→73。
- §5 新增「轮 55 段」；§6 新增两条维护口径（复现判据 / 偏好注册表）。
- 写盘方式：`docs/review/_r55_apply_ledger.mjs`（带写前备份，锚点各命中 1 次；备份 `codelens-run/backups/2026-12-24T09-52-53-856Z__CAPABILITY-LEDGER.md.bak`）。

## 收口总结

1. **差距 4 落地**（优先项）：finding → **最小复现判据**，口径钉死为「规则 + 触发代码路径 → 先红后绿的断言」；只对可机读 finding（rule + file + 正整数 line）生成；度量族阈值与引擎 `THRESHOLDS` 同源（`--check` 防漂移）；项目级综合规则如实 `unsupported-rule`；**不改 gate 口径**；**不写 `server/candidates`**（护栏 exit 2 + 判据断言）。
2. **自用痕迹真实**：真报告 1509 条 → 选中 12 条 P1 全 **RED**；度量族 3 条（cyclomatic 23/26/16）全 RED；`manifest.json` 落账；`rsi-tick` 候选数本轮前后未变。
3. **差距 5-8 全部有处置**：5/6 登记（5 与 R53 基线重锚辩论单合并，证据已落 `round55-gate-probe.json`）；7 明确立场（不因风险降级门禁）；8 回看完成（回放命中 5/12，省 37.1 KB 重读）。
4. **判据先行**：新 10 例判据先红（10 failed）→ 实现 → 绿（10 passed）；全量 4180 例全绿、新红 0。
5. **尺子只提案**：D4 added 1 由 guardian 决定 `--apply`；12 个改动文件 0 命中 protected。

## 剩余风险

1. **行号锚定**：`rule-hit` 型判据锚 `file:line`；修复若引起行号漂移，判据会提前转 GREEN（假绿面）→ 约定：修复后重跑 `cross-review --json` 重新生成。
2. **同源判据**：`rule-hit` 用引擎规则本身复判（不是独立实现）—— 规则口径变了判据跟着变；已用 `--check` + 判据钉住「模板 ↔ 引擎阈值」这一处最易漂的点。
3. **gate 债务仍红**：91 回归 / 16 阻断未清（本轮只落证据，未动 baseline）→ 待「基线重锚辩论单」。
4. **manifest 是「最近一次生成」而非累积台账**：重跑不同 `--limit/--rule` 会覆盖 `manifest.json`（同 slug 幂等覆盖写）；目录里可能留有上批 repro 文件。
5. **生成产物可重跑**：`docs/review/repro/*.repro.mjs` 由生成器重跑刷新；手改会被覆盖。
