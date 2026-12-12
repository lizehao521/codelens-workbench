/**
 * 管理面鉴权（D27）。
 *
 * 背景：MCP 服务可配置任意绝对路径可执行文件（connect 时 spawn）、插件可注入
 * 页面脚本、检查点可回滚工作区、沙箱授权可放行越界目录。这些接口原先完全裸奔，
 * 任何能访问端口的人都能注册并执行本机程序 —— 实测未认证 `.sh` 被 spawn 成功。
 *
 * 信任模型（最小、可用、fail-closed）：
 *  - 配置了 ADMIN_TOKEN：必须带 `X-Codelens-Admin-Token: <token>`
 *    或 `Authorization: Bearer <token>`，恒定时间比较。
 *  - 未配置 ADMIN_TOKEN：只允许 loopback（本机）访问；从非回环地址一律 403。
 *    注意：若服务部署在反向代理后，代理与服务的连接也是 loopback，
 *    此时必须配置 ADMIN_TOKEN，不能依赖本机免密。
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { readAdminToken } from '../config/admin-token.js';
import { AppError, ErrorCode } from '../utils/errors.js';

const ADMIN_HEADER = 'x-codelens-admin-token';

export interface ManagementGuardOptions {
  /** 覆盖配置中的管理员令牌（测试注入用；空串表示未配置）。 */
  adminToken?: string;
  /** 覆盖 loopback 判定（测试注入用）。 */
  isLoopback?: (req: Request) => boolean;
  /**
   * 渠道令牌：与管理员令牌**并列**生效的附加凭据，供既有的机器对机器链路
   * （如 Minis 远程推送 apply/verify）使用，不必复用人的 ADMIN_TOKEN。
   *
   * 语义变化（有意的、fail-closed 方向）：
   *  - 只要配置了任一渠道令牌，该中间件就不再走「本机免密」分支，
   *    loopback 请求同样必须带令牌；
   *  - 未配置任何令牌时行为与改造前完全一致（仅 loopback）。
   */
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
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  return match ? match[1]!.trim() : '';
}

/**
 * 逐令牌恒定时间比较，任一命中即放行。
 *
 * 刻意不用 `||` 短路：短路会让「命中的是第几个令牌」通过比较次数泄露出去，
 * 而渠道令牌通常比人令牌弱，泄露顺序等于泄露强度。
 */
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
    const channelTokens = (options.channelTokens ?? []).map((t) => t.trim()).filter((t) => t.length > 0);
    const loopback = options.isLoopback ?? isLoopbackRequest;

    if (adminToken.length > 0 || channelTokens.length > 0) {
      const provided = extractAdminToken(req);
      if (provided.length > 0 && matchesAnyToken(provided, adminToken, channelTokens)) {
        next();
        return;
      }
      next(new AppError(ErrorCode.MANAGEMENT_FORBIDDEN, '管理接口需要有效的管理员令牌'));
      return;
    }

    if (loopback(req)) {
      next();
      return;
    }
    next(
      new AppError(
        ErrorCode.MANAGEMENT_FORBIDDEN,
        '管理接口仅允许本机访问；远程访问需配置 ADMIN_TOKEN',
      ),
    );
  };
}
