/**
 * 快照失败可见化（B′，v2.79.0）。
 *
 * 缺口：`agent-loop` 里两处 checkpoint 捕获失败只打 `console.warn` —— 用户界面上
 * 「这一轮到底有没有可回滚的快照」没有任何痕迹；而 README / 手册承诺「覆盖写前落快照，
 * 可回滚」。安全网静默失效比没有安全网更危险：用户会以为能回滚，出事才发现没有点。
 *
 * 口径：
 *  - 失败**不阻断**主流程（安全网自己出问题不能把任务带崩，否则等于用可靠性换可回滚性）；
 *  - 但必须进 `RunState.errors`（kind='degraded'）→ 出现在 RunReport 与前端能力洞察里；
 *  - 记录里写明「本轮回滚点缺失」，让「已记录=有快照」这条推断不成立。
 */
export type CheckpointFailurePhase = 'before' | 'after';

export const CHECKPOINT_CAPTURE_FAILED = 'CHECKPOINT_CAPTURE_FAILED';
export const CHECKPOINT_AFTER_CAPTURE_FAILED = 'CHECKPOINT_AFTER_CAPTURE_FAILED';

/** 只依赖 error() 这一个方法，避免把整个 RunStateService 拖进单测。 */
export interface CheckpointNoticeSink {
  error(
    runId: string,
    record: { code: string; kind: 'error' | 'degraded' | 'retry' | 'timeout'; message: string; at: number },
  ): Promise<void> | void;
}

/** 把一次快照捕获失败记进 run 的错误/降级账（fire-and-forget，永不抛）。 */
export function reportCheckpointFailure(
  sink: CheckpointNoticeSink | undefined,
  runId: string,
  phase: CheckpointFailurePhase,
  err: unknown,
  now = Date.now(),
): void {
  if (!sink) return;
  const message = err instanceof Error ? err.message : String(err);
  const phaseText = phase === 'before' ? '写前快照捕获失败（本轮回滚点缺失）' : '写后差异捕获失败（本轮 diff 为空）';
  try {
    void sink.error(runId, {
      code: phase === 'before' ? CHECKPOINT_CAPTURE_FAILED : CHECKPOINT_AFTER_CAPTURE_FAILED,
      kind: 'degraded',
      message: `${phaseText}：${message}`,
      at: now,
    });
  } catch {
    /* 记账本身失败不得影响主流程，控制台告警已由调用方打 */
  }
}
