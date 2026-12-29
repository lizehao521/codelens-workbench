/**
 * 管理面管理员令牌（D27）。
 *
 * 读取口径与 `config/env.ts` 一致：取值 trim，空串 = 未配置（仅 loopback 可访问管理面）。
 * `env.ts` 的 `ADMIN_TOKEN` 已纳入 schema，运行期默认从 `config.adminToken` 取
 * （单一来源）；`readAdminToken(source)` 仍支持按显式来源读取，供中间件测试注入。
 */

import { isIP } from 'node:net';
import { config } from './env.js';

export function readAdminToken(source?: NodeJS.ProcessEnv): string {
  if (source) return (source.ADMIN_TOKEN ?? '').trim();
  return config.adminToken;
}

/** 主机是否为本机回环（精确判定：只认 localhost 与回环 IP，避免 `127.evil.example` 误判）。 */
function isLoopbackHost(host: string): boolean {
  let normalized = host.trim().toLowerCase();
  if (normalized.endsWith('.')) normalized = normalized.slice(0, -1); // 容忍 FQDN 尾点（localhost.）
  if (normalized.startsWith('[') && normalized.endsWith(']')) normalized = normalized.slice(1, -1);
  if (!normalized) return false;
  if (normalized === 'localhost') return true;
  const kind = isIP(normalized);
  if (kind === 4) return normalized.startsWith('127.');
  if (kind === 6) {
    if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;
    // IPv4-mapped IPv6：::ffff:127.x.x.x
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
    return mapped !== null && isIP(mapped[1]!) === 4 && mapped[1]!.startsWith('127.');
  }
  return false;
}

/**
 * 启动期暴露面告警：非回环 HOST 且未配置 ADMIN_TOKEN 时返回中文告警，否则 null。
 * 告警文案只描述配置状态，绝不包含令牌值本身。
 */
export function adminExposureWarning(host: string, adminToken: string): string | null {
  if (adminToken.trim().length > 0) return null;
  const hostValue = host.trim();
  if (isLoopbackHost(hostValue)) return null;
  return (
    `[security] HOST=${hostValue} 为非回环地址，但未配置 ADMIN_TOKEN：` +
    '管理接口（MCP/插件/检查点/沙箱授权）在未配置令牌时仅允许本机回环访问，远程请求将返回 403；' +
    '若部署在反向代理后，代理到服务的连接为本机回环，可能绕过本机限制而存在被远程利用的风险。' +
    '请显式设置 ADMIN_TOKEN，或将 HOST 改回 127.0.0.1。'
  );
}
