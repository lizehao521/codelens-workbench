// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { TaskKind } from '@contracts/agent-stream';

/** 任务模式（v1.0 遗留 task 字段；枚举单一来源 = 跨端契约 TaskKind，含 verify） */
export type Task = TaskKind;

export type Role = 'user' | 'assistant';

export type MessageStatus = 'streaming' | 'done' | 'error' | 'aborted';

export type ThemeMode = 'system' | 'dark' | 'light';

/** 发送给 LLM 的历史消息（openapi ChatRequest.messages） */
export interface ChatMessage {
  role: Role;
  content: string;
}

export interface MessageError {
  code: string;
  message: string;
}
