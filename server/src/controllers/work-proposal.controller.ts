/**
 * WorkProposal controller —— /api/v1/proposals 的 HTTP 面。
 *
 * 状态机对外可见：GET list（可按 status 过滤）｜POST generate（扫描，产 pending）｜
 * POST /:id/approve（创建会话并触发 run）｜POST /:id/reject。
 * 「待批」是硬闸：generate 永远不会直接跑，只有 approve 会。
 */

import type { Request, Response } from 'express';
import { AppError } from '../utils/errors.js';
import type { ProposalStatus } from '../repositories/work-proposal.repository.js';
import type { WorkProposalService } from '../services/work/work-proposal.service.js';

const STATUSES: readonly ProposalStatus[] = ['pending', 'approved', 'rejected', 'done'];

export class WorkProposalController {
  constructor(private readonly service: WorkProposalService) {}

  /** GET /api/v1/proposals?status=pending —— 列表（不带 status = 全部）。 */
  list(req: Request, res: Response): void {
    const raw = req.query.status;
    let status: ProposalStatus | null = null;
    if (raw !== undefined && String(raw) !== '') {
      const value = String(raw);
      if (!STATUSES.includes(value as ProposalStatus)) {
        throw new AppError('VALIDATION_ERROR', `status 只能是 ${STATUSES.join(' / ')}`, 400);
      }
      status = value as ProposalStatus;
    }
    res.json({ items: this.service.list(status) });
  }

  /** POST /api/v1/proposals/generate —— 扫描 backlog / 进行中的计划，产出待批提案。 */
  generate(_req: Request, res: Response): void {
    const result = this.service.generate();
    res.status(201).json(result);
  }

  /** POST /api/v1/proposals/:id/approve —— 人工批准：创建会话 + 触发 run（预算超限 429）。 */
  async approve(req: Request, res: Response): Promise<void> {
    const { proposal, sessionId } = await this.service.approve(String(req.params.id ?? ''));
    res.json({ proposal, sessionId });
  }

  /** POST /api/v1/proposals/:id/reject —— 拒绝（之后不再出现在待批列表，也不会被重新生成）。 */
  reject(req: Request, res: Response): void {
    const proposal = this.service.reject(String(req.params.id ?? ''));
    res.json({ proposal });
  }
}
