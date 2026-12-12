/**
 * MCP tool adapter: an MCP server tool becomes a ToolDefinition registered under
 * the canonical name `mcp.<serverId>.<toolName>` (dots → underscores on the wire).
 * Handlers proxy callTool through the manager's live client.
 *
 * Risk grading (P2-1): server annotations are ADVISORY, never an authorization
 * bypass (D28) — a compromised server can claim read-only and still delete.
 *   destructiveHint=true          → high/hard   (irreversible side effects)
 *   readOnlyHint=true             → low/soft    + requiresFirstUseApproval
 *   anything else (a plain write) → medium/soft + requiresFirstUseApproval
 * Every non-hard MCP tool gets ONE human review per session (executor gate);
 * only after that allow does it run on the soft tier. Annotations cannot
 * silently downgrade a tool past that review. Unannotated third-party tools
 * (create issue / send message / change config) are real writes and now also
 * demand the first review (D13). Per-tool overrides from the connector page are
 * NOT implemented yet — the baseline here is the single source of truth.
 */

import type { ToolDefinition, JsonSchemaObject } from '../../types/tool.js';
import type { McpManagerService } from './mcp-manager.service.js';

/**
 * One canonical-name segment: lowercase, invalid chars collapse to `_`,
 * must start with a letter (CANONICAL_NAME_RE). Upstream MCP tool names are
 * arbitrary (`get-issue`, `Echo`, `2fast`) — sanitize before they become part
 * of `mcp.<server>.<tool>`, or registration throws.
 */
function sanitizeSegment(segment: string): string {
  const collapsed = segment
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  if (collapsed.length === 0) {
    // 纯非 ASCII（如中文工具名）会被压成空串；直接回落 t_ 会让同一
    // server 下多个此类工具拿到同一个 canonical 名（后注册者覆盖前者），
    // 模型调用时路由到错误工具。用原名的稳定短哈希消歧。
    return `t_${stableSegmentHash(segment)}`;
  }
  return /^[a-z]/.test(collapsed) ? collapsed : `t_${collapsed}`;
}

/** FNV-1a 32-bit → 6 位 base36；只用于空净化结果的消歧，不参与 ASCII 命名。 */
function stableSegmentHash(segment: string): string {
  let hash = 0x811c9dc5;
  for (const ch of segment) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(7, '0').slice(-6);
}

export function canonicalMcpToolName(serverId: string, toolName: string): string {
  return `mcp.${sanitizeSegment(serverId)}.${sanitizeSegment(toolName)}`;
}

/**
 * 同一台 MCP server 内部的 canonical 去重。
 *
 * ── 为什么必须有这一层 ────────────────────────────────────
 * `sanitizeSegment` 把非 `[a-z0-9_]` 一律折叠成 `_`，于是 `get-issue`、`get issue`、
 * `get.issue`、`GET_ISSUE` 全部得到 `get_issue`。注册表按 canonical 名建索引，而 MCP
 * 工具走 `register(def, { overwrite: true })`（重连必须能覆盖旧定义），于是
 * **后注册者静默覆盖前者**：两个不同工具只剩一个可达，另一个永远调不到，且无告警。
 * 既有冲突检查（`ToolRegistry.checkMcpServerConflicts`）只比对「MCP vs 内置工具」，
 * 不覆盖「MCP vs MCP」——这道缺口就是撞名能活到今天的原因。
 *
 * ── 为什么放在批量注册前，而不是 register 里 ──────────────
 * `register` 已经看不到「同一批还有谁」，也无法区分「重连覆盖同名」与「撞名覆盖异名」；
 * 只有清单（`listTools()` 的结果）才携带「这一批有哪些原始名」这个信息。
 *
 * @param serverId   MCP server id（canonical 中段）
 * @param toolNames  上游原始工具名清单（顺序即优先级：先出现者拿原名）
 * @returns 原始名 → canonical 名；同一原始名重复出现时，后续条目以 `#n` 作 key
 */
export function dedupeMcpCanonicalNames(serverId: string, toolNames: readonly string[]): Map<string, string> {
  const taken = new Set<string>();
  const result = new Map<string, string>();
  const occurrences = new Map<string, number>();
  for (const toolName of toolNames) {
    const base = canonicalMcpToolName(serverId, toolName);
    let candidate = base;
    let suffix = 2;
    while (taken.has(candidate)) {
      // 末段追加 `_2`/`_3`：canonical 末段必须匹配 `[a-z][a-z0-9_]*`，`_N` 合法。
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    taken.add(candidate);
    // 同一原始名在一批里出现两次时，Map 的 key 不能互相覆盖（否则丢条目）；
    // 与 `uniquifyWireNames` 同口径：首个用原名，后续用 `#n` 区分。
    const seen = (occurrences.get(toolName) ?? 0) + 1;
    occurrences.set(toolName, seen);
    result.set(seen === 1 ? toolName : `${toolName}#${seen}`, candidate);
  }
  return result;
}

/** Validates that the upstream inputSchema fits our draft-07 subset. */
export function toJsonSchemaSubset(input: unknown): JsonSchemaObject | null {
  if (!input || typeof input !== 'object') return null;
  const schema = input as Record<string, unknown>;
  if (schema.type !== undefined && schema.type !== 'object') return null;
  const properties =
    schema.properties && typeof schema.properties === 'object'
      ? (schema.properties as Record<string, Record<string, unknown>>)
      : {};
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: schema.additionalProperties === false ? false : true,
    description: typeof schema.description === 'string' ? schema.description : undefined,
  };
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: unknown;
  /** MCP tool annotations (advisory hints from the server; absent = a write). */
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
  };
}

/**
 * P2-1/D28: baseline risk/approval from the server's annotations. Annotations
 * are hints, not proof: destructive is irreversible (hard gate); a read-only
 * claim is low/soft but the executor still demands one human review per session
 * before trusting it. Everything else — including unannotated tools — is a
 * write (medium/soft). Nothing here ever lands on `none` from an annotation.
 */
export function gradeMcpRisk(annotations: McpToolInfo['annotations']): { risk: ToolDefinition['risk']; approvalMode: ToolDefinition['approvalMode'] } {
  // 冲突时 destructive 优先：fail-closed 选更保守的一侧
  if (annotations?.destructiveHint === true) return { risk: 'high', approvalMode: 'hard' };
  if (annotations?.readOnlyHint === true) return { risk: 'low', approvalMode: 'soft' };
  return { risk: 'medium', approvalMode: 'soft' };
}

/** Builds the registry definition for one MCP tool. */
export function adaptMcpTool(
  serverId: string,
  tool: McpToolInfo,
  manager: McpManagerService,
  timeoutMs = 30000,
  canonicalOverride?: string,
): ToolDefinition | null {
  const inputSchema = toJsonSchemaSubset(tool.inputSchema);
  if (!inputSchema) return null; // unsupported schema: ReAct-only, not registered for native
  // canonicalOverride 来自 `dedupeMcpCanonicalNames`：折叠撞名时由批次层决定后缀，
  // 保证「同一 server 的两个不同工具」不会在注册表里互相覆盖。handler 仍用 tool.name
  // 调 callTool —— 上游只认原始名，改写的只是本平台这一侧的 canonical。
  const canonical = canonicalOverride ?? canonicalMcpToolName(serverId, tool.name);
  // A read-only tool is inherently idempotent — that is what makes its
  // timeouts safe to auto-retry (P2-1 retry gate in the executor).
  const idempotent = tool.annotations?.destructiveHint === true
  ? false
  : (tool.annotations?.readOnlyHint === true || tool.annotations?.idempotentHint === true);
  const graded = gradeMcpRisk(tool.annotations);
  return {
    name: canonical,
    wireName: canonical.replace(/\./g, '_'),
    displayName: tool.name,
    category: 'mcp',
    description: tool.description ?? `MCP 工具 ${tool.name}（服务器 ${serverId}）`,
    inputSchema,
    timeoutMs,
    risk: graded.risk,
    approvalMode: graded.approvalMode,
    source: 'mcp',
    idempotent,
    maxResultChars: 4000,
    mcpServerId: serverId,
    // D13：未标注工具同样是「未知写操作」，首次必须人审；destructive 已由 hard
    // 每次调用把关，不需要再叠一层首次放行。
    requiresFirstUseApproval: graded.approvalMode !== 'hard',
    enabled: () => manager.isConnected(serverId), // AC-12: invisible unless connected
    handler: async (args, ctx) => {
      const connected = manager.isConnected(serverId);
      if (!connected) {
        return {
          ok: false,
          summary: `MCP 服务器 ${serverId} 未连接`,
          error: { code: 'MCP_NOT_CONNECTED', kind: 'mcp', message: `MCP 服务器 ${serverId} 未连接`, retryable: false },
        };
      }
      try {
        const result = await manager.callTool(serverId, tool.name, args, ctx.signal);
        const text = result.content
          .map((block) => ('text' in block && typeof block.text === 'string' ? block.text : JSON.stringify(block)))
          .join('\n');
        return {
          ok: !result.isError,
          summary: text.slice(0, 200) || 'MCP 工具返回空结果',
          data: { text, isError: result.isError },
          error: result.isError
            ? { code: 'MCP_CALL_FAILED', kind: 'mcp', message: text.slice(0, 500), retryable: idempotent }
            : undefined,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          summary: `MCP 调用失败：${message}`,
          error: { code: 'MCP_CALL_FAILED', kind: 'mcp', message: message.slice(0, 500), retryable: idempotent },
        };
      }
    },
  };
}
/*
 * ── 测试运行备注（RSI 审查 NEW10 增补）──────────────────────────────────────
 * 测试目的：
 *   1. 钉住「同一 server 内折叠撞名不得互相覆盖」：`get-issue` 与 `get issue`
 *      必须得到两个不同的 canonical（后者 `_2`），否则注册表的 `overwrite:true`
 *      会让其中一个工具永久不可达；
 *   2. 钉住「无撞名不改变既有命名」：未撞名时 canonical 必须与
 *      `canonicalMcpToolName` 完全一致（否则逆向解析、冲突检测、前端展示全部漂移）；
 *   3. 钉住边界：空清单返回空映射；同一原始名重复出现时 key 不互相覆盖。
 * 运行方式（仓库根，二选一）：
 *   · 纯函数层探针：cd server && node --import tsx ../tmp/rsi-probe25.ts
 *   · 判据套件：    cd server && node node_modules/vitest/vitest.mjs run \
 *                     tests/mcp-connector.test.ts --reporter=dot
 * 预期结果：
 *   · probe25 `PASS 18/18`（5 条属于本文件：撞名 `_2`、三名递增、无撞名保真、
 *     重名 key 不覆盖、空清单）；
 *   · 反证（改回旧行为）：`canonicalMcpToolName('srv','get-issue') ===
 *     canonicalMcpToolName('srv','get issue')` 为 true，即撞名存在；本文件的
 *     `dedupeMcpCanonicalNames` 把它变成 false。探针里对应的 `notEqual` 断言会转红。
 */