/**
 * Policy routes —— π 版本面。
 *
 * 两个端点，写操作只有一个（回滚），原因见 PolicyController 文件头：
 * 经验的产生必须由 Judge 判决驱动，HTTP 面不允许直接改 π。
 *
 * 信任边界（F-07）：仅写面 POST /policy/rollback 挂 deviceScope（有效设备令牌 ∨ 管理令牌/回环），
 * GET 只读面不挂；runs.routes.ts 由并发流负责，本批不触碰。
 */

import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { PolicyController } from '../controllers/policy.controller.js';
import { deviceScope } from '../services/memory/session-access.js';

export function createPolicyRoutes(controller: PolicyController, scope: RequestHandler = deviceScope()): Router {
  const router = Router();
  router.get('/policy/versions', (req, res) => controller.listVersions(req, res));
  router.post('/policy/rollback', scope, (req, res) => controller.rollback(req, res));
  return router;
}