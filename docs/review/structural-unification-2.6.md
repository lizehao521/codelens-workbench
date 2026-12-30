# 批次 2.6「结构归一」交付说明（F-14 五项 · M2 异结构进化团队）

> 交付时点：2026-12-30（批次 2.5 提交 `52f30fd` + 基线重锚 `3a2a3ab` 之后）。
> 基线 commit：开工时 HEAD = `3a2a3ab`；本文测试与扫描读数均为合并后最终工作树实测（含修复轮闭环后结果）。
> 执行模式：M2 异结构进化团队——两个互斥文件所有权的实施代理并行 → resume 原代理交叉只读互审 → resume 原代理修复 → lead 独立等价性复核、集成测试、账本同步与精准基线重锚。全程未放宽任何 D4 判据。

## 1. F-14 五项落地对照

| 报告项 | 落地内容 | 关键文件 | 验证判据 |
|---|---|---|---|
| 1. 仓储收口到 `repositories/` | `services/memory/` 下 6 个仓储（approval / message / provider-capability / session / tool-call / tool-result）实现迁入 `server/src/repositories/*.repository.ts`；旧路径保留纯 re-export 兼容 shim；生产白名单 19 处 import 改指新路径（controller 6 + `plan-wiring` + `services/agent` 5 + `recovery.service` + `markdown-export` + `session-access` 类型 import + `proactive-runner` + `proactive-wiring` + `tools/executor`） | `server/src/repositories/{approval,message,provider-capability,session,tool-call,tool-result}.repository.ts`；6 个同名旧路径 shim | `server/tests/repository-consolidation.test.ts`（7 例） |
| 2. 迁移收敛到 `repositories/migrations/00x_*.ts` 顺序数组执行 + 启动打印实际应用版本 | 22 个版本迁移 + `types.ts` + `index.ts` 共 24 文件落 `migrations/`；`MIGRATIONS: readonly MigrationStep[]` 顺序数组；runner 纯遍历汇总 `applied`；删除 `schema-migration-steps-a.ts` / `-b.ts`；`reportAppliedMigrations` 在 `runtime.ts` 的 `bootstrapSchema` 事务提交后输出 `db_migrations_applied` 结构化单行 JSON 日志 | `server/src/repositories/migrations/`；`schema-migration-runner.ts`；`db-bootstrap.ts`；`runtime.ts` | `server/tests/migrations-consolidation.test.ts`（8 例）；`schema-split-equivalence.test.ts` |
| 3. 列命名统一 snake_case | `routines`（5 列）与 `work_proposals`（2 列）新库 `SCHEMA_SQL` DDL 直接建 snake_case 物理列；迁移 `023` 对老库 camelCase 列幂等 `ALTER TABLE ... RENAME COLUMN` 并写 `version=23` 账本；仓储 SQL 物理列全改 snake_case 并用 `AS` 别名保持 TS 接口字段与 HTTP JSON 响应 camelCase 不变 | `proactive-schema.ts`；`migrations/023_proactive_snake_case.ts`；`routine.repository.ts`；`work-proposal.repository.ts` | `migrations-consolidation.test.ts`；`proactive-routines.test.ts`（15 例）；`proactive-routines-routes.test.ts`（11 例） |
| 4. 合并重复索引 | `schema-ddl-extra.ts` 去掉 `` ` + `` 拼接与重复的 `idx_policy_rsi_runs_judge`（模板内仅保留 1 处），拆开一行两条 `CREATE INDEX`；`SCHEMA_SQL` 共 45 条 `CREATE (?:UNIQUE )? INDEX IF NOT EXISTS` 语句、名称零重复，表数仍为 35 | `schema-ddl-extra.ts`；`proactive-schema.ts`（主动面 2 条索引移出模板，由 `ensureProactiveIndexes` 自适应建） | `migrations-consolidation.test.ts` 索引计数断言；`schema-split-equivalence.test.ts` |
| 5. `/rsi` 重合路径合并 | 删除 `rsi-apply.routes.ts` 内联重复注册的 `GET /proposals/:id` 及本地 `storeProposalArtifact`，保留 `POST /apply-patch`、`POST /verify` 并 re-export `storeProposalArtifact`；`GET /proposals/:id` 唯一归属 `rsi-proposals.routes.ts` → `rsi-proposals.controller.ts#getProposal`；`getProposal` 统一 `PROPOSAL_ID_RE = /^[A-Za-z0-9_-]{1,128}$/` 严格校验，非法 id 返回 400 `VALIDATION_ERROR`，不存在返回 404 `NOT_FOUND`（状态码与报文与 HEAD 实际生效的内联 handler 完全一致，同时消除原 controller 未加正则时的目录穿越隐患） | `rsi-apply.routes.ts`；`rsi-proposals.routes.ts`；`rsi-proposals.controller.ts` | `server/tests/rsi-route-merge.test.ts`（8 例） |

## 2. 兼容边界与有意保留的契约（非漏改）

1. **6 个旧路径 shim 必须保留，且不能用 `export *`**：
   - `kernel-centricity.test.ts` C1 闸 2 的 Memory 维度硬编码含 `src/services/memory/message.repository.ts` 并用 `existsSync` 断言，删文件即红；
   - `src/services/judge/judge.service.ts`（protected 前缀）、`session-search.ts`、`session-recovery.ts` 与多个测试文件仍走旧 import；
   - `scan-capabilities.mjs` 的 `deadExports` 正则只匹配 `export function/const/class` 声明，显式 `export { XxxRepository }` + `export type { ... }` 既不含 `class` 实现（满足形态约束），又让原声明文件在生产 import 图中保有文本引用，不触发 `deadExports` 新增。已实测新旧模块运行时导出 key 一致、类型导出零缺失、类引用 `===`。
2. **`MIGRATIONS` 数组顺序严格等于历史账本应用顺序而非纯数字升序**：
   - 实测序列：`[2,3,4,6,14,5,7,8,9,10,11,22,12,13,15,16,17,18,19,20,21,23]`（保留 `006→014→005` 与 `011→022→012` 的历史相对顺序）；
   - 若按数字重排，首次 `applyMigrations` 返回的 `applied` 数组顺序会改变既有契约；`MIGRATIONS.map(m => m.version)` 与上述序列逐项一致，22 个 `MigrationStep.name` 与真实 `schema_migrations` INSERT 的 `name` 字面量 22/22 对齐。
   - 7 个外部领域迁移（008/010/011/012/020/021/022）在 `migrations/` 下用薄适配调用原 `apply*Migration` 函数（`DB` 账本仍由原模块写入，不重复记账、不新增 `VALUES (` 字面量以免 V5 判重）。
3. **对外 TS / HTTP JSON 保持 camelCase 不变**：物理列 snake_case 通过 `last_run_at AS lastRunAt` 等显式别名映射（`routine.repository.ts` 的 `COLUMNS` 为 10 列独立多行模板，`work-proposal.repository.ts` 同理）；接口 `RoutineRow` / `WorkProposalRow` 字段名零改动，client 契约不受影响。
4. **`runtime.ts` 保留三行独立 `v1.use('/rsi', ...)`**（本批未改 `routes/index.ts`）：`scan-capabilities` 的 `scanRoutes` 用 `v1.use((?:'prefix', )?(create\w+Routes))` 推基址，若合成 `v1.use('/rsi', a, b, c)` 多参数形式会让第 2、3 个工厂丢失 `/api/v1/rsi` 前缀推定。只合并重复路由路径，不改挂载形态（实测 `routeFileCount=24 / mountedCount=24` 不变）。
5. **`bootstrapSchema` 函数体保持纯净，日志放在 `runtime.ts` 事务提交后**：
   - `bootstrapSchema` 继续单事务执行 `SCHEMA_SQL` + `applyMigrations` 并原样返回 `number[]`，直接调用它的原子性测试零 stdout 副作用；
   - `reportAppliedMigrations(applied)` 在 `applied.length === 0` 时直接返回，非空才 `logInfo('db_migrations_applied', { versions, count })`；放在 `createRuntime` 中 `bootstrapSchema` 返回（事务已提交）之后调用，迁移失败回滚时不会打印虚假「已应用」日志。
6. **`check-version-ssot.mjs` V5 同步覆盖 `migrations/`**：
   - 保留原 `schema-ddl-*` 分片扫描，新增 `migrations/*.ts`（`existsSync` 守卫、排除 `.d.ts` 与 `.test.ts`、排序）；
   - 匹配到 16 个迁移 `VALUES` 编号（`001–007,009,013–019,023`），`dup=0`、V1–V6 全 PASS；HEAD 原有 15 个 `VALUES` 名称集合零缺失，仅新增 `023-proactive-columns-snake-case`。外部 7 个迁移的账本 INSERT 在原领域模块内，与 HEAD 一致本就不在 V5 字面量扫描面（历史既有边界）。

## 3. M2 过程与交叉互审闭环

### 3.1 分工与文件所有权

- Agent A（迁移与列索引）：`migrations/`、`schema-migration-runner.ts`、`schema.ts` docblock、`schema-ddl-extra.ts`、`proactive-schema.ts`、`routine/work-proposal.repository.ts`、`db-bootstrap.ts`、`runtime.ts`、`scripts/check-version-ssot.mjs` 及迁移/proactive/schema-split 相关测试。
- Agent B（仓储与路由）：6 个新仓储 + 6 个旧路径 shim、白名单生产文件 import 切换（明确排除 A 的 `runtime.ts`、protected 的 `judge.service.ts` 与并发流在途文件）、`scripts/code-shape-baseline.json`、`rsi-proposals.controller.ts` / `rsi-apply.routes.ts` / `rsi-proposals.routes.ts` 及 `repository-consolidation` / `rsi-route-merge` 测试。
- 全程子代理禁止 git 写操作；交叉互审阶段 resume 原代理互换审查对象、严格只读；修复轮各自只改己方所有权文件。

### 3.2 互审结论：P0 = 0，P1 = 1（已闭环），P2 = 3 组（已闭环）

- **P1：version=21 已记账老库缺失主动面索引时启动回滚（lead 压测先发现、B 审 A 独立复现）**
  - 根因：`bootstrapSchema` 先 `db.exec(SCHEMA_SQL)` 后 `applyMigrations`。若 `idx_routines_due`（新列 `next_run_at`）与 `idx_work_proposals_status`（新列 `created_at`）留在 `SCHEMA_SQL` 模板，老 camelCase 库一旦缺该索引（索引名不存在时 SQLite 会解析列名；索引名已存在时 `IF NOT EXISTS` 按名直接跳过），DDL 阶段即抛 `no such column: next_run_at` / `created_at` 并整体回滚——而 HEAD 可正常启动自愈。
  - 连带边界：若只把索引移出模板，而 021 里硬编码 camelCase `CREATE INDEX`，则在「无索引的新 snake_case 表」上直调 `applyProactiveMigration` 会报 `no such column: nextRunAt`。
  - SQLite 3.53.4 实测确认的两条性质支撑修复：① `CREATE INDEX IF NOT EXISTS` 仅在索引名不存在时解析列名；② `ALTER TABLE ... RENAME COLUMN` 会自动改写引用该列的既有索引定义（`idx_routines_due` 自动变为 `ON routines(enabled, next_run_at)`）。
  - 修复：`PROACTIVE_SCHEMA_DDL` 移除 `idx_routines_due` 与 `idx_work_proposals_status` 两行（保留 `uq_work_proposals_source_title`），新增导出 `ensureProactiveIndexes(db)` 按 `PRAGMA table_info` 实有列名自适应选 snake_case 或 camelCase 并 `CREATE INDEX IF NOT EXISTS`；在 `applyProactiveMigration`（021）账本判断**之前**无条件调用，并在迁移 `023` 列重命名后再次调用；`ProactiveMigrationDb` 接口补 `all<T>(sql: string): T[]`。补 2 个回归用例覆盖「21 已记账 + 缺两索引」与「无索引 snake_case 表直调 021」。
  - lead 独立复测 3 场景（正常老库、缺双索引、仅缺 `idx_routines_due`）：`bootstrapSchema` 不抛错、首次返回 `[23]`、二次返回 `[]`，升级后库结构与全新新库逐对象比对 `diffsCount=0`。
- **P2 三组**（全部修复并复测通过）：
  1. 4 个薄适配步骤的 `MigrationStep.name` 元数据曾用自造名 → 全部对齐真实账本 `name` 字面量，22/22 一致；
  2. `storeProposalArtifact` 的 `artifact` 参数类型曾由 HEAD 的 `Record<string, unknown>` 变宽为 `unknown` → 收窄回原签名；
  3. `rsi-route-merge.test.ts` 原断言粒度偏弱 → 补 400 / 404 完整响应体 `toEqual` 精确断言与 `'v1.2'`（含点号不在白名单正则内）→ 400 独立用例；`getProposal` 对 `'../secret'`、`'sub/dir'` 等一律 400，零写盘。

## 4. 等价性与独立复核证据（lead 脚本实测）

- **DDL / 结构等价**：
  - HEAD `SCHEMA_SQL`：UTF-16 长度 `27156`，sha256 `a7a611753abe…d508e`；新版 `SCHEMA_SQL`：长度 `26907`，sha256 `57fdf77289a6b72cdeb24026b802804bdb86a2ed20105d432cf3b2941c43cbe9`。
  - 表数 `EXPECTED_TABLE_COUNT = 35` 不变；`CREATE (?:UNIQUE )? INDEX IF NOT EXISTS` 语句 45 条、名称集合去重后 45；`idx_policy_rsi_runs_judge` 在模板中恰好出现 1 次。
  - 用虚拟模块加载**真实 HEAD** `schema.ts` / `db-bootstrap.ts` 在内存库执行 HEAD `bootstrapSchema` 建真老库（应用 HEAD 21 个迁移并插入真实业务行），再用新版 `bootstrapSchema` 升级：与全新新库相比，表名集合、各表列（名称/类型/notnull/默认值/pk）与所有索引的列序列**零差异**（`diffsCount=0`），`schema_migrations` 版本集合均为 `1..23`（23 恰 1 行），老库本次 `applied` 仅 `[23]`、二次调用 `[]`，既有数据值完整保留。
  - `fromSchema === fromRunner`（`schema.ts` 与 runner re-export 同一 `applyMigrations` 函数引用）断言通过。
- **仓储导出等价**：6 组逐一比对 HEAD 原实现与新实现 + shim：运行时 `Object.keys` 仅对应 class（与 HEAD 运行时导出 key 一致）；类型导出清单零缺失（`missingShimTypes=[]`、`missingHeadTypes=[]`）；6 组新旧类引用全部 `===`。
- **6 个死方法清理**：`MessageRepository.countBySession` / `deleteById`、`SessionRepository.getSummary`、`ToolCallRepository.setRiskVerdict` / `countFailedSince`、`ToolResultRepository.getById` 经全仓（含 client、接口声明、测试）搜索确认零引用后删除（否则迁入 `repositories/` 会被 `classMethodWiring` 扫出非空 `zeroRef`）；其余方法体除 2 处数组尾逗号清理外 token 级一致，SQL/条件/参数/返回值零改动。未跟踪的 `server/dist/` 内旧编译残留不入库、不追踪。
- **`code-shape` 基线**：仅移除 `services/memory/message.repository.ts` 与 `session.repository.ts` 两条因 shim 化三项归零而毕业的条目（217 → **215**），其余 215 条数值与 HEAD 完全一致，未用全局 `--tighten`；6 个新仓储文件三项指标全 0（checker 行数 57–294 均 ≤295）。
- **能力扫描 `scan-capabilities.mjs --json`（最终合并树实测）**：
  - `apiConsumers`：`endpointCount = 94`、`referencedCount = 75`、`unreferenced.length = 19`（批次前 95 / 75 / 20，唯一减少的是重复登记的 `GET /api/v1/rsi/proposals/:id`，现仅剩 `routeFile = server/src/routes/rsi-proposals.routes.ts` 一条，`clientFiles=[]` 仍属非 UI 运维面）；
  - `routes`：`routeFileCount = 24 / mountedCount = 24`；
  - `classMethodWiring`：`scannedFiles = 52 / scannedClasses = 18 / scannedMethods = 128`，`zeroRef = []`（批次前 24 / 12 / 77；文件数变化 = 24 − 2 删除 steps-a/b + 6 迁入仓储 + 24 个 `migrations/` 文件）；
  - `deadExports.dead`：精确等于受保护的固定 3 项（`writeAuditLog`、`RISK_LEVEL_JUSTIFICATION`、`SHELL_WRITE_COMMANDS`），零新增。

## 5. 最终验证读数

- **类型检查**：`cd server && npx tsc --noEmit` → exit **0**。
- **静态闸（全部实测 exit 0）**：
  - `check-code-shape.mjs`：682 文件 / 215 基线条目 / 违规 0（无孤儿或毕业残留提示）；
  - `check-file-size.mjs`：PASS（`file-size-baseline.json` 本批零改动，保持 95 条，故 R94/R95 HEAD 锚前后均绿）；
  - `check-version-ssot.mjs`：6/6 PASS（SSOT 2.88.7）；
  - `check-arch-drift.mjs`：PASS；`check-api-contract.mjs`：4/4（PASS 3 / WARN 1 / FAIL 0）；`check-error-codes.mjs`：3/3（230/230）；`check-service-writes.mjs`：5/5（S5 12 条回源通过）；`check-doc-figures.mjs`：3/3；`check-ledger.mjs`：8/8 PASS（账本同步后复跑仍 8/8）；`npm run check:value`：6/6 PASS。
- **全量单测 `cd server && npm run test:unit`**（Vitest JSON reporter 实测）：
  - 测试文件 **536** 个；用例总数 **3806**：**3796 passed + 2 skipped + 8 failed**（失败 `describe` 块 10 个，分布在 5 个测试文件内）。
  - **8 条失败逐条对账 = 预存环境/日期基线失败 8 条，本批 0 新增失败**：
    1–3. `tests/version-ssot-check.test.ts` C′② 三条（`--check` 退出 1 / 生成链退出 1 / 手改判 DRIFT 实得 `[REFUSE_ROUNDTRIP]`）：Windows CRLF 检出使 `sync-version.mjs` 字节往返锚拒绝执行；
    4. `tests/agent/playbook-injection.test.ts` 指纹断言（实测 `1453dbb16606` vs 期望 `2a43750aecb2`）：同一 CRLF 换行差异导致手册 summary 哈希不同；
    5. `tests/scripts/check-defects.test.ts` D10 负债构成（正则锚 44 条）：日期敏感用例随当前日期漂移；
    6. `tests/scripts/check-review-independence-crlf.test.ts` ② 真仓 R5 转绿、7–8. `tests/scripts/check-review-independence.test.ts` 真仓 PASS 与 `--json` 两条：本地为浅克隆，缺 `v2.78.1^` 父提交导致 `git diff v2.78.1^..v2.78.1` 失败。
  - 本批关键判据全绿：`migrations-consolidation` 8/8、`repository-consolidation` 7/7、`rsi-route-merge` 8/8、`schema-split-equivalence` 4/4、`proactive-routines` 15/15、`proactive-routines-routes` 11/11、`kernel-centricity` 6/6、`scan-capabilities` 17/17（及其 class-methods / client-exports / tool-facts 各 3/3）、`code-shape-ratchet` 15/15、`gate-self-tests` 9/9、`file-size-ratchet` 三组（7+8+7）全过。
  - 并发流未跟踪服务端测试在本轮也全部通过（`audit-export.route` 4/4、`audit-report-export` 10/10、`t12-false-converge-and-trio` 10/10、`t12-json-and-stall` 11/11），其源码与判据均不属本批提交范围。

## 6. 受保护基线重锚与提交边界说明

- 本批改动 3 个受保护测试（`tests/proactive-routines-routes.test.ts` 2 行 SQL 列名、`tests/proactive-routines.test.ts` 1 行 SQL 列名、`tests/schema-split-equivalence.test.ts` 哈希/长度锚与 `migrations/` 行数守卫同步，均随有意结构变更更新且断言更严）与新增 3 个受保护判据（`tests/migrations-consolidation.test.ts`、`tests/repository-consolidation.test.ts`、`tests/rsi-route-merge.test.ts`）。
- 重锚采用 `attribution=human` 精准挑选：只更新上述 3 个 drift 哈希并纳入上述 3 个 added，`protected` 由 **1112 → 1115** 条，`missing = 0`；重锚前备份写 `os.tmpdir()`（不落仓库 `.bak`），`baseline-audit.jsonl` 追加 1 条含 `reason` / `anomaly: true` / `magnitude` 的审计记录。
- 并发产品线遗留的 5 个未跟踪受保护测试（`client/tests/failure-trio-panel.test.tsx`、`tests/audit-export.route.test.ts`、`tests/audit-report-export.test.ts`、`tests/t12-false-converge-and-trio.test.ts`、`tests/t12-json-and-stall.test.ts`）**不纳入本批基线**，重锚后复扫 `drift = 0 / missing = 0 / added = 5`（5 条全部为并发流在途测试）。
- 提交分两笔：工程 commit（源码 + 判据 + 账本 + 本文档）在前，基线重锚 commit（仅 `.self-upgrade/baseline.json` 与 `.self-upgrade/baseline-audit.jsonl`）在后；精准 `git add` 白名单路径，不触碰并发流 18 个已跟踪修改与其余未跟踪文件。
