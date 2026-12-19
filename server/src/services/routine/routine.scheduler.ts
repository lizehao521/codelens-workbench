/**
 * RoutineScheduler —— A「例行任务」的 60s 心跳。
 *
 * 与 RSI scheduler 的关系：**互不干扰**（共同硬闸 4）。RSI scheduler 跑的是内核自升级
 * 循环（spawn 子进程 + policy_rsi_runs 记账），本调度只读 routines 表、只调 RoutineService。
 * 两者各自 start/stop，不共享状态、不改对方行为。
 *
 * 心跳形状照 RSI scheduler 的 start/stop 模式：幂等启动、可停、timer unref（不挡进程退出）、
 * 上一轮未结束就跳过本轮（避免慢 run 把心跳堆成雪崩）。
 */

import type { RoutineService } from './routine.service.js';

/** 默认心跳间隔 60s（规格：每 60s 检查一次到期条目）。 */
export const DEFAULT_TICK_MS = 60_000;
/** 下限 5s：再快没有意义（cron 精度是分钟），只会空转查库。 */
export const MIN_TICK_MS = 5_000;

export interface RoutineSchedulerDeps {
  service: RoutineService;
  /** 覆盖心跳间隔（测试用）；缺省取 env ROUTINE_TICK_MS 或 60s。 */
  intervalMs?: number;
  env?: NodeJS.ProcessEnv;
}

export class RoutineScheduler {
  private readonly service: RoutineService;
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;

  constructor(deps: RoutineSchedulerDeps) {
    this.service = deps.service;
    this.intervalMs = resolveTickMs(deps.intervalMs, deps.env ?? process.env);
  }

  /** 启动心跳（幂等）。 */
  start(): void {
    if (this.timer !== null) return;
    const timer = setInterval(() => {
      void this.tickOnce();
    }, this.intervalMs);
    if (typeof timer === 'object' && 'unref' in timer) timer.unref();
    this.timer = timer;
    console.log('[Routine Scheduler] started', { intervalMs: this.intervalMs });
  }

  /** 停止心跳。 */
  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    console.log('[Routine Scheduler] 已停止');
  }

  get isStarted(): boolean {
    return this.timer !== null;
  }

  get tickMs(): number {
    return this.intervalMs;
  }

  /**
   * 单次心跳：到期且 enabled 的 routine → 触发（RoutineService 内部过预算闸）。
   * 上一轮未收尾时直接跳过本轮并如实报 busy —— 两轮并发会重复触发同一条 routine。
   */
  async tickOnce(): Promise<{ triggered: string[]; skipped: string[]; busy?: boolean }> {
    if (this.inFlight) return { triggered: [], skipped: [], busy: true };
    this.inFlight = true;
    try {
      return await this.service.tick();
    } catch (err) {
      console.warn(`[Routine Scheduler] 心跳异常：${err instanceof Error ? err.message : String(err)}`);
      return { triggered: [], skipped: [] };
    } finally {
      this.inFlight = false;
    }
  }
}

/** 心跳间隔解析：显式参数 > env > 默认；非法/过小回落到下限并告警。 */
export function resolveTickMs(explicit: number | undefined, env: NodeJS.ProcessEnv): number {
  const fromEnv = env.ROUTINE_TICK_MS;
  const candidate = explicit ?? (fromEnv === undefined || fromEnv.trim() === '' ? DEFAULT_TICK_MS : Number(fromEnv));
  if (!Number.isFinite(candidate) || candidate < MIN_TICK_MS) {
    if (explicit === undefined) {
      console.warn(`[Routine Scheduler] ROUTINE_TICK_MS=${String(fromEnv)} 低于下限 ${MIN_TICK_MS}，已调整为下限`);
    }
    return MIN_TICK_MS;
  }
  return Math.floor(candidate);
}
