/** Health route: /health（无 /api 前缀，spec 5）+ /api/health（运维/存活探测同一实现，不再另设假路由）。 */

import { Router } from 'express';
import type { HealthController } from '../controllers/health.controller.js';

export function createHealthRoutes(controller: HealthController): Router {
  const router = Router();
  const check = (req: Parameters<HealthController['check']>[0], res: Parameters<HealthController['check']>[1]) =>
    controller.check(req, res);
  router.get('/health', check);
  router.get('/api/health', check);
  return router;
}
