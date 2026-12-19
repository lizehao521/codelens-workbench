/**
 * Routine controller —— /api/v1/routines 的 HTTP 面。
 *
 * 只做「取参数 → 调 service → 回 JSON」：cron 校验、预算闸、nextRunAt 递推全在
 * RoutineService（service 抛 AppError，错误壳由 errorHandler 统一序列化）。
 */

import type { Request, Response } from 'express';
import type { RoutineService } from '../services/routine/routine.service.js';

export class RoutineController {
  constructor(private readonly service: RoutineService) {}

  /** GET /api/v1/routines —— 列表。 */
  list(_req: Request, res: Response): void {
    res.json({ items: this.service.list() });
  }

  /** GET /api/v1/routines/budget —— 当天 token 预算 {used, limit, day}。 */
  budget(_req: Request, res: Response): void {
    res.json(this.service.budget());
  }

  /** POST /api/v1/routines —— 新建（cron 非法 400）。 */
  create(req: Request, res: Response): void {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const routine = this.service.create({
      title: String(body.title ?? ''),
      prompt: String(body.prompt ?? ''),
      cron: String(body.cron ?? ''),
      enabled: body.enabled === undefined ? true : body.enabled === true || body.enabled === 'true',
    });
    res.status(201).json({ routine });
  }

  /** PATCH /api/v1/routines/:id —— 改 title/prompt/cron/enabled。 */
  patch(req: Request, res: Response): void {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const routine = this.service.update(String(req.params.id ?? ''), {
      title: body.title === undefined ? undefined : String(body.title),
      prompt: body.prompt === undefined ? undefined : String(body.prompt),
      cron: body.cron === undefined ? undefined : String(body.cron),
      enabled:
        body.enabled === undefined ? undefined : body.enabled === true || body.enabled === 'true',
    });
    res.json({ routine });
  }

  /** DELETE /api/v1/routines/:id —— 删除。 */
  remove(req: Request, res: Response): void {
    this.service.remove(String(req.params.id ?? ''));
    res.status(204).end();
  }

  /** POST /api/v1/routines/:id/run —— 立刻触发一次（同样受预算闸约束，超限 429）。 */
  async run(req: Request, res: Response): Promise<void> {
    const { routine, sessionId } = await this.service.runNow(String(req.params.id ?? ''));
    res.json({ routine, sessionId });
  }
}
