/**
 * Skills routes：程序化技能库（列表 / 匹配 / 创建 / 删除）。
 *
 * 挂在 /api/v1 之下：
 *  - GET    /skills?q=&limit=&topK=   有 q → 匹配模式；无 q → 列表模式
 *  - POST   /skills                   创建技能
 *  - DELETE /skills/:name             删除技能
 *
 * 信任边界（F-07）：deviceScope —— 有效设备令牌 ∨ 有效管理令牌/回环，
 * 非回环且无有效凭据一律 403 MANAGEMENT_FORBIDDEN；runs.routes.ts 由并发流负责，本批不触碰。
 * 路由只做转发：参数解析与错误映射都在 controller / service 里，
 * 路由层不引入任何业务判断。
 */

import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { SkillsController } from '../controllers/skills.controller.js';
import { deviceScope } from '../services/memory/session-access.js';

export function createSkillsRoutes(deps: { skills: SkillsController }, scope: RequestHandler = deviceScope()): Router {
  const router = Router();
  router.use(scope);
  router.get('/skills', (req, res) => deps.skills.list(req, res));
  router.post('/skills', (req, res) => deps.skills.create(req, res));
  router.delete('/skills/:name', (req, res) => deps.skills.remove(req, res));
  return router;
}
