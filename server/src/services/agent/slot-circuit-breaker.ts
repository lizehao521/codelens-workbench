/**
 * 槽位熔断器（闸门-3 判据载体）。
 *
 * 为什么不复用工具版 `CircuitBreaker`（circuit-breaker.ts）：
 *  - 工具版按「工具名」计数、没有冷却/半开语义，命中即永久打开直到进程重启；
 *  - 槽位需要「连续失败 N 次 → 冷却 60s → 半开试探 → 成功清零」的完整状态机，
 *    两者混用会让工具熔断的语义被悄悄改变（design §3.3）。
 *
 * 状态只存进程内内存：可随进程重启自愈，也不产生任何需要回滚的持久化格式。
 * key 约定为 `sessionId + ':' + slot` —— 同一个用户的两个会话互不牵连。
 */

export interface SlotCircuitBreakerOptions {
  /** 连续失败达到该值即打开（默认 3，示意 · 待复核）。 */
  threshold: number;
  /** 打开后的冷却期；到期进入半开（默认 60000ms）。 */
  cooldownMs: number;
  /** 时钟注入点：测试可拨动时间，不依赖真实 sleep。 */
  now?: () => number;
}

interface Entry {
  failures: number;
  /** null = 未打开；有值 = 打开时刻（epoch ms）。 */
  openedAt: number | null;
  /** 半开放行的在途试探：为 true 时已有一个 probe 在飞，并发调用方必须被拦下。 */
  probing: boolean;
}

export class SlotCircuitBreaker {
  private readonly states = new Map<string, Entry>();
  private readonly now: () => number;

  constructor(private readonly opts: SlotCircuitBreakerOptions) {
    this.now = opts.now ?? Date.now;
  }

  /**
   * 是否可以调用。
   * 打开且仍在冷却 → open:true；冷却结束 → open:false（半开，放行一次试探）。
   */
  check(key: string): { open: boolean; retryAfterMs: number } {
    const s = this.states.get(key);
    if (!s || s.openedAt === null) return { open: false, retryAfterMs: 0 };
    const elapsed = this.now() - s.openedAt;
    if (elapsed >= this.opts.cooldownMs) {
      // 半开：只放行一次试探。放行同时登记 in-flight，并发调用方一律拦下，
      // 否则「放行一次」会变成「并发都能过」，试探把下游重新打爆。
      if (s.probing) return { open: true, retryAfterMs: 0 };
      s.probing = true;
      return { open: false, retryAfterMs: 0 };
    }
    return { open: true, retryAfterMs: this.opts.cooldownMs - elapsed };
  }

  /** 成功即清零：熔断的意义是「连续」失败，而不是累计失败。 */
  recordSuccess(key: string): void {
    this.states.delete(key);
  }

  /** 记一次失败；达到阈值、或半开试探再次失败即重新打开（刷新冷却）。 */
  recordFailure(key: string): void {
    const s = this.states.get(key) ?? { failures: 0, openedAt: null, probing: false };
    const halfOpenRetry =
      s.openedAt !== null && this.now() - s.openedAt >= this.opts.cooldownMs;
    s.failures += 1;
    if (halfOpenRetry || s.failures >= this.opts.threshold) s.openedAt = this.now();
    s.probing = false;
    this.states.set(key, s);
  }

  /**
   * 半开放行的 in-flight 试探被用户中止时释放登记：不计成功也不计失败，
   * 回到「半开待试探」，下次调用还能再放行一次。否则 probing 会永久卡住，
   * 该 session 的熔断器从此只拦不放。
   */
  releaseProbe(key: string): void {
    const s = this.states.get(key);
    if (s) s.probing = false;
  }
}