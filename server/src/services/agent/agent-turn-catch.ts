/**
 * agent-turn-catch.ts — 轮次异常纯分类（NEW39 / 块二 · 方案 A）。
 *
 * 这是什么：把上游抛出的错误归一成「消息 + code + stage + retryable」三元组，
 * 供 runTurn 的 catch 分支发帧、落 RunState、收尾使用。
 *
 * 为何单独存在：runTurn 的 catch 分支混合了分类与副作用。方案 A 只外提纯计算，
 * dispatch / emit / closeFailedRun 与六个结构字面量（runNativeTurn、runReactTurn、
 * shouldDegrade、adaptOutputBudget、kind:'degraded'、kind:'retry'）全部留在 runTurn，
 * 因此 agent-loop-split.test.ts 的既有断言零改动。
 *
 * 谁调用：AgentLoopService.runTurn 的 catch 分支。本函数不发帧、不落库、不判降级。
 */
export interface TurnCatchInput {
  err: unknown;
}

export interface TurnErrorClassification {
  message: string;
  code: 'UPSTREAM_TIMEOUT' | 'UPSTREAM_ERROR';
  stage: 'upstream_timeout' | 'upstream_error';
  /** 超时可重试，其余不重试——与既有 retryable 语义一致。 */
  retryable: boolean;
}

/**
 * 分类上游错误。取结构化 name/code 与文案的并集，不能只嗅探中文「超时」。
 * 这是 S-2（NEW19）既有规则的等价搬迁。
 */
export function handleTurnCatch(input: TurnCatchInput): TurnErrorClassification {
  const { err } = input;
  const message = err instanceof Error ? err.message : String(err);
  const timeout = /超时|timeout|ETIMEDOUT|UND_ERR_(?:HEADERS|BODY|CONNECT)_TIMEOUT/i.test(
    `${(err as { name?: string }).name ?? ''} ${(err as { code?: string }).code ?? ''} ${message}`,
  );
  const code = timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_ERROR';
  return {
    message,
    code,
    stage: code === 'UPSTREAM_TIMEOUT' ? 'upstream_timeout' : 'upstream_error',
    retryable: code === 'UPSTREAM_TIMEOUT',
  };
}