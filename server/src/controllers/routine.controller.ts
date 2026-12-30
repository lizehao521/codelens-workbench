/**
 * Routine controller —— /api/v1/routines 的 HTTP 面。
 *
 * 只做「取参数 → 调 service → 回 JSON」：cron 校验、预算闸、nextRunAt 递推全在
 * RoutineService（service 抛 AppError，错误壳由 errorHandler 统一序列化）。
 */

import type { Request, Response } from 'express';
import { z } from 'zod';
import type { RoutineService } from '../services/routine/routine.service.js';
import { AppError } from '../utils/errors.js';

const EnabledSchema = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((v) => v === 'true'),
]);

const CreateRoutineSchema = z.object({
  title: z.string().min(1),
  prompt: z.string().min(1),
  cron: z.string().min(1),
  enabled: EnabledSchema.optional(),
}).strict();

const PatchRoutineSchema = z.object({
  title: z.string().min(1).optional(),
  prompt: z.string().min(1).optional(),
  cron: z.string().min(1).optional(),
  enabled: EnabledSchema.optional(),
}).strict().refine((v) => Object.keys(v).length > 0, '至少提供一个字段');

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

  /** POST /api/v1/routines —— 新建（shape 与 cron 非法均 400）。 */
  create(req: Request, res: Response): void {
    const parsed = CreateRoutineSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', '例程参数不合法', 400);
    const routine = this.service.create({
      title: parsed.data.title,
      prompt: parsed.data.prompt,
      cron: parsed.data.cron,
      enabled: parsed.data.enabled ?? true,
    });
    res.status(201).json({ routine });
  }

  /** PATCH /api/v1/routines/:id —— 改 title/prompt/cron/enabled。 */
  patch(req: Request, res: Response): void {
    const parsed = PatchRoutineSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', '例程参数不合法', 400);
    const routine = this.service.update(String(req.params.id ?? ''), parsed.data);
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
