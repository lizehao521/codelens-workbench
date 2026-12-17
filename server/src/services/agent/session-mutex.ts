/**
 * FIX(M-9): per-session promise 链互斥。
 * 同一 session 的上下文压缩/写锚点路径串行执行；不同 session 互不阻塞；条目在链尾自动回收。
 */
export class SessionMutex {
  private readonly locks = new Map<string, Promise<unknown>>();

  run<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(sessionId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(sessionId, next);
    next
      .finally(() => {
        if (this.locks.get(sessionId) === next) this.locks.delete(sessionId);
      })
      .catch(() => {});
    return next;
  }
}