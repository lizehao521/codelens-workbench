/**
 * Tool error kinds — LOCKED 10-value enum (spec section 4.2.6, ADR-023).
 * Deliberate changes from the earlier 9-value proposal:
 *   - `payload_too_large` removed: oversize results use tool_result.truncated,
 *     oversize request bodies are HTTP 413 — neither is a tool execution failure.
 *   - `forbidden` merged into `security` (AC-07 wording: "denied by security policy").
 *   - `upstream` added: 5xx/401 retry semantics differ from `network`.
 *   - `circuit_open` added: the 4th call after 3 consecutive failures must return
 *     without any LLM call (AC-08), and it is neutral, not an error.
 * `revised` is NOT here: it only lives in the DB tool_calls.error_kind column
 * for calls superseded by a parameter revision, never in an SSE payload.
 */

export const TOOL_ERROR_KIND = {
  INVALID_ARGS: 'invalid_args',
  NOT_FOUND: 'not_found',
  SECURITY: 'security',
  TIMEOUT: 'timeout',
  RATE_LIMIT: 'rate_limit',
  NETWORK: 'network',
  UPSTREAM: 'upstream',
  MCP: 'mcp',
  CIRCUIT_OPEN: 'circuit_open',
  INTERNAL: 'internal',
} as const;

export type ToolErrorKind = (typeof TOOL_ERROR_KIND)[keyof typeof TOOL_ERROR_KIND];

/** Kinds the executor may auto-retry once (idempotent methods only for network). */
export const RETRYABLE_KINDS: readonly ToolErrorKind[] = [
  TOOL_ERROR_KIND.TIMEOUT,
  TOOL_ERROR_KIND.RATE_LIMIT,
  TOOL_ERROR_KIND.NETWORK,
  TOOL_ERROR_KIND.UPSTREAM,
  TOOL_ERROR_KIND.MCP,
];
