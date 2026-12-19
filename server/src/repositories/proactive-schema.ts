/**
 * 主动型进化（A 例行任务 / B 自生工作提案）的 schema 片段 —— migration 021。
 *
 * 与 plan-schema.ts 同因拆分：schema.ts 受「只许缩不许涨」的行数棘轮约束（ceiling 800），
 * 新表 DDL + 版本记账放进独立模块，由 schema.ts 拼入 SCHEMA_SQL / applyMigrations，
 * 保证单一事实来源（EXPECTED_TABLE_COUNT 与 REQUIRED_TABLES 都从拼好的 SCHEMA_SQL 自动派生）。
 *
 * 两张表都刻意**不依赖**任何既有表（无外键）：
 *  - routines 是「用户显式创建的定时器」，删会话不该连坐删掉定时器；
 *  - work_proposals 是「待批的机会条目」，其 source 可能指向 backlog / agent_plans，
 *    这些来源都可被清理，但提案的历史判定（approved/rejected）要留作审计。
 */

/** 主动型两表的 DDL（插入到 SCHEMA_SQL 末尾）。 */
export const PROACTIVE_SCHEMA_DDL = `
-- ── A 例行任务（Routines）─────────────────────────────────────────────────────
-- 用户显式创建的定时触发器：到点（nextRunAt 到期 且 enabled=1）才创建一个新会话
-- 并把 prompt 作为 user message 发起一次 agent run。表空 / 全 disabled = 零行为。
-- nextRunAt 由 service 用 cron 表达式递推写入；lastSkipReason 记录最近一次「到期但没跑」的原因（预算闸等）。
CREATE TABLE IF NOT EXISTS routines (
  id             TEXT    PRIMARY KEY,
  title          TEXT    NOT NULL,
  prompt         TEXT    NOT NULL,
  cron           TEXT    NOT NULL,
  enabled        INTEGER NOT NULL DEFAULT 1,
  lastRunAt      INTEGER,
  nextRunAt      INTEGER,
  lastSkipReason TEXT,
  createdAt      INTEGER NOT NULL,
  updatedAt      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routines_due ON routines(enabled, nextRunAt);

-- ── B 自生工作提案（Work Proposals）──────────────────────────────────────────
-- 机会发现 → 待批。status 只走 pending → approved / rejected（→ done 由 approve 后的 run 回写）。
-- (source, title) 唯一索引是去重的**硬闸**：重复扫描不会堆出重复提案，被拒的条目也不会
-- 被下一轮扫描复活（rejected 行仍在表里挡住同 key 插入）。
CREATE TABLE IF NOT EXISTS work_proposals (
  id         TEXT    PRIMARY KEY,
  title      TEXT    NOT NULL,
  why        TEXT,
  source     TEXT    NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'approved', 'rejected', 'done')),
  createdAt  INTEGER NOT NULL,
  decidedAt  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_work_proposals_status ON work_proposals(status, createdAt DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_work_proposals_source_title ON work_proposals(source, title);
`;

/** applyMigrations 的最小 DB 表面（与 MigrationDb 结构兼容）。 */
export interface ProactiveMigrationDb {
  exec(sql: string): void;
  get<T>(sql: string): T | undefined;
  run(sql: string, params: unknown[]): void;
}

/**
 * 应用主动型两表的 migration 记账（version=21）。
 * 表本身已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；这里显式保证索引 + 版本记账，
 * 旧库升上来后不会漏（并且老用户库空表 → 零行为，见共同硬闸 3）。
 * @returns 本次新应用了 version=21 则返回 [21]，否则空数组。
 */
export function applyProactiveMigration(db: ProactiveMigrationDb): number[] {
  db.exec('CREATE INDEX IF NOT EXISTS idx_routines_due ON routines(enabled, nextRunAt)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_work_proposals_status ON work_proposals(status, createdAt DESC)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_work_proposals_source_title ON work_proposals(source, title)');
  const v21 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 21');
  if ((v21?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (21, '021-proactive-routines-proposals', ?)`,
      [Date.now()],
    );
    return [21];
  }
  return [];
}
