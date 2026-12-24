/**
 * Plugins routes：UI 插件管理（列表 / 安装 / 卸载 / 启用/禁用）。
 *
 * 挂在 /api/v1 之下（整组挂 managementGuard）：
 *  - GET    /plugins              列表（仅自定义插件；内置插件在 client）
 *  - POST   /plugins              创建/安装插件
 *  - POST   /plugins/import       导入 manifest
 *  - DELETE /plugins/:id          卸载插件
 *  - PATCH  /plugins/:id/toggle   启用/禁用插件
 *
 * 接线现状（轮 27）：client 插件是 localStorage 平行实现（client/src/plugins/store.ts），
 * 不调本组端点 → 5/5 未引用（apiConsumers.unreferenced）。
 */

import { Router } from 'express';
import type { PluginsController } from '../controllers/plugins.controller.js';
import { managementGuard } from '../middlewares/management-guard.js';

export function createPluginsRoutes(deps: { plugins: PluginsController }): Router {
  const router = Router();
  // 管理面：插件安装/导入会注入前端脚本与配置（D27）。
  router.use(managementGuard());
  router.get('/', (req, res) => deps.plugins.list(req, res));
  router.post('/', (req, res) => deps.plugins.create(req, res));
  router.post('/import', (req, res) => deps.plugins.importJson(req, res));
  router.delete('/:id', (req, res) => deps.plugins.remove(req, res));
  router.patch('/:id/toggle', (req, res) => deps.plugins.toggle(req, res));
  return router;
}