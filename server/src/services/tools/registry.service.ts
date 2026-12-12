/**
 * Tool registry: registration, dual-track naming (canonical dotted / wire underscore),
 * user enable/disable overrides, risk grouping, and provider payload projection.
 * Wire-name uniqueness is enforced at registration (first-come, suffixed later).
 */

import { assertCanonicalName, buildReverseIndex, sanitizeToolName, uniquifyWireNames } from '../../utils/tool-name.js';
import { canonicalMcpToolName } from '../mcp/mcp-tool-adapter.js';
import type {
  RiskVerdict,
  ToolDefinition,
  ToolDefinitionPublic,
  ToolEnableContext,
} from '../../types/tool.js';

export interface ProviderToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolListFilter {
  source?: 'builtin' | 'mcp';
  risk?: 'low' | 'medium' | 'high';
  category?: 'http' | 'file' | 'compute' | 'mcp';
}

export class ToolRegistry {
  private readonly defs = new Map<string, ToolDefinition>();
  private reverseIndex = new Map<string, string>();
  private readonly userEnabled = new Map<string, boolean>();

  register(def: ToolDefinition, opts: { overwrite?: boolean } = {}): void {
    assertCanonicalName(def.name);
    if (this.defs.has(def.name) && !opts.overwrite) {
      throw new Error(`tool already registered: ${def.name}`);
    }
    // A33-B-1：overwrite 只替换工具定义，不再清除用户显式禁用决策。
    // MCP 重连会把同名工具以 overwrite:true 重新注册；若在此 delete userEnabled，
    // 用户之前禁用的工具会被静默重新启用，破坏用户信任边界（controller 允许 setEnabled(false)）。
    this.defs.set(def.name, def);
    this.rebuildIndex();
  }

  registerAll(defs: readonly ToolDefinition[]): void {
    // Uniquify wire names across the batch before registering (conflicts get _2/_3).
    const wireNames = uniquifyWireNames(defs.map((def) => def.name));
    for (const def of defs) {
      this.register({ ...def, wireName: wireNames.get(def.name)! });
    }
  }

  private rebuildIndex(): void {
    this.reverseIndex = buildReverseIndex([...this.defs.values()]);
  }

  get(name: string): ToolDefinition | undefined {
    return this.defs.get(name);
  }

  getByWireName(wire: string): ToolDefinition | undefined {
    const canonical = this.reverseIndex.get(wire.trim().toLowerCase());
    return canonical ? this.defs.get(canonical) : undefined;
  }

  list(filter?: ToolListFilter): ToolDefinition[] {
    let items = [...this.defs.values()];
    if (filter?.source) items = items.filter((def) => def.source === filter.source);
    if (filter?.risk) items = items.filter((def) => def.risk === filter.risk);
    if (filter?.category) items = items.filter((def) => def.category === filter.category);
    return items;
  }

  /** Effective enablement: definition-level predicate AND user override. */
  isEnabled(def: ToolDefinition, ctx: ToolEnableContext): boolean {
    const override = this.userEnabled.get(def.name);
    if (override === false) return false;
    return def.enabled(ctx);
  }

  setEnabled(name: string, enabled: boolean): void {
    this.userEnabled.set(name, enabled);
  }

  groupedByRisk(ctx: ToolEnableContext): Record<'low' | 'medium' | 'high', ToolDefinition[]> {
    const grouped: Record<'low' | 'medium' | 'high', ToolDefinition[]> = { low: [], medium: [], high: [] };
    for (const def of this.list()) {
      if (!this.isEnabled(def, ctx)) continue;
      grouped[def.risk].push(def);
    }
    return grouped;
  }

  /** Projection for GET /api/v1/tools: never contains the handler. */
  listPublic(ctx: ToolEnableContext, filter?: ToolListFilter): ToolDefinitionPublic[] {
    return this.list(filter).map((def) => ({
      name: def.name,
      wireName: def.wireName,
      displayName: def.displayName,
      category: def.category,
      description: def.description,
      inputSchema: def.inputSchema,
      risk: def.risk,
      approvalMode: def.approvalMode,
      enabled: this.isEnabled(def, ctx),
      source: def.source,
      timeoutMs: def.timeoutMs,
      mcpServerId: def.mcpServerId ?? null,
    }));
  }

  /** Tools advertised to the LLM — wire names only, enabled tools only (AC-12). */
  toProviderTools(names?: string[], ctx?: ToolEnableContext): ProviderToolSpec[] {
    const enableCtx: ToolEnableContext = ctx ?? { sandboxRoot: '', mcpConnected: false };
    const defs = names ? names.map((name) => this.defs.get(name)).filter((def): def is ToolDefinition => def !== undefined) : this.list();
    return defs
      .filter((def) => this.isEnabled(def, enableCtx))
      .map((def) => ({
        type: 'function' as const,
        function: {
          name: def.wireName,
          description: def.description,
          parameters: def.inputSchema as unknown as Record<string, unknown>,
        },
      }));
  }

  /** Removing a server's tools must make them invisible to the model immediately. */
  unregisterByMcpServer(serverId: string): number {
    let removed = 0;
    for (const [name, def] of [...this.defs.entries()]) {
      if (def.source === 'mcp' && def.mcpServerId === serverId) {
        this.defs.delete(name);
        this.userEnabled.delete(name);
        removed += 1;
      }
    }
    if (removed > 0) this.rebuildIndex();
    return removed;
  }

  /** Risk grouping for the settings page (ignores enablement; shows everything). */
  groupedByRiskAll(): Record<'low' | 'medium' | 'high', ToolDefinition[]> {
    const grouped: Record<'low' | 'medium' | 'high', ToolDefinition[]> = { low: [], medium: [], high: [] };
    for (const def of this.list()) grouped[def.risk].push(def);
    return grouped;
  }

  /** Canonical names of every registered tool (used in TOOL_NOT_FOUND feedback). */
  canonicalNames(): string[] {
    return [...this.defs.keys()];
  }

  /**
   * Checks if an MCP tool would conflict with a builtin tool.
   * Returns the conflicting builtin tool's canonical name, or null if no conflict.
   * Conflict is defined as: the MCP tool's canonical name (mcp.<serverId>.<toolName>)
   * would match a builtin tool's canonical name, OR the wire name would match.
   */
  checkMcpToolConflict(serverId: string, toolName: string): string | null {
    const canonical = canonicalMcpToolName(serverId, toolName);
    // Check canonical name conflict with builtin tools
    const existing = this.defs.get(canonical);
    if (existing && existing.source === 'builtin') {
      return existing.name;
    }
    // Check wire name conflict with builtin tools. 必须用注册时的同一套
    // sanitize（含 64 字节截断/边界修剪），不能只 replace('.', '_')：
    // 超长 canonical 的原始替换串与真实 wireName 不同长度，冲突会被漏检，
    // 导致 MCP 工具与内置工具在 reverseIndex 里撞名、路由到错误工具。
    const wireName = sanitizeToolName(canonical);
    for (const def of this.defs.values()) {
      if (def.source === 'builtin' && def.wireName === wireName) {
        return def.name;
      }
    }
    return null;
  }

  /**
   * Checks all MCP tools from a server for conflicts with builtin tools.
   * Returns an array of conflict messages.
   */
  checkMcpServerConflicts(serverId: string, toolNames: string[]): string[] {
    const conflicts: string[] = [];
    for (const toolName of toolNames) {
      const conflict = this.checkMcpToolConflict(serverId, toolName);
      if (conflict) {
        conflicts.push(`MCP 工具 "${toolName}" (规范名: mcp.${serverId}.${toolName}) 与内置工具 "${conflict}" 冲突`);
      }
    }
    return conflicts;
  }
}

export { sanitizeToolName };
