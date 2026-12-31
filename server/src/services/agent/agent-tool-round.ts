/**
 * 工具轮的可外提片段（NEW38）。
 *
 * 从 `agent-loop.service.ts` 的 `executeToolRound`（复杂度 35，全库最高）里切出三块
 * **不持有跨调用可变状态**的逻辑。持有状态的（熔断集合、收敛检测器）仍留在服务里，
 * 这里只做「给定输入产出判定」，副作用（`finish`）由调用方执行。
 */

import { buildRoundSignature, digestToolArgs, type ConvergenceDetector } from './convergence-detector.js';
import { consecutiveFailedRounds, isFailedToolRecord, STALLED_FAIL_ROUND_LIMIT } from './stall-detector.js';
import { estimateAssistantTokens } from './token-estimator.js';
import type { TurnIR } from './turn-ir.js';
// 类型导入编译期擦除，运行时依赖仍是单向 agent-loop.service → agent-tool-round。
import type { AgentLoopDeps } from './agent-loop.service.js';
import type { RunToolRecord, StallCause } from '../../types/run-state.js';

export const TOOL_ARGS_INVALID_ERROR_CODE = 'TOOL_ARGS_INVALID';

/** 参数 JSON 失败在 RunState 里的工具记录：字段口径与普通工具记录一致，errorCode 走全仓规范码。 */
export function invalidArgsToolRecord(p: { callId: string; toolName: string; iteration: number }, seq: number): RunToolRecord {
  return {
    callId: p.callId,
    name: p.toolName || '(invalid_args)',
    iteration: p.iteration,
    status: 'failed',
    startedAt: Date.now(),
    durationMs: 0,
    risk: 'low',
    approvalMode: 'none',
    effectReversible: null,
    resultSummary: '工具调用的参数 JSON 解析失败',
    errorCode: TOOL_ARGS_INVALID_ERROR_CODE,
    argsDigest: digestToolArgs({ round: p.iteration, seq }),
  };
}

/** `buildRoundSignature` 的入参类型，避免重复声明 RunState 结构。 */
type RoundState = Parameters<typeof buildRoundSignature>[0];

/**
 * 装配并落库「工具调用轮」的 assistant 消息。
 *
 * usageJson 必须写：这一轮的上游账单此前被整段丢掉（只有最终答案轮写），
 * 而一次 agent 运行里绝大多数是工具调用轮 —— 账单大面积静默丢失，
 * `latestPromptUsage()` 读它给压缩判定托底，等于在残缺数据上做决策。
 */
export function insertAssistantToolCallMessage(
  deps: AgentLoopDeps,
  session: { id: string },
  turn: TurnIR,
) {
  const toolCallsJson = JSON.stringify(
    turn.toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.rawArguments || JSON.stringify(call.arguments) },
    })),
  );
  const assistant = deps.messages.insert({
    sessionId: session.id,
    role: 'assistant',
    content: turn.text,
    reasoningContent: turn.reasoning || null,
    toolCallsJson,
    segmentsJson: JSON.stringify([
      ...(turn.text ? [{ type: 'text', text: turn.text }] : []),
      ...turn.toolCalls.map((call) => ({ type: 'tool', callId: call.id })),
    ]),
    usageJson: JSON.stringify(turn.usage),
    // 体积口径要含推理与工具调用（二者同样占上下文、同样被重发计费）。
    tokens: estimateAssistantTokens(turn.text, turn.reasoning, toolCallsJson),
  });
  deps.sessions.bumpCounters(session.id, 1, assistant.tokens);
  return assistant;
}

/**
 * 收集工具轮的反馈观察，并判定是否命中「已报告过的熔断」。
 *
 * 返回 `blockedToolName` 而非直接 `finish`：`finish` 是服务级副作用，
 * 留在调用方执行，本函数保持可测。
 */
export function collectCircuitFeedback(
  resolved: {
    feedback: Array<{ callId: string; observation: string; errorKind?: string; toolName?: string }>;
    circuitBlocked: string[];
  },
  reportedCircuit: Set<string>,
): {
  observations: Array<{ callId: string; content: string }>;
  blockedToolName: string | null;
  /** T-12：参数 JSON 失败的调用清单（纯数据），落库由调用方执行。 */
  invalidArgs: Array<{ callId: string; toolName: string }>;
} {
  const observations: Array<{ callId: string; content: string }> = [];
  const invalidArgs: Array<{ callId: string; toolName: string }> = [];
  for (const feedback of resolved.feedback) {
    observations.push({ callId: feedback.callId, content: feedback.observation });
    if (feedback.errorKind === 'invalid_args') {
      invalidArgs.push({ callId: feedback.callId, toolName: feedback.toolName ?? '' });
    }
  }
  for (const toolName of resolved.circuitBlocked) {
    if (reportedCircuit.has(toolName)) {
      return { observations, blockedToolName: toolName, invalidArgs };
    }
    reportedCircuit.add(toolName);
  }
  return { observations, blockedToolName: null, invalidArgs };
}

/**
 * 收敛判定：只读 RunState 相邻轮差异，模型自述不参与。
 *
 * 返回判定与文案，`finish` 由调用方执行。
 */
export type ConvergenceVerdict =
  | { kind: 'converged'; message: string }
  | { kind: 'stalled'; stallCause: StallCause; message: string }
  | { kind: null; message: string };

export function checkConvergence(p: {
  runState: { get(id: string): RoundState | null | undefined } | undefined;
  runId: string;
  convergence: ConvergenceDetector;
  toolOffset: number;
  fileOffset: number;
  rounds: number;
}): ConvergenceVerdict {
  if (!p.runState) return { kind: null, message: '' };
  const afterState = p.runState.get(p.runId);
  if (!afterState) return { kind: null, message: '' };
  // stalled 判定不受 p.rounds<=0（关闭收敛阈值）影响，须在 rounds 提前 return 之前判。
  const failRounds = consecutiveFailedRounds(afterState);
  if (afterState.fileChanges.length === 0 && failRounds >= STALLED_FAIL_ROUND_LIMIT) {
    const lastFailed = [...afterState.tools].reverse().find((t) => isFailedToolRecord(t));
    const lastName = lastFailed?.name ?? '未知工具';
    return {
      kind: 'stalled',
      stallCause: 'tool_failures',
      message: `连续 ${failRounds} 轮工具调用全部失败（最后失败工具：${lastName}）且 0 文件改动，不再空转，判定受阻停止（stalled）；可点击「一键恢复续跑」在当前会话继续`,
    };
  }
  if (p.rounds <= 0) return { kind: null, message: '' };
  const verdict = p.convergence.record(
    buildRoundSignature(afterState, p.toolOffset, p.fileOffset),
  );
  if (!verdict.converged) return { kind: null, message: '' };
  if (afterState.fileChanges.length === 0) {
    return {
      kind: 'stalled',
      stallCause: 'no_progress',
      message: '连续多轮无新增文件改动 / 证据 / 工具结果变化且全程 0 文件改动，判定受阻停止（不报假收敛）',
    };
  }
  return {
    kind: 'converged',
    message: `连续 ${p.rounds} 轮无新增文件改动 / 证据 / 工具结果变化，我判断已到头`,
  };
}
