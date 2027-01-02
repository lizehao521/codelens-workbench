// R149-B4：自 types/index.ts 按领域原样切出（仅搬移声明，字段零变化）。
import type { ApprovalMode, RiskLevel, ToolCategory, ToolSource } from './tools';

// ── 设置页契约 ──────────────────────────────────────────────

export interface ToolDefinitionPublic {
  name: string;
  wireName: string;
  displayName: string;
  category: ToolCategory;
  description?: string;
  inputSchema?: Record<string, unknown>;
  risk: RiskLevel;
  approvalMode: ApprovalMode;
  enabled?: boolean;
  source: ToolSource;
  timeoutMs?: number;
  mcpServerId?: string | null;
}

export type McpServerStatus = 'disconnected' | 'connecting' | 'connected' | 'failed';

export interface McpCapabilities {
  tools: boolean;
  resources: boolean;
  prompts: boolean;
}

export interface McpToolCacheEntry {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

export interface McpToolInfo {
  name: string;
  description?: string;
  risk: RiskLevel;
  enabled: boolean;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

export interface McpServer {
  id: string;
  name: string;
  command: string;
  args: string[];
  enabled?: boolean;
  status: McpServerStatus;
  tools: string[];
  toolInfo?: McpToolInfo[];
  capabilities?: McpCapabilities;
  toolCache?: McpToolCacheEntry[];
  lastHeartbeat?: number | null;
  reconnectAttempts?: number;
  lastError?: string | null;
  connectedAt?: number | null;
}

export interface SecurityBoundary {
  httpAllowlist: { host: string; wildcard: boolean }[];
  fsRoot: string;
  toolTimeoutMs: number;
  taskRetryBudget: number;
}
