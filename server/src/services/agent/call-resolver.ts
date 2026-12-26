/**
 * Call resolver: turns one turn's ToolCallIR list into executable items.
 * Handles the four pre-execution outcomes that must NOT consume retry budget
 * (AC-08): hallucinated tool names, disabled tools, invalid arguments, and
 * security denials — each still gets an audit row and SSE events so the
 * timeline stays complete, plus a synthetic observation fed back to the LLM.
 *
 * 结构（轮 65 · C4 拆阶段）：五类拒绝分支与放行分支的记录 / SSE / 反馈形状在
 * `call-resolver-stages.ts`（单向依赖，无 import cycle）；本文件只留「逐调用编排」。
 */

import type { ToolCallRepository } from '../memory/tool-call.repository.js';
import type { ToolRegistry } from '../tools/registry.service.js';
import type { ExecuteItemInput } from '../tools/executor.service.js';
import type { CircuitBreaker } from './circuit-breaker.js';
import type { AutoApproveConfig } from '../tools/sandbox-permission.js';
import type { SandboxGrantService } from '../tools/sandbox-grant.service.js';
import type { SseWriter } from './sse-writer.js';
import type { ToolCallIR } from './turn-ir.js';
import type { ContractAuthority } from '../governance/contract-authority.js';
import type { BudgetAuthority } from '../governance/budget-authority.js';
import { resolveCanonical } from '../../utils/tool-name.js';
import {
  recordDisabledTool,
  recordInvalidArgsFailure,
  recordUnavailableTool,
  recordUnknownTool,
  tryRepairArguments,
  type FeedbackEntry,
  type StageFlow,
} from './call-resolver-stages.js';
import {
  evaluateGateway,
  recordAccepted,
  recordCircuitOpen,
  recordGatewayDenial,
} from './call-resolver-gateway.js';

export interface ResolvedCall {
  items: ExecuteItemInput[];
  /** Synthetic outcomes for calls that never reached the executor. */
  feedback: Array<{ callId: string; toolName: string; observation: string; errorKind: string }>;
  /** Tools blocked by the circuit breaker this turn (synthesized results). */
  circuitBlocked: string[];
}

export interface ResolverDeps {
  registry: ToolRegistry;
  toolCalls: ToolCallRepository;
  sse: SseWriter;
  sandboxRoot: string;
  /** 沙箱外允许目录（白名单）。传入时允许这些目录内的绝对/相对路径。 */
  allowedDirs: string[];
  /** 审批豁免配置（仅降级 approvalMode，绝不绕过 jail/SSRF 硬拒绝）。 */
  exemptions?: AutoApproveConfig;
  /** 写前快照是否启用：决定 overwrite 是否标为可恢复。 */
  checkpointEnabled?: boolean;
  /** 工作区外按目录授权：首次越界访问弹一次，记住后并入 allowedDirs。 */
  grants?: SandboxGrantService;
  /** 权限契约权威（可选）：已签发契约的会话叠加契约校验，未签发行为不变。 */
  contractAuthority?: ContractAuthority;
  budgetAuthority?: BudgetAuthority;
  reverseIndex: ReadonlyMap<string, string>;
  breaker: CircuitBreaker;
}

interface CallOutcome {
  item?: ExecuteItemInput;
  feedback?: FeedbackEntry;
  circuitBlocked?: string;
}

export class CallResolver {
  constructor(private readonly deps: ResolverDeps) {}

  async resolve(calls: ToolCallIR[], sessionId: string, messageId: string | null, iteration: number, channel: 'native' | 'react'): Promise<ResolvedCall> {
    const items: ExecuteItemInput[] = [];
    const feedback: ResolvedCall['feedback'] = [];
    const circuitBlocked: string[] = [];
    const available = this.deps.registry.canonicalNames();
    const flow: StageFlow = { deps: this.deps, sessionId, messageId, iteration, channel, available };

    for (const call of calls) {
      const outcome = await this.resolveCall(call, flow);
      if (outcome.item) items.push(outcome.item);
      if (outcome.feedback) feedback.push(outcome.feedback);
      if (outcome.circuitBlocked) circuitBlocked.push(outcome.circuitBlocked);
    }
    return { items, feedback, circuitBlocked };
  }

  /** 单个调用的阶段分发：先修参数 → 解析规范名 → 可用性 → 网关 → 熔断 → 放行。 */
  private async resolveCall(call: ToolCallIR, flow: StageFlow): Promise<CallOutcome> {
    const repaired = tryRepairArguments(call);
    if (repaired.kind === 'failed') {
      return { feedback: recordInvalidArgsFailure(call, flow, repaired) };
    }

    // ── hallucinated tool name: no budget consumption (AC-08) ──────────────
    const canonical = resolveCanonical(this.deps.reverseIndex, call.name);
    if (!canonical) return { feedback: recordUnknownTool(call, flow) };

    const def = this.deps.registry.get(canonical);
    if (!def) return { feedback: recordUnavailableTool(call, canonical, flow) };

    // ── disabled tool ──────────────────────────────────────────────────────
    const enableCtx = { sandboxRoot: this.deps.sandboxRoot, mcpConnected: false };
    if (!this.deps.registry.isEnabled(def, enableCtx)) {
      return { feedback: recordDisabledTool(call, canonical, flow) };
    }

    // ── gateway: schema + sandbox + SSRF + runtime risk ────────────────────
    const gate = await evaluateGateway(def, call, flow);
    if (!gate.ok) return { feedback: recordGatewayDenial(def, call, canonical, gate, flow) };

    // ── circuit breaker: 4th call returns without executing (AC-08) ─────────
    const circuit = this.deps.breaker.check(canonical);
    if (circuit.open) {
      return {
        feedback: recordCircuitOpen({ def, call, canonical, gate, message: circuit.message, flow }),
        circuitBlocked: canonical,
      };
    }

    return { item: recordAccepted(def, call, canonical, gate, flow) };
  }
}
