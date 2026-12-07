/** Anchor controller: REST endpoints for context anchor retrieval. */

import { Request, Response } from 'express';
import type { AnchorService, SearchAnchorsOptions } from '../services/memory/anchor.service.js';
import { AppError, ErrorCode } from '../utils/errors.js';

function getQueryParam(req: Request, key: string): string | undefined {
  const val = req.query[key];
  if (Array.isArray(val)) return val[0] as string;
  if (typeof val === 'string') return val;
  return undefined;
}

export class AnchorController {
  constructor(private readonly anchorService: AnchorService) {}

  /** GET /api/v1/anchors?sessionId=...&query=...&slugPrefix=...&sourceType=...&limit=... */
  search(req: Request, res: Response): void {
    const sessionId = getQueryParam(req, 'sessionId');
    if (!sessionId) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, 'sessionId is required');
    }

    const options: SearchAnchorsOptions = {
      sessionId,
      query: getQueryParam(req, 'query'),
      slugPrefix: getQueryParam(req, 'slugPrefix'),
      sourceType: getQueryParam(req, 'sourceType') as SearchAnchorsOptions['sourceType'],
      limit: getQueryParam(req, 'limit') ? parseInt(getQueryParam(req, 'limit')!, 10) : 20,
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
    const deleted = this.anchorService.deleteBySession(sessionId);
    res.json({ deleted });
  }
}
