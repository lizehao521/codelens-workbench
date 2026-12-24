/**
 * RoutineService —— A「例行任务」的业务面：cron 校验 / nextRunAt 递推 / 预算闸 / 触发。
 *
 * 设计要点：
 *  - **用户显式创建**（硬闸 1）：本服务没有任何「自动新建 routine」的入口，
 *    除了 B 的可选内建条目（见 work-proposal.service.ts 的 seedRoutine，且 enabled 默认 0）。
 *  - **表空 / 全 disabled = 零行为**（硬闸 3）：tick() 只处理 listDue() 的结果，
 *    而 listDue 只返回 enabled=1 且到期的行。
 *  - **预算闸**（硬闸 2）：到期但当天 token 用量已超 ROUTINE_DAILY_TOKEN_BUDGET → 不触发，
 *    记 lastSkipReason 并把 nextRunAt 推到下一次（避免每 60s 重复告警）。
 *  - 与 RSI scheduler 完全独立：本服务不读不写 policy_rsi_runs / scheduler_runs，
 *    两者各跑各的定时器。
 */

import { randomUUID } from 'node:crypto';
import type { Db } from '../../repositories/db.js';
import type { RoutineRepository, RoutineRow } from '../../repositories/routine.repository.js';
import { AppError } from '../../utils/errors.js';
import { nextCronTimeFromExpr } from '../rsi/cron.js';
import { readDailyBudget, type DailyBudget } from '../proactive/budget.service.js';
import type { ProactiveRunner } from '../proactive/proactive-runner.service.js';

/** 面向 API / 前端的 routine 视图（enabled 转成布尔）。 */
export interface RoutineView {
  id: string;
  title: string;
  prompt: string;
  cron: string;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastSkipReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CreateRoutineInput {
  title: string;
  prompt: string;
  cron: string;
  enabled?: boolean;
}

export interface UpdateRoutineInput {
  title?: string;
  prompt?: string;
  cron?: string;
  enabled?: boolean;
}

export interface RoutineTickResult {
  triggered: string[];
  skipped: string[];
}

export interface RoutineServiceDeps {
  repo: RoutineRepository;
  db: Db;
  runner: ProactiveRunner;
  /** 测试注入：时钟。 */
  now?: () => Date;
  /** 测试注入：env（读 ROUTINE_DAILY_TOKEN_BUDGET）。 */
  env?: NodeJS.ProcessEnv;
}

const MAX_TITLE = 200;
const MAX_PROMPT = 32_000;

export class RoutineService {
  private readonly repo: RoutineRepository;
  private readonly db: Db;
  private readonly runner: ProactiveRunner;
  private readonly now: () => Date;
  private readonly env: NodeJS.ProcessEnv;

  constructor(deps: RoutineServiceDeps) {
    this.repo = deps.repo;
    this.db = deps.db;
    this.runner = deps.runner;
    this.now = deps.now ?? (() => new Date());
    this.env = deps.env ?? process.env;
  }

  list(): RoutineView[] {
    return this.repo.list().map(toView);
  }

  get(id: string): RoutineView {
    const row = this.repo.get(id);
    if (!row) throw new AppError('NOT_FOUND', '例行任务不存在或已删除', 404);
    return toView(row);
  }

  create(input: CreateRoutineInput): RoutineView {
    const title = requireText(input.title, 'title', MAX_TITLE);
    const prompt = requireText(input.prompt, 'prompt', MAX_PROMPT);
    const cron = normalizeCron(input.cron, this.now());
    const at = this.now().getTime();
    const enabled = input.enabled !== false;
    const row = this.repo.insert({
      id: randomUUID(),
      title,
      prompt,
      cron,
      enabled,
      nextRunAt: enabled ? this.nextRunAt(cron, at) : null,
      createdAt: at,
      updatedAt: at,
    });
    return toView(row);
  }

  update(id: string, input: UpdateRoutineInput): RoutineView {
    const current = this.repo.get(id);
    if (!current) throw new AppError('NOT_FOUND', '例行任务不存在或已删除', 404);
    const at = this.now().getTime();
    const patch: Parameters<RoutineRepository['patch']>[1] = { updatedAt: at };
    if (input.title !== undefined) patch.title = requireText(input.title, 'title', MAX_TITLE);
    if (input.prompt !== undefined) patch.prompt = requireText(input.prompt, 'prompt', MAX_PROMPT);
    if (input.cron !== undefined) patch.cron = normalizeCron(input.cron, this.now());
    if (input.enabled !== undefined) {
      patch.enabled = input.enabled;
      // 不变量（与 create 同口径）：enabled=false ⇒ nextRunAt=null（不排程）。
      // 打开开关时重算 nextRunAt：否则一条停用很久的 routine 会在启用瞬间
      // 因「nextRunAt 早已过期」立刻触发一次（用户没按运行键，却烧了钱）。
      patch.nextRunAt = input.enabled ? this.nextRunAt(patch.cron ?? current.cron, at) : null;
    } else if (patch.cron) {
      // 改 cron 之后旧 nextRunAt 已无意义：按新表达式递推；disabled 的条目保持 null（不排程）。
      patch.nextRunAt = current.enabled === 1 ? this.nextRunAt(patch.cron, at) : null;
    }
    const updated = this.repo.patch(id, patch);
    if (!updated) throw new AppError('NOT_FOUND', '例行任务不存在或已删除', 404);
    return toView(updated);
  }

  remove(id: string): void {
    if (!this.repo.remove(id)) throw new AppError('NOT_FOUND', '例行任务不存在或已删除', 404);
  }

  /** 当天预算状态（GET /routines/budget）。 */
  budget(): DailyBudget {
    return readDailyBudget(this.db, this.now(), this.env);
  }

  /** 立刻触发一次（POST /routines/:id/run）——同样受预算闸约束。 */
  async runNow(id: string): Promise<{ routine: RoutineView; sessionId: string }> {
    const row = this.repo.get(id);
    if (!row) throw new AppError('NOT_FOUND', '例行任务不存在或已删除', 404);
    const now = this.now();
    const budget = readDailyBudget(this.db, now, this.env);
    if (budget.exhausted) {
      this.repo.markSkip(row.id, skipReason(budget), now.getTime(), this.scheduleNext(row, now.getTime()));
      throw new AppError(
        'BUDGET_EXCEEDED',
        `今日 token 预算已用尽（${budget.used}/${budget.limit}），例行任务未触发；明天自动重置或提高 ROUTINE_DAILY_TOKEN_BUDGET`,
        429,
      );
    }
    const result = await this.runner.start({ title: row.title, prompt: row.prompt, source: 'routine' });
    if (!result.started) {
      const reason = result.error ?? '启动失败';
      this.repo.markSkip(row.id, `触发失败：${reason}`.slice(0, 300), now.getTime(), this.scheduleNext(row, now.getTime()));
      throw new AppError('INTERNAL_ERROR', `例行任务触发失败：${reason}`, 500);
    }
    const updated = this.repo.markRun(row.id, now.getTime(), this.scheduleNext(row, now.getTime()));
    return { routine: toView(updated ?? row), sessionId: result.sessionId };
  }

  /**
   * 一次调度心跳：处理所有到期 routine。由 RoutineScheduler 每 60s 调用（也可单测直调）。
   * 单条失败不影响其余条目（一条坏 cron 不该让整个调度停摆）。
   */
  async tick(): Promise<RoutineTickResult> {
    const out: RoutineTickResult = { triggered: [], skipped: [] };
    const now = this.now();
    const due = this.repo.listDue(now.getTime());
    if (due.length === 0) return out;
    const budget = readDailyBudget(this.db, now, this.env);
    for (const row of due) {
      const at = now.getTime();
      const next = this.safeNextRunAt(row.cron, at);
      if (budget.exhausted) {
        this.repo.markSkip(row.id, skipReason(budget), at, next);
        console.warn(`[routine] 预算闸拦住例行任务「${row.title}」：${skipReason(budget)}`);
        out.skipped.push(row.id);
        continue;
      }
      try {
        const result = await this.runner.start({ title: row.title, prompt: row.prompt, source: 'routine' });
        if (!result.started) {
          const reason = (result.error ?? '启动失败').slice(0, 300);
          this.repo.markSkip(row.id, `触发失败：${reason}`, at, next);
          out.skipped.push(row.id);
          continue;
        }
        this.repo.markRun(row.id, at, next);
        out.triggered.push(row.id);
      } catch (err) {
        const reason = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        this.repo.markSkip(row.id, `触发异常：${reason}`, at, next);
        console.warn(`[routine] 触发异常（${row.title}）：${reason}`);
        out.skipped.push(row.id);
      }
    }
    return out;
  }

  /** disabled 的条目永不排程（不变量：enabled=false ⇒ nextRunAt=null）。 */
  private scheduleNext(row: { cron: string; enabled: number }, at: number): number | null {
    return row.enabled === 1 ? this.safeNextRunAt(row.cron, at) : null;
  }

  /** 校验并递推下一次触发时刻（ms）。非法 cron 抛 AppError 400。 */
  private nextRunAt(cron: string, from: number): number {
    return nextCronTimeFromExpr(cron, new Date(from)).getTime();
  }

  /** 递推失败（库里存着后来被判定非法的表达式）时不抛，返回 null 让条目沉默而非刷错误。 */
  private safeNextRunAt(cron: string, from: number): number | null {
    try {
      return this.nextRunAt(cron, from);
    } catch (err) {
      console.warn(`[routine] cron "${cron}" 无法递推：${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}

function toView(row: RoutineRow): RoutineView {
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    cron: row.cron,
    enabled: row.enabled === 1,
    lastRunAt: row.lastRunAt,
    nextRunAt: row.nextRunAt,
    lastSkipReason: row.lastSkipReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function requireText(value: unknown, field: string, max: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new AppError('VALIDATION_ERROR', `${field} 不能为空`, 400);
  if (text.length > max) throw new AppError('VALIDATION_ERROR', `${field} 超长（上限 ${max} 字符）`, 400);
  return text;
}

/** 校验 cron：语法非法 400（带原因），并回传归一化后的表达式（去掉多余空白）。 */
export function normalizeCron(expr: unknown, from: Date): string {
  const raw = typeof expr === 'string' ? expr.trim() : '';
  if (!raw) throw new AppError('VALIDATION_ERROR', 'cron 不能为空（5 段：分 时 日 月 周）', 400);
  try {
    nextCronTimeFromExpr(raw, from);
  } catch (err) {
    throw new AppError(
      'VALIDATION_ERROR',
      `cron 表达式非法：${err instanceof Error ? err.message : String(err)}`,
      400,
    );
  }
  return raw.replace(/\s+/g, ' ');
}

function skipReason(budget: DailyBudget): string {
  return `每日 token 预算已用尽（${budget.used}/${budget.limit}，${budget.day}）`;
}
