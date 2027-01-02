/**
 * 调度器健康判定（D3）：连续失败计数与熔断标记。
 *
 * 口径：consecutiveFailures = scheduler_runs 尾部连续 ok=0 的条数（按 id DESC）。
 * 达 maxConsecFailures 时只报 tripped=true + console.warn，**不自动停 cron**：
 * 失败可能是上游瞬断，停掉就永不恢复（取舍见 docs/review/r151-rsi-autonomy.md）。
 */
import type { Db } from '../../repositories/db.js';

export interface SchedulerHealth {
  consecutiveFailures: number;
  tripped: boolean;
  maxConsecFailures: number;
}

/** 从「最新在前」的 ok 序列数连续失败条数；空表 = 0。 */
export function countConsecutiveFailures(rows: Array<{ ok: number | boolean }>): number {
  let count = 0;
  for (const row of rows) {
    if (row.ok) break;
    count += 1;
  }
  return count;
}

export function evaluateHealth(rows: Array<{ ok: number | boolean }>, maxConsecFailures: number): SchedulerHealth {
  const limit = Number.isFinite(maxConsecFailures) && maxConsecFailures > 0 ? maxConsecFailures : 3;
  const consecutiveFailures = countConsecutiveFailures(rows);
  return { consecutiveFailures, tripped: consecutiveFailures >= limit, maxConsecFailures: limit };
}

/** 只读 DB 取尾部运行记录并判定；读失败按「无失败」处理，不影响 status 可用性。 */
export function readSchedulerHealth(db: Db, maxConsecFailures: number): SchedulerHealth {
  try {
    const rows = db.all<{ ok: number }>('SELECT ok FROM scheduler_runs ORDER BY id DESC LIMIT 50');
    const health = evaluateHealth(rows, maxConsecFailures);
    if (health.tripped) {
      console.warn(
        `[RSI Scheduler] 连续 ${health.consecutiveFailures} 轮失败（上限 ${health.maxConsecFailures}），cron 继续跑，交人工排查`,
      );
    }
    return health;
  } catch {
    return { consecutiveFailures: 0, tripped: false, maxConsecFailures };
  }
}
