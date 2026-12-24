/** MCP connector routes (P1): CRUD + connect/disconnect. */

import { Router } from 'express';
import type { McpController } from '../controllers/mcp.controller.js';
import { managementGuard } from '../middlewares/management-guard.js';
import { asyncHandler } from '../utils/async-handler.js';

export function createMcpRoutes(controller: McpController): Router {
  const router = Router();
  // 管理面：MCP 可配自定义可执行文件，未鉴权即等于远程 RCE（D27）。
  router.use(managementGuard());
  router.get('/mcp/servers', (req, res) => controller.list(req, res));
  router.post('/mcp/servers', (req, res) => controller.create(req, res));
  router.patch('/mcp/servers/:id', (req, res) => controller.patch(req, res));
  // R16-C1（P-01）：三个异步写端点统一经 asyncHandler 包装（rejection → next(err)）。
  router.delete('/mcp/servers/:id', asyncHandler((req, res) => controller.remove(req, res)));
  router.post('/mcp/servers/:id/connect', asyncHandler((req, res) => controller.connect(req, res)));
  router.post('/mcp/servers/:id/disconnect', asyncHandler((req, res) => controller.disconnect(req, res)));
  return router;
}
