/**
 * 主动型的每日 token 预算闸（A 例行任务 与 B 工作提案 共用）。
 *
 * 硬闸 2（共同硬闸）：`ROUTINE_DAILY_TOKEN_BUDGET` 默认 50000，0 = 不限；
 * 超限一律不触发 / 拒绝 —— 主动型最容易犯的错就是「自己烧钱」，预算必须是
 * 数值上限而不是提示。
 *
 * 计量口径：**当天（本地日）所有 messages.tokens 之和**。选它而不是「主动型专账」的理由：
 *  - 主动型 run 本身就是带 user message 的普通 run，落的就是 messages 行；
 *  - 用户当天手动跑的也会被算进来 —— 这是**有意**的：预算要约束的是「今天还剩多少额度」，
 *    而不只是「机器自己花了多少」，否则白天聊满 500k 之后夜间 routine 仍会继续烧；
 *  - 不新增记账表：少一张表就少一处可以与真实用量脱节的地方。
 */

import type { Db } from '../../repositories/db.js';

export const DAILY_TOKEN_BUDGET_ENV = 'ROUTINE_DAILY_TOKEN_BUDGET';
export const DEFAULT_DAILY_TOKEN_BUDGET = 50_000;

/** 读 env 里的每日上限：缺省/非法/负数 → 默认值；0 = 明确不限。 */
export function dailyTokenBudgetLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[DAILY_TOKEN_BUDGET_ENV];
  if (raw === undefined || raw.trim() === '') return DEFAULT_DAILY_TOKEN_BUDGET;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    console.warn(
      `[proactive] ${DAILY_TOKEN_BUDGET_ENV}=${String(raw)} 非法，回退默认 ${DEFAULT_DAILY_TOKEN_BUDGET}`,
    );
    return DEFAULT_DAILY_TOKEN_BUDGET;
  }
  return Math.floor(value);
}

/** 本地日的 [00:00:00.000, 次日 00:00:00.000) 区间。 */
export function localDayWindow(now: Date): { start: number; end: number } {
  const start = new Date(now.getTime());
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime());
  end.setDate(end.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}

/** 本地日标识（YYYY-MM-DD），预算接口回给前端的 day 字段。 */
export function localDayKey(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export interface DailyBudget {
  /** 当天已用 token（messages.tokens 合计）。 */
  used: number;
  /** 每日上限；0 = 不限。 */
  limit: number;
  /** 本地日 YYYY-MM-DD。 */
  day: string;
  /** 是否已耗尽（limit=0 时恒为 false）。 */
  exhausted: boolean;
  /** 剩余额度；不限时为 null。 */
  remaining: number | null;
}

/** 读当天预算状态（只读，无副作用）。 */
export function readDailyBudget(
  db: Db,
  now: Date = new Date(),
  env: NodeJS.ProcessEnv = process.env,
): DailyBudget {
  const { start, end } = localDayWindow(now);
  const row = db.get<{ tokens: number | null }>(
    'SELECT COALESCE(SUM(tokens), 0) AS tokens FROM messages WHERE created_at >= ? AND created_at < ?',
    [start, end],
  );
  const used = Math.max(0, Number(row?.tokens ?? 0));
  const limit = dailyTokenBudgetLimit(env);
  const unlimited = limit === 0;
  return {
    used,
    limit,
    day: localDayKey(now),
    exhausted: !unlimited && used >= limit,
    remaining: unlimited ? null : Math.max(0, limit - used),
  };
}
