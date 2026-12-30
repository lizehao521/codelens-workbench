/** SCHEMA DDL 后半段纯 SQL（从 schema.ts 逐字切出的纯 SQL 片段，禁止手改；改表结构须同步迁移与 schema.ts 组合）。 */

export const SCHEMA_DDL_EXTRA =
  `
-- ── 判据塔（Judge）───────────────────────────────────────────────────────────
-- 一次判决的汇总。verdict 语义：
--   pass         所有已执行判据均通过，且 coverage 达门槛
--   fail         存在任一 fail 判据（fail 优先于 coverage）
--   inconclusive 无 fail 但执行覆盖率不足 —— 这是「未验证」的一等表达，
--                绝不允许被折叠成 pass（强化内核 C4：未执行 ≠ 通过）
-- coverage = executed / total，用于区分「真的全绿」与「根本没测」。
CREATE TABLE IF NOT EXISTS judge_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id   TEXT    NOT NULL,
  verdict      TEXT    NOT NULL CHECK (verdict IN ('pass', 'fail', 'inconclusive')),
  score        REAL    NOT NULL DEFAULT 0,
  coverage     REAL    NOT NULL DEFAULT 0,
  executed     INTEGER NOT NULL DEFAULT 0,
  total        INTEGER NOT NULL DEFAULT 0,
  context_json TEXT,
  created_at   INTEGER NOT NULL,
  -- L2 LLM 深判的父判决：NULL = 规则判决，非 NULL = 由该行派生的深判。
  -- 建表时就带上，旧库由 runSchemaMigrations 补列（两条路径必须殊途同归）。
  parent_run   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_judge_runs_session ON judge_runs(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_judge_runs_verdict ON judge_runs(verdict, created_at DESC);

-- 单条判据的判决（τ → r 的可追溯分离：r 必须能指回它读过的证据）。
-- status 三态中 unexec 是一等公民：没有证据时诚实的结果是「未执行」，
-- 既不是绿灯也不是红灯（C4）。
CREATE TABLE IF NOT EXISTS judge_verdicts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id     INTEGER NOT NULL,
  session_id TEXT    NOT NULL,
  layer      TEXT    NOT NULL CHECK (layer IN ('L0', 'L1', 'L2', 'L3')),
  criterion  TEXT    NOT NULL,
  status     TEXT    NOT NULL CHECK (status IN ('pass', 'fail', 'unexec')),
  score      REAL,
  detail     TEXT,
  -- 结构化读数（JSON）。detail 是给人看的文本，前端不该靠正则解析它拿分母；
  -- 新版判据把 { passed, total, denominator, suites[] } 写在这里，旧行为 NULL。
  data_json  TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_judge_verdicts_run     ON judge_verdicts(run_id);
CREATE INDEX IF NOT EXISTS idx_judge_verdicts_session ON judge_verdicts(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_judge_verdicts_crit    ON judge_verdicts(criterion, status);

-- Act 期注入记账：记录某次会话实际注入了哪些 π 经验。
-- 目的不是「记得多」，而是让「经验是否真的有效」可以被事后聚合出来：
-- policy_injections ⋈ judge_runs 即可算出某条经验注入后的判决分布。
CREATE TABLE IF NOT EXISTS policy_injections (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id     TEXT    NOT NULL,
  policy_version INTEGER NOT NULL,
  lesson         TEXT    NOT NULL,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_policy_injections_lesson  ON policy_injections(lesson, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_policy_injections_session ON policy_injections(session_id);

-- ── RSI 对账旁路（L1 机械桥）───────────────────────────────────────────────
-- Agent 的 Judge 判据塔 verdicts → RSI Manifest → krsi 跨代对比。
-- 双轨并存：UpdateService 照常写 π 增量，RSI verdict 只落审计表供事后复盘。
-- verdict 六态中 skipped 是「无可对比的上一代」，error 是桥接自身故障，
-- 两者都不是 RSI 的判定结果（improved/not_improved/refused/undecidable）。
CREATE TABLE IF NOT EXISTS policy_rsi_runs (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  judge_run_id      INTEGER NOT NULL,
  session_id        TEXT    NOT NULL,
  generation        INTEGER NOT NULL,
  prev_generation   INTEGER,
  verdict           TEXT    NOT NULL
                              CHECK (verdict IN ('improved', 'not_improved', 'refused',
                                                  'undecidable', 'skipped', 'error')),
  exit_code         INTEGER,
  reasons_json      TEXT,
  metrics_json      TEXT,
  prev_readings_json  TEXT,
  next_readings_json  TEXT,
  -- 本代 manifest 的**原文**。下一代做 prev 时必须复用它，不能从 verdicts 重建：
  -- krsi 的 R6 会比对链上已记录的同一代 manifest，重建出的字节只要有一处不同
  -- 就会被判「同一代有两份 manifest」而整代拒收。
  next_manifest_json  TEXT,
  ledger_path       TEXT,
  trace_id          TEXT,
  created_at        INTEGER NOT NULL
);

` +
  `CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_session ON policy_rsi_runs(session_id, created_at DESC); CREATE INDEX IF ` +
  `NOT EXISTS idx_policy_rsi_runs_judge ON policy_rsi_runs(judge_run_id); -- E14：verdictForRun 热路径
CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_generation ON policy_rsi_runs(session_id, generation DESC);
CREATE INDEX IF NOT EXISTS idx_policy_rsi_runs_judge ON policy_rsi_runs(judge_run_id);

-- ── 上下文锚点（Context Anchors）────────────────────────────────────────────
-- 语义锚点：从代码结构/文档标题/显式标记中提取，用于 RAG 检索增强。
-- source_type: 'code' | 'doc' | 'explicit' | 'tool_result'
-- slug: 唯一标识符，如 'func:handleStream' | 'heading:Getting Started' | 'anchor:my-slug'
CREATE TABLE IF NOT EXISTS anchors (
  id               TEXT    PRIMARY KEY,
  session_id       TEXT    NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  source_type      TEXT    NOT NULL CHECK (source_type IN ('code', 'doc', 'explicit', 'tool_result')),
  slug             TEXT    NOT NULL,
  title            TEXT    NOT NULL,
  content          TEXT    NOT NULL,
  file_path        TEXT,
  line_start       INTEGER,
  line_end         INTEGER,
  metadata_json    TEXT    NOT NULL DEFAULT '{}',
  created_at       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_anchors_session ON anchors(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_anchors_slug ON anchors(session_id, slug);
CREATE INDEX IF NOT EXISTS idx_anchors_source_type ON anchors(session_id, source_type);

-- ── 可观测面：工作区快照 / 运行轨迹 / 技能库 ──────────────────────────────
-- 三张表对应「能力洞察」观测层的三个支柱：可回滚（checkpoint）、可回放（trace）、
-- 可复用（skills）。全部默认关闭，由 env 开关控制；关闭时 API 返回 enabled:false。

-- 工作区快照：Agent 每轮文件修改前自动捕获，可按 id 回滚。
-- DB 只记清单与内容寻址（sha256 + blob 相对路径），文件正文落 data/checkpoints/<id>/。
-- 快照本身也要能被审计，因此不在 DB 里复制一份文件正文。
CREATE TABLE IF NOT EXISTS workspace_checkpoints (
  id                  TEXT    PRIMARY KEY,
  session_id          TEXT    NOT NULL,
  label               TEXT    NOT NULL DEFAULT '',
  root                TEXT    NOT NULL,
  file_count          INTEGER NOT NULL DEFAULT 0,
  total_bytes         INTEGER NOT NULL DEFAULT 0,
  manifest_json       TEXT    NOT NULL DEFAULT '[]',
  created_at          INTEGER NOT NULL,
  -- ── run 级证据链（R6）───────────────────────────────────────────────
  run_id              TEXT,
  step                INTEGER,
  tool_call_ids_json  TEXT    NOT NULL DEFAULT '[]',
  after_manifest_json TEXT,
  diff_json           TEXT,
  status              TEXT    NOT NULL DEFAULT 'active'
                              CHECK (status IN ('active', 'pruned')),
  restored_at         INTEGER,
  restore_json        TEXT,
  pinned              INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_workspace_checkpoints_session
  ON workspace_checkpoints(session_id, created_at DESC);
-- 注意：run_id/step 是 v4 才补的列，旧库在此刻还没有它们；该索引必须在
-- applyMigrations 补列之后再建，否则启动即 "no such column: run_id"。

-- ── RunState（run 级结构化状态）────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agent_runs (
  run_id      TEXT    PRIMARY KEY,
  session_id  TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'running'
                      CHECK (status IN ('running', 'ok', 'error', 'aborted')),
  provider    TEXT    NOT NULL DEFAULT '',
  model       TEXT    NOT NULL DEFAULT '',
  channel     TEXT,
  state_json  TEXT    NOT NULL DEFAULT '{}',
  report_json TEXT,
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_session ON agent_runs(session_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_started ON agent_runs(started_at DESC);

-- ── 独立复核（只喂事实）────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agent_reviews (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id            TEXT,
  session_id        TEXT    NOT NULL,
  call_id           TEXT    NOT NULL,
  mode              TEXT    NOT NULL CHECK (mode IN ('sync', 'async')),
  status            TEXT    NOT NULL CHECK (status IN ('confirmed', 'underestimated', 'unexec')),
  findings_json     TEXT    NOT NULL DEFAULT '[]',
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms        INTEGER NOT NULL DEFAULT 0,
  provider          TEXT    NOT NULL DEFAULT '',
  model             TEXT    NOT NULL DEFAULT '',
  reason            TEXT,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_reviews_run  ON agent_reviews(run_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_reviews_call ON agent_reviews(call_id);

-- ── 沙箱按目录授权（首次访问弹一次，记住后不再弹）────────────────────
CREATE TABLE IF NOT EXISTS sandbox_grants (
  id           TEXT    PRIMARY KEY,
  dir          TEXT    NOT NULL,
  real_path    TEXT    NOT NULL,
  sensitive    INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_sandbox_grants_dir  ON sandbox_grants(real_path);
CREATE INDEX IF NOT EXISTS idx_sandbox_grants_active ON sandbox_grants(revoked_at);

-- 运行轨迹：一次 Agent 运行 = 1 条 trace，其下若干 span。
-- span 的 kind 与判据塔闭环三段对齐：act（工具动作）/ judge（判决）/ update（策略更新）。
CREATE TABLE IF NOT EXISTS agent_traces (
  id         TEXT    PRIMARY KEY,
  session_id TEXT    NOT NULL,
  root_name  TEXT    NOT NULL DEFAULT '',
  status     TEXT    NOT NULL DEFAULT 'running'
                       CHECK (status IN ('running', 'ok', 'error')),
  span_count INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_agent_traces_session ON agent_traces(session_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_traces_started ON agent_traces(started_at DESC);

CREATE TABLE IF NOT EXISTS agent_trace_spans (
  id          TEXT    PRIMARY KEY,
  trace_id    TEXT    NOT NULL REFERENCES agent_traces(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('act', 'judge', 'update')),
  name        TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'error')),
  detail      TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

-- 普通索引仅服务按 trace 的回放查询；UNIQUE 约束由 applyMigrations 020 补建，
-- 避免历史库存在重复 seq 时 SCHEMA_SQL 阶段就 CREATE UNIQUE INDEX 失败、阻断启动。
CREATE INDEX IF NOT EXISTS idx_agent_trace_spans_trace ON agent_trace_spans(trace_id, seq);

-- 程序化技能库：可复用的解题步骤，支持按描述/标签匹配。
CREATE TABLE IF NOT EXISTS skills (
  id          TEXT    PRIMARY KEY,
  name        TEXT    NOT NULL UNIQUE,
  description TEXT    NOT NULL DEFAULT '',
  tags_json   TEXT    NOT NULL DEFAULT '[]',
  steps_json  TEXT    NOT NULL DEFAULT '[]',
  match_score REAL    NOT NULL DEFAULT 0.7,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_skills_name ON skills(name);

-- 注：judge_* / policy_injections 刻意不建指向 sessions 的外键。
-- 它们是审计记录，价值在于「会话删了以后仍然能复盘当时的判决」，
-- 跟随级联删除会让证据链断掉。

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL,
  applied_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO schema_migrations (version, name, applied_at)
VALUES (1, '001-initial-agent-schema', 1761234567890);
`;
