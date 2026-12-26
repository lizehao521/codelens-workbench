# 轮 57 · tooken 治理 + 治理：gate 债务只读对账（差距 5 回看）+ 行号漂移识别（差距 11）+ 债务↔复现判据覆盖度（差距 4 续）+ agent 任务单（差距 9 续 / 13）

> 主题方向：**tooken / 治理**（+ 对标产品对照学习：Qodo multi-agent review / judge / agent prompt · Semgrep Mandoline 路径级复现 · 2026-12 检索素材）。
> 轮次：**57**。模式：**互审诊断 → 2a 增强（R57-C1 · C2）→ 2c 新功能（R57-C3 · C4）→ 增强回填（R57-C5）**。
> 本轮口径（用户点名）：差距 5 回看优先（gate 债务台账有没有被后续轮次用起来）；差距 4 续（repro ↔ gate 债务覆盖度）；差距 9 续（机器可读 hint → Qodo「agent prompt」只读版）；差距 11/12/13/14 新（Mandoline 路径级 / judge 置信度 / agent prompt / 跨仓 triage）。
> 写范围：`server/tests`、`scripts/`、`docs/`、`CAPABILITY-LEDGER.md`、根 `package.json`（**未写** `server/src` / `.self-upgrade/` / `.env*` / `codelens-run/`（仅备份）/ `server/candidates` / `client`）。

---

## ① 诊断（双循环互审 · 双清单 + 闸三问 · 对标差距 4-14 三查）

### 0. 开工基线（本轮实跑）

| 项 | 读数 | 出处 |
|---|---|---|
| typecheck | **exit 0** | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） |
| 全量测试 | **546 文件 / 1644 suites / 4195 用例全绿** | `docs/review/round57-baseline-vitest.json` |
| D4 尺子 | 基线 **791** / 现扫 791（drift 0 / missing 0 / added 0） | `node scripts/reanchor-baseline.mjs --check` |
| 行数棘轮 | 1281 / 1281 达标 / 0 越线（豁免 91 件） | `node scripts/check-file-size.mjs` |
| 扫描器自证 | 12/12 PASS（CLI **76**） | `node scripts/review/scan-capabilities.mjs --selfcheck` |
| env 文档闸 | schema 86 = README 86 | `node scripts/assert-env-docs.mjs` |
| 架构漂移 | PASS（2.78.0） | `node scripts/check-arch-drift.mjs` |
| 偏好注册表 | **16 条 / 4 主题** | `node scripts/governance/replay-preferences.mjs --check` |
| cross-review `--gate`（本轮实跑） | **FAIL exit 1**：**91 回归 / 16 阻断**（P1 16 / P2 20 / P3 55；664 文件 / 1509 finding） | `docs/review/round57-gate-probe.json` |
| 债务对账（R56 台账 vs 本轮 probe） | **0/0/0/0**（added 0 / grown 0 / shrunk 0 / cleared 0） | 探针 `docs/review/_r57_probe2.mjs`（本轮自用，见 §③ R57-C1） |
| repro manifest（R55 产物） | 12 条 / 全 `red`（R56 复检 12/12 still-red） | `docs/review/repro/manifest.json` |
| 覆盖度（blocking ↔ manifest） | 16 blocking → **covered 2 / uncovered 14**（ratio 0.125；stale manifest 键 5） | 探针 `docs/review/_r57_probe.mjs`（本轮自用，见 §③ R57-C3） |

### 1. 对标差距 4-14 → 开工三查（查存量 / 查接线 / 查使用）

| 差距（对标） | 存量（自己有没有） | 接线（自己能不能用） | 使用（自己用没用） | 本轮处置 |
|---|---|---|---|---|
| **差距 5 回看**（优先）· gate 债务台账（Sonar risky releases · Semgrep Autotriage） | `scripts/review/gate-debt.mjs` + `lib/gate-debt.mjs` + `docs/review/gate-debt.json`（R56-C2）+ 7 例判据 | **只有「写台账时顺带对账」**：`compare` 只在 `--out` 覆写台账时算 —— **没有只读对账入口**；想「每轮收口对一遍」就得覆写台账（R56 剩余风险 ②） | R56 自用 1 次（生成 + 二跑幂等）；**后续轮次零对账**（本轮手工探针才知道 0/0/0/0） | **立项 R57-C1（增强）**：`gate-debt.mjs --reconcile` 只读对账（与 `--verify` 同型：exit 0/1/2、不写台账） |
| **差距 4 续** · repro manifest ↔ gate 债务（R56 剩余风险 ⑤） | `docs/review/repro/manifest.json`（12 条）· `docs/review/gate-debt.json`（91/16） | 两本账**未打通**：blocking 条目（rule+file）是否已被复现判据覆盖，无工具可算 | 本轮探针手算：**16 blocking → covered 2（12.5%）/ uncovered 14**；stale manifest 键 5 | **立项 R57-C3（新功能）**：`gate-debt.mjs --coverage` 只读覆盖度报告（幂等、不写盘） |
| **差距 9 续** · 机器可读修复 hint（Semgrep Autofix）→ Qodo「**agent prompt**（可粘贴给编码 agent）」 | cross-review finding 带 `suggestion`（rule.fix）；repro spec 无 hint；`--verify` 只有人读文本 / JSON | 无「面向执行 agent 的可行动 prompt」出口 | — | **立项 R57-C4（新功能）**：`repro-test.mjs --verify --prompt` 只读生成 agent 任务单（still-red 条目 + rule.fix + 复检命令；**诊断/修复分离不变**，不写码） |
| **差距 11（新）** · 路径级复现（Semgrep Mandoline：输入→传播→sink + 路径/栈） | 复现判据锚 **file:line**（R55）；`--verify` 把「不再红」一律记 `fixed`（R56-C1） | 无路径元数据；行号漂移 = 判据提前转绿（R55 剩余风险 ①） | — | **立项 R57-C2（增强）**：`drifted` 状态 —— rule-hit 该行不再命中但**同规则仍命中同文件其他行** → 疑似行号漂移（不销账，exit 1）；路径信息不可得 → 维持 file:line + 漂移识别 |
| **差距 12（新）** · judge 置信度过滤/排名（Qodo judge agent） | R53 合并层 `merge-findings.mjs` 按 (file,line) 聚簇；**文件头已写明「为什么不做滤低置信」** | 确定性 AST 规则**没有置信度参数**；「分层」已有 = 严重级 `--fail-on P0,P1` | — | **立场（不变）**：不做二次置信度猜测（丢确定性命中 = 静默洗绿，违背偏好 `review-no-silent-green`） |
| **差距 13（新）** · Qodo agent prompt | 见差距 9 续 | — | — | 并入 **R57-C4**（同一件事，不重复立项） |
| **差距 14（新）** · 跨仓 PR triage 队列（Qodo PR Triage） | CodeLens **单仓前提**（仓库无 .git、单工作树） | 无跨仓上下文 | — | **登记**（不适用 · 单仓前提） |
| **差距 6** · 指令文件族 `--sync-from` | 注册表 16 → 20 条（本轮 +4）；`--check` 自证 | 无 `--sync-from` | 本轮 +4 条 = 8 行手工（成本≈0） | **登记**（维持） |
| **差距 7** · 自适应审查强度 | `--fail-on P0,P1` 分层 + 五道硬闸 | 无按风险选强度 | — | **立场（不变）**：不因风险降级门禁 |
| **差距 8** · 上下文 / token 预算 | 偏好回放（R54-C1）16 → 20 条 | `preferences:replay` / `--check` | 本轮实跑回放（见 §③ 末） | **回看** + 回填注册表（→ R57-C5） |

### 2. 双清单

#### 方向一：以代码逻辑审代码质量（外循环 · 抓空转 / 假绿）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **A1** | `scripts/review/gate-debt.mjs`（R56-C2） | 对账只能「写新台账时顺带算」（`compare` 在 `--out` 写盘路径里）；**没有只读对账入口** —— 每轮收口想对一遍就得覆写台账 | 差距 5 回看：台账只有 R56 自用 1 次生成，后续轮次无只读对账环节 → 台账陈旧不自知（R56 剩余风险 ②） | R57-C1：`--reconcile` 只读对账（exit 0 = 0/0/0/0 · exit 1 = 有漂移 · exit 2 = 错） |
| **A2** | `scripts/review/lib/repro-spec.mjs::verifyManifest`（R56-C1） | 复检把「不再红」一律记 `fixed`：rule-hit 判据锚 file:line，**修别处导致行号漂移 → 判据提前转绿**，与「真修好」分不开（R55 剩余风险 ① · 差距 11） | 假绿面：漂移读成 fixed（虽 exit 1 要人确认，但没有证据说明「可能是漂移」） | R57-C2：`runReproSpec` 回 `otherLines`；`verifyManifest` 出 `drifted`（不销账） |
| **A3** | `docs/review/gate-debt.json` ↔ `docs/review/repro/manifest.json` | 两本账没打通：**16 blocking → covered 2 / uncovered 14**（12.5%），无工具算（R56 剩余风险 ⑤） | 「哪些阻断项有判据、哪些裸奔」只能手算 | R57-C3：`--coverage` 只读覆盖度报告（rule+file 口径 + stale 键） |
| **A4** | `scripts/review/repro-test.mjs --verify`（R56-C1） | 复检只有人读文本 / 原始 JSON —— 没有面向执行 agent 的可行动 prompt（Qodo agent prompt · 差距 9 续 / 13） | 诊断→修复缺交接件：执行 agent 要自己读 manifest 拼上下文 | R57-C4：`--verify --prompt` 只读生成 agent 任务单 |
| **A5** | `merge-findings.mjs`（R53） | 无「置信度过滤 / 排名」（Qodo judge） | 照抄 = 丢确定性 rule 命中（静默洗绿） | **立场（不变）**：规则无置信度参数；分层 = 严重级 `--fail-on P0,P1` |
| **A6** | 跨仓 PR triage（Qodo） | CodeLens 单仓前提（无 .git、单工作树） | 跨仓队列无上下文 | **登记**（差距 14） |
| **A7** | 指令文件族 `--sync-from`（差距 6） | 无自动同步；手工 4 行 / 条 | 漂移已由 `--check` 把住 | **登记**（维持） |
| **A8** | 自适应强度（差距 7） | 无按风险降级 | 照抄 = 放宽闸门 | **立场（不变）** |
| **A9** | token 预算（差距 8） | 本轮改动文件回放 | — | **回看**（本轮实跑） |

#### 方向二：以代码质量审代码逻辑（内循环 · 抓裸奔 / 不可验证）

| 编号 | 位置 | 现象 | 风险 | 修复方向 |
|---|---|---|---|---|
| **B1** | `gate-debt.mjs`（无 `--reconcile`） | 对账口径（0/0/0/0 = unchanged）**不可验证**：没有只读判据 | 若把对账写成「自动更新台账」= 把漂移合法化 | R57-C1 判据：只读（台账逐字节不变 / 不新增文件）+ exit 0/1/2 |
| **B2** | `runReproSpec` rule-hit 分支（R55） | 只回答「该行还命中吗」，不回答「同规则还在同文件别处命中吗」 | 漂移不可见 → 假绿 | R57-C2：`otherLines` + `drifted`（`counts.fixed` 含 drifted，`drifted` 单列） |
| **B3** | 覆盖度（无实现） | 没有机器口径：覆盖按 rule+file 还是 line？stale manifest 键算什么？ratio 怎么定义？ | 手算口径漂移 | R57-C3：纯函数 `buildDebtCoverage` + 判据钉死口径（rule+file · stale 单列 · ratio 定义） |
| **B4** | agent prompt（无实现） | 若 prompt 写成「让 agent 直接改码」= 越权 | 违背诊断/修复分离 | R57-C4：只读生成（不写盘 / 不改 manifest / 不改码）+ 判据 |
| **B5** | 偏好注册表 16 条 | 本轮 4 条新口径没进注册表 → 下轮回放不到 | 口径只活在 doc | R57-C5：+4 条 → 20 条 |

### 3. 闸三问

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| A1 / B1（→ R57-C1） | 新 `server/tests/scripts/gate-debt-reconcile.test.ts`（7 例：纯函数 unchanged/漂移 / CLI exit 0/1/2 / 只读逐字节 / 基线护栏 / 接线 + 真台账自对账） | `gate-debt.mjs --reconcile` exit 0/1/2（0 漂移 0 · 有漂移 1 · 错 2）；`--ledger` 指基线 → exit 2 | 本轮 doc §③ + `docs/review/gate-debt.json`（未改）+ `CAPABILITY-LEDGER.md §4` |
| A2 / B2（→ R57-C2） | 新 `server/tests/scripts/repro-drift.test.ts`（6 例：漂移 fixture 双 catch / 真修 fixed / still-red 不变 / metric 不受影响 / CLI [DRIFTED] exit 1 / 真 manifest drifted 自洽） | `repro-test.mjs --verify` 的 `drifted` 单列 + exit 1（不销账） | 本 doc + `CAPABILITY-LEDGER.md §4` |
| A3 / B3（→ R57-C3） | 新 `server/tests/scripts/debt-repro-coverage.test.ts`（7 例：纯函数口径 / rule+file 行级不要求 / stale / 空 manifest / 坏输入 / CLI 只读幂等 / 接线 + 真数据自洽） | `gate-debt.mjs --coverage` 只读（exit 0 报告 · exit 2 错；不写盘） | 本 doc + `CAPABILITY-LEDGER.md §4` |
| A4 / B4（→ R57-C4） | 新 `server/tests/scripts/repro-agent-prompt.test.ts`（6 例：纯函数 / rule.fix 透传 / drifted 段 / CLI 只读 / exit 码 / 接线） | `repro-test.mjs --verify --prompt`（只读生成，exit 同 --verify） | 本 doc §③（prompt 摘要）+ `CAPABILITY-LEDGER.md §4` |
| B5（→ R57-C5） | 既有 protected `preference-replay.test.ts`（不改） | `preferences:check`（20 条 / 4 主题 / source 全存在） | `review-preferences.json` + 本 doc |
| A5（差距 12 · 立场） | 不适用 · 无代码变更 | 不适用 | 本 doc 登记 |
| A6（差距 14 · 登记） | 不适用 · 无代码变更 | 不适用 | 本 doc 登记 |
| A7 / A8（差距 6 / 7） | 不适用 · 无代码变更 | 既有 `preferences:check` / 五道硬闸 | 本 doc 登记 |
| A9（差距 8 · 回看） | 不适用 · 无代码变更 | `preferences:replay` 既有（本轮实跑） | 本 doc §③ 末 |

### 4. 变更单表

| 编号 | 类型 | 来源 | 位置 | 自用回路（新功能必填） | 闸三问 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|---|
| **R57-C1** | 增强（差距 5 回看） | 空转 A1 / 裸奔 B1 | `scripts/review/lib/gate-debt.mjs`（+`reconcileDebt` / `RECONCILE_SCHEMA`）· `scripts/review/gate-debt.mjs`（+`--reconcile` / `--ledger`）· 根 `package.json`（`review:debt:reconcile`）· 新判据 `server/tests/scripts/gate-debt-reconcile.test.ts` | （增强不强制；自用验用：本轮收口 `--reconcile --report docs/review/round57-gate-probe.json` → 0/0/0/0 exit 0） | 判据=gate-debt-reconcile.test.ts；闸门=`--reconcile` exit 0/1/2 + 只读；账本=本 doc + ledger §4 | 7 例（见 §②）；真 probe 对 R56 台账 = 0/0/0/0 | `codelens-run/backups/…gate-debt.mjs.bak` ×2 / `…package.json.bak`；新文件可删 |
| **R57-C2** | 增强（差距 11 · 行号漂移） | 空转 A2 / 裸奔 B2 | `scripts/review/lib/repro-spec.mjs`（`runReproSpec` +`otherLines`；`verifyManifest` +`drifted`）· `scripts/review/repro-test.mjs`（`[DRIFTED]` 标签 / summary）· 新判据 `server/tests/scripts/repro-drift.test.ts` | （增强不强制；自用验用：真 manifest `--verify` → 12 still-red / 0 drifted） | 判据=repro-drift.test.ts；闸门=`--verify` drifted → exit 1（不销账）；账本=本 doc + ledger §4 | 6 例；protected `repro-verify.test.ts` 仍绿（counts 形状不变） | `codelens-run/backups/…repro-spec.mjs.bak` / `…repro-test.mjs.bak`；新文件可删 |
| **R57-C3** | 新功能（差距 4 续） | 需求（差距 4 续）/ 空转 A3 / 裸奔 B3 | `scripts/review/lib/gate-debt.mjs`（+`buildDebtCoverage` / `COVERAGE_SCHEMA`）· `scripts/review/gate-debt.mjs`（+`--coverage` / `--manifest`）· 根 `package.json`（`review:debt:coverage`）· 新判据 `server/tests/scripts/debt-repro-coverage.test.ts` | 环节=**评审收口 / 判据派单** → 触发=每轮对完 gate 债务 → 调用链 `gate-debt.mjs --coverage --json` → 产出=覆盖度报告（blocking/covered/uncovered/ratio/stale）→ 痕迹=本 doc §③（16 → 2/14） | 判据=debt-repro-coverage.test.ts；闸门=`--coverage` 只读（不写盘）+ exit 2 护栏；账本=本 doc + ledger §4 | 7 例；真数据：blocking 16 / covered 2 / uncovered 14 / ratio 0.125 | 新函数可删（lib 增量）；`…package.json.bak` |
| **R57-C4** | 新功能（差距 9 续 / 13） | 需求（Qodo agent prompt）/ 空转 A4 / 裸奔 B4 | `scripts/review/lib/repro-spec.mjs`（+`renderAgentPrompt`）· `scripts/review/repro-test.mjs`（+`--prompt`）· 根 `package.json`（`review:repro:prompt`）· 新判据 `server/tests/scripts/repro-agent-prompt.test.ts` | 环节=**诊断 → 修复交接** → 触发=复检后要把 still-red 派给执行 agent → 调用链 `repro-test.mjs --verify --prompt` → 产出=markdown 任务单（条目 + rule.fix + 复检命令）→ 痕迹=本 doc §③（12 条摘要） | 判据=repro-agent-prompt.test.ts；闸门=只读生成（不写盘 / 不改 manifest）；账本=本 doc + ledger §4 | 6 例；真 manifest prompt 含 12 条 + 复检命令 | `…repro-spec.mjs.bak` / `…repro-test.mjs.bak`；新文件可删 |
| **R57-C5** | 增强（治理口径回填） | 差距 8 回看 + 口径沉淀（B5） | `scripts/governance/review-preferences.json` 16 → 20 条 | —（治理账本） | 判据=既有 protected `preference-replay.test.ts`（不改）；闸门=`preferences:check`；账本=注册表 + 本 doc | `--check` → `[OK] 20 条 / 4 主题 / source 全部存在`；`--files=…` 命中新条目 | `codelens-run/backups/…review-preferences.json.bak` |

---

## ② 执行（逐张单红 → 绿）

### R57-C1（增强 · gate 债务只读对账 `--reconcile` · 差距 5 回看）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/gate-debt-reconcile.test.ts`（7 例）→ `vitest run tests/scripts/gate-debt-reconcile.test.ts` | **6 failed / 1 passed**（`reconcileDebt is not a function` + `未知参数: --reconcile`）= 红 |
| ② 实现 lib | `scripts/review/lib/gate-debt.mjs` 增 `RECONCILE_SCHEMA` + `reconcileDebt(ledger, next)`（复用 `compareDebt` 口径 → `{ok, unchanged, counts, added, grown, shrunk, cleared}`；`unchanged` = 四类全 0） | — |
| ③ 实现 CLI | `scripts/review/gate-debt.mjs` 增 `--reconcile` / `--ledger`（默认 `docs/review/gate-debt.json`）：读台账 + 本轮 probe → **0/0/0/0 = exit 0 · 有漂移 = exit 1 · 错 = exit 2**；**不写台账**；`--ledger` 指向 `review-baseline.json` → exit 2 | — |
| ④ 接线 | 根 `package.json` 增 `"review:debt:reconcile": "node scripts/review/gate-debt.mjs --reconcile"` | — |
| ⑤ 复跑 | 同判据文件 | **7 passed** = 绿 |

**自用验用（差距 5 回看答案）**

```
$ node scripts/review/gate-debt.mjs --reconcile --report docs/review/round57-gate-probe.json
gate 债务对账（只读 · 台账 docs/review/gate-debt.json）：新增 0 / 增长 0 / 缩小 0 / 清零 0
（0/0/0/0 = 与台账一致，无漂移）        # exit 0
```

→ **R57 是 R56 台账的第一次「后续轮次」对账**：R56 快照（91 回归 / 16 阻断）与 R57 读数逐条一致 → 0/0/0/0。
「手动运行口径」不成立（缺只读对账环节）→ 本轮补 `--reconcile`（与 `--verify` 同型：exit 0/1/2、只读、幂等）。

### R57-C2（增强 · 行号漂移识别 `drifted` · 差距 11）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/repro-drift.test.ts`（7 例）→ `vitest run tests/scripts/repro-drift.test.ts` | **7 failed**（`otherLines` undefined / state 仍 `fixed` / 无 `DRIFTED`）= 红 |
| ② 实现 lib | `scripts/review/lib/repro-spec.mjs`：`runReproSpec` rule-hit 增 `otherLines`（同文件其他命中行，升序去重）；`verifyManifest` 增 `drifted`（不再红 + 同规则仍命中同文件其他行 → state `drifted`；`counts.fixed` 含 drifted、`drifted` 数组单列；`ok` 口径不变 → exit 1 不销账） | — |
| ③ 实现 CLI | `scripts/review/repro-test.mjs`：`[DRIFTED]` 标签 + summary「已转绿 N（其中疑似漂移 Z）」；`--json` 带 `drifted` | — |
| ④ 复跑 | 新 7 例 + protected `repro-verify.test.ts`（8）+ `repro-test.test.ts`（10） | **25 passed** = 绿 |

**自用验用（真 manifest）**

```
$ node scripts/review/repro-test.mjs --verify
复现复检：12 条 → 仍红 12 / 已转绿 0（其中疑似漂移 0）/ 错误 0（docs/review/repro/manifest.json）   # exit 0
```

→ 12/12 仍红（复现成立）；drifted 0（当前无行号漂移）。漂移语义由夹具双 catch 用例钉死：只修锚点行 → `drifted`（`otherLines=[9]`），两处都修 → `fixed`。

### R57-C3（新功能 · 债务↔复现判据覆盖度 `--coverage` · 差距 4 续）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/debt-repro-coverage.test.ts`（8 例）→ vitest | **7 failed / 1 passed**（`buildDebtCoverage is not a function` / `--coverage` 未实现）= 红 |
| ② 实现 lib | `scripts/review/lib/gate-debt.mjs` 增 `COVERAGE_SCHEMA` + `buildDebtCoverage(debt, manifest)`（rule+file 覆盖 / 只算 blocking / stale 单列 / ratio 定义（blocking 0 → 1）/ 坏输入 `ok=false`） | — |
| ③ 实现 CLI | `scripts/review/gate-debt.mjs` 增 `--coverage` / `--manifest`（默认 `docs/review/repro/manifest.json`）：只读、幂等、exit 0 报告 / exit 2 错；`--ledger` 指基线 → exit 2 | — |
| ④ 接线 | 根 `package.json` 增 `"review:debt:coverage": "node scripts/review/gate-debt.mjs --coverage"` | — |
| ⑤ 首跑修夹具 | 1 failed：夹具 typo（`spec('L2Q-long-line', …)` → 应为 `Q2L-long-line`）→ 修夹具 | **8 passed** = 绿 |

**自用验用（真数据）**

```
$ node scripts/review/gate-debt.mjs --coverage
gate 债务 ↔ 复现判据覆盖度（只读）：blocking 16 → covered 2 / uncovered 14（ratio 0.125）；manifest 12 条 / 7 键 / stale 5
  [未覆盖] P1 X2L-cross-hotspot server/src/providers/openai-compatible.adapter.ts（now 4）
  [未覆盖] P1 L2Q-empty-catch server/src/services/mcp/mcp-capabilities.ts（now 3）
  …（共 14 条）
```

→ **16 条阻断里只有 2 条（ComposerToolbar.tsx / device-store.ts 的 L2Q-empty-catch）有复现判据（12.5%）**；14 条未覆盖（其中 `X2L-cross-hotspot` 5 条 = 项目级综合规则，`buildReproSpec` 如实 `unsupported-rule` → 不会自动有判据，见剩余风险）。

### R57-C4（新功能 · 执行 agent 任务单 `--verify --prompt` · 差距 9 续 / 13）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 判据先行（红） | 新 `server/tests/scripts/repro-agent-prompt.test.ts`（6 例）→ vitest | **6 failed**（`renderAgentPrompt is not a function` + `未知参数: --prompt`）= 红 |
| ② 实现 lib | `scripts/review/lib/repro-spec.mjs` 增 `renderAgentPrompt(result)`：still-red 逐条（rule / file:line / symbol / 证据 / 判据 / **rule.fix 建议**）+ 漂移段 + 已不再红段 + 复检命令 + 只读边界；verify entries 增 `symbol` / `evidence`（additive） | — |
| ③ 实现 CLI | `scripts/review/repro-test.mjs` 增 `--prompt`（隐含 verify）：stdout = prompt；`--json` 时 `prompt` 为字段；退出码同 `--verify` | — |
| ④ 接线 | 根 `package.json` 增 `"review:repro:prompt": "node scripts/review/repro-test.mjs --verify --prompt"` | — |
| ⑤ 复跑 | 新 6 + protected 8 + 10 + drift 7 | **31 passed** = 绿 |

**自用验用（真 manifest · 摘要）**

```
$ node scripts/review/repro-test.mjs --verify --prompt
# CodeLens 复现判据 · 执行 agent 任务单（只读生成）
- 复检口径：仍红 12 / 不再红 0（其中疑似行号漂移 0）/ 错误 0
- 复检命令：`node scripts/review/repro-test.mjs --verify`
## 待修复（still-red 复现判据 12 条）
1. [P1] `L2Q-empty-catch` @ `client/src/App.tsx:27`（`<anonymous>`）
   - 证据：`catch () {}`
   - 判据：仍命中 L2Q-empty-catch @ client/src/App.tsx:27（catch () {}）
   - 建议：至少记录上下文并重抛/返回显式错误态（fail-closed），或写明为何可忽略。
…（12 条）…  ## 边界 - 只读生成：不写盘、不改 manifest、不改 gate 口径、不改码（诊断/修复分离）      # exit 0
```

### R57-C5（增强 · 偏好注册表 16 → 20）

| 步骤 | 动作 | 结果 |
|---|---|---|
| ① 改注册表 | `scripts/governance/review-preferences.json` 新增 4 条：`review-gate-debt-reconcile-readonly` / `review-repro-drift-not-fixed` / `review-debt-repro-coverage-readonly` / `review-agent-prompt-readonly` | — |
| ② 自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 评审偏好注册表：20 条 / 主题 review, token, criteria, scope / source 全部存在`（exit 0） |
| ③ 既有 protected 判据 | `vitest run tests/scripts/preference-replay.test.ts`（文件未改） | **8 passed** 仍绿 |

---

## ③ 测试备注

- **新判据文件 1**：`server/tests/scripts/gate-debt-reconcile.test.ts`（7 例 / 165 行 ≤300 棘轮）。
  - 目的：钉死只读对账口径 —— `reconcileDebt` 纯函数（0/0/0/0 = unchanged / 四类差异 / 坏输入 ok=false）；CLI `--reconcile` exit 0/1/2；**只读**（台账逐字节不变、目录不新增文件）；`--ledger` 指基线 → exit 2；接线 `review:debt:reconcile` + 真台账自对账。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/gate-debt-reconcile.test.ts`。
  - 预期：7 passed；红 → 绿对照已实测（实现前 6 failed / 1 passed）。
- **新判据文件 2**：`server/tests/scripts/repro-drift.test.ts`（7 例 / 180 行）。
  - 目的：钉死行号漂移口径 —— `runReproSpec.otherLines`（双 catch 夹具：行 4 / 行 9）；`verifyManifest` 的 `drifted`（只修锚点行 → drifted + `otherLines=[9]`；两处都修 → fixed；仍红 → still-red 不变；metric 不受影响）；CLI `[DRIFTED]` + exit 1 + `--json.drifted`；真 manifest：`stillRed + fixed + error === entries` 且 `drifted ⊆ fixed`。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/repro-drift.test.ts`。
  - 预期：7 passed；红 → 绿对照已实测（实现前 7 failed）。
- **新判据文件 3**：`server/tests/scripts/debt-repro-coverage.test.ts`（8 例 / 196 行）。
  - 目的：钉死覆盖度口径 —— rule+file 覆盖（行级不要求 / 重复 spec 计 `specs` 数）；只算 blocking；stale 单列；空 manifest → ratio 0；零 blocking → ratio 1；坏输入 ok=false；CLI 只读 + 幂等（二跑 totals 相同、台账 / manifest 逐字节不变、不新增文件）；护栏（基线 / 缺文件 / 坏 JSON → exit 2）；接线 `review:debt:coverage` + 真数据自洽（blocking = items 里 blocking 数；covered + uncovered = blocking；ratio 一致）。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/debt-repro-coverage.test.ts`。
  - 预期：8 passed；红 → 绿对照已实测（实现前 7 failed / 1 passed；首跑 1 failed 为夹具 typo，修夹具后 8 passed）。
- **新判据文件 4**：`server/tests/scripts/repro-agent-prompt.test.ts`（6 例 / 143 行）。
  - 目的：钉死 agent 任务单口径 —— `renderAgentPrompt` 纯函数（still-red 逐条含 rule.fix 建议 / 复检命令 / 只读边界；drifted 与 fixed 单列；fixed 不进「待修复」；全 fixed 不抛错）；CLI `--verify --prompt`（只读：manifest 逐字节不变、不新增文件；exit 同 `--verify`；`--json` 时 `prompt` 为字段）；接线 `review:repro:prompt`。
  - 运行：`cd server && node node_modules/vitest/vitest.mjs run tests/scripts/repro-agent-prompt.test.ts`。
  - 预期：6 passed；红 → 绿对照已实测（实现前 6 failed）。
- **protected 判据零改动复核**：`repro-verify.test.ts` 8 例（`counts` 仍 `toEqual({entries, stillRed, fixed, error})` —— drifted 单列不破坏形状）、`repro-test.test.ts` 10 例、`gate-debt.test.ts` 7 例、`preference-replay.test.ts` 8 例 —— 全部仍绿。
- **差距 8 回看（偏好回放）**：`replay-preferences.mjs --files=<本轮 10 个核心改动文件> --json` → **命中 13/20 条**（`review-no-silent-green` / `criteria-red-before-green` / `criteria-d4-proposal-only` / `review-repro-criteria-machine-readable` / `scope-repro-out-dir` / `review-repro-verify-readonly` / `review-gate-debt-readonly` / `scope-line-ratchet` / `scope-write-waterline` + 本轮 4 条新口径当场命中）。
- **全量回归**：见 §④ 门禁表（本轮新红 0）。

## ④ 验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R57-C1 | 57 | 增强（差距 5 回看 · gate 债务只读对账） | 空转 A1 / 裸奔 B1 | `lib/gate-debt.mjs` +`RECONCILE_SCHEMA`/`reconcileDebt`；`gate-debt.mjs` +`--reconcile`/`--ledger`；`package.json` `review:debt:reconcile`；新判据 `gate-debt-reconcile.test.ts` | **自用中（验用）**：`--reconcile --report round57-gate-probe.json` → **0/0/0/0** exit 0（R56 台账首次后续轮次对账） | **验收绿**（7 例：红 6 → 绿 7） |
| R57-C2 | 57 | 增强（差距 11 · 行号漂移识别） | 空转 A2 / 裸奔 B2 | `repro-spec.mjs`（`otherLines` / `drifted`）；`repro-test.mjs`（`[DRIFTED]` / summary）；新判据 `repro-drift.test.ts` | **自用中（验用）**：真 manifest `--verify` → 12 still-red / 0 fixed（0 drifted）exit 0 | **验收绿**（7 例：红 7 → 绿 7；protected 8+10 仍绿） |
| R57-C3 | 57 | 新功能（差距 4 续 · 债务↔复现判据覆盖度） | 需求（差距 4 续）/ 空转 A3 / 裸奔 B3 | `lib/gate-debt.mjs` +`COVERAGE_SCHEMA`/`buildDebtCoverage`；`gate-debt.mjs` +`--coverage`/`--manifest`；`package.json` `review:debt:coverage`；新判据 `debt-repro-coverage.test.ts` | **自用中（验用）**：`--coverage` → blocking 16 → covered 2 / uncovered 14（ratio 0.125）；manifest 12 条 / 7 键 / stale 5 | **验收绿**（8 例：红 7 → 绿 8） |
| R57-C4 | 57 | 新功能（差距 9 续 / 13 · agent 任务单） | 需求（Qodo agent prompt）/ 空转 A4 / 裸奔 B4 | `repro-spec.mjs` +`renderAgentPrompt`；`repro-test.mjs` +`--prompt`；`package.json` `review:repro:prompt`；新判据 `repro-agent-prompt.test.ts` | **自用中（验用）**：`--verify --prompt` → 12 条 still-red 任务单（含 rule.fix + 复检命令）exit 0 | **验收绿**（6 例：红 6 → 绿 6） |
| R57-C5 | 57 | 增强（偏好注册表 16 → 20） | 差距 8 回看 + 口径沉淀（B5） | `review-preferences.json` +4 条 | —（治理账本） | **验收绿**（`--check` 20 条 OK；protected 8 例仍绿） |
| 立场 | 57 | — | 差距 12（Qodo judge 置信度过滤） | 确定性 AST 规则无置信度参数；丢命中 = 静默洗绿（`review-no-silent-green`）；分层 = `--fail-on P0,P1` | — | 已记录 |
| 登记 | 57 | — | 差距 14（跨仓 PR triage） | 单仓前提（无 .git、单工作树）→ 不适用 | — | 已登记 |
| 登记 | 57 | — | 差距 6（指令文件族 `--sync-from`） | 手工成本≈0 → 维持登记 | — | 已登记 |
| 立场 | 57 | — | 差距 7（自适应审查强度） | 不因风险降级门禁（不变） | — | 已记录 |
| 回看 | 57 | — | 差距 8（token 预算 / 偏好回放） | 回放 **13/20 条命中**（改动 10 文件） | — | 已完成 |

## 守护门禁表（本轮实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错误 | **0** |
| build | `node node_modules/typescript/bin/tsc`（cwd=server） | 0 错误 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=../docs/review/round57-vitest.json`（cwd=server） | **550 文件 / 1657 suites / 4223 用例全绿**（新红 0；基线 546·1644·4195，+4 文件 / +28 例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs` | schema 86 = README 86 | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs` | PASS（2.78.0） | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs` | **1285 / 1285 达标 / 0 越线**（新判据 165 / 180 / 196 / 143 行 ≤300） | **0** |
| 扫描器自证 | `node scripts/review/scan-capabilities.mjs --selfcheck` | **12/12 PASS**（CLI 76） | **0** |
| D4 体检 | `node scripts/reanchor-baseline.mjs --check` | 基线 **791** / 现扫 **795**；drift 0 / missing 0 / **added 4**（4 个新判据文件，**只提案**交 guardian `--apply`） | **0** |
| D4 核对 | `node scripts/review/check-protected.mjs <本轮 29 个改动文件>` | **0/29 命中 protected**（baseline 791） | **0** |
| 偏好注册表自检 | `node scripts/governance/replay-preferences.mjs --check` | `[OK] 20 条 / 4 主题 / source 全部存在` | **0** |
| gate 债务只读对账（自用） | `node scripts/review/gate-debt.mjs --reconcile --report docs/review/round57-gate-probe.json` | **0/0/0/0（无漂移）** | **0** |
| 债务↔复现判据覆盖度（自用） | `node scripts/review/gate-debt.mjs --coverage` | blocking 16 → covered 2 / uncovered 14（ratio 0.125）；stale 5 | **0** |
| 复现判据复检（自用） | `node scripts/review/repro-test.mjs --verify` | **12 entries / 12 still-red / 0 fixed（0 drifted）/ 0 error** | **0** |
| 执行 agent 任务单（自用） | `node scripts/review/repro-test.mjs --verify --prompt` | 12 条 still-red 任务单（含 rule.fix + 复检命令） | **0** |
| cross-review `--gate`（读数） | `node scripts/review/cross-review.mjs --gate --quiet --json docs/review/round57-gate-probe.json` | **FAIL**：91 回归 / 16 阻断（P1 16 / P2 20 / P3 55；664 文件 / 1509 finding） | **1**（gate 既有红，未变） |

## 能力账本更新（`CAPABILITY-LEDGER.md`）

- 文首「最近扫描」→ **轮 57**（gate 债务只读对账 + 覆盖度 + 行号漂移识别 + agent 任务单 + 偏好注册表 20 条）；全量读数 546/1644/4195 → **550/1657/4223**。
- §4 既有行更新：复现判据生成器行补 `drifted` / `--prompt`；复现判据复检行补 `drifted` 单列；gate 债务台账行补 `--reconcile`（0/0/0/0）与 `--coverage`（16 → 2/14）；偏好回放行 16 → **20 条** + 轮 57 回放 **13/20 条命中**。
- §5 新增「轮 57 段」；§6 新增 5 条维护口径（只读对账 / 行号漂移识别 / 覆盖度 / agent 任务单 / 注册表 20 条）。
- 写盘方式：`docs/review/_r57_apply_ledger.mjs`（**9 处 patch，每处锚点唯一命中**；写前备份 `codelens-run/backups/2026-12-24T11-35-00-713Z__CAPABILITY-LEDGER.md.bak`）。

## 收口总结

1. **差距 5 回看有答案**：R56 的 gate 债务台账在 R57 做了**第一次后续轮次对账** → 0/0/0/0（无漂移）；并补上缺失的**只读对账入口** `gate-debt.mjs --reconcile`（exit 0/1/2 · 不写台账）——「手动运行口径」不成立。
2. **差距 4 续落地**：`--coverage` 把 gate 债务与复现判据打通：**16 阻断 → covered 2 / uncovered 14（12.5%）**、stale manifest 键 5（只读 · 幂等 · 不写盘）。
3. **差距 11 落地**：`--verify` 把「不再红」再分 `drifted`（同规则仍命中同文件其他行 = 行号漂移，不销账）—— 缩小 R55 剩余风险 ① 的假绿面；路径元数据不可得时维持 file:line + 漂移识别。
4. **差距 9 续 / 13 落地**：`--verify --prompt` 只读生成**执行 agent 任务单**（still-red 条目 + rule.fix 建议 + 复检命令）—— Qodo「agent prompt」的 CodeLens 版，**诊断/修复分离不变**（不写盘、不改码）。
5. **差距 12 立场 / 差距 14 登记**：确定性规则不做「置信度过滤」（丢命中 = 静默洗绿）；跨仓 triage 不适用（单仓前提）。
6. **判据先行**：4 个新判据文件（7 + 7 + 8 + 6 = 28 例）先红（6/7/7/6 failed）→ 实现 → 绿；protected 判据（8 + 10 + 7 + 8 例）零改动仍绿；全量回归新红 0。
7. **尺子只提案**：D4 `--check` 报 added 4（四个新判据文件）→ 只提案交 guardian `--apply`；本轮 29 个改动文件 0 命中 protected。

## 剩余风险

1. **`--reconcile` 的对账基准是「单份台账」**：`docs/review/gate-debt.json` 仍每次 `--report --out` 覆写（历史多轮快照不留档）；多轮漂移要靠轮次 doc 里的对账输出留痕。需要历史时用 `--out` 指新文件或 `--compare`。
2. **覆盖度只到 rule+file**：`X2L-cross-hotspot`（5 条阻断）是项目级综合规则 → `buildReproSpec` 如实 `unsupported-rule`，**不会自动有复现判据** → 覆盖度天然卡在 11/16 上限（本轮 2/16 远未到顶：其余 L2Q-empty-catch 阻断可 `review:repro` 生成）。
3. **覆盖 ≠ 仍红**：`--coverage` 只答「有没有判据」；「判据是否仍红 / 漂移」看 `--verify`（两工具口径分离，别混读）。
4. **漂移识别只覆盖 rule-hit**：metric 判据按 symbol 名锚定；函数被改名 / 拆分 → 走 `fixed`（exit 1 要人确认），不标 drifted。
5. **gate 债务仍红**：91 回归 / 16 阻断未清（`--gate` 仍 exit 1）；台账 / 对账 / 覆盖度只记录、不修复 ——「重锚 vs 清债」辩论仍待立文档。
6. **agent 任务单是「只读交接件」**：不含执行保证（谁消费、修没修好由 `--verify` 复检回答）；prompt 里不带 diff 上下文（Qodo 的 PR 历史 / 跨仓证据不适用单仓）。

