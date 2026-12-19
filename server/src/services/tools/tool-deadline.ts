/**
 * 工具结算硬闸（新模块，2026-12-19）。
 *
 * ── 为什么需要它 ────────────────────────────────────────────────
 * `executor.service.ts` 的 `Promise.race([handler, timeout, aborted])` 只能保证
 * 「**已经 settle 的** 那条腿赢」，它不能保证「一定会有一条腿 settle」：
 *   1) handler 返回的 promise 永挂（p-limit 并发池为 0 / 等一个永不触发的回调）时，
 *      只有 timeout 腿能救 —— 但 timeout 腿本身就是 timer，事件循环被占满就排不上；
 *   2) race settle 之后、`markFinished` 之前还有一次**无上限的 await**（结果落盘
 *      `.artifacts/<toolCallId>.json`）。这一步挂住，tool_call 行就永久停在
 *      'running'，而 `Timeout` 已经被 finally 清掉 —— 进程里既没有 timer 也没有
 *      在途 fs 请求，事件循环完全空闲，health 照常 200，但 run 永不结束。
 *      （2026-12-19 生产实证：run 5216b7eb / tool_call 3d224397 即为此态。）
 * 所以「超时」不能只是一条 race 腿，还必须是**不会被任何单点挂死绕过的兜底**：
 * `withDeadline` 用独立的 timer 把任意 promise 的结局强制钉死。
 *
 * ── 本文件的测试备注（目的 / 运行方式 / 预期结果）────────────────
 * 覆盖在 `server/tests/tool-timeout-closure.test.ts`：
 *   (a) 永不 resolve 的 handler → 在 timeoutMs 窗口内收口为 timeout；
 *   (b) 结果落盘永挂（writeFile 不返回）→ 仍能在窗口内收口，artifactPath 退化为 null；
 *   (c) 永不返回的批次 → run 仍在硬上限内结束（不再永久 running）。
 * 运行方式：`cd server && npx vitest run tests/tool-timeout-closure.test.ts`
 * 预期结果：全绿；把 `withDeadline` 换回裸 `await`，(b) 必须转红（挂死）——
 * 红了才说明判据钉的是行为，不是文案。
 */

import type { ToolOutcome } from '../../types/tool.js';

/** 结算宽容窗口：timeout 腿已经 abort 过一次，再给它一点时间把结局写出来。 */
export const TOOL_SETTLE_GRACE_MS = 2000;
/** 结果落盘（artifact offload）上限：超出即降级为 artifactPath=null，不拖住 tool_call 收口。 */
export const ARTIFACT_OFFLOAD_DEADLINE_MS = 5000;

/**
 * 把 promise 的结局强制钉死在 `ms` 内。
 *
 * `fallback` 在两种情况下被调用：超时（reason='timeout'）与 work 自身 reject
 * （reason='reject'，err 带原因）—— 调用方拿到的一定是一个**普通的返回值**，
 * 不会因为某条 await 永不 settle 而永久 pending。
 * timer 在结束路径上立刻 clear，不留悬挂 timer（ref 态，能保证在事件循环空闲时也跑得到）。
 */
export function withDeadline<T>(
  work: Promise<T>,
  ms: number,
  fallback: (reason: 'timeout' | 'reject', err?: unknown) => T,
): Promise<T> {
  const delay = Number.isFinite(ms) && ms > 0 ? ms : 1;
  return new Promise<T>((resolve) => {
    let done = false;
    const finish = (value: T): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(fallback('timeout')), delay);
    work.then(
      (value) => finish(value),
      (err: unknown) => finish(fallback('reject', err)),
    );
  });
}

/** 超时结局的单一构造点（executor 的 race 腿与硬闸腿共用同一形状，避免两处漂移）。 */
export function toolTimeoutOutcome(timeoutMs: number): ToolOutcome {
  return {
    ok: false,
    summary: `工具执行超时（${timeoutMs}ms）`,
    error: {
      code: 'TOOL_TIMEOUT',
      kind: 'timeout',
      message: `工具在 ${timeoutMs}ms 内未返回`,
      suggestion: '可重试或调整参数',
      retryable: true,
    },
  };
}
