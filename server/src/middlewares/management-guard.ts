/**
 * 管理面鉴权（D27）。
 *
 * 信任模型（fail-closed）：
 *  - 配置 ADMIN_TOKEN 或 ADMIN_CHANNEL_TOKENS：必须带 X-Codelens-Admin-Token
 *    或 Authorization: Bearer，恒定时间比较；loopback 也不免密。
 *  - 两者均未配置：只允许实际 TCP 对端为 loopback 的请求免密。
 *  - 不信任 X-Forwarded-For / Host 推断来源；反向代理部署应配置令牌。
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { readAdminChannelTokens, readAdminToken } from '../config/admin-token.js';
import { AppError, ErrorCode } from '../utils/errors.js';

const ADMIN_HEADER = 'x-codelens-admin-token';

export interface ManagementGuardOptions {
  /** 覆盖配置中的管理员令牌（测试注入用；空串表示未配置）。 */
  adminToken?: string;
  /** 覆盖 loopback 判定（测试注入用）。 */
  isLoopback?: (req: Request) => boolean;
  /** 覆盖部署配置中的渠道令牌（测试注入用）。 */
  channelTokens?: readonly string[];
}

/** 实际 TCP 对端是否为回环地址（不信任 X-Forwarded-For）。 */
export function isLoopbackRequest(req: Request): boolean {
  const addr = req.socket.remoteAddress ?? '';
  return (
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr.startsWith('127.') ||
    addr.startsWith('::ffff:127.')
  );
}

/** 先哈希再比较：等长且不泄露长度/前缀差异。 */
function safeTokenEquals(a: string, b: string): boolean {
  const left = createHash('sha256').update(a, 'utf8').digest();
  const right = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(left, right);
}

function extractAdminToken(req: Request): string {
  const header = req.header(ADMIN_HEADER)?.trim();
  if (header) return header;
  const authorization = req.header('authorization')?.trim() ?? '';
  const match = /^Bearer\\s+(.+)$/i.exec(authorization);
  return match ? match[1]!.trim() : '';
}

/** 逐令牌恒定时间比较，不因命中位置提前退出。 */
function matchesAnyToken(provided: string, adminToken: string, channelTokens: readonly string[]): boolean {
  let matched = adminToken.length > 0 ? safeTokenEquals(provided, adminToken) : false;
  for (const token of channelTokens) {
    if (safeTokenEquals(provided, token)) matched = true;
  }
  return matched;
}

export function managementGuard(options: ManagementGuardOptions = {}): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const adminToken = (options.adminToken ?? readAdminToken()).trim();
    const channelTokens = (options.channelTokens ?? readAdminChannelTokens())
      .map((token) => token.trim())
      .filter((token) => token.length > 0);
    const loopback = options.isLoopback ?? isLoopbackRequest;

    if (adminToken.length > 0 || channelTokens.length > 0) {
      const provided = extractAdminToken(req);
      if (provided.length > 0 && matchesAnyToken(provided, adminToken, channelTokens)) {
        next();
        return;
      }
      next(new AppError(ErrorCode.MANAGEMENT_FORBIDDEN, '管理接口需要有效的管理员或渠道令牌'));
      return;
    }

    if (loopback(req)) {
      next();
      return;
    }
    next(
      new AppError(
        ErrorCode.MANAGEMENT_FORBIDDEN,
        '管理接口仅允许本机访问；远程访问需配置 ADMIN_TOKEN 或 ADMIN_CHANNEL_TOKENS',
      ),
    );
  };
}
