/** SSE 连接超时与读循环空闲看门狗（从 stream.ts 拆出，行为保持不变）。 */

/** 连接超时：仅覆盖「拿到响应头」阶段。拿到头即解除，绝不误杀长流（见下方派生 signal 注释）。 */
export const STREAM_CONNECT_TIMEOUT_MS = 30_000;
/** 读循环空闲看门狗：与后端写看门狗一致，120s 内 0 字节即判上游半开（心跳行也算字节，会重置计时）。 */
export const SSE_IDLE_TIMEOUT_MS = 120_000;

/**
 * FIX(H-SSE idle 超时)：空闲看门狗的可选接线。不传时纯分帧行为与旧调用方完全一致
 * （ProviderZone 探测、解析单测都不传），只有 useAgentStream 这一条会传 controller。
 */
export interface ParseAgentSSEOptions {
  /** 超时时 abort 的控制器：释放连接，并让调用方进入统一收尾。 */
  controller?: AbortController;
  /** 区分「看门狗超时」与「用户主动 abort」：前者必须显示 NETWORK_ERROR 而非静默当中止。 */
  onIdleTimeout?: () => void;
  /** 仅供测试注入更短阈值；生产用默认 120s。 */
  idleTimeoutMs?: number;
}

/**
 * 派生一个受控 signal：外部 abort 全程透传（含 body 阶段，中止按钮仍有效）。
 * 连接超时（仅覆盖拿响应头阶段）也走同一个 controller；拿到响应头后调用 dispose
 * 只清定时器，把剩余生命周期交给 parseAgentSSE 的空闲看门狗。
 */
export function createConnectSignal(signal: AbortSignal): { signal: AbortSignal; dispose: () => void } {
  const connectController = new AbortController();
  const relayAbort = (): void => connectController.abort();
  if (signal.aborted) relayAbort();
  else signal.addEventListener('abort', relayAbort, { once: true });
  const connectTimer = setTimeout(relayAbort, STREAM_CONNECT_TIMEOUT_MS);
  return {
    signal: connectController.signal,
    dispose: () => clearTimeout(connectTimer),
  };
}

export interface IdleWatchdog {
  readonly idleAbort: Promise<never>;
  arm(): void;
  disarm(): void;
  isFired(): boolean;
  timeoutError(): Error;
}

/**
 * FIX(H-SSE idle 超时)：上游建连后既不吐字也不关闭时，reader.read() 会永久挂起，
 * runStore.streaming 恒 true、计时无限累加，连接与 6 条同源额度被占满。
 * 每次「读到任意字节」都重置定时器——包括只含 ':' 的心跳行（它虽被 parseEventData
 * 跳过，但证明上游还活着）。定时器触发即 abort + 拒绝 read，走 NETWORK_ERROR 收尾。
 */
export function createIdleWatchdog(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  options: ParseAgentSSEOptions,
): IdleWatchdog {
  const idleMs = options.idleTimeoutMs ?? SSE_IDLE_TIMEOUT_MS;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let fired = false;
  // 用对象持有 reject：直接 `let x = null; new Promise((_, r) => x = r)` 会被 TS 的控制流
  // 分析在闭包外窄化成 never，故放在对象字段里绕过。
  const control: { reject: ((reason: Error) => void) | null } = { reject: null };
  const idleAbort = new Promise<never>((_resolve, reject) => {
    control.reject = reject;
  });
  const arm = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    if (fired) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      fired = true;
      options.onIdleTimeout?.();
      options.controller?.abort();
      // 解除可能阻塞在 read() 上的等待；测试替身可能没有 cancel，try/catch 兜住。
      try {
        void reader.cancel().catch(() => {});
      } catch {
        /* 流已关闭 / 替身无 cancel */
      }
      control.reject?.(new Error(`SSE 空闲超时（${idleMs}ms 未收到任何字节，上游疑似半开）`));
    }, idleMs);
  };
  const disarm = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };
  return {
    idleAbort,
    arm,
    disarm,
    isFired: () => fired,
    timeoutError: () => new Error(`SSE 空闲超时（${idleMs}ms 未收到任何字节，上游疑似半开）`),
  };
}
