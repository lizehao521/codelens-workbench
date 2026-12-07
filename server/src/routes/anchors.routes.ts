/** Anchor routes: /api/v1/anchors */

import { Router } from 'express';
import type { AnchorController } from '../controllers/anchor.controller.js';

export interface AnchorRoutesDeps {
  anchors: AnchorController;
}

export function createAnchorRoutes(deps: AnchorRoutesDeps): Router {
  const router = Router();
  const { anchors } = deps;

  // GET /api/v1/anchors?sessionId=...&query=...&slugPrefix=...&sourceType=...&limit=...
  router.get('/', (req, res) => anchors.search(req, res));

  // GET /api/v1/anchors/:slug?sessionId=...
  router.get('/:slug', (req, res) => anchors.getBySlug(req, res));

  // DELETE /api/v1/anchors/session/:sessionId
  router.delete('/session/:sessionId', (req, res) => anchors.deleteBySession(req, res));

  return router;
}
