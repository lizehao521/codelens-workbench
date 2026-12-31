/**
 * CallResolver 的阶段函数 · 拒绝分支（轮 65 · C4 拆出）。
 *
 * 背景：`call-resolver.ts` 的 `resolve` 曾是 330 行 / 圈复杂度 29 / 深度 5 的单体
 * （cross-review X2L 热点）。按阶段拆出后：
 *   - `call-resolver.ts` 只留「逐调用编排 + 单向分发」（无分支爆炸）；
 *   - 本模块承载「参数 JSON 不可修 / 工具不存在 / 工具不可用 / 工具被禁用」四类
 *     「不耗重试预算」的拒绝分支（记录 / SSE / 反馈形状）；
 *   - `call-resolver-gateway.ts` 承载网关 / 目录授权 / 熔断 / 放行。
 *
 * 依赖方向（防 import cycle）：`call-resolver.ts` → 本模块；`call-resolver-gateway.ts`
 * → 本模块；本模块**不** import 上述任一文件。语义逐字保持（记录字段、SSE 帧形状、
 * 反馈文案、错误码）。
 */

import type { ToolCallRow, ToolCallRepository } from '../memory/tool-call.repository.js';
import type { ToolRegistry } from '../tools/registry.service.js';
import type { SseWriter } from './sse-writer.js';
import type { ToolCallIR } from './turn-ir.js';
import type { AutoApproveConfig } from '../tools/sandbox-permission.js';
import type { SandboxGrantService } from '../tools/sandbox-grant.service.js';
import type { ContractAuthority } from '../governance/contract-authority.js';
import type { BudgetAuthority } from '../governance/budget-authority.js';
import { argsDigest } from '../../utils/digest.js';
import { toolNotFoundObservation } from './system-prompt.js';
import { repairJson } from '../../utils/json-repair.js';
import { diagnoseJsonError } from './json-error-diagnostic.js';

/** 阶段函数需要的最小依赖面（ResolverDeps 的结构子集）。 */
export interface ResolverStageDeps {
  registry: ToolRegistry;
  toolCalls: ToolCallRepository;
  sse: SseWriter;
  sandboxRoot: string;
  allowedDirs: string[];
  exemptions?: AutoApproveConfig;
  checkpointEnabled?: boolean;
  grants?: SandboxGrantService;
  contractAuthority?: ContractAuthority;
  budgetAuthority?: BudgetAuthority;
}

export interface FeedbackEntry {
  callId: string;
  toolName: string;
  observation: string;
  errorKind: string;
}

/** 一次 resolve 的共享上下文（会话 / 轮次 / 通道 / 可用工具名）。 */
export interface StageFlow {
  deps: ResolverStageDeps;
  sessionId: string;
  messageId: string | null;
  iteration: number;
  channel: 'native' | 'react';
  available: string[];
}

export type RepairOutcome =
  | { kind: 'proceed' }
  | { kind: 'failed'; rawArgs: string; repaired: boolean };

/**
 * 参数 JSON 修复（流被截断导致 JSON 不完整）。
 * 修好了就原地改写 call（保留原始字节到 argsRepairedFrom）；修不了返回失败分支所需事实。
 */
export function tryRepairArguments(call: ToolCallIR): RepairOutcome {
  if (call.parseError !== 'INVALID_JSON') return { kind: 'proceed' };
  const rawArgs = call.rawArguments || '{}';
  const repairResult = repairJson(rawArgs);
  if (repairResult.ok && repairResult.repaired) {
    call.argsRepairedFrom = rawArgs;
    call.arguments = repairResult.value as Record<string, unknown>;
    call.rawArguments = JSON.stringify(repairResult.value);
    return { kind: 'proceed' };
  }
  return { kind: 'failed', rawArgs, repaired: repairResult.repaired };
}

/** 参数 JSON 不可修的反馈文案：精确诊断块置顶，后附原始片段与通用清单。 */
function invalidArgsObservation(rawArgs: string, d: ReturnType<typeof diagnoseJsonError>): string {
  return (
    `工具调用失败：参数 JSON 解析失败。\n` +
    `出错位置：第 ${d.line} 行第 ${d.column} 列（偏移 ${d.position}）\n` +
    `错误上下文：\n${d.snippet}\n` +
    `具体原因与修正指引：${d.hint}\n` +
    `修正要求：必须修复上述第 ${d.line} 行第 ${d.column} 列处的语法错误，只输出一个合法 JSON 对象（全部键名/字符串用双引号，无尾随逗号），不要附带解释文字，然后重新发起工具调用。\n\n` +
    `原始参数（前200字符）：\n${rawArgs.slice(0, 200)}\n\n` +
    `常见问题核对：双引号包裹、无尾随逗号、括号闭合、换行/引号转义、无单引号。`
  );
}

/** 不可修参数：落一行 failed 记录 + tool_call/tool_result 两帧 + 反馈（不耗重试预算）。 */
export function recordInvalidArgsFailure(
  call: ToolCallIR,
  flow: StageFlow,
  failure: { rawArgs: string; repaired: boolean },
): FeedbackEntry {
  const { rawArgs, repaired } = failure;
  const diag = diagnoseJsonError(rawArgs);
  const row = flow.deps.toolCalls.insert({
    sessionId: flow.sessionId, messageId: flow.messageId, callId: call.id,
    toolName: call.name || '(unknown)', toolWireName: call.name || 'unknown', displayName: call.name || '未知调用',
    category: 'compute', source: 'builtin', risk: 'low', approvalMode: 'none',
    channel: flow.channel, iteration: flow.iteration, argsJson: rawArgs, argsDigest: argsDigest({}),
  });
  flow.deps.toolCalls.markFinished(row.id, { status: 'failed', errorKind: 'invalid_args', errorMsg: '工具调用的参数 JSON 不完整' });
  flow.deps.sse.emit('tool_call', {
    callId: row.call_id, name: row.tool_name, displayName: row.display_name,
    category: 'compute', arguments: {}, risk: 'low', approvalMode: 'none', source: 'builtin',
    iteration: flow.iteration, status: 'pending',
  });
  flow.deps.sse.emit('tool_result', {
    callId: row.call_id,
    name: row.tool_name,
    status: 'failed',
    summary: repaired ? '工具调用的参数 JSON 修复失败' : '工具调用的参数 JSON 不完整',
    data: null,
    truncated: false,
    durationMs: 0,
    resultId: '',
    error: {
      code: 'TOOL_ARGS_INVALID',
      kind: 'invalid_args',
      message: `${repaired ? '参数 JSON 自动修复失败，请手动修正后重试' : '上游返回的工具调用参数 JSON 不完整，无法解析'}（第 ${diag.line} 行第 ${diag.column} 列）`,
      retryable: false,
    },
  });
  return {
    callId: row.call_id,
    toolName: row.tool_name,
    observation: invalidArgsObservation(rawArgs, diag),
    errorKind: 'invalid_args',
  };
}

export interface SyntheticMeta {
  errorKind: string;
  errorMsg: string;
  canonicalName?: string;
  displayName?: string;
  category?: 'http' | 'file' | 'compute' | 'mcp';
  source?: 'builtin' | 'mcp';
}

/** 合成失败行（tool_calls 留痕 + markFinished），供各类拒绝分支复用。 */
export function insertSynthetic(flow: StageFlow, call: ToolCallIR, meta: SyntheticMeta): ToolCallRow {
  const row = flow.deps.toolCalls.insert({
    sessionId: flow.sessionId,
    messageId: flow.messageId,
    callId: call.id,
    toolName: meta.canonicalName ?? call.name,
    toolWireName: call.name,
    displayName: meta.displayName ?? call.name,
    category: meta.category ?? 'compute',
    source: meta.source ?? 'builtin',
    risk: 'low',
    approvalMode: 'none',
    channel: flow.channel,
    iteration: flow.iteration,
    argsJson: JSON.stringify(call.arguments),
    argsDigest: argsDigest(call.arguments),
    argsRepairedFrom: call.argsRepairedFrom ?? null,
  });
  flow.deps.toolCalls.markFinished(row.id, { status: 'failed', errorKind: meta.errorKind, errorMsg: meta.errorMsg });
  return row;
}

/** 幻觉工具名（不在注册表）：合成失败行 + 两帧 SSE + 反馈。 */
export function recordUnknownTool(call: ToolCallIR, flow: StageFlow): FeedbackEntry {
  const row = insertSynthetic(flow, call, { errorKind: 'not_found', errorMsg: `工具 "${call.name}" 不存在` });
  flow.deps.sse.emit('tool_call', {
    callId: row.call_id,
    name: call.name,
    displayName: call.name,
    category: 'compute',
    arguments: call.arguments,
    risk: 'low',
    approvalMode: 'none',
    source: 'builtin',
    iteration: flow.iteration,
    status: 'pending',
  });
  flow.deps.sse.emit('tool_result', {
    callId: row.call_id,
    name: call.name,
    status: 'failed',
    summary: `工具 ${call.name} 不存在`,
    data: null,
    truncated: false,
    durationMs: 0,
    resultId: '',
    error: {
      code: 'TOOL_NOT_FOUND',
      kind: 'not_found',
      message: `工具 "${call.name}" 不在注册表中`,
      retryable: false,
    },
  });
  return {
    callId: row.call_id,
    toolName: call.name,
    observation: toolNotFoundObservation(call.name, flow.available),
    errorKind: 'not_found',
  };
}

/** 规范名解析到但注册表取不到定义（不可用）。 */
export function recordUnavailableTool(call: ToolCallIR, canonical: string, flow: StageFlow): FeedbackEntry {
  const row = insertSynthetic(flow, call, { errorKind: 'not_found', errorMsg: `工具 ${canonical} 不可用` });
  return {
    callId: row.call_id,
    toolName: canonical,
    observation: toolNotFoundObservation(canonical, flow.available),
    errorKind: 'not_found',
  };
}

/** 工具被用户禁用：合成失败行 + tool_result 帧 + 反馈。 */
export function recordDisabledTool(call: ToolCallIR, canonical: string, flow: StageFlow): FeedbackEntry {
  const row = insertSynthetic(flow, call, { errorKind: 'not_found', errorMsg: `工具 ${canonical} 已禁用`, canonicalName: canonical });
  flow.deps.sse.emit('tool_result', {
    callId: row.call_id,
    name: canonical,
    status: 'failed',
    summary: `工具 ${canonical} 已被禁用`,
    data: null,
    truncated: false,
    durationMs: 0,
    resultId: '',
    error: {
      code: 'TOOL_DISABLED',
      kind: 'not_found',
      message: `工具 ${canonical} 已被用户禁用`,
      retryable: false,
    },
  });
  return {
    callId: row.call_id,
    toolName: canonical,
    observation: `工具 ${canonical} 已被禁用，请换用其它工具或告诉用户如何开启。`,
    errorKind: 'not_found',
  };
}
