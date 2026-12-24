/** Agent routes: SSE stream, abort, and the two approval endpoints. */

import { Router } from 'express';
import type { AgentController } from '../controllers/agent.controller.js';
import type { ApprovalController } from '../controllers/approval.controller.js';
import { asyncHandler } from '../utils/async-handler.js';

export function createAgentRoutes(agent: AgentController, approvals: ApprovalController): Router {
  const router = Router();
  // R16-C1（P-01）：异步 handler 统一经 asyncHandler 包装（rejection 交下一跳错误中间件）。
  router.post('/agent/stream', asyncHandler((req, res) => agent.stream(req, res)));
  router.post('/agent/abort', (req, res) => agent.abort(req, res));
  router.get('/agent/trial-status', (req, res) => agent.trialStatus(req, res));
  router.post('/approvals/:id', (req, res) => approvals.decide(req, res));
  router.post('/approvals/:id/revise', (req, res) => approvals.revise(req, res));
  router.post('/approvals/:id/reissue', (req, res) => approvals.reissue(req, res));
  return router;
}
