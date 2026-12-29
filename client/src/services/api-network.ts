// 统一网络层的错误类型与重试辅助（从 api-http.ts 拆出，守住单文件 300 行棘轮）。
// api-http.ts 负责「发请求 + 决策」，本文件负责「错误归一 + 可重试判定 + 退避等待」。

/**
 * 统一网络层错误：把 `fetch` 的 `TypeError: Failed to fetch` 与超时中止归一成稳定语义。
 * `message` 固定包含「无法连接后端服务」/「请求超时」，是全站与界面依赖的契约文案。
 */
export type NetworkErrorCode = 'NETWORK_ERROR' | 'NETWORK_TIMEOUT';

export class NetworkError extends Error {
  readonly code: NetworkErrorCode;
  readonly retryable: boolean;
  constructor(code: NetworkErrorCode, message: string, retryable: boolean, options?: { cause?: unknown }) {
    super(message, options && 'cause' in options ? { cause: options.cause } : undefined);
    this.name = 'NetworkError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface RetryOptions {
  /** 最大重试次数（不含首次请求），可为 0；省略时按请求方法取默认值。 */
  max?: number;
  /** 指数退避基数（毫秒）：第 n 次重试前等待 baseDelayMs * 2^n。 */
  baseDelayMs?: number;
}

export interface RetryPolicy {
  /** 调用方是否显式传了 `retry`（决定超时是否允许重试）。 */
  explicit: boolean;
  maxRetries: number;
  baseDelayMs: number;
}

export const DEFAULT_RETRY_MAX = 2;
export const DEFAULT_RETRY_BASE_DELAY_MS = 300;

/** 超时毫秒：非正/非法值回落默认上限（`AbortSignal.timeout` 只接受正整数）。 */
export function resolveTimeoutMs(raw: number | undefined, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

/** 解析重试预算：幂等方法默认重试；写方法默认 0 次（仅显式 `retry.max` 才重试）。 */
export function resolveRetryPolicy(safeToRetry: boolean, retry?: RetryOptions): RetryPolicy {
  const explicit = retry !== undefined;
  const defaultMax = safeToRetry ? DEFAULT_RETRY_MAX : 0;
  const maxRetries = explicit ? Math.max(0, retry.max ?? defaultMax) : defaultMax;
  const baseDelayMs = Math.max(0, retry?.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS);
  return { explicit, maxRetries, baseDelayMs };
}

/** 网络类错误是否再试：超时只在显式 retry 时允许，默认不重试以守住单次 timeout 上限。 */
export function shouldRetryNetworkError(
  err: NetworkError,
  explicitRetry: boolean,
  attempt: number,
  maxRetries: number,
): boolean {
  const timeoutAllowed = explicitRetry || err.code !== 'NETWORK_TIMEOUT';
  return err.retryable && timeoutAllowed && attempt < maxRetries;
}

/** HTTP 状态是否再试：仅 429 / 5xx 且还有预算。 */
export function shouldRetryResponse(status: number, attempt: number, maxRetries: number): boolean {
  return attempt < maxRetries && isRetryableStatus(status);
}

export function isTimeoutLike(err: unknown): boolean {
  const name = err && typeof err === 'object' ? (err as { name?: string }).name : undefined;
  return name === 'AbortError' || name === 'TimeoutError';
}

export function toNetworkError(err: unknown, timeoutMs: number): NetworkError {
  if (isTimeoutLike(err)) {
    return new NetworkError('NETWORK_TIMEOUT', `请求超时（超过 ${timeoutMs}ms 未收到响应），请稍后重试。`, true, { cause: err });
  }
  const detail = err instanceof Error ? err.message : String(err);
  return new NetworkError('NETWORK_ERROR', `无法连接后端服务（可能未启动或端口不通）：${detail}`, true, { cause: err });
}

/** 可重试状态码：429 与全部 5xx；其余 4xx 一律不重试。 */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

export function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** 重试前丢弃被弃用响应的响应体，避免连接/流悬挂（紧凑环境里 `body` 可能缺席）。 */
export function discardBody(res: Response): void {
  try {
    const body = res.body as ReadableStream<Uint8Array> | null | undefined;
    if (body && typeof body.cancel === 'function') void body.cancel().catch(() => {});
  } catch {
    // 测试替身或不可取消的 body：忽略即可，不影响重试主流程。
  }
}
