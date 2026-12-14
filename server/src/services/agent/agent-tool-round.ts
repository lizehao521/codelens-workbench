/**
 * 工具轮的可外提片段（NEW38）。
 *
 * 从 `agent-loop.service.ts` 的 `executeToolRound`（复杂度 35，全库最高）里切出三块
 * **不持有跨调用可变状态**的逻辑。持有状态的（熔断集合、收敛检测器）仍留在服务里，
 * 这里只做「给定输入产出判定」，副作用（`finish`）由调用方执行。
 */

import { buildRoundSignature, type ConvergenceDetector } from './convergence-detector.js';
import { estimateAssistantTokens } from './token-estimator.js';
import type { TurnIR } from './turn-ir.js';
// 类型导入编译期擦除，运行时依赖仍是单向 agent-loop.service → agent-tool-round。
import type { AgentLoopDeps } from './agent-loop.service.js';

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
    feedback: Array<{ callId: string; observation: string }>;
    circuitBlocked: string[];
  },
  reportedCircuit: Set<string>,
): { observations: Array<{ callId: string; content: string }>; blockedToolName: string | null } {
  const observations: Array<{ callId: string; content: string }> = [];
  for (const feedback of resolved.feedback) {
    observations.push({ callId: feedback.callId, content: feedback.observation });
  }
  for (const toolName of resolved.circuitBlocked) {
    if (reportedCircuit.has(toolName)) {
      return { observations, blockedToolName: toolName };
    }
    reportedCircuit.add(toolName);
  }
  return { observations, blockedToolName: null };
}

/**
 * 收敛判定：只读 RunState 相邻轮差异，模型自述不参与。
 *
 * 返回判定与文案，`finish` 由调用方执行。
 */
export function checkConvergence(p: {
  runState: { get(id: string): RoundState | null | undefined } | undefined;
  runId: string;
  convergence: ConvergenceDetector;
  toolOffset: number;
  fileOffset: number;
  rounds: number;
}): { converged: boolean; message: string } {
  if (!p.runState || p.rounds <= 0) return { converged: false, message: '' };
  const afterState = p.runState.get(p.runId);
  if (!afterState) return { converged: false, message: '' };
  const verdict = p.convergence.record(
    buildRoundSignature(afterState, p.toolOffset, p.fileOffset),
  );
  if (!verdict.converged) return { converged: false, message: '' };
  return {
    converged: true,
    message: `连续 ${p.rounds} 轮无新增文件改动 / 证据 / 工具结果变化，我判断已到头`,
  };
}
