/** SCHEMA DDL 前半段纯 SQL（从 schema.ts 逐字切出的纯 SQL 片段；改动须保持拼接字节一致，并同步增量迁移）。 */

// sessions.channel_mode 的 CHECK 取值须与 types/contracts/session.ts CHANNEL_MODES 同步（SQLite CHECK 不能引用 TS 常量；改枚举须同步 CHECK + 迁移）
export const SCHEMA_DDL_CORE =
  `CREATE TABLE IF NOT EXISTS sessions (
  id                     TEXT PRIMARY KEY,
  title                  TEXT    NOT NULL DEFAULT '新会话',
  provider               TEXT    NOT NULL,
  model                  TEXT    NOT NULL,
  channel_mode           TEXT    NOT NULL DEFAULT 'auto'
                                CHECK (channel_mode IN ('auto', 'native', 'react')),
  degraded               INTEGER NOT NULL DEFAULT 0,
  message_count          INTEGER NOT NULL DEFAULT 0,
  total_tokens           INTEGER NOT NULL DEFAULT 0,
  device_token_hash      TEXT,
  recovery_code_hash     TEXT,
  recovery_code_used_at  INTEGER,
  recovery_failed_count  INTEGER NOT NULL DEFAULT 0,
  recovery_locked_until  INTEGER,
  summary                TEXT,
  thinking_level         INTEGER NOT NULL DEFAULT 1
                                CHECK (thinking_level IN (0, 1, 2, 3)),
  project                TEXT    NOT NULL DEFAULT '默认',
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_device   ON sessions(device_token_hash);

CREATE TABLE IF NOT EXISTS messages (
  id                TEXT PRIMARY KEY,
  session_id        TEXT    NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  seq               INTEGER NOT NULL,
  role              TEXT    NOT NULL
                          CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content           TEXT    NOT NULL DEFAULT '',
  segments_json     TEXT,
  reasoning_content TEXT,
  tool_calls_json   TEXT,
  tool_call_id      TEXT,
  finish_reason     TEXT,
  usage_json        TEXT,
  tokens            INTEGER NOT NULL DEFAULT 0,
  is_summary        INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_session_seq    ON messages(session_id, seq);
CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_messages_session_seq ON messages(session_id, seq);

CREATE TABLE IF NOT EXISTS tool_calls (
  id             TEXT PRIMARY KEY,
  session_id     TEXT    NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  message_id     TEXT             REFERENCES messages(id) ON DELETE SET NULL,
  call_id        TEXT    NOT NULL,
  tool_name      TEXT    NOT NULL,
  tool_wire_name TEXT    NOT NULL,
  display_name   TEXT    NOT NULL,
  category       TEXT    NOT NULL CHECK (category IN ('http', 'file', 'compute', 'mcp')),
  source         TEXT    NOT NULL CHECK (source IN ('builtin', 'mcp')),
  risk           TEXT    NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
  approval_mode  TEXT    NOT NULL CHECK (approval_mode IN ('none', 'soft', 'hard', 'two_step')),
  channel        TEXT    NOT NULL CHECK (channel IN ('native', 'react')),
  iteration      INTEGER NOT NULL DEFAULT 0,
  args_json      TEXT    NOT NULL DEFAULT '{}',
  args_digest    TEXT, args_repaired_from TEXT,
  status         TEXT    NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'running', 'success',
                                          'failed', 'timeout', 'rejected', 'skipped')),
  error_kind     TEXT,
  error_msg      TEXT,
  result_ref     TEXT,
  result_summary TEXT,
  truncated      INTEGER NOT NULL DEFAULT 0,
  started_at     INTEGER,
  ended_at       INTEGER,
  duration_ms    INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_toolcalls_session     ON tool_calls(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_toolcalls_message     ON tool_calls(message_id);
CREATE INDEX IF NOT EXISTS idx_toolcalls_name_status ON tool_calls(tool_name, status);
CREATE INDEX IF NOT EXISTS idx_toolcalls_digest      ON tool_calls(session_id, tool_name, args_digest);

CREATE TABLE IF NOT EXISTS tool_results (
  id             TEXT PRIMARY KEY,
  tool_call_id   TEXT    NOT NULL REFERENCES tool_calls(id) ON DELETE CASCADE,
  inline_preview TEXT,
  artifact_path  TEXT,
  bytes          INTEGER NOT NULL DEFAULT 0,
  truncated      INTEGER NOT NULL DEFAULT 0,
  sha256         TEXT,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_toolresults_call ON tool_results(tool_call_id);

CREATE TABLE IF NOT EXISTS approvals (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT    NOT NULL REFERENCES sessions(id)   ON DELETE CASCADE,
  tool_call_id          TEXT    NOT NULL REFERENCES tool_calls(id) ON DELETE CASCADE,
  tool_name             TEXT    NOT NULL,
  args_digest           TEXT    NOT NULL,
  challenge_token_hash  TEXT    NOT NULL,
  status                TEXT    NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'decided', 'expired',
                                                   'aborted', 'revised')),
  decision              TEXT             CHECK (decision IN ('allow_once', 'allow_session',
                                                            'reject', 'revised')),
  reason                TEXT,
  mismatch_count        INTEGER NOT NULL DEFAULT 0,
  last_mismatch_at      INTEGER,
  last_mismatch_detail  TEXT,
  revised_from_id       TEXT,
  revise_depth          INTEGER NOT NULL DEFAULT 0,
  expires_at            INTEGER NOT NULL,
  decided_at            INTEGER,
  created_at            INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_approvals_session ON approvals(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_approvals_call    ON approvals(tool_call_id);
CREATE INDEX IF NOT EXISTS idx_approvals_status  ON approvals(status, expires_at);

CREATE TRIGGER IF NOT EXISTS trg_approvals_decision_once
BEFORE UPDATE OF decision ON approvals
WHEN OLD.decision IS NOT NULL AND NEW.decision IS NOT OLD.decision
BEGIN
  SELECT RAISE(ABORT, 'APPROVAL_DECISION_IMMUTABLE');
END;

CREATE TABLE IF NOT EXISTS provider_capabilities (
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

CREATE INDEX IF NOT EXISTS idx_capabilities_probed ON provider_capabilities(probed_at DESC);

-- 上游模型同步：最近一次成功快照（重启后首拉前仍有上次数据作为兜底合并）
CREATE TABLE IF NOT EXISTS provider_models (
  provider          TEXT    NOT NULL,
  model             TEXT    NOT NULL,
  provider_name     TEXT    NOT NULL DEFAULT '',
  base_url          TEXT    NOT NULL DEFAULT '',
  default_model     TEXT    NOT NULL DEFAULT '',
  docs_url          TEXT    NOT NULL DEFAULT '',
  model_name        TEXT    NOT NULL DEFAULT '',
  capabilities_json TEXT,
  synced_at         INTEGER NOT NULL,
  -- EOL 自动探测字段
  probe_status      TEXT    NOT NULL DEFAULT 'unknown'
                           CHECK (probe_status IN ('unknown', 'supported', 'deprecated', 'unavailable')),
  last_probed_at    INTEGER,
  deprecated_at     INTEGER,
  PRIMARY KEY (provider, model)
);

CREATE INDEX IF NOT EXISTS idx_provider_models_probe_status ON provider_models(probe_status);
CREATE INDEX IF NOT EXISTS idx_provider_models_last_probed ON provider_models(last_probed_at DESC);

-- 上游模型同步：每次同步尝试的状态/异常记录（成功/失败/禁用）
CREATE TABLE IF NOT EXISTS model_sync_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at INTEGER NOT NULL,
  status      TEXT    NOT NULL CHECK (status IN ('success', 'error', 'disabled')),
  attempt     INTEGER NOT NULL DEFAULT 1,
  message     TEXT    NOT NULL,
  detail      TEXT,
  source_url  TEXT    NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_model_sync_log_occurred ON model_sync_log(occurred_at DESC);

-- 兜底 Key 用量记账（A-01/A-02）：按 scope+key+UTCDay 累计 token 与运行次数。
-- 预算/试用闸持久化到 DB，进程重启不丢计数（内存限流器无法满足财务级预算）。
CREATE TABLE IF NOT EXISTS fallback_usage (
  scope        TEXT    NOT NULL CHECK (scope IN ('global', 'ip')),
  key          TEXT    NOT NULL,
  period_start INTEGER NOT NULL,
  tokens       INTEGER NOT NULL DEFAULT 0,
  runs         INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (scope, key, period_start)
);

CREATE INDEX IF NOT EXISTS idx_fallback_usage_period ON fallback_usage(period_start, scope);

-- 强化内核 Update 闭环：版本化策略 π（自我修改的唯一表面，每次修改可回滚）。
-- 当前 π = version 最大的行；source_judgment 记录触发本次修改的判决 r（r 必须来自 Judge）。
CREATE TABLE IF NOT EXISTS policy_versions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  version           INTEGER NOT NULL UNIQUE,
  policy_json       TEXT    NOT NULL,
  parent_version    INTEGER,
  source_judgment   TEXT,
  created_at        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_policy_versions_version ON policy_versions(version DESC);

-- 沙箱权限配置（sandbox-permission）：单行（id=1）持久化 allowDirs + autoApprove。
-- allowDirs 仅存经服务端硬校验后的 realpath 绝对目录；autoApprove 控制高危操作是否免审批。
CREATE TABLE IF NOT EXISTS sandbox_permission_config (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  config_json TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL
);
`;
