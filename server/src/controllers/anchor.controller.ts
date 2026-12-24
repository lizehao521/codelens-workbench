/**
 * Anchor controller: REST endpoints for context anchor retrieval.
 *
 * 归属口径（轮 13 · R13-C3 / P-20 收口）：与 artifacts / sessions 同源（AUDIT-018 / D22）——
 * 三条端点都先 `assertSessionOwned`：无 X-Device-Token、令牌不匹配、会话不存在或
 * 历史空哈希（未认领）一律 403 SESSION_ACCESS_DENIED（fail-closed，不泄露存在性）。
 */

import { Request, Response } from 'express';
import type { AnchorService, SearchAnchorsOptions } from '../services/memory/anchor.service.js';
import type { SessionRepository } from '../services/memory/session.repository.js';
import { assertSessionOwned } from '../services/memory/session-access.js';
import { ANCHOR_SOURCE_TYPES, type AnchorRow } from '../services/memory/anchor.repository.js';
import { AppError, ErrorCode } from '../utils/errors.js';

function getQueryParam(req: Request, key: string): string | undefined {
  const val = req.query[key];
  if (Array.isArray(val)) return val[0] as string;
  if (typeof val === 'string') return val;
  return undefined;
}

/** 枚举白名单判定（R15-C6 / P-13）：sourceType 只认登记过的四种来源。 */
export function isAnchorSourceType(v: string): v is AnchorRow['source_type'] {
  return (ANCHOR_SOURCE_TYPES as readonly string[]).includes(v);
}

/**
 * 解析 ?limit=（R15-C7 / P-14）：缺省 20（既有默认）；必须是非负十进制整数，否则 400；
 * 结果夹逼到 [1, 500]（与 service 侧上限同口径）。
 * 此前 parseInt('abc')=NaN 被 service 静默当 50——调用方没要过 50。
 */
export function parseAnchorSearchLimit(raw: string | undefined): number {
  if (raw === undefined) return 20;
  if (!/^\d+$/.test(raw)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 'limit 必须是非负整数（1-500）');
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, 'limit 必须是有限整数');
  }
  return Math.min(Math.max(n, 1), 500);
}

export class AnchorController {
  constructor(
    private readonly anchorService: AnchorService,
    private readonly sessions: SessionRepository,
  ) {}

  /** AUDIT-018 / D22：会话归属先于任何读/删；未知会话与空哈希一视同仁 403。 */
  private assertOwned(sessionId: string, req: Request): void {
    assertSessionOwned(this.sessions.get(sessionId), req);
  }

  /** GET /api/v1/anchors?sessionId=...&query=...&slugPrefix=...&sourceType=...&limit=... */
  search(req: Request, res: Response): void {
    const sessionId = getQueryParam(req, 'sessionId');
    if (!sessionId) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'sessionId is required');
    }
    this.assertOwned(sessionId, req);

    // R15-C6（P-13）：sourceType 枚举白名单 fail-closed（此前裸强转，脏值静默 0 条）。
    const rawSourceType = getQueryParam(req, 'sourceType');
    if (rawSourceType !== undefined && !isAnchorSourceType(rawSourceType)) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `sourceType 必须是 ${ANCHOR_SOURCE_TYPES.join(' / ')} 之一`,
      );
    }

    const options: SearchAnchorsOptions = {
      sessionId,
      query: getQueryParam(req, 'query'),
      slugPrefix: getQueryParam(req, 'slugPrefix'),
      sourceType: rawSourceType as SearchAnchorsOptions['sourceType'],
      limit: parseAnchorSearchLimit(getQueryParam(req, 'limit')),
    };

    const results = this.anchorService.searchAnchors(options);
    res.json({ items: results, total: results.length });
  }

  /** GET /api/v1/anchors/:slug?sessionId=... */
  getBySlug(req: Request, res: Response): void {
    const sessionId = getQueryParam(req, 'sessionId');
    const slug = Array.isArray(req.params.slug) ? req.params.slug[0] : req.params.slug;
    if (!sessionId) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'sessionId is required');
    }
    if (!slug) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'slug is required');
    }
    this.assertOwned(sessionId, req);

    const anchor = this.anchorService.getBySlug(sessionId, slug);
    if (!anchor) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Anchor not found');
    }
    res.json(anchor);
  }

  /** DELETE /api/v1/anchors/session/:sessionId */
  deleteBySession(req: Request, res: Response): void {
    const sessionId = Array.isArray(req.params.sessionId) ? req.params.sessionId[0] : req.params.sessionId;
    if (!sessionId) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'sessionId is required');
    }
    this.assertOwned(sessionId, req);

    const deleted = this.anchorService.deleteBySession(sessionId);
    res.json({ deleted });
  }
}
