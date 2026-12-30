/**
 * Checkpoints routes — 工作区快照 / 回滚。
 *
 * 挂在 /api/v1 下：
 *  - GET  /checkpoints?sessionId=
 *  - POST /checkpoints/:id/rollback
 *  - GET  /checkpoints/runs/:runId
 *  - POST /checkpoints/runs/:runId/rollback
 *
 * 两条写端点（rollback / rollbackRun）都要求显式确认头，路由层不做「自动确认」的兜底
 * （见 controller 的双重闸门说明）。批次 2.3：pin 端点无消费者已裁撤。
 */

import { Router } from 'express';
import type { CheckpointsController } from '../controllers/checkpoints.controller.js';
import { managementGuard } from '../middlewares/management-guard.js';
import { asyncHandler } from '../utils/async-handler.js';

export function createCheckpointsRoutes(deps: { checkpoints: CheckpointsController }): Router {
  const router = Router();
  // 管理面：快照可回滚工作区、证据链可永久保留（D27）。
  // 会话归属校验（D21）在 controller 层另行补齐。
  router.use(managementGuard());
  router.get('/checkpoints', (req, res) => deps.checkpoints.list(req, res));
  // 回滚是异步的（文件 IO 走 node:fs/promises），R16-C1 统一经 asyncHandler 交给
  // express 的错误中间件，否则异步抛出的错会变成「请求挂死」而不是 500。
  router.post('/checkpoints/:id/rollback', asyncHandler((req, res) => deps.checkpoints.rollback(req, res)));
  // run 级证据链：查询 / 撤销 / 永久保留。
  router.get('/checkpoints/runs/:runId', (req, res) => deps.checkpoints.getRun(req, res));
  router.post(
    '/checkpoints/runs/:runId/rollback',
    asyncHandler((req, res) => deps.checkpoints.rollbackRun(req, res)),
  );
  return router;
}
