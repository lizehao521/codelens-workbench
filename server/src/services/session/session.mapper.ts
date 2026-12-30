/**
 * 会话行 → API DTO 的纯映射层（F-17 / §5 批次 3.2）。
 * 从 controllers/sessions.controller.ts 原样迁出，零 Express 依赖；
 * 坏 JSON 降级为原文或 null，绝不抛错使整条会话 500（AUDIT-017）。
 */

import type { SessionRow } from '../../repositories/session.repository.js';
import type { MessageRow } from '../../repositories/message.repository.js';
import type { ToolCallRow } from '../../repositories/tool-call.repository.js';
import type { ApprovalRow } from '../../repositories/approval.repository.js';

export function publicSession(row: SessionRow) {
  return {
    id: row.id,
    title: row.title,
    provider: row.provider,
    model: row.model,
    channelMode: row.channel_mode,
    degraded: row.degraded === 1,
    messageCount: row.message_count,
    totalTokens: row.total_tokens,
    thinkingLevel: row.thinking_level,
    project: row.project,
    summary: row.summary ? safeParseSummary(row.summary) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 摘要列是 JSON 文本（{ at, text }）；坏 JSON 降级为原文，绝不 500。 */
export function safeParseSummary(value: string | null): { at: number; text: string } | string | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && typeof parsed.text === 'string') return parsed;
    return value;
  } catch {
    return value;
  }
}

/** 损坏的 JSON 字段返回 null 而非抛出，避免整条会话详情 500（AUDIT-017）。 */
export function safeParseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function toMessageView(row: MessageRow) {
  return {
    id: row.id,
    seq: row.seq,
    role: row.role,
    content: row.content,
    reasoningContent: row.reasoning_content,
    segments: safeParseJson(row.segments_json),
    tokens: row.tokens,
    isSummary: row.is_summary === 1,
    createdAt: row.created_at,
  };
}

export function toToolCallView(row: ToolCallRow) {
  return {
    id: row.id,
    callId: row.call_id,
    // message_id 即「segments 含该 tool 段的 assistant 消息」——前端回看时按它
    // 把审计行挂回消息（P1-6）；删消息时 ON DELETE SET NULL，为空即无所属消息。
    messageId: row.message_id,
    toolName: row.tool_name,
    displayName: row.display_name,
    category: row.category,
    source: row.source,
    risk: row.risk,
    approvalMode: row.approval_mode,
    channel: row.channel,
    iteration: row.iteration,
    arguments: safeParseJson(row.args_json),
    argsRepairedFrom: row.args_repaired_from,
    status: row.status,
    resultSummary: row.result_summary,
    resultRef: row.result_ref,
    durationMs: row.duration_ms,
    truncated: row.truncated === 1,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    errorKind: row.error_kind,
    errorMessage: row.error_msg,
  };
}

export function toApprovalView(row: ApprovalRow) {
  return {
    id: row.id,
    toolCallId: row.tool_call_id,
    toolName: row.tool_name,
    status: row.status,
    decision: row.decision,
    decidedAt: row.decided_at,
  };
}
