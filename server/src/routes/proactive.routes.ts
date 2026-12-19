/**
 * 主动型路由挂载点：把 A（routines）与 B（proposals）两组 controller 一起挂到 /api/v1。
 *
 * 放在 routes 层是为了让「service 不 import controller」这条依赖方向保持不变：
 * runtime 只产出 ProactiveServices（service + scheduler），controller 在这里现建。
 */

import { Router } from 'express';
import type { ProactiveServices } from '../services/proactive/proactive-wiring.js';
import { RoutineController } from '../controllers/routine.controller.js';
import { WorkProposalController } from '../controllers/work-proposal.controller.js';
import { createRoutinesRoutes } from './routines.routes.js';
import { createProposalsRoutes } from './proposals.routes.js';

export function createProactiveRoutes(proactive: ProactiveServices): Router {
  const router = Router();
  router.use(createRoutinesRoutes(new RoutineController(proactive.routineService)));
  router.use(createProposalsRoutes(new WorkProposalController(proactive.proposalService)));
  return router;
}
