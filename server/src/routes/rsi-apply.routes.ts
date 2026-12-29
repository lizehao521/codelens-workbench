/**
 * RSI Apply/Verify/Proposals Routes — Minis 侧写入/验收闭环的 HTTP 端点。
 *
 * 挂载点：/api/v1/rsi
 *   POST   /apply-patch     -> RsiApplyController.applyPatch
 *   POST   /verify          -> RsiVerifyController.verify
 *   GET    /proposals/:id   -> 查看提案详情（从共享存储读取）
 */

import { Router } from 'express';
import type { RsiApplyController } from '../controllers/rsi-apply.controller.js';
import type { RsiVerifyController } from '../controllers/rsi-verify.controller.js';
import type { Db } from '../repositories/db.js';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { managementGuard } from '../middlewares/management-guard.js';

const SERVER = fileURLToPath(new URL('../..', import.meta.url));
const WORK = path.resolve(SERVER, '..', '.self-upgrade');
const PROPOSALS_DIR = path.join(WORK, 'proposals');

/** 提案 id 的唯一合法形态：同时用于 HTTP 参数与内部写盘，两处必须同一判据。 */
const PROPOSAL_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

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

  // GET /api/v1/rsi/proposals/:id
  router.get('/proposals/:id', (req, res) => {
    const id = req.params.id;
    // 路径参数会直接拼文件名：锚定安全字符集，拦目录穿越（../../x）
    if (!id || !PROPOSAL_ID_RE.test(id)) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '无效的 proposalId' } });
      return;
    }

    const proposalPath = path.join(PROPOSALS_DIR, `${id}.json`);
    if (!existsSync(proposalPath)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: `提案不存在：${id}` } });
      return;
    }

    try {
      const content = readFileSync(proposalPath, 'utf8');
      const proposal = JSON.parse(content);
      res.json(proposal);
    } catch (error) {
      // 对外仍只回一句通用话术（不给外部探路径/探格式），但把真实原因写进服务端日志：
      // 原实现把 JSON 解析失败与读盘失败合并成同一句「读取提案失败」，排障时无从下手。
      console.warn(
        `[rsi-apply] 读取提案失败 id=${id} path=${proposalPath}:`,
        error instanceof Error ? error.message : String(error),
      );
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: '读取提案失败' } });
    }
  });

  return router;
}

/**
 * 供 Minis 推送提案制品时调用的内部函数（不暴露为 HTTP 端点）。
 * 将提案完整制品写入 .self-upgrade/proposals/{id}.json
 */
export async function storeProposalArtifact(
  proposalId: string,
  artifact: Record<string, unknown>
): Promise<void> {
  // 内部函数同样要锚定 id：它拼的是同一条 `${id}.json` 路径，
  // 若只把校验放在 HTTP handler，内部调用方（推送落盘）就能把文件写到 proposals/ 之外。
  if (!PROPOSAL_ID_RE.test(proposalId)) {
    throw new Error(`INVALID_PROPOSAL_ID: ${proposalId}`);
  }
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(PROPOSALS_DIR, { recursive: true });
  const proposalPath = path.join(PROPOSALS_DIR, `${proposalId}.json`);
  writeFileSync(proposalPath, JSON.stringify(artifact, null, 2), 'utf8');
}