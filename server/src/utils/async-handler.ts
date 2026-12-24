/**
 * Wrap an async route handler so rejections reach the Express error pipeline.
 *
 * Express 5 does forward a **returned** rejected promise to next(err)
 * (router/lib/layer.js). What loses the rejection is a handler that does not return
 * the promise (block body, `void p.catch(...)`, or an async fn whose call result is
 * dropped). The repository convention is therefore: every async route handler is
 * wrapped with asyncHandler explicitly — the error shell must not depend on whether
 * the handler happens to `return` the promise. (R16-C1 wired all routes; R16-C6 fixed
 * the earlier comment that wrongly claimed "Express 5 does not auto-catch".)
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    void fn(req, res, next).catch(next);
  };
}
