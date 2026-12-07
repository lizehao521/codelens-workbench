/**
 * MCP manager: Client lifecycle per server (stdio only — remote MCP is out of
 * scope, spec 3). Spawn uses shell:false; the LLM key is never inherited.
 * Connection failures never affect builtin tools (AC-12 / S-5).
 *
 * Features:
 * - Heartbeat (ping) with configurable interval (default 30s)
 * - Exponential backoff auto-reconnect (max 5 retries, cap 60s)
 * - Tool manifest cache + capability detection (tools/list, resources/list, prompts/list)
 * - Graceful shutdown (SIGTERM child process, cleanup cache)
 */

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import type { ToolRegistry } from '../tools/registry.service.js';
import type { McpConfigStore, McpServerConfig } from './mcp-config.store.js';
import { adaptMcpTool } from './mcp-tool-adapter.js';

export type McpStatus = 'disconnected' | 'connecting' | 'connected' | 'failed';

export interface McpCapabilities {
  tools: boolean;
  resources: boolean;
  prompts: boolean;
}

export interface McpToolCacheEntry {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

interface LiveServer {
  client: Client;
  transport: StdioClientTransport;
  tools: string[];
  capabilities: McpCapabilities;
  toolCache: McpToolCacheEntry[];
  heartbeatTimer?: ReturnType<typeof setInterval>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  reconnectAttempts: number;
  lastHeartbeat: number;
}

export class McpManagerService {
  private readonly live = new Map<string, LiveServer>();
  /** A23-A-1：同一 serverId 的并发 connect 串行化，避免重复 spawn 导致子进程泄漏。 */
  private readonly connecting = new Map<string, Promise<{ status: McpStatus; tools: string[]; error?: string }>>();

  // Heartbeat configuration
  private readonly heartbeatIntervalMs: number;
  private readonly maxReconnectAttempts = 5;
  private readonly maxReconnectDelayMs = 60_000;

  constructor(
    private readonly store: McpConfigStore,
    private readonly registry: ToolRegistry,
    options: { heartbeatIntervalMs?: number } = {},
  ) {
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30_000;
  }

  isConnected(serverId: string): boolean {
    return this.live.has(serverId);
  }

  /** Canonical tool names currently registered for a connected server. */
  toolsOf(serverId: string): string[] {
    return this.live.get(serverId)?.tools ?? [];
  }

  /** Cached tool manifest for a connected server. */
  toolCacheOf(serverId: string): McpToolCacheEntry[] {
    return this.live.get(serverId)?.toolCache ?? [];
  }

  /** Detected capabilities for a connected server. */
  capabilitiesOf(serverId: string): McpCapabilities {
    return this.live.get(serverId)?.capabilities ?? { tools: false, resources: false, prompts: false };
  }

  statusOf(serverId: string): McpStatus {
    return this.live.has(serverId) ? 'connected' : 'disconnected';
  }

  /** Connects (or reconnects) a server and registers its tools. */
  async connect(serverId: string): Promise<{ status: McpStatus; tools: string[]; error?: string }> {
    const inFlight = this.connecting.get(serverId);
    if (inFlight) return inFlight;
    const task = this.#connectOnce(serverId);
    this.connecting.set(serverId, task);
    try {
      return await task;
    } finally {
      this.connecting.delete(serverId);
    }
  }

  async #connectOnce(serverId: string): Promise<{ status: McpStatus; tools: string[]; error?: string }> {
    const config: McpServerConfig | undefined = this.store.get(serverId);
    if (!config) return { status: 'failed', tools: [], error: 'MCP_SERVER_NOT_FOUND' };
    if (this.live.has(serverId)) {
      return { status: 'connected', tools: this.live.get(serverId)!.tools };
    }

    let transport: StdioClientTransport | undefined;
    try {
      transport = new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: { ...scrubEnv(process.env), ...config.env },
        cwd: config.cwd,
        stderr: 'ignore',
      });
      const client = new Client({ name: 'codelens-agent', version: '2.0.0' });
      await client.connect(transport);

      // Capability detection
      const capabilities = await this.#detectCapabilities(client);

      // Fetch and cache tool manifest
      const toolCache: McpToolCacheEntry[] = [];
      const tools: string[] = [];
      const conflicts: string[] = [];
      if (capabilities.tools) {
        const listed = await client.listTools();
        // Check for conflicts with builtin tools BEFORE registering
        const toolNames = listed.tools.map((t) => t.name);
        const conflictMsgs = this.registry.checkMcpServerConflicts(serverId, toolNames);
        if (conflictMsgs.length > 0) {
          // Conflicts found — abort connection, don't register any tools
          throw new Error(`工具名冲突：${conflictMsgs.join('；')}`);
        }
        for (const tool of listed.tools) {
          toolCache.push({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations,
          });
          const def = adaptMcpTool(serverId, tool, this);
          if (def) {
            this.registry.register(def, { overwrite: true });
            tools.push(def.name);
          }
        }
      }

      const liveServer: LiveServer = {
        client,
        transport,
        tools,
        capabilities,
        toolCache,
        reconnectAttempts: 0,
        lastHeartbeat: Date.now(),
      };
      this.live.set(serverId, liveServer);
      transport = undefined; // ownership transferred

      // Start heartbeat
      this.#startHeartbeat(serverId);

      return { status: 'connected', tools };
    } catch (err) {
      if (transport) {
        try { await transport.close(); } catch { /* best-effort */ }
      }
      this.registry.unregisterByMcpServer(serverId);
      const message = err instanceof Error ? err.message : String(err);
      // Schedule auto-reconnect if server is enabled
      if (config.enabled) {
        this.#scheduleReconnect(serverId, 0);
      }
      return { status: 'failed', tools: [], error: message.slice(0, 300) };
    }
  }

  async #detectCapabilities(client: Client): Promise<McpCapabilities> {
    const caps: McpCapabilities = { tools: false, resources: false, prompts: false };
    try {
      await client.listTools();
      caps.tools = true;
    } catch { /* ignore */ }
    try {
      await client.listResources();
      caps.resources = true;
    } catch { /* ignore */ }
    try {
      await client.listPrompts();
      caps.prompts = true;
    } catch { /* ignore */ }
    return caps;
  }

  /** Starts the heartbeat (ping) for a connected server. */
  #startHeartbeat(serverId: string): void {
    const live = this.live.get(serverId);
    if (!live) return;

    const timer = setInterval(async () => {
      const current = this.live.get(serverId);
      if (!current) return; // already disconnected

      try {
        await current.client.ping();
        current.lastHeartbeat = Date.now();
        // Reset reconnect attempts on successful heartbeat
        current.reconnectAttempts = 0;
      } catch {
        // Heartbeat failed — stop heartbeat and trigger reconnect
        this.#stopHeartbeat(serverId);
        if (current.reconnectAttempts < this.maxReconnectAttempts) {
          this.#scheduleReconnect(serverId, current.reconnectAttempts);
        } else {
          // Max retries exceeded — mark as failed
          void this.#markFailed(serverId, '心跳丢失，超过最大重试次数');
        }
      }
    }, this.heartbeatIntervalMs);

    // Don't prevent process exit
    if (timer.unref) timer.unref();
    live.heartbeatTimer = timer;
  }

  #stopHeartbeat(serverId: string): void {
    const live = this.live.get(serverId);
    if (live?.heartbeatTimer) {
      clearInterval(live.heartbeatTimer);
      live.heartbeatTimer = undefined;
    }
  }

  /** Schedules a reconnect with exponential backoff. */
  #scheduleReconnect(serverId: string, attempt: number): void {
    const live = this.live.get(serverId);
    if (!live) return;

    const delay = Math.min(1000 * Math.pow(2, attempt), this.maxReconnectDelayMs);
    const timer = setTimeout(async () => {
      const current = this.live.get(serverId);
      if (!current) return; // already cleaned up
      current.reconnectAttempts = attempt + 1;
      await this.#connectOnce(serverId);
    }, delay);

    if (timer.unref) timer.unref();
    live.reconnectTimer = timer;
  }

  /** Marks a server as failed and cleans up. */
  async #markFailed(serverId: string, error: string): Promise<void> {
    const live = this.live.get(serverId);
    if (live) {
      this.#stopHeartbeat(serverId);
      if (live.reconnectTimer) {
        clearTimeout(live.reconnectTimer);
        live.reconnectTimer = undefined;
      }
      try { await live.client.close(); } catch { /* best-effort */ }
      this.live.delete(serverId);
    }
    this.registry.unregisterByMcpServer(serverId);
    // Update config with last error if needed
    const config = this.store.get(serverId);
    if (config) {
      this.store.patch(serverId, { /* lastError not in config schema */ });
    }
  }

  /** Disconnects and unregisters the server's tools (they vanish for the model). */
  async disconnect(serverId: string): Promise<{ status: McpStatus; tools: string[] }> {
    const live = this.live.get(serverId);
    if (live) {
      this.#stopHeartbeat(serverId);
      if (live.reconnectTimer) {
        clearTimeout(live.reconnectTimer);
        live.reconnectTimer = undefined;
      }
      try {
        await live.client.close();
      } catch {
        // transport teardown is best-effort
      }
      this.live.delete(serverId);
    }
    this.registry.unregisterByMcpServer(serverId);
    return { status: 'disconnected', tools: [] };
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ content: Array<Record<string, unknown>>; isError: boolean }> {
    const live = this.live.get(serverId);
    if (!live) throw new Error(`MCP server ${serverId} is not connected`);
    const result = await live.client.callTool({ name: toolName, arguments: args }, { signal });
    return { content: result.content ?? [], isError: result.isError === true };
  }

  /** Health snapshot for GET /api/health. */
  health(): { servers: number; healthy: number } {
    let servers = 0;
    let healthy = 0;
    for (const config of this.store.load()) {
      servers += 1;
      if (this.live.has(config.id)) healthy += 1;
    }
    return { servers, healthy };
  }

  /** Closes every live client (process shutdown). */
  async closeAll(): Promise<void> {
    for (const serverId of [...this.live.keys()]) {
      await this.disconnect(serverId);
    }
  }

  /** Gets the last heartbeat timestamp for a server. */
  lastHeartbeat(serverId: string): number | null {
    return this.live.get(serverId)?.lastHeartbeat ?? null;
  }

  /** Gets the reconnect attempt count for a server. */
  reconnectAttempts(serverId: string): number {
    return this.live.get(serverId)?.reconnectAttempts ?? 0;
  }
}

/**
 * A23-A-4：机密键匹配用词边界，避免误杀 MONKEY / KEYBOARD_LAYOUT / AUTHOR_NAME / XAUTHORITY 等
 * 仅「包含」敏感子串的正常变量。匹配形如 API_KEY / TOKEN / xxx_SECRET / PASSWORD / AUTH_TOKEN：
 * 敏感词须为整个键、或以 _ 分隔的独立段。
 */
const SECRET_KEY_RE = /(^|[_-])(key|token|secret|password|auth|credential)([_-]|$)/i;

/** Strips secrets from the inherited environment before spawning a child. */
function scrubEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (SECRET_KEY_RE.test(key)) continue;
    out[key] = value;
  }
  // Keep PATH and platform essentials so `npx` resolves.
  for (const key of ['PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP']) {
    if (env[key] !== undefined) out[key] = env[key];
  }
  return out;
}