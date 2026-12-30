/**
 * Proposals routes — B「自生工作提案」的发现/待批面。
 *
 *   GET  /api/v1/proposals             → 列表（?status=pending|approved|rejected|done 过滤）
 *   POST /api/v1/proposals/generate    → 扫描 backlog / 进行中的计划，产出 pending 提案
 *   POST /api/v1/proposals/:id/approve → 人工批准：创建会话并触发 run（预算超限 429）
 *   POST /api/v1/proposals/:id/reject  → 拒绝（不再出现）
 *
 * generate 与 /:id/approve 是两件不同的事：扫描只产待批条目，**永不自动执行**（硬闸 1）。
 * 信任边界（F-07）：deviceScope —— 有效设备令牌 ∨ 有效管理令牌/回环（理由见 routines.routes.ts）；
 * 非回环且无有效凭据一律 403 MANAGEMENT_FORBIDDEN。`runs.routes.ts` 由并发流负责，本批不触碰。
 */

import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { WorkProposalController } from '../controllers/work-proposal.controller.js';
import { asyncHandler } from '../utils/async-handler.js';
import { deviceScope } from '../services/memory/session-access.js';

export function createProposalsRoutes(controller: WorkProposalController, scope: RequestHandler = deviceScope()): Router {
  const router = Router();
  router.use(scope);
  router.get('/proposals', (req, res) => controller.list(req, res));
  router.post('/proposals/generate', (req, res) => controller.generate(req, res));
  // R16-C1（P-01）：approve 是异步的，统一经 asyncHandler 包装。
  router.post('/proposals/:id/approve', asyncHandler((req, res) => controller.approve(req, res)));
  router.post('/proposals/:id/reject', (req, res) => controller.reject(req, res));
  return router;
}
