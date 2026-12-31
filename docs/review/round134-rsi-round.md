# 轮 134 · 宿主 `NODE_ENV` 击穿测试沙箱隔离（v5.2 完整轮）

基线 `ca44d75`（main，工作树干净；`1c4558f` 之后只有一笔派单记录提交）。模式：互审（诊断 → 修复）。通道：记录方续跑（上一段会话被上游 429 中断，已落盘产物沿用；`tsc` 基线 0 错由上一段跑出，分片基线由本段补跑）。

## 开工基线（实跑）

- tsc：`cd server && node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` → **0 错**（9.3s）。
- 全量：`node node_modules/vitest/vitest.mjs run --shard=i/12` ×12（4 并发）→ **646 文件 / 4822 用例 / 4810 passed / 2 skipped / 10 failed**（497s）。
- 既有红名单 10 条（见下节 A1 / B1 归因），本轮只对「本轮引入的红」负责。

## ① 诊断

### 方向一（逻辑审质量 · 空转清单）

- **A1｜`server/tests/self-upgrade/suite-env-hermetic.test.ts:54-57`｜隔离闸被自己要挡的东西击穿**。它用 `spawnSync('npx', …)` 起 5 个环境敏感文件、断言「不得出现失败用例」；但子进程继承宿主 `NODE_ENV=development`，`defaultSandboxRoot` 不走测试态分支 → `workspace-context` 在子进程里红 → 本闸红。基线实读：本文件 1 failed。**风险**：这张闸是 R96 之前「尺子被环境污染」事故的补闸件，现在它自身不可信，等于隔离无闸。修复方向：闸的子进程必须钉 `NODE_ENV=test`（闸要验的是「污染键被清掉」，不是「NODE_ENV 被改」）；根因另由 B1 修。
- **A2｜`server/src/config/env.ts:24-29`｜守卫加错层**。`loadDotEnv` 用 `NODE_ENV==='test' || VITEST` 挡 `.env`，注释里把症状记成「`.env` 被读进单测」。但 `defaultSandboxRoot` 判测试态只认 `NODE_ENV==='test'`，与 vitest 真值信号 `process.env.VITEST` 不一致：宿主 `NODE_ENV=development` 时两处判定分叉。**风险**：后人按注释理解会以为已修。修复方向：并入 B1，统一测试态判定口径。
- **A3｜`server/tests/setup-hermetic-env.ts:18-41`｜清理清单漏了决定默认值推导的键**。清单删了 `SANDBOX_ROOT`（显式值），但没管 `NODE_ENV`（决定 `defaultSandboxRoot` 走哪条分支）。显式值被清、推导值却仍指向仓库根——清了症状没清路径。修复方向：与 B1 同一处收口。

### 方向二（质量审逻辑 · 裸奔清单）

- **B1｜`server/src/config/default-sandbox-root.ts:16`｜测试态判定可被宿主 env 击穿，后果是污染真实仓库**。`if (nodeEnv === 'test') return <server>/workspace`，否则走仓库推断 → 沙箱根 = 仓库根。宿主 `NODE_ENV=development` 跑 vitest 时（vitest 只在未设置时补 `test`），**三个测试把探针文件写进了真实工作树**：`r31/note.txt`（`token-budget-adaptive.test.ts:140`）、`r35/note.txt`（`governance-budget-velocity-breaker.test.ts:184`）、`r35/pass.txt`（`governance-authority-passthrough.test.ts:84`）——本轮基线跑完 `git status` 实读，均为未跟踪新文件。判别实验：同 5 文件 56 用例，`NODE_ENV=development` → **7 failed**；`NODE_ENV=test` → **0 failed**。基线 10 红里 7 条同因（`workspace-context` 1、`project-instructions` 3、`memory-convention-versioning` 1、`observability-request-logging` 1、`suite-env-hermetic` 1）。**风险**：轮 132 C4 清过一次「探针残留」，只清了产物没堵源头——同一缺口第二次出现。修复方向：测试态判定改为「`NODE_ENV==='test'` **或** `VITEST` 真值」，与 `loadDotEnv` 的守卫同口径。
- **B2｜`server/tests/criteria-text-read-convention.test.ts:48-53`｜（已核实，非缺闸）**约定闸只扫登记的 4 份判据，`server/scripts/_r92_checklist.mjs:3` 真 `import { PHASE_CRITERIA }`（该导出已不存在，脚本必抛 `SyntaxError`）不在其管辖。范围是写死的、有注释说明，属有意限定 → **不立单**，记入结构债 S1。

### 闸三问

- A1 → 判据=`suite-env-hermetic` 自身在宿主 `NODE_ENV≠test` 下必须绿；闸门=vitest 全量；账本=`CAPABILITY-LEDGER.md`「测试隔离」行更新最近使用。
- B1 → 判据=新增 `default-sandbox-root` 测试态判定用例（`VITEST=true` 且 `NODE_ENV=development` → workspace）+ 三个探针测试跑完 `git status` 无新文件；闸门=vitest + `check:change-forms`；账本=本轮 `value-check.json` 条目 + 账本行。

## ② 变更单表

| 单号 | 类型 | 来源 | 位置 | 现状 → 目标 | 价值三问（谁用 / 30 天 / 替代成本） | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|---|---|
| R134-C1 | 修复 | 裸奔 B1 + 空转 A2/A3 | `default-sandbox-root.ts:16`（+ `env.ts` 注释同步） | 测试态只认 `NODE_ENV==='test'` → 认 `NODE_ENV==='test' ‖ VITEST 真值`，与 `loadDotEnv` 同口径 | 仅本人 / 无观测 / **低**（替代=每次跑测试前手动 `set NODE_ENV=test`，忘了就污染工作树） | 新用例红→绿；B 组 5 文件 56/56 在 `NODE_ENV=development` 下复跑绿；`r31/ r35/` 不再生成 | `ca44d75` | 待办 |
| R134-C2 | 修复 | 空转 A1 | `suite-env-hermetic.test.ts:54-57`（`tests/`，attribution=human，改动最小） | 子进程继承宿主 `NODE_ENV` → 显式钉 `NODE_ENV=test` | 仅本人 / 无观测 / **低**（替代=这张闸长期红，人工读失败项时自行剔除） | 本文件在宿主 `NODE_ENV=development` 下 1 failed → 全绿；去掉 `setupFiles` 的 C3 反向探针仍能红 | R134-C1 提交 | 待办 |

**不立单（记 backlog）**：结构债 S1 = `server/scripts/_rNN_*.mjs` **224 个 / 456KB** 入库轮次临时脚本（轮 87–120），被 `.self-upgrade/baseline.json` 全量 hash、`defect-registrar.ts` 等源码注释证据指针、63 份 `docs/review/` 流水锁住，且 7 个测试文件把其中 10 个当夹具；其中 8 个真 import 仓库模块（`_r92_checklist.mjs` 的 `PHASE_CRITERIA` 导出已不存在）。删需重锚 baseline + 改测试夹具 + 断 63 份文档证据链，不是 1–2 张单能收口。

既有红里**不属本轮**的 3 条：`check-change-forms-f57`（F5 矩阵 exit 期望 1 得 null）、`repro-manifest-closed`（反向探针 exit 期望 0 得 null）、`dispatch-timeout-coupling`（EARLY_STDOUT 丢失）——与轮 132/133 登记的同族，保留既有登记，本轮不碰。

## ③ 执行

### R134-C1 · 修复 · 裸奔 B1（+ A2/A3 同处收口）

**① 判据 / 红**：新建 `server/tests/default-sandbox-root.test.ts`（3 例；此前仓库**无任何测试**直接引用 `defaultSandboxRoot`——头注释「C3：默认值也是判据」只是声明，判据从没写过）。修复前实跑：**3 用例 / 2 passed / 1 failed**，红的恰是新契约 ②（`NODE_ENV≠test` + `VITEST` 真值 → workspace），①③ 绿 = 既有契约被锁住、红点精确落在新行为。

**② 实现**：`server/src/config/default-sandbox-root.ts` 测试态判定 `nodeEnv === 'test'` → `nodeEnv === 'test' || isVitestWorker()`（私有函数，只认 `VITEST` 的 `'true'`/`'1'`，不导出——避免撞死导出巡检）；`server/src/config/env.ts` `loadDotEnv` 注释补一句「守卫只挡 .env、不挡 process.env 里的 NODE_ENV，口径在 default-sandbox-root.ts 对齐」（A2，纯注释）。

**第 1 次验收：打回（范围修正，非实现错误）**。9 文件 77 用例 **72 passed / 5 failed**，`tsc` 0 错。
- 已闭合（修复生效的直接证据）：`workspace-context` 转绿；`suite-env-hermetic` **转绿**（它 spawn 的 5 文件在子进程里全绿——隔离闸恢复可信）；`r31/` `r35/` 不再生成；补跑 `token-budget-adjustment-wiring` 4/4 绿且探针落 `server/workspace/r52-*`（沙箱根回到 workspace 的正面证据）。
- **仍红 5 条**，细读失败信息后确认**不是沙箱根根因**，是 `NODE_ENV=development` 击穿的第二层：
  - `observability-request-logging:221`：`requestLogger` 读 `NODE_ENV` 决定「测试环境静默」，development 下照打 error 日志（与沙箱根无关）。
  - `project-instructions:199` ×3 / `memory-convention-versioning` ×1：两段系统提示词「逐字相同」失败，差异在工作目录行——合成器两边拿到的沙箱根来源不同。
  - 这 5 条在 B 组（`NODE_ENV=test`）全绿，说明它们的「测试态」口径各自独立读 `NODE_ENV`，C1 的 `VITEST` 补丁覆盖不到。
- 处置：按「单内发现新问题 → 另立单」纪律，**不扩大 C1 范围**。5 条拆为 **R134-C3（待办）**：口径统一为「测试态判定单点」，让 `requestLogger` / 提示词合成器与 `defaultSandboxRoot` 共用同一判定。本轮不开 C3（C2 是否还需要动要先验证）。

**③ 自用验用**：内部修复 → 基线对照。C1 判据集 7 文件实跑见下方读数；探针落点 `server/workspace/` vs 仓库根的对照见上。

**④ 对账**：见下方「C1 复验读数」。

**C1 复验读数（压行后最终）**：7 文件（`default-sandbox-root` 新判据 / `workspace-context` / `suite-env-hermetic` / 4 个探针测试）**34 用例 / 34 passed / 0 failed**（rc=0，27.0s）；跑完 `git status` 无任何 `r*/` 残留。tsc 0 错（9.8s）。三闸：`check-value` 6/6 PASS（28 条）、`check-file-size` PASS（1803/1803，0 越线——`env.ts` 首版注释多 3 行触线，改写原注释压回净增 0，**未抬 ceiling**）、`check-change-forms --base=ca44d75` 8/8 PASS。`scan-capabilities` 死导出仍恰为 3 protected（未新增导出）。

### R134-C2 · 修复 · 空转 A1 → **零改动闭合（撤销动 tests/ 的计划）**

C1 修复后 `suite-env-hermetic` 自身转绿（C1 复验 34/34 含它）：它 spawn 的 5 个环境敏感文件在子进程里全绿，隔离闸恢复可信。红的根因就是 C1 修的那条，**不需要动 `tests/`**——「改动最小」在这里等于「不动」。判据 = C1 复验读数里该文件 1 failed → 0。`value-check.json` 条目已改为「验证闭合」。

### R134-C3 · 待办 · 新立（C1 验收中发现的第二层）

`NODE_ENV=development` 击穿的第二层：`requestLogger` 与系统提示词合成器**各自独立**读 `NODE_ENV` 判「测试态」，不共用 `defaultSandboxRoot` 的判定。C1 的 `VITEST` 补丁覆盖不到。5 条红：`observability-request-logging` ×1、`project-instructions` ×3、`memory-convention-versioning` ×1。方向 = 测试态判定单点（抽一个共用函数，三处共用）。本轮不开——先把 C1 提交落定；C3 进下一轮 backlog。价值三问已落 `value-check.json`（`R134-C3`）。

### R134-C3 · 修复 · 裸奔（C1 验收中发现，C1 提交后开单）

**诊断修正**：立单时写的「`requestLogger` 与合成器各自独立读 `NODE_ENV`」方向对、位置错——代码里写的是 `config.nodeEnv`，`git grep NODE_ENV` 搜不到。精确读数：`server/src` 以 `config.nodeEnv === 'test'` 判测试态的共 **9 处**（`app.ts` ×4 / `runtime.ts` ×2 / `agent-loop.service.ts` / `system-prompt.ts:135` / `request-log.ts:132`），全部源自 `env.ts:395 nodeEnv: env.NODE_ENV`。直接致红的 2 处：`system-prompt.ts:135` 决定是否注入 exemplar 块（宿主 development 下读真实 `.self-upgrade/exemplars.jsonl`，`buildRuntimeSections` 多出一块 → `project-instructions` ×3 / `memory-convention-versioning` ×1）；`request-log.ts:132` 测试态静默（→ `observability-request-logging` ×1）。仓库里 `defect-ledger-guard.ts:30` 已写对口径（`NODE_ENV==='test' || VITEST!==undefined`）。

**① 判据 / 红**：新建 `server/tests/test-runtime-node-env.test.ts`（4 例，override env + `vi.resetModules()` 重 import config）。修复前：**4 用例 / 2 passed / 2 failed**，红的是 ①②（`VITEST` 真值 → `nodeEnv` 须为 `'test'`），③④（无 `VITEST` 保持原值 / `NODE_ENV=test` 原契约）绿。

**② 实现**：`env.ts:395` 一行——`nodeEnv: source.VITEST ? 'test' : env.NODE_ENV`。在 config 出口归一，**9 处消费点零改动**自动对齐；不动 `app.ts`/`runtime.ts`（避开调度器启动的行为面）。

**第 1 次验收：打回（实现读错对象）**。首版写 `env.VITEST`——但 `env = parsed.data` 是 zod strip 后的对象，`VITEST` 不在 `BASE_ENV_SCHEMA` 里 → 恒 `undefined`，归一从未触发；新判据 ①② 仍红、5 条同因红原样。改为读 `source.VITEST`（原始 `process.env`，与 `loadDotEnv` 同源）。

**③ 复验绿**：9 文件 **74 用例 / 74 passed / 0 failed**（rc=0，26.7s）。含：新判据 4/4；基线 7 条同因红**全部转绿**（`workspace-context` / `project-instructions` ×3 / `memory-convention-versioning` / `observability-request-logging` / `suite-env-hermetic`）；config 重 import 的两个调用方回归（`env-shadow-config` / `checkpoint-default-on`）全绿。tsc 0 错（10.4s）。三闸：`check-file-size` PASS（1804/1804；`env.ts` 一行改写净增 0，**未抬 ceiling**）、`check-change-forms --base=10027c7` 8/8、`scan-capabilities` 死导出仍恰为 3 protected / 零引用仍 1（无新增）。

**与 C1 的关系**：`defaultSandboxRoot` 的 `isVitestWorker()` 补丁保留为防御层——它是导出函数，调用方可不经 `config` 直传原始 `NODE_ENV`（C1 判据 ② 正是这样调的）；两层同口径无冲突。

**④ 对账**：状态 = 验收绿（打回 1 次后）；模型 = 执行（GLM-5.4 / 温度随宿主）/ 验证（同模型切视角，单模型兜底，证据先落盘再判）。

## ④ 轮验

### 全量回归（上段被上游 429 切断后的续跑）

- 第一次全量 `final`（12 片 × 4 并发，00:19 起跑）跑到 5/12 时随通道切断一起被杀，无 `.rc`。已落 5 片合并读数：270 文件 / 1920 用例 / 1917 passed / 2 skipped / 8 failed——其中 7 条是缺片 `NO OUTPUT`，**1 条真实红**：`server/tests/scripts/code-shape-ratchet.test.ts`「UNEXEC exit 2：根异常、0 扫描…」`expected null to be 2`。
- 该条**不在开工基线红名单**（基线 shard 3 rc=0；shard 1/2/4 三个基线红片在 `final` 里反而全部 rc=0）。定性证据：定向复跑 **15/15 绿**（21.1s）；闸本身 `node scripts/check-code-shape.mjs` **PASS**（686 文件 / 基线 215 / 违规 0）。失败形态 `status=null` 与基线里 `check-change-forms-f57` / `repro-manifest-closed` 同族——分片负载下 `spawnSync` 子进程被超时/掐断，非逻辑回归。**判为非本轮引入**（本轮 `env.ts` 只改 `nodeEnv` 一行，`check-code-shape` 经 `server/package.json` 加载 typescript 做 AST 扫描，不读 `nodeEnv`）。
- 第二次全量 `final2`（12 片 × 3 并发，降并发减少争抢）：读数见下方「final2 读数」。

### 新增 backlog

- **S2｜`code-shape-ratchet.test.ts` 「UNEXEC exit 2」用例在分片负载下假红**：断言 `spawnSync(...).status === 2`，子进程被负载掐断时得 `null`。同族：基线 3 条独立红（`check-change-forms-f57` / `repro-manifest-closed` / `dispatch-timeout-coupling`）都是「期望 exit code 得 null」。方向：这类 spawn 型判据应把 `status === null`（信号/超时）与真实 exit code 区分，或给子进程足够 timeout 并在负载态标记 retry。属 `tests/`，需 attribution=human，本轮不动。
- **S1（结构债，承①）**：`server/scripts/_rNN_*.mjs` 224 个 / 456KB 入库轮次脚本。

### H1–H5 自检（§14.7，未全绿 → 不进入软收敛判定）

| # | 门槛 | 本轮读数 | 判定 |
|---|---|---|---|
| H1 | Spec §12 端到端 8 步 | **UNEXEC**（本轮未跑 `scripts/e2e.sh`；靶区为测试隔离，不触及端到端路径） | 未验 |
| H2 | 能力账本 verified = 100% | 账本状态字面量计数：`自用中（验用）`74 / `自用中`92，另有 `已写未接线`14 / `仅库内`13 / `废弃`24 / `待查`1 / `休眠`4 的提及（关键词计数，含口径说明文字，非状态列精确解析）。本轮 §2 新增 1 行「自用中（验用）」 | **未达** |
| H3 | 缺陷池清零 | `docs/evolution/gene-pool.md` 活跃条目 **4**（`R68-STOPLOSS-1` / `R68-R11-LEDGER-MIGRATION` / `R69-D1` / `R69-D2`，均 deferred 类）；本轮无新增缺陷、无闭合 | **未达** |
| H4 | 零红测试（基线豁免外） | 基线 10 红 → 本轮修掉 7 条同因红；剩 3 条独立既有红（spawn 型 `status=null` 族）+ 负载态 `code-shape-ratchet` 1 条（定向绿、闸绿）。本轮**引入新红 0** | 基线豁免内 |
| H5 | 判据塔覆盖率 ≥ 95% | **UNEXEC**（无机器读数工具；本轮新增判据 7 例：`default-sandbox-root` 3 + `test-runtime-node-env` 4） | 未验 |

§14.5 要求的 `EVOLUTION-BUDGET.md` / `EVOLUTION-STATUS.md` 在仓库里**不存在**（`git ls-files` 0 命中）——预算与状态载体缺失，本轮不新建（属 D4 人所有决策，只记录）。剩余预算：**UNEXEC / 无载体**。

**final2 读数**：12 片 × 3 并发 → **648 文件 / 4829 用例 / 4826 passed / 2 skipped / 1 failed**（576.6s）。对比基线 646 / 4822 / 10 failed：文件 +2（两个新判据文件）、用例 +7（新判据）、failed 10 → 1。唯一 1 条：`server/tests/scripts/check-change-forms.test.ts` F4 `TestTimeoutError 60000ms`——分片负载下 vitest 全局超时掐了 spawn 型用例，定向复跑 **7/7 绿**（12.8s）。**本轮引入新红 0；本轮同因红 0。**

全量跑完 `git status` 无任何 `r31/ r35/ r52-*` 残留（C1 在全量尺度生效的正面证据）。

### 跨轮汇总对账表（§13）

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 自用状态 | 验收状态 |
|---|---|---|---|---|---|---|
| R134-C1 | 134 | 修复 | 裸奔 B1（+ A2/A3 同处） | `default-sandbox-root.ts` 测试态补 VITEST 真值；新判据 `default-sandbox-root.test.ts` 3 例红 1 → 绿；7 文件 34/34 | — | **验收绿** · `10027c7` |
| R134-C2 | 134 | 修复 | 空转 A1 | `suite-env-hermetic` 隔离闸随 C1 转绿，**零改动闭合**（撤销动 tests/ 的计划） | — | **验收绿** · 含于 C1 读数 |
| R134-C3 | 134 | 修复 | 裸奔（C1 验收中发现） | `env.ts` buildConfig 出口 `nodeEnv: source.VITEST ? 'test' : NODE_ENV`，9 处消费点零改动；新判据 `test-runtime-node-env.test.ts` 4 例红 2 → 绿；9 文件 74/74；打回 1 次（误读 zod strip 后的 `env.VITEST`） | — | **验收绿** · `6d37e0d` |

### 轮验汇总

- tsc：server 0 错（10.4s）、client 0 错（18.5s）。build：**UNEXEC**（本轮未跑 build；改动为 1 行逻辑 + 1 行注释 + 2 个测试文件，tsc 覆盖类型面）。
- 三闸：`check-value` 6/6 PASS（28 条）、`check-file-size` PASS（1804/1804，0 越线，**未抬 ceiling**）、`check-change-forms` 8/8。`scan-capabilities` 死导出恰 3 protected / 零引用 1（与基线同，无新增）。
- 预算：`EVOLUTION-BUDGET.md` 不存在，UNEXEC / 无载体。

### 剩余 backlog（带入下一轮）

- **S1** 结构债：`server/scripts/_rNN_*.mjs` 224 个 / 456KB 入库轮次脚本（被 baseline hash / 7 个测试夹具 / 63 份流水锁住；其中 8 个真 import 仓库模块，`_r92_checklist.mjs` 的 `PHASE_CRITERIA` 导出已不存在）。
- **S2** 测试基建：spawn 型判据（`code-shape-ratchet` UNEXEC、`check-change-forms` F4）在分片负载下假红——`status=null` / 全局 60s 超时；同族既有红 3 条。需 attribution=human。
- **既有红 3 条**（基线登记，本轮未复现）：`check-change-forms-f57` / `repro-manifest-closed` / `dispatch-timeout-coupling`。
- **缺陷池活跃 4 条**（H3）：`R68-STOPLOSS-1` / `R68-R11-LEDGER-MIGRATION` / `R69-D1` / `R69-D2`。
- **H1 / H5 / build UNEXEC**：端到端 8 步与判据塔覆盖率无机器读数，本轮未验。
