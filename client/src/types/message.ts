// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { TokenUsage } from './chat';
import type { MessageError, MessageStatus, Role, Task } from './core';

export type ContextNoticeReason =
  | 'compacted'
  | 'compaction_failed'
  | 'tool_result_compressed'
  | 'truncated';

export interface ContextNotice {
  id: string;
  reason: ContextNoticeReason;
  removedMessages?: number;
  estimatedTokensBefore?: number;
  estimatedTokensAfter?: number;
  summaryPreview?: string;
}

/**
 * 消息内容段。tool 段只存 callId —— SSE 高频事件只改 toolCallStore.byId[callId]，
 * 不重写 segments 数组（否则整条消息全量 re-render）。
 */
export type Segment =
  | { type: 'text'; text: string }
  | { type: 'tool'; callId: string }
  | { type: 'notice'; notice: ContextNotice };

/** 任务结束成本（done 事件 + 客户端计时） */
export interface TaskRunInfo {
  iteration: number;
  toolCallCount: number;
  elapsedMs: number;
  usage?: TokenUsage;
  finishReason?: string;
}

export interface Message {
  id: string;
  role: Role;
  content: Segment[];
  /** 触发本条 AI 消息的能力（v1.0 遗留，assistant 消息可能有值） */
  task?: Task;
  createdAt: number;
  status: MessageStatus;
  error?: MessageError;
  /** 思考摘要（reasoning 事件累积），无则不渲染 ReasoningLine */
  reasoning?: string;
  /** 任务结束成本（仅 assistant 末条） */
  run?: TaskRunInfo;
}
