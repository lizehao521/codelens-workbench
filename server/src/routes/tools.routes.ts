/**
 * Tools routes: registry listing and enable/disable overrides.
 *
 * 信任边界（F-07）：仅写面 PATCH /tools/:name 挂 deviceScope（有效设备令牌 ∨ 管理令牌/回环），
 * GET 只读面不挂；runs.routes.ts 由并发流负责，本批不触碰。
 */

import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { ToolsController } from '../controllers/tools.controller.js';
import { deviceScope } from '../services/memory/session-access.js';

export function createToolsRoutes(controller: ToolsController, scope: RequestHandler = deviceScope()): Router {
  const router = Router();
  router.get('/tools', (req, res) => controller.list(req, res));
  router.patch('/tools/:name', scope, (req, res) => controller.patch(req, res));
  return router;
}
