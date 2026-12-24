/**
 * SPA history-mode 回退（`app.ts` 主工作台与 `merged-entry.ts` /evo 共用）。
 *
 * R17-C2 修复记录：旧实现两处都写
 *   `res.sendFile('index.html', {root}, (err) => next(err ?? new AppError(NOT_FOUND, '页面不存在')))`。
 * 实读 `node_modules/express/lib/response.js:924-982`：`sendfile()` 的 `onend` / `onfinish`
 * 分支**成功时也调用 `callback()`（err === undefined）** ⇒ 每次成功的 SPA 响应之后都会把
 * 一条合成 404 AppError 送进错误管线（当前 errorHandler 因 `headersSent` 静默吸收，HTTP 面
 * 看不出；但错误计数/告警会被污染）。同时 `index.html` 缺失（ENOENT）走 `next(err)` 落 500。
 *
 * 现在的语义：
 *   - 成功（`err === undefined`）→ 什么都不做（sendFile 已结束响应，不能再 next）；
 *   - ENOENT（index.html 缺失）→ `404 NOT_FOUND` 错误壳；
 *   - 其它 sendFile 错误 → 原样 `next(err)`；
 *   - 非 GET/HEAD → 直接放行（交给下游）。
 *
 * 调用点都排在 `notFoundHandler` 之后（app.ts）/ 挂在 `/evo` 前缀下，所以 `/api/*`
 * 在到达这里之前就已被 404 壳接走 —— 旧实现里那条 `req.path.startsWith('/api/')`
 * 判断从未被命中（死分支），随抽取一并删除（零行为变化）。
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, ErrorCode } from '../utils/errors.js';

/**
 * @param rootDir `index.html` 所在目录（客户端构建产物目录）
 */
export function createSpaFallback(rootDir: string): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    // P2-12: the shell must revalidate on every load — otherwise a cached
    // index.html keeps pointing at deleted asset hashes (white screen).
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile('index.html', { root: rootDir }, (err?: NodeJS.ErrnoException) => {
      if (!err) return; // 成功：响应已结束，不得再 next（旧实现会在这里塞合成 404）
      if (err.code === 'ENOENT') {
        next(new AppError(ErrorCode.NOT_FOUND, '页面不存在'));
        return;
      }
      next(err);
    });
  };
}
