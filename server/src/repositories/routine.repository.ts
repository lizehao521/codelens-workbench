/**
 * Routine repository —— A「例行任务」表的持久化面。
 *
 * 只放 SQL 与行结构：cron 解析 / nextRunAt 递推 / 预算闸都在 service 侧
 * （仓储不做业务判断，也不校验表达式）。表结构见 proactive-schema.ts（migration 021）。
 */

import type { Db } from './db.js';

/** routines 行结构（列名与 SQL 一致；camelCase 列名沿用规格书的数据表定义）。 */
export interface RoutineRow {
  id: string;
  title: string;
  prompt: string;
  cron: string;
  enabled: number;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastSkipReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface InsertRoutineInput {
  id: string;
  title: string;
  prompt: string;
  cron: string;
  enabled: boolean;
  nextRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface PatchRoutineInput {
  title?: string;
  prompt?: string;
  cron?: string;
  enabled?: boolean;
  nextRunAt?: number | null;
  updatedAt: number;
}

const COLUMNS = `id, title, prompt, cron, enabled, lastRunAt, nextRunAt, lastSkipReason, createdAt, updatedAt`;

export class RoutineRepository {
  constructor(private readonly db: Db) {}

  list(): RoutineRow[] {
    return this.db.all<RoutineRow>(`SELECT ${COLUMNS} FROM routines ORDER BY createdAt DESC`);
  }

  get(id: string): RoutineRow | undefined {
    return this.db.get<RoutineRow>(`SELECT ${COLUMNS} FROM routines WHERE id = ?`, [id]);
  }

  insert(input: InsertRoutineInput): RoutineRow {
    this.db.run(
      `INSERT INTO routines (id, title, prompt, cron, enabled, lastRunAt, nextRunAt, lastSkipReason, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, NULL, ?, NULL, ?, ?)`,
      [
        input.id,
        input.title,
        input.prompt,
        input.cron,
        input.enabled ? 1 : 0,
        input.nextRunAt,
        input.createdAt,
        input.updatedAt,
      ],
    );
    return this.get(input.id)!;
  }

  /** 局部更新（只写传了的字段）。返回更新后的行；不存在则 undefined。 */
  patch(id: string, patch: PatchRoutineInput): RoutineRow | undefined {
    const sets: string[] = ['updatedAt = ?'];
    const params: Array<string | number | null> = [patch.updatedAt];
    const put = (column: string, value: string | number | null): void => {
      sets.push(`${column} = ?`);
      params.push(value);
    };
    if (patch.title !== undefined) put('title', patch.title);
    if (patch.prompt !== undefined) put('prompt', patch.prompt);
    if (patch.cron !== undefined) put('cron', patch.cron);
    if (patch.enabled !== undefined) put('enabled', patch.enabled ? 1 : 0);
    if (patch.nextRunAt !== undefined) put('nextRunAt', patch.nextRunAt);
    params.push(id);
    this.db.run(`UPDATE routines SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.get(id);
  }

  remove(id: string): boolean {
    const result = this.db.run('DELETE FROM routines WHERE id = ?', [id]);
    return result.changes > 0;
  }

  /**
   * 到期清单：enabled=1 且 nextRunAt 已到（<= now）。
   * nextRunAt IS NULL 的行（从未排程）也算到期——由 service 先补算 nextRunAt，
   * 否则「新建后忘了算 nextRunAt」会永久沉默（比早跑一次更坏的失败方式）。
   */
  listDue(now: number): RoutineRow[] {
    return this.db.all<RoutineRow>(
      `SELECT ${COLUMNS} FROM routines
        WHERE enabled = 1 AND (nextRunAt IS NULL OR nextRunAt <= ?)
        ORDER BY nextRunAt IS NULL, nextRunAt ASC`,
      [now],
    );
  }

  /** 触发成功后记账：lastRunAt + 下一次到期时刻。 */
  markRun(id: string, at: number, nextRunAt: number | null): RoutineRow | undefined {
    this.db.run(
      'UPDATE routines SET lastRunAt = ?, nextRunAt = ?, lastSkipReason = NULL, updatedAt = ? WHERE id = ?',
      [at, nextRunAt, at, id],
    );
    return this.get(id);
  }

  /**
   * 到期但未触发（预算闸等）：记原因，并把 nextRunAt 推到下一次，
   * 否则 60s 心跳会每一轮都重复尝试同一条 routine（日志刷屏 + 反复读预算）。
   */
  markSkip(id: string, reason: string, at: number, nextRunAt: number | null): RoutineRow | undefined {
    this.db.run(
      'UPDATE routines SET lastSkipReason = ?, nextRunAt = ?, updatedAt = ? WHERE id = ?',
      [reason, nextRunAt, at, id],
    );
    return this.get(id);
  }
}
