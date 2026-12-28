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
import { adaptMcpTool, dedupeMcpCanonicalNames } from './mcp-tool-adapter.js';
import { connectEnabledServers } from './mcp-autoconnect.js';
import { detectCapabilities } from './mcp-capabilities.js';
import { resolveServerEntryPaths } from './mcp-path-discipline.js';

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
  lastHeartbeat: number; connectedAt: number;
}

export class McpManagerService {
  private readonly live = new Map<string, LiveServer>();
  /** A23-A-1：同一 serverId 的并发 connect 串行化，避免重复 spawn 导致子进程泄漏。 */
  private readonly connecting = new Map<string, Promise<{ status: McpStatus; tools: string[]; error?: string }>>();
  /** 重连计时器与尝试次数独立于 live：初始连接失败时 live 还不存在，旧实现因此永不重试。 */
  private readonly reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly reconnectAttemptCounts = new Map<string, number>();
  private readonly lastErrors = new Map<string, string>(); // 最近一次连接失败原因（failed 态依据；成功 / 主动断开后清空）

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

  /** 启动即连：把配置里 enabled 的 server 逐个连上（best-effort，永不抛出）。 */
  connectEnabled(): void {
    void connectEnabledServers(this.store, this);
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
    if (this.live.has(serverId)) return 'connected';
    if (this.connecting.has(serverId)) return 'connecting';
    return this.lastErrors.has(serverId) ? 'failed' : 'disconnected'; // 四态：connected > connecting > failed > disconnected
  }
  connectedAtOf(serverId: string): number | null { return this.live.get(serverId)?.connectedAt ?? null; } // 连接完成时刻（稳定，不随请求变；未连接 null）
  lastErrorOf(serverId: string): string | null { return this.lastErrors.get(serverId) ?? null; } // 最近失败原因；成功 / 断开后清空

  /** Connects (or reconnects) a server and registers its tools. */
  async connect(serverId: string): Promise<{ status: McpStatus; tools: string[]; error?: string }> {
    const inFlight = this.connecting.get(serverId);
    if (inFlight) return inFlight;
    // 显式 connect 视为人工重试：取消后台退避、重置尝试计数。
    this.#clearReconnect(serverId);
    this.reconnectAttemptCounts.delete(serverId);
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
      // 路径纪律（backlog mcp-config-absolute-path-drift）：配置里的相对 args / env
      // 一律按该 server 的 cwd（显式优先，否则进程 cwd）解析成绝对路径。不这样做，
      // 相对路径会随进程 cwd 漂移 —— 开发机与沙箱 spawn 的不是同一个文件。
      const entry = resolveServerEntryPaths(config, process.cwd());
      transport = new StdioClientTransport({
        command: entry.command,
        args: entry.args,
        env: { ...scrubEnv(process.env), ...entry.env },
        cwd: entry.cwd,
        stderr: 'ignore',
      });
      const client = new Client({ name: 'codelens-agent', version: '2.0.0' });
      await client.connect(transport);

      // Capability detection
      const capabilities = await detectCapabilities(client);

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
        // 折叠撞名（get-issue / get issue）必须消歧：注册走 overwrite:true 会静默覆盖。
        const canonicalByTool = dedupeMcpCanonicalNames(serverId, toolNames);
        for (const tool of listed.tools) {
          toolCache.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: tool.annotations });
          const def = adaptMcpTool(serverId, tool, this, undefined, canonicalByTool.get(tool.name));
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
        lastHeartbeat: Date.now(), connectedAt: Date.now(),
      };
      this.live.set(serverId, liveServer);
      transport = undefined; // ownership transferred
      this.reconnectAttemptCounts.delete(serverId); this.lastErrors.delete(serverId);

      // Start heartbeat
      this.#startHeartbeat(serverId);

      return { status: 'connected', tools };
    } catch (err) {
      if (transport) {
        try { await transport.close(); } catch (err) { console.debug('[mcp] transport 关闭失败（best-effort）:', String(err)); }
      }
      this.registry.unregisterByMcpServer(serverId);
      const message = err instanceof Error ? err.message : String(err); this.lastErrors.set(serverId, message.slice(0, 300));
      // Schedule auto-reconnect if server is enabled（不依赖 live 是否存在：
      // 初始连接失败时 live 还没建立，旧实现因此直接 return、永不重试）。
      if (config.enabled) {
        this.#scheduleReconnect(serverId);
      }
      return { status: 'failed', tools: [], error: message.slice(0, 300) };
    }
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
        // 心跳恢复成功：清零退避计数，避免一次抖动后永久停在失败阈值上。
        this.reconnectAttemptCounts.delete(serverId);
      } catch (err) {
        // 「ping 不被支持」不等于「连接已死」：不少 MCP server 不实现 ping，
        // 若按失败走断连重连，会以 1s→2s→4s 的退避反复重建连接、反复刷日志。
        // 这类错误按存活处理（能跑到这里说明 stdio 通道仍在）。
        const msg = err instanceof Error ? err.message : String(err);
        if (/method.?not.?found|not supported|unsupported|not implemented/i.test(msg)) {
          current.lastHeartbeat = Date.now();
          return;
        }
        // 心跳失败：必须先把僵死的 live 清掉再重连。旧实现只停表、保留 live，
        // 退避到点后 #connectOnce 看到 live 还在就返回 connected，实际从未重连，
        // 工具调用永久打向已死客户端。
        this.#stopHeartbeat(serverId);
        void (async () => {
          await this.#dropLive(serverId);
          this.#scheduleReconnect(serverId);
        })();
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

  /** 取消并移除某 server 的待执行重连计时器。 */
  #clearReconnect(serverId: string): void {
    const timer = this.reconnectTimers.get(serverId);
    if (timer) { clearTimeout(timer); this.reconnectTimers.delete(serverId); }
  }

  /** 清掉不可用的 live：先摘表、注销工具，再 best-effort 关闭客户端。 */
  async #dropLive(serverId: string): Promise<void> {
    const live = this.live.get(serverId);
    this.#stopHeartbeat(serverId);
    if (!live) { this.registry.unregisterByMcpServer(serverId); return; }
    this.live.delete(serverId); this.registry.unregisterByMcpServer(serverId);
    try { await live.client.close(); } catch (err) { console.debug('[mcp] client 关闭失败（best-effort）:', String(err)); }
  }

  /** Schedules a reconnect with exponential backoff（不依赖 live 是否存在）。 */
  #scheduleReconnect(serverId: string): void {
    if (this.reconnectTimers.has(serverId)) return;
    const config = this.store.get(serverId);
    if (!config?.enabled) return;
    const attempt = this.reconnectAttemptCounts.get(serverId) ?? 0;
    if (attempt >= this.maxReconnectAttempts) {
      void this.#markFailed(serverId, '重连超过最大重试次数');
      return;
    }
    const delay = Math.min(1000 * Math.pow(2, attempt), this.maxReconnectDelayMs);
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(serverId);
      this.reconnectAttemptCounts.set(serverId, attempt + 1);
      void this.#connectOnce(serverId);
    }, delay);
    if (timer.unref) timer.unref();
    this.reconnectTimers.set(serverId, timer);
  }

  /** Marks a server as failed and cleans up. */
  async #markFailed(serverId: string, error: string): Promise<void> {
    this.#clearReconnect(serverId); this.lastErrors.set(serverId, error);
    this.reconnectAttemptCounts.delete(serverId);
    await this.#dropLive(serverId);
  }

  /** Disconnects and unregisters the server's tools (they vanish for the model). */
  async disconnect(serverId: string): Promise<{ status: McpStatus; tools: string[] }> {
    this.#clearReconnect(serverId); this.reconnectAttemptCounts.delete(serverId); this.lastErrors.delete(serverId);
    await this.#dropLive(serverId);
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
    for (const serverId of [...this.reconnectTimers.keys()]) this.#clearReconnect(serverId);
    this.reconnectAttemptCounts.clear(); this.lastErrors.clear();
    for (const serverId of [...this.live.keys()]) {
      await this.disconnect(serverId);
    }
  }

  /** Gets the last heartbeat timestamp for a server. */
  lastHeartbeat(serverId: string): number | null {
    return this.live.get(serverId)?.lastHeartbeat ?? null;
  }

  /** Gets the reconnect attempt count for a server（含已断连、等待退避的状态）。 */
  reconnectAttempts(serverId: string): number {
    return this.reconnectAttemptCounts.get(serverId) ?? 0;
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
    