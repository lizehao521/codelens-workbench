/**
 * 流式响应的 idle 看门狗（S-1）。
 *
 * 背景：`UPSTREAM_TIMEOUT_MS`（默认 60s）只 race 到「拿到响应头」为止；
 * 上游返回 200 之后若半途卡住，`reader.read()` 可以永不 resolve ——
 * 客户端只看到心跳、永无内容，服务端连接与并发槽位都被占死。
 *
 * 语义：对每一次 read 单独计时；连续 `idleMs`（默认 120s）没有 chunk
 * 即触发 onIdle（调用方用它 abort 上游请求，释放连接）并抛 IdleAbortError。
 * 阈值 <= 0 关闭看门狗（仅诊断用）。
 *
 * 测试备注（探针见 RSI-TEST-NOTES-4.md「S-1」节）：
 * - 目的：证明 (a) 有数据时看门狗不误杀；(b) 静默超过阈值会触发一次
 *   onIdle 并 reject IdleAbortError；(c) dispose 之后计时器不再触发；
 *   (d) 经 parseUpstreamSSE 时错误映射为 UPSTREAM_TIMEOUT（504）。
 * - 运行：`cd server && node --import tsx ../.artifacts/probe-idle.mts`
 * - 预期：5/5 PASS（阈值取 30~50ms，避免拖测试时长）。
 */
import { AppError, ErrorCode } from '../utils/errors.js';

export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 120_000;

/**
 * 看门狗阈值的运行时覆盖：`STREAM_IDLE_TIMEOUT_MS`（clamp 30s~600s，缺省回落 120s）。
 * 为什么不进 env.ts：该文件已顶到行数棘轮 ceiling，加配置项会判红；且只有本模块消费该值，内聚在此回滚面最小。
 *
 * FIX(idle-死配置)：本函数现已由 openai-compatible.adapter.ts 的 stream() 调用并把结果
 * 传给 parseUpstreamSSE({ idleTimeoutMs })，STREAM_IDLE_TIMEOUT_MS 的覆盖/clamp 真正生效
 * （此前只传 onIdle，运行时代恒为 DEFAULT_STREAM_IDLE_TIMEOUT_MS=120s）。
 */
export function resolveIdleTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.STREAM_IDLE_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  return Math.min(600_000, Math.max(30_000, Math.trunc(raw)));
}

/** 看门狗中止：携带阈值，供上层生成可诊断的消息。 */
export class IdleAbortError extends AppError {
  constructor(readonly idleMs: number) {
    super(ErrorCode.UPSTREAM_TIMEOUT, `上游流式响应连续 ${Math.round(idleMs / 1000)}s 未发送任何数据`);
    this.name = 'IdleAbortError';
  }
}

/** 与 WHATWG 读结果同构；不依赖全局 `ReadableStreamReadResult`（tsconfig 未启用 DOM lib）。 */
export type ChunkReadResult = { done: false; value: Uint8Array } | { done: true; value?: Uint8Array };

export interface IdleWatchdog {
  /** 读一次 chunk；静默超过阈值即 reject IdleAbortError。 */
  read(): Promise<ChunkReadResult>;
  /** 停表。正常结束 / 异常 / 关闭路径都必须调用，避免计时器悬挂。 */
  dispose(): void;
}

export function createIdleWatchdog(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleMs: number = DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  onIdle?: () => void,
): IdleWatchdog {
  let timer: NodeJS.Timeout | undefined;
  let disposed = false;

  const clear = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  return {
    async read(): Promise<ChunkReadResult> {
      if (disposed || idleMs <= 0) return reader.read();
      clear();
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timer = undefined;
          // 先 reject 再 abort：abort 会让同一次 read 以 AbortError 拒绝，
          // 若顺序颠倒，超时会被伪装成普通取消（与 http-invalid-header 同型）。
          reject(new IdleAbortError(idleMs));
          try {
            onIdle?.();
          } catch {
            /* abort 失败也要照常抛超时 */
          }
        }, idleMs);
        timer.unref();
      });
      try {
        return await Promise.race([reader.read(), timeout]);
      } finally {
        clear();
      }
    },
    dispose(): void {
      disposed = true;
      clear();
    },
  };
}