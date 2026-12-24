/**
 * Routines routes — A「例行任务」的 CRUD + 立即运行 + 预算读数。
 *
 *   GET    /api/v1/routines            → 列表
 *   GET    /api/v1/routines/budget     → 当天 token 预算 {used, limit, day}
 *   POST   /api/v1/routines            → 新建（cron 非法 400）
 *   PATCH  /api/v1/routines/:id        → 改 title/prompt/cron/enabled
 *   DELETE /api/v1/routines/:id        → 删除
 *   POST   /api/v1/routines/:id/run    → 立刻触发一次（受预算闸约束）
 *
 * 信任边界与 /api/v1/agent/stream 相同（能访问端口的人本来就能发起 run），
 * 因此不额外挂 managementGuard —— 否则反代部署下设置页会静默 403。
 * 注意 '/routines/budget' 必须注册在 '/routines/:id' 之前，否则 :id 会把 'budget' 吃掉。
 */

import { Router } from 'express';
import type { RoutineController } from '../controllers/routine.controller.js';
import { asyncHandler } from '../utils/async-handler.js';

export function createRoutinesRoutes(controller: RoutineController): Router {
  const router = Router();
  router.get('/routines/budget', (req, res) => controller.budget(req, res));
  router.get('/routines', (req, res) => controller.list(req, res));
  router.post('/routines', (req, res) => controller.create(req, res));
  router.patch('/routines/:id', (req, res) => controller.patch(req, res));
  router.delete('/routines/:id', (req, res) => controller.remove(req, res));
  // R16-C1（P-01）：run 是异步的，统一经 asyncHandler 包装。
  router.post('/routines/:id/run', asyncHandler((req, res) => controller.run(req, res)));
  return router;
}
