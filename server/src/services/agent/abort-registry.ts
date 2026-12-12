/**
 * Abort registry: Map<sessionId, AbortController> for T-4 termination.
 * POST /api/v1/agent/abort and client disconnects both land here; the loop's
 * signal checks make the abort cooperative (in-flight tool calls finish or die
 * at their next await).
 *
 * One task per session is the design invariant: register() hands back the live
 * controller when one exists, isActive()/abortAndWait() let a new request
 * serialize behind the previous run instead of racing it on the same session
 * (P0-2: concurrent double-writes and orphan tool messages).
 */

interface RegistryEntry {
  controller: AbortController;
  /** Resolves when the owning run() has fully unwound. */
  done: Promise<void>;
  notifyDone: () => void;
}

/** Upper bound for abortAndWait: ≥ the longest per-tool timeout (http 30s). */
const ABORT_WAIT_TIMEOUT_MS = 35_000;

export class AbortRegistry {
  private readonly entries = new Map<string, RegistryEntry>();

  register(sessionId: string): AbortController {
    const existing = this.entries.get(sessionId);
    // 已中止的旧控制器不能复用：abortAndWait 超时后调用方按契约继续处理新请求，
    // 若这里把旧的 aborted controller 交回去，新 run 的 signal 一开始就是中止态，
    // 会在第一次检查时被秒取消（用户看到“刚发起就中止”）。
    if (existing && !existing.controller.signal.aborted) return existing.controller;
    const controller = new AbortController();
    let notifyDone!: () => void;
    const done = new Promise<void>((resolve) => {
      notifyDone = resolve;
    });
    this.entries.set(sessionId, { controller, done, notifyDone });
    return controller;
  }

  get(sessionId: string): AbortController | undefined {
    return this.entries.get(sessionId)?.controller;
  }

  /** True while a run() holds (or still holds) this session's controller. */
  isActive(sessionId: string): boolean {
    return this.entries.has(sessionId);
  }

  /** Aborts the task if one is running; returns whether anything was aborted. */
  abort(sessionId: string, reason: 'abort' | 'superseded' = 'abort'): boolean {
    const controller = this.entries.get(sessionId)?.controller;
    if (!controller || controller.signal.aborted) return false;
    // D19：把「被新请求取代」写进 signal.reason，供 RunCancellation 还原真实归因。
    controller.abort(reason);
    return true;
  }

  /**
   * Aborts the running task (if any) and waits for its teardown, so a new
   * request for the same session never overlaps the previous loop. Bounded by
   * ABORT_WAIT_TIMEOUT_MS; on timeout the caller proceeds (the old loop is on
   * its way out and will stop at its next termination check).
   */
  async abortAndWait(
    sessionId: string,
    timeoutMs: number = ABORT_WAIT_TIMEOUT_MS,
    reason: 'abort' | 'superseded' = 'abort',
  ): Promise<boolean> {
    const entry = this.entries.get(sessionId);
    if (!entry) return false;
    const aborted = this.abort(sessionId, reason);
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      entry.done,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    if (timer) clearTimeout(timer);
    return aborted;
  }

  /** Marks the owning run as finished; idempotent, wakes abortAndWait. */
  markDone(sessionId: string, controller?: AbortController): void {
    const entry = this.entries.get(sessionId);
    // 超时后新 run 已经换了控制器：旧 run 的收尾不得把新 run 标记为完成。
    if (!entry || (controller && entry.controller !== controller)) return;
    entry.notifyDone();
  }

  release(sessionId: string, controller?: AbortController): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    // 同上：旧 run 的 release 不能删掉新 run 的 entry（否则新 run 失去 abort 通道）。
    if (controller && entry.controller !== controller) return;
    entry.notifyDone(); // a release also means the run is over
    this.entries.delete(sessionId);
  }
}
