// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { ChannelMode } from '@contracts/session';
import type { ChatMessage, Task, ThemeMode } from './core';
import type { Message } from './message';

// ── v1.0 遗留（保留兼容） ────────────────────────────────────

export interface CodeContext {
  language: string;
  filename?: string;
  code: string;
}

export interface Session {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  codeContext: CodeContext;
  /** 本会话记住的授权条数（allow_session 累加，用于 ShieldCheck 标记） */
  grantedApprovals?: number;
}

export interface Settings {
  provider: string;
  model: string;
  apiKey: string;
  /** 是否把 BYOK 密钥持久化到 localStorage；默认 false（仅内存态） */
  rememberApiKey?: boolean;
  customBaseUrl?: string;
  theme: ThemeMode;
  /** Agent 通道偏好（AC-01：auto 时跟随服务端能力探测） */ channelMode?: ChannelMode;
}

/** 模型调用限制（/providers limits 字段）。null = 上游未标注。 */
export interface ModelLimits {
  maxOutputTokens: number | null;
  rateLimitRpm: number | null;
  rateLimitTpm: number | null;
  maxConcurrent: number | null;
}

/** 模型能力（/providers capabilities 字段，服务端已合并探测/同步/默认三级）。 */
export interface ModelCapabilities {
  nativeTools: boolean;
  toolChoiceValues: string[];
  contextWindow: number;
  retainReasoningContent: boolean;
  requireToolStreamFlag: boolean;
  explicitParallelToolCalls: boolean;
}

export type ModelProbeStatus = 'unknown' | 'supported' | 'unsupported' | 'failed';

export interface ProviderModel {
  id: string;
  name: string;
  /** 能力（降级目录可能缺失 → 显示「未知」） */
  capabilities?: ModelCapabilities;
  /** 调用限制（降级目录可能缺失） */
  limits?: ModelLimits;
  /** 探测状态 */
  probeStatus?: ModelProbeStatus;
}

export interface Provider {
  id: string;
  name: string;
  baseUrl: string;
  models: ProviderModel[];
  defaultModel: string;
  docsUrl: string;
}

export interface ChatRequest {
  provider: string;
  model: string;
  apiKey?: string;
  task: Task;
  messages: ChatMessage[];
  codeContext?: CodeContext;
  temperature?: number;
  maxTokens?: number;
  customBaseUrl?: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResponse {
  content: string;
  finishReason: string;
  usage?: TokenUsage;
}

export type SSEEventType = 'meta' | 'delta' | 'done' | 'error'
  | 'warning';

export interface SSEMeta {
  provider: string;
  model: string;
}

export interface SSEDelta {
  text: string;
}

export interface SSEDone {
  finishReason: string;
  usage?: TokenUsage;
}

export interface SSEError {
  code: string;
  message: string;
}

/** openapi 错误码表 + 客户端网络错误 */
export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'MISSING_API_KEY'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'NETWORK_ERROR';
