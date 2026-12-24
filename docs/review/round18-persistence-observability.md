# 轮 18 · 持久化底座 / 观测写入 / 启动配置 / 死模块（诊断 → 立项 → 执行 → 验收 · 全闭合）

> 轮次：18（2026-12-22）· 模式：混合（诊断 → 修复 / 增强 / 精炼）
> 指令：「从 v2 协议全文自主执行完整闭环；优先处理悬置项（P-01..P-22 已由轮 15/16 全部结算）；可从尚未被轮 1-17 深度处理的区域继续找真实问题。」
> 靶区（自主确定）：`server/src/repositories/{db,schema-migrations,trace.repository}.ts` +
> `server/src/services/observability/trace.service.ts` + `server/src/config/scheduler-config.ts` +
> `server/src/services/maintenance/db-maintenance.service.ts` + 死模块 `server/src/services/model-detector.service.ts` + 对应判据。
> 选靶依据：轮 1-17 已深度覆盖 rsi / judge / 审批链 / agent / post-sync-verify / scripts 闸门 / proactive / utils /
> governance / memory / artifacts / routes 异步壳 / middlewares；**持久化底座（db / schema-migrations / trace.repository）
> 与启动配置（scheduler-config env→DB 迁移）从未作为靶区**；全仓扫描（零引用扫描器）发现 `model-detector.service.ts`
> 是唯一 0 引用 src 文件（391 行）。未改任何 protected 文件（14 个改动文件逐一对 `.self-upgrade/baseline.json` 624 条
> protected 核对 = 0 命中）；未写 `.self-upgrade/`。

---

## 阶段一 · 诊断双清单（方向一 × 方向二 互审）

### 方向一（外循环：以代码逻辑审代码质量 → 抓空转 / 假绿）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R18-Q1 | 高 | `src/repositories/trace.repository.ts`（appendSpan）+ `src/services/observability/trace.service.ts`（recordSpan） | `appendSpan`（注释自述「原子追加：seq 在同一条 INSERT 里现算 MAX(seq)+1，同事务回读 COUNT(*) 修正 span_count」）**全仓 0 调用**（grep：仅自身定义 + 注释）；`recordSpan` 仍走 `trace.span_count + 1` + `insertSpan` + `setSpanCount`。schema 020 注释也宣称「配合仓储层 appendSpan 的原子 seq 分配」—— 实际未接线 | 假接线：写了一条「防并发/防漂移」的路径却无人走；`recordSpan` 的 invariant 仍依赖可漂移的缓存计数 | C1 接线 recordSpan → appendSpan；C8 删 `insertSpan` |
| R18-Q2 | 高 | `src/repositories/schema-migrations.ts`（applyTraceSpanSeqUnique） | 迁移 020（去重 renumber + UNIQUE 索引 + 版本记账）**0 判据**（grep：src 3 命中 / tests 0 命中）；现有 `tests/trace.service.test.ts` 只 `db.exec(SCHEMA_SQL)` 不跑 `applyMigrations` → `uq_agent_trace_spans_trace_seq` 在判据面恒不存在 | 去重 renumber 改坏（首行被重编号 / next 算错 / 索引未建）无任何红；重复 seq 回放错序可重新发生 | C2 新建判据（去重 / 索引 / 版本 / 幂等 / 多 trace） |
| R18-Q3 | 中 | `src/config/scheduler-config.ts`（migrateSchedulerConfig） | D3 env→DB 迁移 + DB 真相源 + interval 夹逼 **0 判据**（grep tests 0 命中） | 「DB 为真相源」写反（env 每次覆盖 DB）、夹逼失效（interval 1s）、坏 JSON 不自愈 —— 全无红 | C3 新建判据 |
| R18-Q4 | 中 | `src/repositories/db.ts`（normalize + transaction） | `transaction` 的嵌套 SAVEPOINT / 嵌套回滚 / 外层回滚 / async 守卫 / depth 复位 **0 直接判据**（仅 2 处间接通过用例）；`normalize()` 是恒等函数（三分支两条同值，伪归一） | 嵌套回滚写错（如 `ROLLBACK TO` 写反）静默破坏外层事务语义；空转抽象让人以为「参数被归一过」 | C4 判据 + C6 删 normalize |
| R18-Q5 | 中 | `src/services/maintenance/db-maintenance.service.ts`（start/stop） | `start()` 的 60s `initial` setTimeout 未存字段；`stop()` 只清 interval → **stop 后 60s 仍会跑一次 runOnce**；start→stop→start 残留旧 initial（实测 fake timers 红 2 条）；现有 `tests/db-maintenance.test.ts`（protected）只测 runOnce | 停服后仍执行维护（含删除类操作）；重启场景重复定时 | C5 修复 + 新判据文件 |
| R18-Q6 | 高 | `src/services/model-detector.service.ts`（391 行） | 全仓 0 引用（零引用扫描：唯一零引用 src 文件；`ModelDetector`/`modelDetector` 字样只在自身出现）；`DEFAULT_EOL_RULES` 有 8 条重复规则（历史评审 P3）；它在 `scripts/file-size-baseline.json` 还有一条豁免（ceiling 391） | 391 行死代码 + 重复数据；任何改动都无判据；读者以为模型 EOL 探测走这条（实际走 model-sync + provider-model） | C7 删除死模块 + 同步棘轮清单 |

### 方向二（内循环：以代码质量审代码逻辑 → 抓裸奔）

| 编号 | 严重度 | 位置 | 现象（实测） | 风险 | 修复方向 |
|---|---|---|---|---|---|
| R18-L1 | 高 | `trace.service.ts`（recordSpan） | seq 由 `trace.span_count + 1` 分配。**实测两条漂移路径**：① 有 UNIQUE 索引（真实部署，applyMigrations 020）时，span_count 与真实行数漂移 → 新 span 算出已占用的 seq → INSERT 抛 → 被 catch 吞 → `recordSpan` 返回 **null**（span 静默丢失，span_count 永不修复）；② 无索引（纯 SCHEMA_SQL）→ 重复 seq 静默写入（回放顺序乱，span_count=1 而行数=2） | ① 静默丢观测；② 回放错序 | C1（appendSpan：MAX(seq)+1 + COUNT(*) 回写） |
| R18-L2 | 中 | `db-maintenance.service.ts` | 同 Q5：stop 不彻底（initial timer 不外露） | 停服后仍执行删除类维护 | C5 |
| R18-L3 | 低 | `scheduler-config.ts` | `RSI_SCHEDULER_ENABLED !== 'false'` 与 app.ts 同款（house style：ROUTINE_SCHEDULER_ENABLED / STALE_RUN_SWEEPER_ENABLED 一致）；无条件把夹逼后的 interval 写回 `process.env.RSI_SCHEDULER_INTERVAL_MS`（含默认值） | 与同仓惯例一致；写回 env 是「透传给调度器/子进程」的设计 | 裁决=接受现状（C3 判据钉住口径） |
| R18-L4 | 低 | `schema-migrations.ts` | 去重 renumber 无事务包裹（逐句 autocommit）；中途崩溃留部分 renumber | 重跑幂等可收敛（C2 判据钉住幂等） | 裁决=接受现状（幂等收敛） |
| R18-L5 | 低 | `db.ts`（transaction async 守卫） | 只拦 `instanceof Promise`；thenable 不拦；已开跑的 promise 未被取消 | 当前 0 调用点返回 thenable | 裁决=接受现状（登记） |

### 咬合对账（质量空转 ↔ 逻辑裸奔 互喂）

| 咬合 | 说明 |
|---|---|
| Q1 ↔ L1 | appendSpan 0 调用（空转）↔ recordSpan 依赖可漂移 span_count（裸奔）→ C1 一张单同时收敛：判据先在漂移场景取红（返回 null），接线后自愈绿；C8 删掉迁移后 0 调用的 insertSpan |
| Q2 ↔ L1/L4 | 迁移 020 0 判据（空转）↔ 去重语义/幂等无锁（裸奔）→ C2 六条判据 + 变异探针 |
| Q3 ↔ L3 | scheduler-config 0 判据（空转）↔ 环境解析口径（裸奔）→ C3 七条判据把「DB 真相源 / 夹逼 / 非法 env / 坏 JSON 自愈 / 旧库无表」钉死 |
| Q4 ↔ Q6 | db.transaction 0 判据 + normalize 恒等（空转）↔ 嵌套回滚语义未锁（裸奔）→ C4 六条判据 + C6 精炼 |
| Q5 ↔ L2 | start/stop 0 判据（空转）↔ stop 不清 initial timer（裸奔）→ C5 先以 fake timers 取红（2 failed）→ 修 → 绿 |

### 三问（判据 / 闸门 / 账本）

| 项 | 判据 | 闸门 | 账本 |
|---|---|---|---|
| R18-C1 | `tests/trace-append-span.test.ts`（3 用例，漂移自愈红→绿） | `appendSpan` 单一路径（`insertSpan` 已删） | `agent_trace_spans` + `span_count` 自愈 |
| R18-C2 | `tests/migration-trace-span-seq.test.ts`（6 用例 + 变异探针） | 迁移 020 去重 + UNIQUE 索引 | `schema_migrations` version 20 |
| R18-C3 | `tests/scheduler-config-migration.test.ts`（7 用例 + 变异探针） | `migrateSchedulerConfig` env→DB 语义 | `scheduler_config` 行 |
| R18-C4 | `tests/db-transaction-contract.test.ts`（6 用例 + 变异探针） | `db.transaction` SAVEPOINT 契约 | 无（事务语义） |
| R18-C5 | `tests/db-maintenance-timer.test.ts`（5 用例，红→绿） | `start/stop` 定时器生命周期 | 无 |
| R18-C6 | C4 判据 + 全量回归（零行为变化） | — | — |
| R18-C7 | 全仓扫描 0 引用 + tsc + 全量 + 行数棘轮 | `scripts/file-size-baseline.json` 同步（否则棘轮孤儿判红） | — |
| R18-C8 | `grep insertSpan` 0 命中（仅注释引用）+ 全量回归 | — | — |

### 变更单表（阶段一立项）

| 编号 | 类型 | 来源 | 位置 | 现状 → 目标 | 验收判据（可测） | 回滚点 |
|---|---|---|---|---|---|---|
| R18-C1 | 修复 | 空转 R18-Q1 / 裸奔 R18-L1 | `src/services/observability/trace.service.ts`（recordSpan）+ `tests/trace-append-span.test.ts`（新） | `trace.span_count + 1` + `insertSpan` + `setSpanCount` → `repo.appendSpan`（`MAX(seq)+1` + `COUNT(*)` 回写） | 新判据先红（1 failed：漂移场景 recordSpan 返回 null）；改后 3/3 绿（seq=3、span_count=3、行 3 条）；protected `trace.service.test.ts` 25/25 绿 | 写前 `.bak`（codelens-run/backups/）+ 本文件 |
| R18-C2 | 增强 | 空转 R18-Q2 / 裸奔 R18-L4 | `tests/migration-trace-span-seq.test.ts`（新） | 迁移 020 0 判据 → 6 条：首行保序 / renumber 到 MAX 之上不删行 / UNIQUE 索引生效 / version 20 记账 / 二次执行幂等 / 无重复 no-op / 多 trace 独立 | 判据对现状 6/6 绿 → 变异探针（`OFFSET 1`→`OFFSET 0`）→ 3 failed → 还原 → 6/6 | 新增文件 |
| R18-C3 | 增强 | 空转 R18-Q3 / 裸奔 R18-L3 | `tests/scheduler-config-migration.test.ts`（新） | env→DB 迁移 0 判据 → 7 条（首启 env 种子写库 / DB 真相源 / interval 夹逼+env 透传 / 非法 env 忽略 / enabled 口径 / 坏 JSON 自愈 / 旧库无表不抛） | 判据对现状 7/7 绿 → 变异探针（`if (persisted)`→`if (false && persisted)`）→ 1 failed → 还原 → 7/7 | 新增文件 |
| R18-C4 | 增强 | 空转 R18-Q4 | `tests/db-transaction-contract.test.ts`（新） | 事务契约 0 直接判据 → 6 条（返回值 / 抛错回滚保原错 / 嵌套内抛只回滚内层 + depth 复位 / 外层抛全回滚 / async 守卫 + 回滚 / 嵌套返回内层值） | 判据对现状 6/6 绿 → 变异探针（`ROLLBACK TO ${savepoint}`→`ROLLBACK`）→ 1 failed（cannot rollback）→ 还原 → 6/6 | 新增文件 |
| R18-C5 | 修复 | 空转 R18-Q5 / 裸奔 R18-L2 | `src/services/maintenance/db-maintenance.service.ts` + `tests/db-maintenance-timer.test.ts`（新） | `stop()` 不清 60s initial timeout → 存 `initialTimer` 字段并在 stop 清掉（回调自清） | 先写红：start→stop→advance 120s 仍调 runOnce（红）+ start→stop→start 跑 2 次（红）= **2 failed \| 3 passed** → 修 → **5/5 绿**；protected `db-maintenance.test.ts` 2/2 绿 | 写前 `.bak` |
| R18-C6 | 精炼 | 空转 R18-Q4 | `src/repositories/db.ts`（normalize） | `normalize()` 恒等函数 → 删除；三分支直接看 `params` | 零行为变化（等价理由：类型契约 `SqlParams \| undefined` 上 `normalize(p) === p`、`undefined → undefined`）；C4 判据 + 全量绿 | 写前 `.bak` |
| R18-C7 | 精炼 | 空转 R18-Q6 | `src/services/model-detector.service.ts`（删）+ `scripts/file-size-baseline.json` | 391 行 0 引用死模块 → 删除；行数棘轮清单同步删条目（ceiling 391，删后豁免 93→92） | 全仓扫描 0 引用；tsc 0；全量 459/3767 绿；`check-file-size` 1185/1185 达标/0 越线（无孤儿） | 写前 `.bak`（完整原文）+ 本文件 |
| R18-C8 | 精炼 | 空转 R18-Q1 | `src/repositories/trace.repository.ts` | C1 后 `insertSpan` 0 调用 → 删除；头注/appendSpan 注释去掉「可逐步迁移」并与真实单一路径对齐 | `grep insertSpan` 仅剩注释 1 处（说明已删）；tsc 0；全量绿 | 写前 `.bak` |

> 说明：一张单只做一件事；C1/C5 是「行为修复」（红由新判据首跑给出），C2/C3/C4 是「判据补位」（行为已正确，红由变异探针给出），C6/C7/C8 是「零行为变化精炼」（由 C4 判据 / 全量 / 棘轮 / 扫描保绿）。

---

## 阶段二 · 执行（逐张单红→绿 · 实跑，全部闭合）

| 单 | 类型 | 红（改前 / 探针） | 实现（关键改动） | 绿（改后） |
|---|---|---|---|---|
| R18-C1 | 修复 | `trace-append-span` 首跑 **1 failed \| 2 passed**：`expected null not to be null`（span_count 漂移 0 后 recordSpan 撞 UNIQUE → catch 吞成 null） | `recordSpan` 的 `insertSpan + setSpanCount + trace.span_count+1` → `repo.appendSpan`（`MAX(seq)+1`、`COUNT(*)` 回写）；注释改为真实不变式 | **3/3 绿**；protected `trace.service.test.ts` 25/25、`observability-endpoints.test.ts` 10/10 绿 |
| R18-C2 | 增强 | 首跑 6/6 绿（行为已正确）；变异探针（`OFFSET 1`→`OFFSET 0`）→ **3 failed \| 3 passed**（首行被重编号：`expected 3 to be 1`）→ 还原（逐字节一致）→ 6/6 | `tests/migration-trace-span-seq.test.ts` 6 条判据（去重保序 / 索引 / 版本 / 幂等 / no-op / 多 trace） | **6/6 绿** |
| R18-C3 | 增强 | 首跑 7/7 绿；变异探针（`if (persisted)`→`if (false && persisted)`）→ **1 failed \| 6 passed**（`expected 99 to be 5`，DB 不再为真相源）→ 还原（逐字节一致）→ 7/7 | `tests/scheduler-config-migration.test.ts` 7 条判据（env 种子 / DB 真相源 / interval 夹逼 + env 透传 / 非法 env / enabled 口径 / 坏 JSON 自愈 / 无表旧库不抛） | **7/7 绿** |
| R18-C4 | 增强 | 首跑 6/6 绿；变异探针（`ROLLBACK TO ${savepoint}`→`ROLLBACK`）→ **1 failed \| 5 passed**（`cannot rollback - no transaction is active`）→ 还原 → 6/6 | `tests/db-transaction-contract.test.ts` 6 条判据（返回值 / 抛错回滚 / 嵌套内抛 + depth 复位 / 外层抛全回滚 / async 守卫 / 嵌套返回值） | **6/6 绿** |
| R18-C5 | 修复 | `db-maintenance-timer` 首跑 **2 failed \| 3 passed**：stop 后 60s 仍调 runOnce（1 次）；start→stop→start 60s 跑 2 次 | `initialTimer` 字段 + 回调自清 + `stop()` clearTimeout | **5/5 绿**；protected `db-maintenance.test.ts` 2/2 绿 |
| R18-C6 | 精炼 | 零行为变化（纯删除恒等函数）；由 C4 判据 + 全量回归保绿 | `db.ts` 删 `normalize()`，run/get/all 三分支直接看 `params`（注释写明等价理由） | tsc 0；全量 459/3767 绿 |
| R18-C7 | 精炼 | 全仓扫描 0 引用（`ModelDetector`/`modelDetector`/`model-detector` 在 src+tests 0 命中）；文件删除后 `check-file-size` 若清单未同步会判孤儿红 → 已同步删条目 | 删除 `src/services/model-detector.service.ts`（391 行）；`scripts/file-size-baseline.json` 删 `model-detector` 条目（ceiling 391） | 全量 459/3767 绿；`check-file-size` 1185/1185 达标 / 0 越线 / 豁免 92 |
| R18-C8 | 精炼 | C1 后 `insertSpan` 0 调用；删除后全量保绿 | 删 `TraceRepository.insertSpan`；头注改写为「span 唯一写入路径 = appendSpan」；appendSpan 注释去掉「可逐步迁移」 | 全仓 `insertSpan` 仅剩注释 1 处；tsc 0；全量绿 |

### 文件 / 备份 / 清理

- 源码改动（6）：`server/src/services/observability/trace.service.ts`、`server/src/repositories/trace.repository.ts`、
  `server/src/repositories/db.ts`、`server/src/repositories/schema-migrations.ts`（仅探针→还原，逐字节一致）、
  `server/src/config/scheduler-config.ts`（仅探针→还原，逐字节一致）、`server/src/services/maintenance/db-maintenance.service.ts`。
- 删除（1）：`server/src/services/model-detector.service.ts`（391 行）。
- 脚本（1）：`scripts/file-size-baseline.json`（删 model-detector 条目）。
- 判据（5 新）：`tests/trace-append-span.test.ts`(3)、`tests/migration-trace-span-seq.test.ts`(6)、
  `tests/scheduler-config-migration.test.ts`(7)、`tests/db-transaction-contract.test.ts`(6)、`tests/db-maintenance-timer.test.ts`(5)。
- 文档（2）：`docs/review/round18-persistence-observability.md`（本文件）、`docs/review/round18-vitest.json`（摘要；raw 已删）。
- 全部改动归一回 LF（edit_file 落盘曾带 CRLF → 统一 `\r\n`→`\n` 后再跑全量门禁）。
- 临时脚本/探针测试清零（`_scan18/_coverage18/_dead18/_dead18b/_rm18/_clean18/_sum18/_verify18/_verify18b/_eol18/_final18.cjs`、
  `tests/_probe18.test.ts`、`tests/_probe18b.test.ts` 全部删除；`server/scripts` 无 `_*18*` 残留）。
- 未改任何 protected 文件：14 个改动文件逐一对 `.self-upgrade/baseline.json` 624 条核对 = **0 命中**。

---

## 阶段三 · 测试备注

| 判据 | 位置 | 目的 | 运行方式（cwd=server） | 预期 |
|---|---|---|---|---|
| R18-C1 3 条 | `tests/trace-append-span.test.ts`（新） | span_count 漂移自愈（MAX(seq)+1 + COUNT(*)）、正常路径回归、外层事务回滚 | `node node_modules/vitest/vitest.mjs run tests/trace-append-span.test.ts` | 3/3 |
| R18-C2 6 条 | `tests/migration-trace-span-seq.test.ts`（新） | 迁移 020 去重保序 / UNIQUE 索引 / 版本 20 / 幂等 / no-op / 多 trace 独立 | `… run tests/migration-trace-span-seq.test.ts` | 6/6 |
| R18-C3 7 条 | `tests/scheduler-config-migration.test.ts`（新） | env→DB 迁移 / DB 真相源 / interval 夹逼 / 非法 env / enabled 口径 / 坏 JSON 自愈 / 无表旧库 | `… run tests/scheduler-config-migration.test.ts` | 7/7 |
| R18-C4 6 条 | `tests/db-transaction-contract.test.ts`（新） | 返回值 / 抛错回滚 / 嵌套回滚 + depth 复位 / 外层全回滚 / async 守卫 / 内层返回值 | `… run tests/db-transaction-contract.test.ts` | 6/6 |
| R18-C5 5 条 | `tests/db-maintenance-timer.test.ts`（新） | 60s 首轮 + 间隔 / stop 取消 initial / 重复 start 幂等 / stop→start 不残留 / hours≤0 不启动 | `… run tests/db-maintenance-timer.test.ts` | 5/5 |
| 关联回归（protected 未改） | `tests/trace.service.test.ts`(25)、`tests/observability-endpoints.test.ts`(10)、`tests/db-maintenance.test.ts`(2) | recordSpan/轨迹端点/维护 runOnce 不回归 | 同上 | 全绿 |

- 变异探针 3 次（C2 `OFFSET`、C3 `if (persisted)`、C4 `ROLLBACK TO`），均实跑取红并逐字节还原（还原后 hash 与写前备份一致）。
- 首跑红基线 2 次（C1、C5）。
- 全量：`node node_modules/vitest/vitest.mjs run --reporter json --outputFile ../docs/review/round18-vitest.raw.json`
  → **459 文件 / 3767 用例全绿**（1423/1423 suites；failed=0，pending=0）。基线（轮 17）：454 / 3740 → +5 文件、+27 用例。

---

## 阶段四 · 验收对账表（本轮 8 张单）

| 编号 | 轮次 | 类型 | 来源 | 处理 | 验收状态 |
|---|---|---|---|---|---|
| R18-C1 | 18 | 修复 | 空转 R18-Q1 / 裸奔 R18-L1 | recordSpan 接线 appendSpan（MAX(seq)+1 + COUNT(*) 自愈） | 验收绿 |
| R18-C2 | 18 | 增强 | 空转 R18-Q2 / 裸奔 R18-L4 | 迁移 020 判据（6 条）+ 变异探针 | 验收绿 |
| R18-C3 | 18 | 增强 | 空转 R18-Q3 / 裸奔 R18-L3 | scheduler-config env→DB 迁移判据（7 条）+ 变异探针 | 验收绿 |
| R18-C4 | 18 | 增强 | 空转 R18-Q4 | db.transaction 契约判据（6 条）+ 变异探针 | 验收绿 |
| R18-C5 | 18 | 修复 | 空转 R18-Q5 / 裸奔 R18-L2 | stop() 取消 60s initial timer（+5 条判据） | 验收绿 |
| R18-C6 | 18 | 精炼 | 空转 R18-Q4 | 删 db.ts 恒等 normalize()（零行为变化） | 验收绿 |
| R18-C7 | 18 | 精炼 | 空转 R18-Q6 | 删死模块 model-detector.service.ts（391 行）+ 同步棘轮清单 | 验收绿 |
| R18-C8 | 18 | 精炼 | 空转 R18-Q1 | 删 insertSpan（C1 后 0 调用）+ 注释对齐 | 验收绿 |

---

## 守护门禁（独立复验 · 实跑）

| 门禁 | 命令 | 结果 | exit |
|---|---|---|---|
| typecheck | `node node_modules/typescript/bin/tsc --noEmit`（cwd=server） | 0 错 | 0 |
| 全量测试 | `node node_modules/vitest/vitest.mjs run`（cwd=server） | **459 文件 / 3767 用例全绿**（1423/1423 suites；基线 454/3740；+5 文件 +27 用例；failed=0，pending=0） | 0 |
| env 文档闸 | `node scripts/assert-env-docs.mjs`（根） | 83=83，独立读取键=1 OK | 0 |
| 架构漂移 | `node scripts/check-arch-drift.mjs`（根） | PASS（2.78.0） | 0 |
| 行数棘轮 | `node scripts/check-file-size.mjs`（根） | 1185 文件 / 1185 达标 / 0 越线（上限 300；存量豁免 92 件；轮 17 为 1181/93 → +5 判据 -1 死模块，棘轮清单同步删条目、无孤儿） | 0 |
| D4 漂移 | `.self-upgrade/baseline.json`（624 protected；sha256，CRLF→LF） | 5 条既有漂移（与轮 15/16/17 相同，未新增）/ 0 缺失；本轮 14 个改动文件逐一核对 **0 命中 protected** | — |

---

## D4 重锚提案（模型只提案，guardian 执行）

1. **5 条既有漂移**（轮 1-8 既有，本轮未触碰）：`tests/post-sync-verify.e2e.test.ts`、`tests/post-sync-verify.unit.test.ts`、
   `src/services/judge/eval-rate.ts`、`src/services/judge/tool-discipline.ts`、`src/services/rsi/iteration-gate.ts`
   —— 同轮 16/17 提案，待 guardian 逐条确认后重锚。
2. **新增 tests/ 判据文件纳入 baseline**：轮 16 的 53 份 added + 轮 17 的 5 份 + 本轮 5 份
   （`trace-append-span`、`migration-trace-span-seq`、`scheduler-config-migration`、`db-transaction-contract`、`db-maintenance-timer`）
   —— 提案 guardian 以 `node .self-upgrade/guardian.mjs --baseline` 纳入（新文件纳入属加固尺子）。
3. **本轮删除文件**：`server/src/services/model-detector.service.ts`（不在 protected；`scripts/review/review-baseline.json`
   里 6 处按文件计数条目随之失效 —— 跨源审查棘轮是「只许下降」口径，`n=0 < b` 不触发退化，无需改基线；
   人工 `--update-baseline` 时可自然清除）。
4. 本轮改动文件命中 protected 的清单：**空**（无需还原）。

---

## 收口与剩余风险

- **收口结论**：轮 18 落地 8 张变更单（2 修复 + 3 增强 + 3 精炼），把「持久化底座 / 观测写入 / 启动配置 / 死模块」四个
  从未作为靶区的面收敛到「有判据可红、有闸可守」：recordSpan 从「读可漂移缓存计数」改为「appendSpan 原子 MAX(seq)+1 +
  COUNT(*) 自愈」（实测修复漂移下 span 静默丢失）；迁移 020、scheduler-config env→DB 迁移、db.transaction SAVEPOINT 契约
  从 0 判据变为 6/7/6 条判据并由 3 次变异探针证明非恒真；db-maintenance stop() 不再遗留 60s 定时炸弹；删除 391 行
  0 引用死模块并同步行数棘轮清单；删掉恒等 normalize() 与 C1 后 0 调用的 insertSpan（写入路径收敛为唯一一条）。
  全量 459 文件 / 3767 用例、typecheck、env 闸、arch-drift、棘轮 1185/1185 全绿；D4 零新增漂移（0 protected 命中）。
- **剩余风险**：
  1. **D4（人工）**：5 条既有漂移未重锚；63 份 added 判据文件（含本轮 5 份）待 guardian `--baseline` 纳入；提案见上。
  2. **R18-L3 口径（接受现状）**：`RSI_SCHEDULER_ENABLED` 只认字面 `false` 关闭（`0`/`no` 都被当启用）—— 与 app.ts 的
     `ROUTINE_SCHEDULER_ENABLED` / `STALE_RUN_SWEEPER_ENABLED` 同款 house style；C3 判据已把口径钉住，若产品要统一
     `parseBool`（1/true/yes/on）需改三处 env 解析 → 另立契约变更单。
  3. **R18-L4（接受现状）**：迁移 020 去重段无事务包裹（逐句 autocommit，中途崩溃靠重跑幂等收敛）；C2 已钉幂等。
  4. **R18-L5（接受现状）**：`db.transaction` async 守卫只拦 `Promise` 实例（thenable 不拦、已开跑的 promise 不取消）；
     当前 0 调用点返回 thenable。
  5. **C1 行为收紧（有意）**：`recordSpan` 的 seq 来源从 `span_count+1` 改为 `MAX(seq)+1`。当 `span_count` 与实际行数
     不一致时（历史漂移），旧路径要么撞 UNIQUE 返回 null、要么写重复 seq；新路径会给 MAX+1 并修正 `span_count`。
     对「span_count 与行数恒等」的正常库逐字节等价（protected `trace.service.test.ts` 25/25 绿为证）。
  6. **C7 删除面**：`model-detector.service.ts` 的导出（`ModelDetector` / `modelDetector` / `ProbeConfig` /
     `ProviderProbeConfig` / `ModelDetectorConfig`）在全仓（server/src、server/tests、client/src、scripts、docs）0 引用
     —— 若存在仓外调用方会 import 失败；该模块自轮 1 前即已死（历史日志只把它当遗留 .bak 事件提过）。
  7. **`scripts/review/review-baseline.json`** 仍有 6 处 model-detector 条目（跨源审查棘轮只许下降，n=0 不触发退化；
     未手改基线，留待人工 `--update-baseline` 时清除）。
  8. **EOL**：本轮 edit_file 落盘曾把 LF 改为 CRLF（13 个改动文件）→ 统一归一回 LF 后再跑全量门禁（上述门禁数字均为
     LF 归一后的复跑结果）；schema-migrations.ts / scheduler-config.ts 的探针还原后与写前备份 sha256 逐字节一致。
  9. **日志落盘**：`RSI-REVIEW-LOG-NEW.md` 不在写范围 → 本轮记录在 `docs/review/round18-persistence-observability.md`
     （本文件）；全量汇总计数在 `docs/review/round18-vitest.json`（raw 1.4MB 已删，避免大文件入库）。
