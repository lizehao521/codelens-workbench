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
 *
 * 2026-12-20 收尾：`approvalParkBoundMs`（审批 park 上界）/ `REVIEW_SYNC_DEADLINE_MS`
 * （复核上界）/ `withDeadlineKeepingReject`（只兜挂住、不吞 reject）覆盖在
 * `server/tests/tool-timeout-followup.test.ts`：审批 park 永挂 → 在窗口内收口为
 * expired（调用未执行、记 skipped），复核永挂 → 窗口内跳过复核继续执行，且两条路径
 * 的 reject 仍按原样抛出。
 */

import type { ToolOutcome } from '../../types/tool.js';
import { APPROVAL_TTL_MS } from '../../utils/hmac.js';

/** 结算宽容窗口：timeout 腿已经 abort 过一次，再给它一点时间把结局写出来。 */
export const TOOL_SETTLE_GRACE_MS = 2000;
/** 结果落盘（artifact offload）上限：超出即降级为 artifactPath=null，不拖住 tool_call 收口。 */
export const ARTIFACT_OFFLOAD_DEADLINE_MS = 5000;

/**
 * 审批 park 的**合法上界**（2026-12-20 收尾改进）。
 *
 * 为什么不能套工具那 15s 窗口：审批是「等一个人」，正常等待远长于工具执行，
 * 按工具窗口判超时会把正常审批全判成过期。而 park 的到期时刻本来就是
 * min(now + APPROVAL_TTL_MS, approvalDeadline)（`approval.service` 签发时夹住），
 * `prolong` / `revise` 也都被同一 deadline 夹住（D18），所以
 * 「到 approvalDeadline 的剩余时间 + 宽容窗」是**不会误判正常等待**的上界，
 * 同时能兜住「park 的 resolve 丢失 / DB 写入永挂」这类真挂死。
 */
export const APPROVAL_PARK_GRACE_MS = 5000;
export function approvalParkBoundMs(approvalDeadline?: number, now = Date.now()): number {
  const remaining = approvalDeadline !== undefined && Number.isFinite(approvalDeadline)
    ? approvalDeadline - now
    : Infinity;
  return (Number.isFinite(remaining) ? Math.max(0, remaining) : APPROVAL_TTL_MS) + APPROVAL_PARK_GRACE_MS;
}

/** 不可逆同步复核的上界：复核适配器默认 15s 超时 + 0 重试，给到 2 倍窗口。 */
export const REVIEW_SYNC_DEADLINE_MS = 30_000;

/**
 * 只兜「挂住」，**不吞错**：work 自身 reject 时原样抛出（与裸 await 行为一致），
 * 只有超过 `ms` 仍未 settle 才返回 `onTimeout()`。
 * `withDeadline` 的 fallback 会把 reject 也折成返回值 —— 审批/复核这类「失败原因
 * 必须继续冒泡」（既有调用方与判据依赖抛错路径）的等待不能那么做，故单开这一条。
 */
export function withDeadlineKeepingReject<T>(work: Promise<T>, ms: number, onTimeout: () => T): Promise<T> {
  const delay = Number.isFinite(ms) && ms > 0 ? ms : 1;
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve(onTimeout());
    }, delay);
    work.then(
      (value) => { if (done) return; done = true; clearTimeout(timer); resolve(value); },
      (err: unknown) => { if (done) return; done = true; clearTimeout(timer); reject(err); },
    );
  });
}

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
