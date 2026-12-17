/** SSE 流读取的绝对字节上限闸：防「慢速无换行灌入」把单连接堆撑爆。 */
import { AppError, ErrorCode } from '../utils/errors.js';
import { resolveIdleTimeoutMs } from './stream-idle-watchdog.js';

/**
 * FIX(SSE-oom)：SSE 缓冲/单事件的绝对上限（默认 4MB，可用 SSE_MAX_LINE_BYTES 覆盖）。
 * 为什么必须有：parseUpstreamSSE 的 buffer 只在遇到 '\n' 时收缩，上游持续发不含换行的
 * 分块时 buffer 无界增长 → 单连接堆 OOM。idle 看门狗只防「静默」，不防「慢速灌入」。
 * 超限即中止上游并抛错，不让连接继续挂着灌数据。
 */
export const SSE_MAX_LINE_BYTES = (() => {
  const raw = Number(process.env.SSE_MAX_LINE_BYTES);
  return Number.isFinite(raw) && raw > 0 ? Math.max(1024, Math.trunc(raw)) : 4 * 1024 * 1024;
})();

/**
 * 绝对上限独立于 '\n'——没有换行时 buffer 永远不收缩，
 * 这里是唯一能兜住「慢速无换行灌入」的闸。先触发 onIdle 中止上游连接，
 * 再抛错（catch 会把累计 usage 挂到错误上供记账）。
 */
export function assertBufferWithinLimit(bufferLength: number, onIdle?: () => void): void {
  if (bufferLength > SSE_MAX_LINE_BYTES) {
    try { onIdle?.(); } catch { /* abort 失败也要照常抛错 */ }
    throw new AppError(ErrorCode.UPSTREAM_ERROR, `上游 SSE 单行超过 ${SSE_MAX_LINE_BYTES} 字节上限，已中止以保护堆内存`);
  }
}

/** 单个 data 事件同样设上限——即便上游用换行切分，也不允许单条事件把解码串撑到无界。 */
export function assertDataEventWithinLimit(dataLength: number, onIdle?: () => void): void {
  if (dataLength > SSE_MAX_LINE_BYTES) {
    try { onIdle?.(); } catch { /* 同上 */ }
    throw new AppError(ErrorCode.UPSTREAM_ERROR, `上游 SSE data 事件超过 ${SSE_MAX_LINE_BYTES} 字节上限，已中止`);
  }
}

/**
 * S-1 连续无 chunk 的超时接线：显式传入经 clamp 的 STREAM_IDLE_TIMEOUT_MS。
 * FIX(idle-死配置)：此前只传 onIdle、未传 idleTimeoutMs，resolveIdleTimeoutMs()
 * 的运行时覆盖从未接线（clamp 是死配置、恒跑 120s）。
 */
export function idleWatchdogOptions(onIdle: () => void): { idleTimeoutMs: number; onIdle: () => void } {
  return { idleTimeoutMs: resolveIdleTimeoutMs(), onIdle };
}
