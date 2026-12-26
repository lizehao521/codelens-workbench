/**
 * CallResolver 的阶段函数 · 网关 / 目录授权 / 熔断 / 放行（轮 65 · C4 拆出）。
 *
 * 依赖方向（防 import cycle）：`call-resolver.ts` → 本模块 → `call-resolver-stages.ts`；
 * 本模块**不** import `call-resolver.ts`。语义逐字保持（记录字段、SSE 帧形状、反馈文案、错误码）。
 */

import path from 'node:path';
import type { ToolDefinition } from '../../types/tool.js';
import type { ExecuteItemInput } from '../tools/executor.service.js';
import type { ToolCallIR } from './turn-ir.js';
import { runGateway, type GatewayVerdict } from '../tools/security-gateway.js';
import { isSensitivePath } from '../tools/sensitive-path.js';
import { argsDigest } from '../../utils/digest.js';
import { insertSynthetic, type FeedbackEntry, type StageFlow } from './call-resolver-stages.js';

/** 放行分支的网关结论（ok=true 变体）。 */
export type GatewayAccepted = Extract<GatewayVerdict, { ok: true }>;
/** 拒绝分支的网关结论（ok=false 变体）。 */
export type GatewayDenied = Extract<GatewayVerdict, { ok: false }>;

/**
 * 从调用参数里推出「工作区外的绝对目录」——只有它能成为授权对象。
 *
 * 返回 null 的情形（一律不弹授权）：
 * - 相对路径（可能只是沙箱内写错，也避免把相对路径当目录）；
 * - 含 `..` 段（穿越是攻击面）；
 * - 无路径参数（http / mcp 等）。
 */
export function grantTarget(def: ToolDefinition, args: Record<string, unknown>): string | null {
  const raw = def.name === 'sys.exec' ? args.cwd : args.path;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const candidate = raw.trim();
  const segments = candidate.split(/[/\\]+/);
  if (segments.some((s) => s === '..')) return null;
  const isAbsolute = /^[a-zA-Z]:[\\/]/.test(candidate) || candidate.startsWith('\\\\') || candidate.startsWith('/');
  if (!isAbsolute) return null;
  if (def.name === 'sys.exec') return candidate;
  // purge 点名的是目录本身；其余文件操作授权其父目录。
  return String(args.operation ?? '') === 'purge' ? candidate : path.dirname(candidate);
}

function runGatewayFor(def: ToolDefinition, call: ToolCallIR, flow: StageFlow, allowedDirs: string[]): GatewayVerdict {
  return runGateway(def, call.arguments, {
    sandboxRoot: flow.deps.sandboxRoot,
    allowedDirs,
    exemptions: flow.deps.exemptions,
    checkpointEnabled: flow.deps.checkpointEnabled,
    contractGate: flow.deps.contractAuthority?.gateFor(flow.sessionId, def.name, call.arguments),
    budgetGate: flow.deps.budgetAuthority?.gateFor(flow.sessionId, def.name, call.arguments),
  });
}

/**
 * gateway：schema + sandbox + SSRF + runtime risk。
 * allowedDirs 每次现取：用户在本次 run 中新授权的目录必须立即生效。
 * 工作区外首次访问：不直接判死，弹一次目录授权；允许后重跑闸门。
 * 只对「绝对路径」开放这条路径：`..` 穿越永远不弹授权（它是攻击面，不是需求）。
 */
export async function evaluateGateway(def: ToolDefinition, call: ToolCallIR, flow: StageFlow): Promise<GatewayVerdict> {
  const grants = flow.deps.grants;
  const gate = runGatewayFor(def, call, flow, [...flow.deps.allowedDirs, ...(grants?.activeDirs() ?? [])]);
  if (gate.ok || gate.code !== 'SECURITY_DENIED' || !grants) return gate;
  const targetDir = grantTarget(def, call.arguments);
  if (!targetDir || isSensitivePath(targetDir)) return gate;
  const decision = await grants.requireGrant(
    flow.sessionId,
    targetDir,
    (req) =>
      flow.deps.sse.emit('sandbox_grant_required', {
        requestId: req.grantId,
        dir: req.dir,
        sensitive: req.sensitive,
        reason: `工作区外目录首次访问：${req.dir}`,
        expiresAt: req.expiresAt,
      }),
  );
  if (decision !== 'allow') return gate;
  return runGatewayFor(def, call, flow, [...flow.deps.allowedDirs, ...grants.activeDirs()]);
}

/** 拒绝观察语（按 gate.code 分支；文案逐字保持）。 */
function denialObservation(canonical: string, gate: GatewayDenied): string {
  if (gate.code === 'SECURITY_DENIED') return `工具 ${canonical} 被安全策略拒绝：${gate.message}。同一目标在本任务内不要重试。`;
  if (gate.code === 'BUDGET_DENIED') return `工具 ${canonical} 被预算守卫拒绝：${gate.message}。本会话预算已不足，请勿重试同一工具，直接收尾或告知用户。`;
  if (gate.code === 'CONTRACT_DENIED') return `工具 ${canonical} 被权限契约拒绝：${gate.message}。同一目标在本任务内不要重试。`;
  return `工具 ${canonical} 参数不合法：${gate.message}。请修正参数后重试。`;
}

/** 网关拒绝：合成失败行 + 两帧 SSE + 反馈（R34-C3 归类：除 INVALID_ARGS 外一律 policy → security）。 */
export function recordGatewayDenial(
  def: ToolDefinition,
  call: ToolCallIR,
  canonical: string,
  gate: GatewayDenied,
  flow: StageFlow,
): FeedbackEntry {
  const kind = gate.code === 'INVALID_ARGS' ? 'invalid_args' : 'security';
  const code = gate.code === 'INVALID_ARGS' ? 'TOOL_INVALID_ARGS' : `TOOL_${gate.code}`;
  const row = insertSynthetic(flow, call, {
    errorKind: kind,
    errorMsg: gate.message,
    canonicalName: canonical,
    displayName: def.displayName,
    category: def.category,
    source: def.source,
  });
  flow.deps.sse.emit('tool_call', {
    callId: row.call_id,
    name: canonical,
    displayName: def.displayName,
    category: def.category,
    arguments: call.arguments,
    risk: def.risk,
    approvalMode: def.approvalMode,
    source: def.source,
    iteration: flow.iteration,
    status: 'pending',
  });
  flow.deps.sse.emit('tool_result', {
    callId: row.call_id,
    name: canonical,
    status: 'failed',
    summary: gate.message,
    data: null,
    truncated: false,
    durationMs: 0,
    resultId: '',
    error: {
      code,
      kind,
      message: gate.message,
      retryable: false,
    },
  });
  return {
    callId: row.call_id,
    toolName: canonical,
    observation: denialObservation(canonical, gate),
    errorKind: kind,
  };
}

export interface CircuitOpenInput {
  def: ToolDefinition;
  call: ToolCallIR;
  canonical: string;
  gate: GatewayAccepted;
  message: string;
  flow: StageFlow;
}

/** 熔断（AC-08）：第 4 次调用不执行，落 failed 行 + 两帧 SSE + 反馈。 */
export function recordCircuitOpen(input: CircuitOpenInput): FeedbackEntry {
  const { def, call, canonical, gate, message, flow } = input;
  const row = flow.deps.toolCalls.insert({
    sessionId: flow.sessionId,
    messageId: flow.messageId,
    callId: call.id,
    toolName: canonical,
    toolWireName: def.wireName,
    displayName: def.displayName,
    category: def.category,
    source: def.source,
    risk: gate.verdict.risk,
    approvalMode: gate.verdict.approvalMode,
    channel: flow.channel,
    iteration: flow.iteration,
    argsJson: JSON.stringify(gate.args),
    argsDigest: argsDigest(gate.args),
    argsRepairedFrom: call.argsRepairedFrom ?? null,
  });
  flow.deps.toolCalls.markFinished(row.id, {
    status: 'failed',
    errorKind: 'circuit_open',
    errorMsg: message,
  });
  flow.deps.sse.emit('tool_call', {
    callId: row.call_id,
    name: canonical,
    displayName: def.displayName,
    category: def.category,
    arguments: gate.args,
    risk: gate.verdict.risk,
    approvalMode: gate.verdict.approvalMode,
    source: def.source,
    iteration: flow.iteration,
    status: 'pending',
  });
  flow.deps.sse.emit('tool_result', {
    callId: row.call_id,
    name: canonical,
    status: 'failed',
    summary: message,
    data: null,
    truncated: false,
    durationMs: 0,
    resultId: '',
    error: {
      code: 'TOOL_CIRCUIT_OPEN',
      kind: 'circuit_open',
      message,
      retryable: false,
    },
  });
  return {
    callId: row.call_id,
    toolName: canonical,
    observation: `工具 ${canonical} 已熔断：${message}请更换工具或调整参数。`,
    errorKind: 'circuit_open',
  };
}

/** 放行：落 tool_calls 行 + tool_call 帧 + 执行项。 */
export function recordAccepted(
  def: ToolDefinition,
  call: ToolCallIR,
  canonical: string,
  gate: GatewayAccepted,
  flow: StageFlow,
): ExecuteItemInput {
  const digest = argsDigest(gate.args);
  const row = flow.deps.toolCalls.insert({
    sessionId: flow.sessionId,
    messageId: flow.messageId,
    callId: call.id,
    toolName: canonical,
    toolWireName: def.wireName,
    displayName: def.displayName,
    category: def.category,
    source: def.source,
    risk: gate.verdict.risk,
    approvalMode: gate.verdict.approvalMode,
    channel: flow.channel,
    iteration: flow.iteration,
    argsJson: JSON.stringify(gate.args),
    argsDigest: digest,
  });
  flow.deps.sse.emit('tool_call', {
    callId: row.call_id,
    name: canonical,
    displayName: def.displayName,
    category: def.category,
    arguments: gate.args,
    risk: gate.verdict.risk,
    approvalMode: gate.verdict.approvalMode,
    source: def.source,
    iteration: flow.iteration,
    status: 'pending',
  });
  return {
    toolCall: row,
    definition: def,
    args: gate.args,
    digest,
    verdict: gate.verdict,
    channel: flow.channel,
    iteration: flow.iteration,
  };
}
