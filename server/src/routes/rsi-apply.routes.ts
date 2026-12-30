/**
 * RSI Apply/Verify Routes — Minis 侧写入/验收闭环的 HTTP 端点。
 *
 * 挂载点：/api/v1/rsi
 *   POST   /apply-patch     -> RsiApplyController.applyPatch
 *   POST   /verify          -> RsiVerifyController.verify
 *
 * 提案读写端点（含 GET /proposals/:id）已统一收口到 rsi-proposals.routes.ts（批次 2.6）。
 */

import { Router } from 'express';
import type { RsiApplyController } from '../controllers/rsi-apply.controller.js';
import type { RsiVerifyController } from '../controllers/rsi-verify.controller.js';
import type { Db } from '../repositories/db.js';
import { managementGuard } from '../middlewares/management-guard.js';

export { storeProposalArtifact } from '../controllers/rsi-proposals.controller.js';

/**
 * Minis 推送通道令牌（可选）。
 *
 * 为什么单列一个变量而不复用 ADMIN_TOKEN / MINIS_VERIFY_TOKEN：
 *  - ADMIN_TOKEN 是「人的管理面口令」，把它交给一台自动推送方等于扩大人的授权面；
 *  - MINIS_VERIFY_TOKEN 是我方**出站**回传凭据，复用它做**入站**写权限会把
 *    「能收我回调」升格成「能改我源码」，方向错了。
 * 配了它就等于声明「远程 Minis 允许写」，且此后连本机请求也必须带令牌（fail-closed）。
 */
function rsiPushChannelTokens(): readonly string[] {
  const raw = (process.env.RSI_PUSH_TOKEN ?? '').trim();
  return raw.length > 0 ? [raw] : [];
}

export function createRsiApplyRoutes(
  applyController: RsiApplyController,
  verifyController: RsiVerifyController,
  db: Db
): Router {
  const router = Router();

  /**
   * 这两个端点是管理面：`git apply` 会改源码、`verify` 会 spawn 校验进程。
   * 同机任意进程可写代码等于沙箱边界形同虚设，因此必须与 mcp / checkpoints / sandbox-grants 同级受管。
   *
   * 对 Minis 推送链路的契约影响（已评估后落定）：
   *  · 同机部署（MINIS_HOST 默认 localhost:3001）、且未配置任何令牌 → 行为不变（loopback 放行）；
   *  · 跨机部署 → 现在被 403 拦下，需服务侧配 RSI_PUSH_TOKEN，Minis 侧带
   *    `Authorization: Bearer <RSI_PUSH_TOKEN>`（或配 ADMIN_TOKEN 后带 X-Codelens-Admin-Token）；
   *  · 一旦配置了令牌，「本机免密」即失效 —— 本机请求同样要带令牌，不给旁路。
   * 未选「不挂」：apply-patch 的写入面比 mcp / checkpoints 等管理面更直接，留着就是已知后门。
   * 未选「挂裸 guard 不提供渠道令牌」：跨机 Minis 链路会硬断裂，只剩「交出 ADMIN_TOKEN」一条路，
   * 而把人令牌发给自动推送到方，扩大的是人的授权面。
   */
  const pushGuard = managementGuard({ channelTokens: rsiPushChannelTokens() });

  // POST /api/v1/rsi/apply-patch
  router.post('/apply-patch', pushGuard, (req, res) => applyController.applyPatch(req, res));

  // POST /api/v1/rsi/verify
  router.post('/verify', pushGuard, (req, res) => verifyController.verify(req, res));

  return router;
}
