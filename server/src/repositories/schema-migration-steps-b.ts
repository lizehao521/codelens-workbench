/**
 * 增量迁移步骤 B（010–021，按原 applyMigrations 源码顺序逐块切出）。
 * 步骤间无共享局部变量（列快照均在本步骤内查询），顺序编排见 schema-migration-runner.ts。
 */
import type { MigrationDb } from './schema-migrations.js';
import { applyCodeReviewMigration } from '../services/code-review/migration.js';
import {
  applyFullstackAdaptMigration,
  applyPageDesignAdversaryMigration,
} from '../services/fullstack-adapt/migration.js';
import { applyPostSyncVerifyMigration } from '../services/post-sync-verify/migration.js';
import { applyTraceSpanSeqUnique } from './schema-migrations.js';
import { applyProactiveMigration } from './proactive-schema.js';

export function migrate010To012FeatureModules(db: MigrationDb, applied: number[]): void {
  // ── 010：code-review 三表（review_reports / annotation_results /
  // adversary_records）──────────────────────────────────────────────────
  // DDL 已由 SCHEMA_SQL 拼入 CODE_REVIEW_SCHEMA_DDL；这里补版本记账，旧库不漏。
  applied.push(...applyCodeReviewMigration(db));

  // ── 011：fullstack-adapt 四表（adapt_plans / page_designs / adapt_changes /
  // adapt_merge_results）──────────────────────────────────────────────────
  // DDL 已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；这里显式做版本记账，
  // 旧库升上来后不会漏。
  applied.push(...applyFullstackAdaptMigration(db));
  applied.push(...applyPageDesignAdversaryMigration(db)); // 022 page_designs 对抗记录列

  // ── 012：post-sync-verify 验证记录表（verify_records）──────────────────────────
  // DDL 已由 SCHEMA_SQL 的 CREATE TABLE IF NOT EXISTS 幂等建出；这里显式做版本记账，
  // 旧库升上来后不会漏。在 fullstack-adapt version=11 之后追加（version=12）。
  applied.push(...applyPostSyncVerifyMigration(db));
}

export function migrate013SchedulerConfig(db: MigrationDb, applied: number[]): void {
  // ── 013：scheduler_config 持久化（D3：调度配置落库 + env→DB 迁移）──────────
  // 单行配置表（id=1），与 sandbox_permission_config 同范式。
  // 调度器服务（D4）不改：配置通过现有 start(config?) 接口传入，intervalMs 经 env 透传。
  const v13 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 13');
  if ((v13?.n ?? 0) === 0) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS scheduler_config (
        id           INTEGER PRIMARY KEY CHECK (id = 1),
        config_json  TEXT    NOT NULL,
        updated_at   INTEGER NOT NULL
      );
    `);
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (13, '013-scheduler-config-persistence', ?)`,
      [Date.now()],
    );
    applied.push(13);
  }
}

export function migrate015ProviderCapabilities(db: MigrationDb, applied: number[]): void {
  // ── 015：provider_capabilities.probe_status 新增 'deprecated' 值 ────────────
  // SQLite 不支持 ALTER TABLE 修改 CHECK 约束，需重建表。
  const v15 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 15');
  if ((v15?.n ?? 0) === 0) {
    db.exec(`
      CREATE TABLE provider_capabilities_new (
        provider                     TEXT    NOT NULL,
        model                        TEXT    NOT NULL,
        supports_function_calling    INTEGER,
        probe_status                 TEXT    NOT NULL DEFAULT 'unknown'
                                         CHECK (probe_status IN ('unknown', 'supported',
                                                                 'unsupported', 'failed', 'deprecated')),
        context_window               INTEGER,
        lightweight_model            TEXT,
        tool_choice_values_json      TEXT,
        retain_reasoning_content     INTEGER NOT NULL DEFAULT 0,
        require_tool_stream_flag     INTEGER NOT NULL DEFAULT 0,
        explicit_parallel_tool_calls INTEGER NOT NULL DEFAULT 0,
        probed_at                    INTEGER,
        notes                        TEXT,
        PRIMARY KEY (provider, model)
      );
      INSERT INTO provider_capabilities_new
        SELECT provider, model, supports_function_calling, probe_status,
               context_window, lightweight_model, tool_choice_values_json,
               retain_reasoning_content, require_tool_stream_flag,
               explicit_parallel_tool_calls, probed_at, notes
        FROM provider_capabilities;
      DROP TABLE provider_capabilities;
      ALTER TABLE provider_capabilities_new RENAME TO provider_capabilities;
      CREATE INDEX IF NOT EXISTS idx_capabilities_probed ON provider_capabilities(probed_at DESC);
    `);
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (15, '015-provider-capabilities-deprecated', ?)`,
      [Date.now()],
    );
    applied.push(15);
  }
}

export function migrate016ContextAnchors(db: MigrationDb, applied: number[]): void {
  // 016：上下文锚点表（SCHEMA_SQL 已幂等建表，这里只做版本记账）
  const v16 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 16');
  if ((v16?.n ?? 0) === 0) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_session ON anchors(session_id, created_at DESC)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_slug ON anchors(session_id, slug)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_anchors_source_type ON anchors(session_id, source_type)');
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (16, '016-context-anchors', ?)`,
      [Date.now()],
    );
    applied.push(16);
  }
}

export function migrate017SessionThinkingLevel(db: MigrationDb, applied: number[]): void {
  // 017: sessions.thinking_level（旧库 CREATE IF NOT EXISTS 不补列，必须显式 ADD）
  const sessionColumns = db.all<{ name: string }>('PRAGMA table_info(sessions)');
  if (sessionColumns.length > 0 && !sessionColumns.some((c) => c.name === 'thinking_level')) {
    db.exec('ALTER TABLE sessions ADD COLUMN thinking_level INTEGER NOT NULL DEFAULT 1 CHECK (thinking_level IN (0, 1, 2, 3))');
  }
  const v17 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 17');
  if ((v17?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (17, '017-session-thinking-level', ?)`,
      [Date.now()],
    );
    applied.push(17);
  }
}

export function migrate018ToolCallArgsRepaired(db: MigrationDb, applied: number[]): void {
  // 018: tool_calls.args_repaired_from（S-5 修复原文留痕）
  const tcCols = db.all<{ name: string }>('PRAGMA table_info(tool_calls)');
  if (tcCols.length > 0 && !tcCols.some((c) => c.name === 'args_repaired_from')) {
    db.exec('ALTER TABLE tool_calls ADD COLUMN args_repaired_from TEXT');
  }
  const v18 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 18');
  if ((v18?.n ?? 0) === 0) {
    db.run(
      `INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (18, '018-tool-call-args-repaired', ?)`,
      [Date.now()],
    );
    applied.push(18);
  }
}

export function migrate019SessionProject(db: MigrationDb, applied: number[]): void {
  // 019: sessions.project —— 片4 知识管理：会话归档/项目分组维度
  // 旧库 CREATE IF NOT EXISTS 不补列，必须显式 ADD（默认值让既有会话归入「默认」组）。
  const sessCols19 = db.all<{ name: string }>('PRAGMA table_info(sessions)');
  if (sessCols19.length > 0 && !sessCols19.some((c) => c.name === 'project')) {
    db.exec("ALTER TABLE sessions ADD COLUMN project TEXT NOT NULL DEFAULT '默认'");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project, updated_at DESC)');
  const v19 = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM schema_migrations WHERE version = 19');
  if ((v19?.n ?? 0) === 0) {
    db.run(`INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (19, '019-session-project', ?)`, [Date.now()]);
    applied.push(19);
  }
}

export function migrate020TraceSpanSeqAnd021Proactive(db: MigrationDb, applied: number[]): void {
  // 020：trace span 的 (trace_id, seq) 唯一约束（去重 + 建索引 + 版本记账）。
  applyTraceSpanSeqUnique(db, applied);
  applied.push(...applyProactiveMigration(db)); // 021 主动型（routines / work_proposals）
}
