// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { ChannelMode, ThinkingLevel } from '@contracts/session';
import type { MessageStatus, Role } from './core';
import type { Segment } from './message';
import type { ApprovalMode, RiskLevel, ToolCallStatus, ToolCategory, ToolSource } from './tools';

// ── 服务端会话（SQLite 持久化，AC-05） ───────────────────────

/** GET /api/v1/sessions 列表项 / 创建返回的 session 投影 */
export interface ServerSession {
  id: string;
  title: string;
  provider: string;
  model: string;
  channelMode: ChannelMode;
  degraded: boolean;
  messageCount: number;
  totalTokens: number;
  createdAt: number;
  updatedAt: number;
  /** 会话级思考深度档位（后端 sessions.thinking_level 回显） */
  thinkingLevel?: ThinkingLevel;
  /** 片4：归档分组维度（默认「默认」组）。 */
  project?: string;
  /** 片4：规则式自动摘要（{ at, text } 或字符串；null = 未生成）。 */
  summary?: { at: number; text: string } | string | null;
}

/** GET /api/v1/sessions/:id 详情内的消息行（segments 已由服务端 JSON 化） */
export interface SessionMessageRow {
  id: string;
  seq: number;
  role: Role;
  content: string;
  segments: Segment[] | null;
  tokens: number;
  isSummary: boolean;
  createdAt: number;
  /** 本地流式态（服务端详情不带；刷新后由 reconcile 覆盖） */
  status?: MessageStatus;
  /** 本地流式 reasoning 文本（thinking 模型）；reasoningContent 为服务端回传原文 */
  reasoningText?: string; reasoningContent?: string | null;
}

/** GET /api/v1/sessions/:id 详情内的工具调用行（审计一等公民） */
export interface SessionToolCallRow {
  id: string;
  callId: string;
  /** 所属 assistant 消息 id（segments 含该 tool 段的那条）；消息被删后为 null */
  messageId?: string | null;
  toolName: string;
  displayName?: string | null;
  category: ToolCategory;
  source: ToolSource;
  risk: RiskLevel;
  approvalMode: ApprovalMode;
  channel: 'native' | 'react';
  iteration: number;
  arguments: Record<string, unknown> | string;
  status: ToolCallStatus;
  resultSummary?: string | null;
  resultRef?: string | null;
  durationMs?: number | null;
  truncated: boolean;
  startedAt?: number | null;
  endedAt?: number | null;
  errorKind?: string | null;
  /** 服务端落库的错误原文（error_msg）；detail 投影自 P1-6 起返回 */
  errorMessage?: string | null;
}

/** 详情内的审批历史行（审计用） */
export interface SessionApprovalRow {
  id: string;
  toolCallId: string;
  toolName: string;
  status: string;
  decision: string | null;
  decidedAt: number | null;
}

export interface SessionDetail {
  session: ServerSession;
  messages: SessionMessageRow[];
  toolCalls: SessionToolCallRow[];
  /**
   * 审批历史（仅审计展示）。注意：pending 挑战无法在这里恢复——
   * 审批 token 只存在于 SSE 流内（detail 不返回），且客户端断开即中止
   * 服务端 run，刷新后不存在"仍可操作"的待批挑战（P1-6 决策记录）。
   */
  approvals?: SessionApprovalRow[];
}

export interface SessionListResponse {
  items: ServerSession[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}
