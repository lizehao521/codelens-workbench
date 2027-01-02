// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { ApprovalDecision } from './approvals';
import type { TokenUsage } from './chat';
import type { ContextNoticeReason } from './message';
import type { ApprovalMode, EffectPreview, RiskLevel, ToolCallError, ToolCallStatus, ToolCategory, ToolSource } from './tools';

// ── SSE 事件（事件名一律下划线，见 spec §11 已知坑） ──────────

export type AgentSSEEventType =
  | 'stage'
  | 'meta'
  | 'delta'
  | 'reasoning'
  | 'tool_call'
  | 'tool_progress'
  | 'tool_result'
  | 'tool_approval_required'
  | 'approval_dedup'
  | 'result_review'
  | 'review_result'
  | 'sandbox_grant_required'
  | 'run_report'
  | 'context_notice'
  | 'done'
  | 'error'
  | 'warning' | 'slot_degraded';

export interface AgentStagePayload {
  runId: string;
  stage:
    | 'connecting'
    | 'upstream_first_byte'
    | 'reasoning'
    | 'content'
    | 'done'
    | 'upstream_error'
    | 'upstream_timeout'
    | 'aborted' | 'refining' | 'planning';
  at: number;
  elapsedMs: number;
  detail: string | null;
}

export interface AgentMetaPayload {
  sessionId: string;
  messageId?: string;
  provider: string;
  model: string;
  channel: 'native' | 'react';
  degraded?: boolean;
  degradedReason?: string | null;
  iteration?: number;
  contextWindow?: number;
  estimatedPromptTokens?: number;
  toolCount?: number;
  switchedFrom?: string | null;
  switchReason?: string | null;
}

export interface AgentDeltaPayload {
  text: string;
}

export interface AgentReasoningPayload {
  text: string;
}

export interface AgentToolCallPayload {
  callId: string;
  name: string;
  displayName?: string;
  category: ToolCategory;
  arguments: Record<string, unknown> | string;
  risk: RiskLevel;
  approvalMode: ApprovalMode;
  source?: ToolSource;
  iteration: number;
  status: 'pending';
}

export interface AgentToolProgressPayload {
  callId: string;
  stage: string;
  message?: string;
  at?: number;
}

export interface AgentToolResultPayload {
  callId: string;
  name: string;
  status: ToolCallStatus;
  summary?: string;
  data?: Record<string, unknown> | null;
  truncated?: boolean;
  durationMs?: number;
  resultId?: string;
  error?: ToolCallError;
}

export interface AgentApprovalPayload {
  callId: string;
  name: string;
  displayName?: string;
  category?: ToolCategory;
  arguments: Record<string, unknown>;
  risk: RiskLevel;
  approvalMode: 'soft' | 'hard' | 'two_step';
  reason: string;
  approvalId: string;
  approvalToken: string;
  expiresAt: number;
  iteration?: number;
  /** R6：不可逆操作的后果预览（路径/存在性/字节数/条目数/可恢复性） */
  effect?: EffectPreview | null;
}

/** E：可逆写入第二次起沿用上次授权时的一行提示（不弹审批卡）。 */
export interface AgentApprovalDedupPayload {
  callId: string;
  name: string;
  reusedGrantId: string;
  reusedStep: number;
  text: string;
}

export interface AgentContextNoticePayload {
  reason: ContextNoticeReason;
  removedMessages?: number;
  estimatedTokensBefore?: number;
  estimatedTokensAfter?: number;
  summaryPreview?: string;
}

export interface AgentDonePayload {
  finishReason: string;
  iteration: number;
  toolCallCount: number;
  messageId: string;
  usage?: TokenUsage;
  /** B-07：首 token 延迟（ms）；无内容时 null。 */
  firstTokenMs?: number | null;
}

export interface AgentErrorPayload {
  code: string;
  message: string;
  retryable?: boolean;
}

// ── 请求体 ──────────────────────────────────────────────────
// 批次 2.2：请求体唯一来源 `@contracts/agent-stream`（含 rsiMeasure/rsiMeasureSamples/writeScope 与槽位字段）。
export type { AgentStreamRequest } from '@contracts/agent-stream';
export interface ApprovalSubmitRequest {
  token: string;
  decision: ApprovalDecision;
  reason?: string;
  arguments?: Record<string, unknown>;
}
