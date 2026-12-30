/**
 * 增量迁移步骤 A（002–009，按原 applyMigrations 源码顺序逐块切出）。
 * 步骤间无共享局部变量（列快照均在本步骤内查询），顺序编排见 schema-migration-runner.ts。
 */
import type { MigrationDb } from './schema-migrations.js';
import { applyPlanMigration } from './plan-schema.js';

export function migrate002JudgeParentRun(db: MigrationDb, applied: number[]): void {
  // ── 002：judge_runs.parent_run —— L2 LLM 深判的父子关系 ────────────────
  // 深判不改写原判决（原行是不可变的证据），而是新增一行指向它的子判决。
  // 因此需要 parent_run：既用于「同一 run 的深判幂等复用」，也用于
  // 「统计时排除深判行、不污染原口径」。
  const columns = db.all<{ name: string }>('PRAGMA table_info(judge_runs)');
  if (!columns.some((c) => c.name === 'parent_run')) {
    db.exec('ALTER TABLE judge_runs ADD COLUMN parent_run INTEGER');
  }
  // 部分索引：绝大多数行（规则判决）parent_run IS NULL，不占索引空间。
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_judge_runs_parent
       ON judge_runs(parent_run) WHERE parent_run IS NOT NULL`,
  );
  const already = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 2');
  if ((already?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (2, '002-judge-deep-parent-run', ?)`,
      [Date.now()],
    );
    applied.push(2);
  }
}

export function migrate003ObservabilitySurfaces(db: MigrationDb, applied: number[]): void {
  // ── 003：可观测面三表（workspace_checkpoints / agent_traces / skills）────
  // 这三张表对旧库是「表整体不存在」，不是「列缺失」，因此 `SCHEMA_SQL` 里的
  // `CREATE TABLE IF NOT EXISTS` 在每次启动时就已经把表补齐了（该语句幂等）。
  // 这里只做两件启动期必须保证的事：① 索引（SCHEMA_SQL 已含，同样幂等，
  // 但显式再声明一次可以让「索引属于本迁移」这件事在代码里可见）；
  // ② 版本记账 —— 否则老库升上来后无法区分「有这三张表」和「本来就有」。
  db.exec('CREATE INDEX IF NOT EXISTS idx_workspace_checkpoints_session ON workspace_checkpoints(session_id, created_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_traces_session ON agent_traces(session_id, started_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_trace_spans_trace ON agent_trace_spans(trace_id, seq)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_skills_name ON skills(name)');
  const v3 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 3');
  if ((v3?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (3, '003-observability-surfaces', ?)`,
      [Date.now()],
    );
    applied.push(3);
  }
}

export function migrate004RunEvidenceChain(db: MigrationDb, applied: number[]): void {
  // ── 004：run 级证据链 + RunState + 复核 + 目录授权 ───────────────────────
  // 旧库的 workspace_checkpoints 只有 9 列；新列必须逐列 ADD（CREATE IF NOT EXISTS 不会补列）。
  // 新表（agent_runs / agent_reviews / sandbox_grants）已由 SCHEMA_SQL 幂等建出。
  const ckptColumns = db.all<{ name: string }>('PRAGMA table_info(workspace_checkpoints)');
  const ckptNames = new Set(ckptColumns.map((c) => c.name));
  const addCkptColumn = (name: string, ddl: string): void => {
    if (!ckptNames.has(name)) db.exec(`ALTER TABLE workspace_checkpoints ADD COLUMN ${ddl}`);
  };
  addCkptColumn('run_id', 'run_id TEXT');
  addCkptColumn('step', 'step INTEGER');
  addCkptColumn('tool_call_ids_json', `tool_call_ids_json TEXT NOT NULL DEFAULT '[]'`);
  addCkptColumn('after_manifest_json', 'after_manifest_json TEXT');
  addCkptColumn('diff_json', 'diff_json TEXT');
  // 带 CHECK 的列在 ADD COLUMN 上不引入约束（SQLite 限制），用默认值 + 应用层校验兜底。
  addCkptColumn('status', `status TEXT NOT NULL DEFAULT 'active'`);
  addCkptColumn('restored_at', 'restored_at INTEGER');
  addCkptColumn('restore_json', 'restore_json TEXT');
  addCkptColumn('pinned', 'pinned INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_workspace_checkpoints_run ON workspace_checkpoints(run_id, step)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_runs_session ON agent_runs(session_id, started_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_reviews_run ON agent_reviews(run_id, created_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_reviews_call ON agent_reviews(call_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sandbox_grants_dir ON sandbox_grants(real_path)');

  const v4 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 4');
  if ((v4?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (4, '004-run-evidence-chain', ?)`,
      [Date.now()],
    );
    applied.push(4);
  }
}

// 按 HEAD 原执行顺序切块；005 版本记账在原版中位于 014 之后，见 runner 编排顺序。
export function migrate005IndexesAnd006ManifestCol(db: MigrationDb, applied: number[]): void {
  // ── 005：RSI 对账旁路（policy_rsi_runs）──────────────────────────────────
  // 新表已由 SCHEMA_SQL 里的 CREATE TABLE IF NOT EXISTS 幂等建出（L1 旁路审计）。
  // 这里显式保证索引 + 版本记账，旧库升上来后不会漏。
  db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_session ON policy_rsi_runs(session_id, created_at DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_generation ON policy_rsi_runs(session_id, generation DESC)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_judge ON policy_rsi_runs(judge_run_id)');
  // 006：policy_rsi_runs.next_manifest_json —— 复用上一代 manifest 原文
  // （CREATE IF NOT EXISTS 不会给旧表补列，必须显式 ADD）
  const rsiColumns = db.all<{ name: string }>('PRAGMA table_info(policy_rsi_runs)');
  if (rsiColumns.length > 0 && !rsiColumns.some((c) => c.name === 'next_manifest_json')) {
    db.exec('ALTER TABLE policy_rsi_runs ADD COLUMN next_manifest_json TEXT');
  }
  const v6 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 6');
  if ((v6?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (6, '006-rsi-manifest-reuse', ?)`,
      [Date.now()],
    );
    applied.push(6);
  }
}

export function migrate014TraceIdAnd005Ledger(db: MigrationDb, applied: number[]): void {
  // 014：policy_rsi_runs.trace_id —— 影子判决 traceId 审计落库
  // （CREATE IF NOT EXISTS 不会给旧表补列，必须显式 ADD）
  const rsiColumns14 = db.all<{ name: string }>('PRAGMA table_info(policy_rsi_runs)');
  if (rsiColumns14.length > 0 && !rsiColumns14.some((c) => c.name === 'trace_id')) {
    db.exec('ALTER TABLE policy_rsi_runs ADD COLUMN trace_id TEXT');
  }
  const v14 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 14');
  if ((v14?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (14, '014-rsi-trace-id', ?)`,
      [Date.now()],
    );
    applied.push(14);
  }
  const v5 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 5');
  if ((v5?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (5, '005-rsi-bridge-l1', ?)`,
      [Date.now()],
    );
    applied.push(5);
  }
}

export function migrate007VerdictDataJson(db: MigrationDb, applied: number[]): void {
  // ── 007：judge_verdicts.data_json —— 判据的结构化读数 ────────────────────
  // 在此之前只有 detail 文本（如「固定评测套件 21/23 通过…」），看板要拿分母
  // 只能正则解析这句话，文案一改前端就断。结构化的分母/通过数/套件清单改走这一列。
  // 旧库补列后旧行是 NULL，读侧必须容忍（overview 会退化成 detail_only）。
  const verdictColumns = db.all<{ name: string }>('PRAGMA table_info(judge_verdicts)');
  if (verdictColumns.length > 0 && !verdictColumns.some((c) => c.name === 'data_json')) {
    db.exec('ALTER TABLE judge_verdicts ADD COLUMN data_json TEXT');
  }
  const v7 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 7');
  if ((v7?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (7, '007-judge-verdict-data', ?)`,
      [Date.now()],
    );
    applied.push(7);
  }
}

export function migrate008PlanAnd009SchedulerRuns(db: MigrationDb, applied: number[]): void {
  // 008：可编辑计划面板（agent_plans）—— DDL/记账拆到 plan-schema.ts
  applied.push(...applyPlanMigration(db));

  // 009：scheduler 心跳专表（与 krsi 四态判决表 policy_rsi_runs 语义隔离）
  const v9 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 9');
  if ((v9?.n ?? 0) === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS scheduler_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual')),
        ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
        output TEXT,
        duration_ms INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scheduler_runs_created_at ON scheduler_runs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_scheduler_runs_trigger ON scheduler_runs(trigger);
    `);
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (9, '009-scheduler-runs', ?)`,
      [Date.now()],
    );
    applied.push(9);
  }
}
