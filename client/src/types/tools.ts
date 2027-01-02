// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。

// ── Agent 工具调用平台：Segment 消息模型（架构 C-6） ──────────

export type ToolCategory = 'http' | 'file' | 'compute' | 'mcp';
export type ToolSource = 'builtin' | 'mcp';
export type RiskLevel = 'low' | 'medium' | 'high';
export type ApprovalMode = 'none' | 'soft' | 'hard' | 'two_step';

/** 七态状态机（openapi SseToolResult.status） */
export type ToolCallStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'timeout'
  | 'rejected'
  | 'skipped';

/** SSE tool_result.error.kind 枚举（新增 kind 走前端兜底分支，不崩） */
export type ToolErrorKind =
  | 'invalid_args'
  | 'not_found'
  | 'security'
  | 'timeout'
  | 'rate_limit'
  | 'network'
  | 'upstream'
  | 'mcp'
  | 'circuit_open'
  | 'internal';

export interface ToolCallError {
  code: string;
  kind?: string;
  message: string;
  suggestion?: string;
  retryable?: boolean;
}

/** 工具调用视图模型（toolCallStore.byId 的值；tool segment 只存 callId 引用它） */
export interface ToolCallVM {
  callId: string;
  /** 规范名（点号），永不显示线上名（下划线） */
  name: string;
  displayName?: string;
  category: ToolCategory;
  source: ToolSource;
  /** MCP 来源时 = server 名 */
  mcpServer?: string;
  risk: RiskLevel;
  approvalMode: ApprovalMode;
  arguments: Record<string, unknown> | string;
  status: ToolCallStatus;
  iteration: number;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  /** tool_progress.message 或 stage 派生文案 */
  progress?: string;
  /** 服务端下发的摘要，前端原样渲染不做二次拼装 */
  summary?: string;
  resultText?: string;
  resultKind?: 'json' | 'text';
  contentType?: string;
  bytes?: number;
  truncated?: boolean;
  artifactPath?: string;
  resultId?: string;
  error?: ToolCallError;
  retryCount: number;
  /** 重试成功后记录「重试 N 次后成功」 */
  retrySucceededAfter?: number;
  /** 关联的挑战 id（tool_approval_required） */
  approvalId?: string;
  /** R6：可逆调用的执行后独立复核（并行回填） */
  review?: ReviewResult;
  effect?: EffectPreview | null;
  diff?: EffectPreview['diff'];
  /** 可逆调用已执行、复核尚未回填 */
  reviewPending?: boolean;
  /** E：本次沿用了同一 run 内上一次可逆授权（不弹卡，仅一行提示） */
  dedupNote?: { grantId: string; step: number; text: string };
}
export interface EffectItem {
  path: string;
  kind: 'file' | 'dir' | 'command' | 'url';
  exists: boolean;
  bytes: number | null;
  itemCount?: number;
}

export interface EffectPreview {
  reversible: boolean;
  summary: string;
  items: EffectItem[];
  itemCount: number;
  recoverable: boolean;
  recoveryNote: string | null;
  grantDir?: string | null;
  diff?: { path: string; added: number; removed: number; preview: string }[];
}

export interface ReviewFinding {
  severity: 'low' | 'medium' | 'high';
  claim: string;
  factRef?: string;
}

export interface ReviewResult {
  status: 'confirmed' | 'underestimated' | 'unexec';
  findings: ReviewFinding[];
  reason?: string;
  usage: { promptTokens: number; completionTokens: number };
  latencyMs: number;
  model: string;
  promptVersion: string;
}
