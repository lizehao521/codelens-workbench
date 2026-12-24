# 轮 9 · 靶区：门禁层（`scripts/`）—— 闸门自证与接线

> 日期：2026-12-22 · 模式：混合（诊断 → 修复/增强/精炼）
> 靶区选择理由：轮 1–8 深度处理过 `services/rsi/`、`services/judge/`、`client/components/product/`、
> `services/tools/security-gateway`、`services/post-sync-verify/`。**`scripts/`（闸门层）从未作为靶区**，
> 而它保护着其余一切。轮 8 的 R8-C11 刚把 `assert-env-docs` 从「61=61 假绿」修成「83=83 真覆盖」，
> 正好顺着这条线问一句：这个修好的闸，**谁在按扳机**？—— 答案是：没有人。

## 一、开工基线（实测）

| 门禁 | 结果 |
|---|---|
| `tsc --noEmit`（server） | 0 错，exit 0 |
| `node scripts/assert-env-docs.mjs` | `env schema 键数=83，README 表项数=83，独立读取键=1`，exit 0 |
| `node scripts/check-arch-drift.mjs` | PASS（2.78.0），exit 0 |
| `node scripts/check-file-size.mjs` | 1154 文件 / 1154 达标 / 0 越线，exit 0 |
| 全量 vitest（server） | 428 文件 / 3485 用例，exit 0 |

## 二、阶段一 · 双清单（双循环互审）

### 方向一 · 以代码逻辑审代码质量（抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象 | 风险 |
|---|---|---|---|---|
| R9-Q1 | 高 | `scripts/check-coverage-floor.mjs:44`、`scripts/check-file-size.mjs:55`、`scripts/check-task-metadata.mjs:79`、`client/scripts/check-ui-static.mjs:163` | 四道闸各自带 `--self-test`（自证「能红/能绿/UNEXEC」），但 `.github/workflows/*.yml` 0 命中、三个 `package.json` 0 命中、`server/tests/**` 0 命中 —— **自证从未被执行** | 闸的判定逻辑/夹具路径被改坏时无人报警：闸在 CI 里照样报 PASS，「自证」是装饰 |
| R9-Q2 | 高 | `scripts/assert-env-docs.mjs`；`server/tests/config-host.test.ts:46`（注释） | R8-C11 修好的闸**没有任何自动化入口**（CI / package script / 测试全无）；唯一「引用」是一句注释「CI 的 assert-env-docs 会据此对账」——而 CI 根本不跑它 | 假陈述 + 纸闸：`env.ts` 加一个键、README 少写一行，全绿照旧 |
| R9-Q3 | 中 | `scripts/mutation-probe.mjs:180-190` | `mutationScore` 与 `killedRatio` 两行**完全相同的表达式**（都是 `killed/ran`）；`--min-score=80` 恒被 `--min-killed=90` 蕴含 → `min-score` 是死旋钮 | 阈值面板给出「两个独立门槛」的错觉；改 `--min-score` 不改变行为 |
| R9-Q4 | 中 | `client/scripts/check-ui-static.mjs:134-153` `selfTest()` | 自证**有写盘副作用**：先 `writeFileSync(BASELINE, 'deadbeef')` 把受跟踪的 `client/scripts/ui-static-baseline.json` 改坏，再在 `finally` 里用新的 `updatedAt` 写回真值；进程被杀/崩溃时仓库里会留着 `deadbeef` → `check:ui-static` 永久红 | 自证不是 hermetic 的；接线进测试 = 每次跑 vitest 都改盘。轮 9 接线后才发现（副作用现场被捕获：`updatedAt` 被刷成 `2026-12-22T01:45:52.783Z`）｜`client/` 不在写范围 → 本轮登记不修（见 KNOWN_UNWIRED） |

### 方向二 · 以代码质量审代码逻辑（抓裸奔）

| 编号 | 严重度 | 位置 | 现象 | 风险 |
|---|---|---|---|---|
| R9-L1 | 中 | `scripts/rsi-tick.mjs:97` | 「已完成」用「spec 总数 − 候选 − 作废」**反推**；而 `computeCandidateStats` 对未知 status（如 `adopted`）是保守忽略（不入任何一桶）→ 反推时被算成「已完成」 | 读数撒谎：本机 34 个 spec 真实是 29 done + 2 rejected + 3 adopted，脚本报「已完成 32」 |
| R9-L2 | 低 | `scripts/check-task-metadata.mjs:130` | `` `题数 N：` + [...].join(' ') || '无' `` —— `+` 优先级高于 `||`，`|| '无'` 是**死分支** | 空题集时输出「题数 0：」而不是「题数 0：无」；兜底写了等于没写 |
| R9-L3 | 中 | `scripts/ci-aggregate.mjs:1-3`、`scripts/assert-tool-registry-contract.mjs:12` | 自称「CI 门禁聚合脚本 —— 供包 4/5/6 复用的统一入口」，全仓 **0 引用**；其 GATES 与 `ci.yml` 已分叉（ci.yml 另有 arch-drift / eval-config / suite-floor / task-metadata / runtime-view / terminal-returns / ci-guards）；`typecheck` 的 `junit: 'typecheck-report.xml'` 永不产出 | 双入口幻觉：读者（或未来自动化）以为这是 CI 的统一入口 |

### 咬合对账（两轮互喂）

- **R9-Q1 ↔ R9-L3**：同为「闸门没有执行者」。Q1 用**判据接线**补上（CI 的 `npm run test:unit` 会跑 `server/tests/scripts/**`）；L3 只能正名（`.github/` 不在写范围，接线需人工）。
- **R9-Q2 ↔ config-host 注释**：判据自述的闸不存在 —— 接线后该句才成立。
- **R9-Q3 ↔ R9-L1**：都是读数口径：一个把两个指标变成同一个数，一个把第三桶反推成第一桶。
- **R9-L2**：纯局部死分支，与 Q/L 其余项无耦合。
- 判据 / 闸门 / 账本三问：Q1 → 判据 = 新增接线测试，闸门 = 自证从此被 CI 执行，账本 = 不涉账本（读数不进账本，入 `vitest` 报告）；Q2 → 判据 = 新增夹具自证 + 接线，闸门 = assert-env-docs 从此被 CI 执行；Q3/L1 → 判据 = 纯函数断言，闸门 = 读数行本身，账本 = rsi-tick 只读不写；L3 → 正名（文档闸）。

## 三、阶段一 · 变更单表（轮 9）

| 编号 | 类型 | 来源 | 位置 | 验收判据 | 回滚点 | 状态 |
|---|---|---|---|---|---|---|
| R9-C1 | 增强 | 空转 R9-Q1 | `server/tests/scripts/gate-self-tests.test.ts`（新） | 三道闸 `--self-test` 实跑 exit 0 且含 `[PASS]`；扫描面漏闸即红；`KNOWN_UNWIRED` 须写明理由（ui-static → R9-Q4）；探针破自证 → 红 | 新增文件（删除即回滚）；探针改动已还原 | **验收绿** |
| R9-C2 | 增强 | 空转 R9-Q2 | `server/tests/scripts/assert-env-docs.test.ts`（新）· 根 `package.json`（`check:env-docs`） | 仓库实跑 exit 0；夹具：缺键 exit 1 并点名 / 多写 exit 1 / 注释掉的忽略行 exit 1 / 0 键 exit 2 / 补齐 exit 0 | `20261222-092339-780489__package.json.bak` | **验收绿** |
| R9-C3 | 修复 | 裸奔 R9-L1 | `scripts/lib/candidate-stats.mjs`（`specBucketCounts`）· `scripts/rsi-tick.mjs` · `server/tests/scripts/spec-buckets.test.ts`（新） | 四桶显式化：`unknown` 独立成桶且四桶和 === total；真实数据读数从「已完成 32」→「已完成 29，已作废 2，未判定 3（adopted 3）」 | `20261222-092017-524527__…candidate-stats.mjs.bak`、`20261222-092027-210403__…rsi-tick.mjs.bak` | **验收绿** |
| R9-C4 | 精炼 | 空转 R9-Q3 | `scripts/mutation-probe.mjs` | 同一读数只算一次，两个阈值并列检查、报错文案写明同一读数；零行为变化（布尔等价）、`node --check` 通过 | `20261222-092255-590401__…mutation-probe.mjs.bak` | **验收绿** |
| R9-C5 | 修复 | 裸奔 R9-L2 | `scripts/check-task-metadata.mjs` | `|| '无'` 挪进模板；非空题集输出逐字相同（等价），空题集走「无」 | `20261222-092222-442815__…check-task-metadata.mjs.bak` | **验收绿** |
| R9-C6 | 精炼 | 裸奔 R9-L3 | `scripts/ci-aggregate.mjs`（头注释）· `scripts/assert-tool-registry-contract.mjs`（注释） | 正名：本脚本未被任何工作流调用，CI 入口是 ci.yml/nightly.yml；零行为变化 | `20261222-092316-915131__…ci-aggregate.mjs.bak`、`20261222-092322-283567__…assert-tool-registry-contract.mjs.bak` | **验收绿** |
| D4 | 人工项 | 轮 6/7/8 遗留 | `.self-upgrade/baseline.json` | 不重锚；本轮**零新增漂移**（见下） | — | 待人工 |

## 四、阶段二 · 逐张单执行（现状 → 目标 · 红 → 绿）

### R9-C1（增强 · 闸门自证接线）

**现状**：四道闸的 `--self-test` 无人调用。**目标**：自证被 CI 执行，且新闸漏接即红。

- 新文件 `server/tests/scripts/gate-self-tests.test.ts`（6 用例）：
  1. spawn `scripts/check-coverage-floor.mjs --self-test` → exit 0 + `[PASS] 覆盖率地板闸自证`；
  2. `scripts/check-file-size.mjs --self-test` → `[PASS] 行数棘轮闸自证`；
  3. `scripts/check-task-metadata.mjs --self-test` → `[PASS] self-test`；
  4. 扫描面非空（扫到 0 个 = 口径失效，不算通过）；
  5. 递归扫描 `scripts/` + `client/scripts/` 下凡含 `--self-test` 的 `.mjs`，必须与
     `SELF_TEST_GATES ∪ KNOWN_UNWIRED` **恰好相等**（新闸带自证没接线 → 红）；
  6. `KNOWN_UNWIRED` 不得腐烂：每项真的带 `--self-test` 且理由非空。
- **为什么只接 3 道而不是 4 道**：接线后立刻暴露 R9-Q4 —— `client/scripts/check-ui-static.mjs --self-test`
  会改写受跟踪的 `client/scripts/ui-static-baseline.json`（`updatedAt` 每次变）。把它接进测试等于让
  `vitest run` 每次改盘（非 hermetic）。`client/` 不在轮 9 写范围 → 记进 `KNOWN_UNWIRED` 并写明理由，
  等能在 client/scripts 把夹具基线写到 tmp 后再接（本轮已复核：改写后 `check:ui-static` 仍 PASS，
  `designTokensSha256 = c0a0c5a6…` 与当前 tokens 一致）。
- **红→绿（变异探针）**：临时把 `scripts/check-task-metadata.mjs` 的自证退出码改成 `process.exit(1)` →
  新测试 `1 failed | 5 passed`（`expected 1 to be +0`）→ 还原 → `6/6 passed`。
- 回滚点：新增文件；探针改动已还原（`20261222-091926-922323__…check-task-metadata.mjs.bak` 为还原后快照）。

### R9-C2（增强 · assert-env-docs 接线 + 自证）

**现状**：闸 exit 0 但无人跑，且唯一的「引用」是假陈述。**目标**：把闸接进自动化，并证明它能红。

- 新文件 `server/tests/scripts/assert-env-docs.test.ts`（6 用例）：
  1. 仓库实跑 `node scripts/assert-env-docs.mjs` → exit 0 且含 `OK: README env 表与 env.ts schema`；
  2-6. **迷你夹具仓库**（`mkdtemp` + 拷贝脚本 + 造 `env.ts` / `README.md` / `.gitignore`）：
     - README 缺一行 → exit 1 且 `README 环境变量表缺失: FIXTURE_ALPHA_KEY`；
     - 补齐 → exit 0（能红也要能绿）；
     - README 多写 schema 里没有的键 → exit 1 `README 环境变量表多余: FIXTURE_GHOST_KEY`；
     - `.gitignore` 里被注释掉的 `# desktop/release/` → exit 1；
     - `env.ts` 解析到 0 个键 → exit 2（口径失效不算通过）。
- 根 `package.json` 增 `"check:env-docs": "node scripts/assert-env-docs.mjs"`（人工可用，**不是**自动化执行者）。
- 结果：`6/6 passed`（同步证明闸能红能绿，不是永真闸）。

### R9-C3（修复 · rsi-tick「已完成」读数）

**现状**：`已完成 ${specFiles.length - candidateCount - rejectedCount}` → 把 3 个 `adopted` spec 反推成「已完成 32」。
**目标**：四桶显式化。

- `scripts/lib/candidate-stats.mjs` 新增 `specBucketCounts(stats)`：`{candidates, rejected, done, unknown}`，
  `unknown = total − done − rejected − candidates`（四桶和 === total）。
- `scripts/rsi-tick.mjs`：改用 `specBucketCounts`；`unknown > 0` 时按 status 拆开报；`--json` 增
  `doneSpecFiles` / `unknownSpecFiles` / `unknownByStatus`（附加字段，不改既有键）。
- **红**：新判据（写在 `server/tests/scripts/spec-buckets.test.ts`）先跑 → `3 failed | 8 passed`
  （`TypeError: specBucketCounts is not a function`）。
- **绿**：实现后 `4/4`；实测 `node scripts/rsi-tick.mjs`：
  - 修前：`待采纳候选：0（spec 文件 34，已完成 32，已作废 2）`
  - 修后：`待采纳候选：0（spec 文件 34，已完成 29，已作废 2，未判定 3（adopted 3））`
- **protected 处置**：第一版把判据加进了 `server/tests/self-upgrade/rsi-tick-candidates.test.ts`（**在 protected 清单**），
  会把 baseline 哈希改脏 → **整文件按备份字节还原（sha256 与 baseline 一致）**，判据改建非保护路径
  `server/tests/scripts/spec-buckets.test.ts`。→ 本轮 **protected 零漂移**。

### R9-C4（精炼 · mutation-probe 双阈值同读数）

`mutationScore = killedRatio`（只算一次）+ 阈值并列检查 + 文案写明同一读数；注释写清 `--min-score` 只有在
比 `--min-killed` 更严时才起作用。**等价**：`!scorePass || !ratioPass` ≡ `!(ratio ≥ score && ratio ≥ killed)`。
`node --check` 通过。

### R9-C5（修复 · check-task-metadata 死分支）

`+` 优先级高于 `||` → `|| '无'` 永不可达。修：把 `|| '无'` 挪进模板字符串。
**等价证据**：改动前后 `node scripts/check-task-metadata.mjs` 输出逐字相同
（`题数 100：Judge=27 Act=63 Memory=6 Update=4` / `账本覆盖（只报不判）：100/100` / `[PASS] …`），
`--self-test` 仍 `[PASS]`。

### R9-C6（精炼 · ci-aggregate 正名）

头注释补「本脚本没有被任何工作流调用；CI 入口是 `.github/workflows/ci.yml` / `nightly.yml`；
GATES 已与 ci.yml 分叉」；`assert-tool-registry-contract.mjs` 的「复用 ci-aggregate.mjs」改为
「ci.yml 的 server-gates 直接跑本脚本」。零行为变化。

## 五、阶段三 · 测试备注

| 文件 | 目的 | 运行 | 预期 |
|---|---|---|---|
| `server/tests/scripts/gate-self-tests.test.ts`（6） | 四道闸自证接线 + 漏闸扫描 | `cd server && node node_modules/vitest/vitest.mjs run tests/scripts` | 6/6 绿；探针破自证时 1 红 |
| `server/tests/scripts/assert-env-docs.test.ts`（6） | 闸实跑 + 迷你夹具证明能红能绿 | 同上 | 6/6 绿 |
| `server/tests/scripts/spec-buckets.test.ts`（4） | 四桶显式化（未知 status 不得反推成已完成） | 同上 | 4/4 绿（实现前 3 红） |

## 六、阶段四 · 守护门禁表（最终实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 无输出，0 错 | **0** |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server） | **Test Files 431 passed (431) / Tests 3501 passed (3501)**，202.9s（基线 428/3485，+3 文件 +16 用例） | **0** |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | `env schema 键数=83，README 表项数=83，独立读取键=1` + `OK:` | **0** |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | `PASS：架构文档已标注以代码为准（当前版本 2.78.0）` | **0** |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | `1157 个文件 / 1157 达标 / 0 越线`（基线 1154 → +3 新增测试文件） | **0** |

## 七、验收对账表

| 编号 | 所属轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R9-C1 | 轮 9 | 增强 | 空转 R9-Q1 | 三道闸 `--self-test` 接进 vitest（6 用例）+ 漏闸扫描（ui-static 记 KNOWN_UNWIRED，见 R9-Q4）；探针红→绿 | **验收绿** |
| R9-C2 | 轮 9 | 增强 | 空转 R9-Q2 | assert-env-docs 接线（6 用例，含迷你夹具能红能绿）+ 根 `check:env-docs` | **验收绿** |
| R9-C3 | 轮 9 | 修复 | 裸奔 R9-L1 | `specBucketCounts` 四桶显式化；rsi-tick 读数 32 → 29（adopted 3 单列）；3 红 → 4 绿 | **验收绿** |
| R9-C4 | 轮 9 | 精炼 | 空转 R9-Q3 | mutation-probe 双阈值同一读数去重 + 文案；等价 | **验收绿** |
| R9-C5 | 轮 9 | 修复 | 裸奔 R9-L2 | `|| '无'` 死分支挪进模板；非空输出逐字等价 | **验收绿** |
| R9-C6 | 轮 9 | 精炼 | 裸奔 R9-L3 | ci-aggregate / tool-contract 注释正名；零行为变化 | **验收绿** |
| D4 | 轮 6/7/8 遗留 | 人工项 | 基线漂移 | 不重锚；本轮 protected 零新增漂移（见下） | 待人工 |

### D4 登记（protected 漂移）

- `.self-upgrade/baseline.json` protected 624 条，哈希为**相对 `server/` 的路径**。
- 本轮**未改** `.self-upgrade/`（写范围不含）。
- 本轮最终**改动/新增**文件（`scripts/check-task-metadata.mjs`、`scripts/mutation-probe.mjs`、
  `scripts/ci-aggregate.mjs`、`scripts/assert-tool-registry-contract.mjs`、`scripts/lib/candidate-stats.mjs`、
  `scripts/rsi-tick.mjs`、根 `package.json`、`server/tests/scripts/{gate-self-tests,assert-env-docs,spec-buckets}.test.ts`）
  **均不在 protected 清单内 → 新增漂移 0 条**。
- 诊断期曾短暂编辑两个 protected 文件（`tests/config-host.test.ts`、`tests/self-upgrade/rsi-tick-candidates.test.ts`），
  已按备份字节还原并经 sha256 复核与 baseline **逐字节一致**（`2bbc9826…` / `cf25a69a…`）→ 不新增漂移。
- 既有待人工项仍在：`post-sync-verify.unit.test.ts` / `post-sync-verify.e2e.test.ts` 的哈希漂移未重锚。

## 八、剩余风险

0. **R9-Q4（新发现·登记不修·需人工）**：`client/scripts/check-ui-static.mjs --self-test` 有写盘副作用
   （改写受跟踪的 `client/scripts/ui-static-baseline.json`，并先把哈希写成 `deadbeef`）。
   本机副作用后果：该文件 `updatedAt` 被刷成 `2026-12-22T01:45:52.783Z`（`designTokensSha256 = c0a0c5a6…`
   未变，`check:ui-static` 仍 PASS）。**无备份可回填原 `updatedAt`** → 请人工确认接受该时间戳。
   根治需要改 `client/scripts/`（写范围外）：把夹具基线写到 `mkdtemp` 目录，`finally` 不再写真实基线。
1. **D4（人工）**：`post-sync-verify.{unit,e2e}.test.ts` 哈希漂移仍未重锚；本轮未新增。
2. **`.github/workflows/ci.yml` 不在写范围**：`assert-env-docs` 目前只能经 `server/tests` 间接进 CI
   （`npm run test:unit` → 接线测试 → 真跑闸）。若要在 CI 里作为**独立**门禁步骤，需人工在 `ci.yml` 的 `static`
   加一行 `node scripts/assert-env-docs.mjs`（本文件 `check:env-docs` 已备好命令）。
3. **`check-manual-drift.mjs` 仍无任何入口**（未立单）：本轮只扫了 `--self-test` 家族与 assert-env-docs；
   `scripts/check-manual-drift.mjs`、`scripts/check-a12-candidate.mjs`、`scripts/smoke-server-bundle.mjs`、
   `scripts/release-manifest.mjs` 等同样 0 引用的脚本是否该接线/删除，需人工定夺（可能属别条产品线）。
4. **`ci-aggregate.mjs` 与 ci.yml 分叉**：本轮只正名，未消除分叉；要么废弃该脚本，要么补一条
   「聚合器门禁清单 ⊆ ci.yml」的漂移闸（需读 `.github/`，写范围外）。
5. **rsi-tick 的 `adopted` 语义**：本轮把 3 道 `adopted` spec 归入「未判定（adopted 3）」，只报数不猜语义；
   若产品上 adopted 应等价于 done，需另立单在 `computeCandidateStats` 里显式建桶（会动到既有判据口径）。
6. **自证测试的成本**：`gate-self-tests` / `assert-env-docs` 每次 vitest 会 spawn 5–6 个子进程（约 0.4–0.6s/文件），
   可接受；若未来自证变重，需考虑并入独立的 `test:gates` 套件而非 unit。
7. **EOL**：`edit_file` 会把文件整体转 CRLF；本轮已统一归一化回 LF 并复跑全量（431/3501 绿），后续轮次同样需要归一化。
