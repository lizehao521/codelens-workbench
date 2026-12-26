/**
 * 工具批次的**运行级**硬闸（新模块，2026-12-19）。
 *
 * ── 为什么在 executor 之外还要一层 ────────────────────────────────
 * 执行器内部已经有三道腿（handler / timeout / aborted）+ 逐次尝试的硬闸，
 * 但它们都在同一个 promise 链上：**只要链条上任意一处永不 settle**（早于/晚于
 * race 的 await 都可能），`await executor.executeBatch(...)` 就永不返回。
 * 主循环的停止条件只有 abort（`loop-budget.ts`：迭代数 / token / 墙钟都是观测值），
 * 于是 run 永久停在 'running'：agent_runs 不收尾、会话槽位不归还、没人再推进。
 *
 * 这里再加一层与执行器实现无关的兜底：批次整体超过 `预算 + 各调用超时 + 宽容窗口`
 * 之后，强制给每个还没结局的调用补一条 timeout 结局，并把它的 tool_call 行收口，
 * 让主循环必然继续往下走（哪怕执行器内部已经僵死）。
 *
 * 上限取得很宽（审批 park 的合法等待必须算进去），它是**最后一道网**，不是常规路径。
 *
 * 覆盖见 `server/tests/tool-timeout-closure.test.ts`（永不返回的批次 → run 仍结束）。
 */

import type { ExecutionOutcome, ExecuteItemInput, ToolExecutor } from '../tools/executor.service.js';
import type { SseWriter } from './sse-writer.js';

/** 批次硬上限 = 审批预算 + Σ(每次尝试超时 ×2 + 宽容) + 固定余量。 */
export function batchHardDeadlineMs(items: ExecuteItemInput[], approvalBudgetMs: number): number {
  const perCall = items.reduce((sum, item) => {
    const t = Number(item.definition.timeoutMs);
    return sum + (Number.isFinite(t) && t > 0 ? t * 2 : 30_000) + 5_000;
  }, 0);
  return Math.max(60_000, (Number.isFinite(approvalBudgetMs) && approvalBudgetMs > 0 ? approvalBudgetMs : 180_000) + perCall + 30_000);
}

export async function executeBatchGuarded(
  executor: ToolExecutor,
  items: ExecuteItemInput[],
  signal: AbortSignal | undefined,
  toolCalls: { markFinished: (id: string, fields: { status: 'timeout'; errorKind?: string | null; errorMsg?: string | null }) => void },
  sse: SseWriter,
  approvalBudgetMs: number,
  /** 测试/特殊场景可显式指定硬上限（覆盖默认的宽上限计算）。 */
  overrideMs?: number,
): Promise<Map<string, ExecutionOutcome>> {
  const deadline = overrideMs !== undefined && Number.isFinite(overrideMs) && overrideMs > 0
    ? overrideMs
    : batchHardDeadlineMs(items, approvalBudgetMs);
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<'expired'>((resolve) => { timer = setTimeout(() => resolve('expired'), deadline); });
  const raced = await Promise.race([
    executor.executeBatch(items, signal).then((outcomes) => ({ kind: 'done' as const, outcomes })),
    expired.then(() => ({ kind: 'expired' as const })),
  ]);
  if (timer) clearTimeout(timer);
  if (raced.kind === 'done') return raced.outcomes;

  // 硬闸触发：执行器内部已经僵死。补结局 + 收口行，保证主循环能继续。
  const outcomes = new Map<string, ExecutionOutcome>();
  const message = `工具批次超过硬上限 ${Math.round(deadline / 1000)}s 未返回，已强制收口为超时`;
  for (const item of items) {
    const { toolCall } = item;
    try {
      toolCalls.markFinished(toolCall.id, { status: 'timeout', errorKind: 'timeout', errorMsg: message });
    } catch (err) {
      console.warn('[executor] 硬闸收口 tool_call 失败:', err instanceof Error ? err.message : err);
    }
    try {
      sse.emit('tool_result', {
        callId: toolCall.call_id, name: toolCall.tool_name, status: 'timeout', summary: message,
        data: null, truncated: false, durationMs: deadline, resultId: '',
        error: { code: 'TOOL_TIMEOUT', kind: 'timeout', message, retryable: false },
      });
    } catch (err) {
      // 客户端可能已断开：收口不受影响；留痕记录硬闸触发的推送失败。
      console.warn(`[executor] 硬闸收口推送 tool_result 失败（callId=${toolCall.call_id}）:`, err instanceof Error ? err.message : err);
    }
    outcomes.set(toolCall.call_id, {
      callId: toolCall.call_id, toolCallId: toolCall.id, toolName: toolCall.tool_name,
      status: 'timeout', summary: message,
      observation: `工具 ${toolCall.tool_name} 执行失败（timeout）：${message}`,
      errorKind: 'timeout',
    });
  }
  return outcomes;
}
