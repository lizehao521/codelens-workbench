/**
 * 管理面凭据（D27）。
 *
 * 独立于 config/env.ts：管理凭据只在管理中间件中消费，不扩大主配置对象。
 * 空的 ADMIN_TOKEN / ADMIN_CHANNEL_TOKENS 表示未配置；此时仅 loopback 免密。
 */

export function readAdminToken(source: NodeJS.ProcessEnv = process.env): string {
  return (source.ADMIN_TOKEN ?? '').trim();
}

/**
 * 显式配置的机器渠道令牌。逗号分隔，逐项 trim，空项忽略。
 * 配置任一渠道令牌后，管理接口对 loopback 也要求携带令牌。
 */
export function readAdminChannelTokens(source: NodeJS.ProcessEnv = process.env): string[] {
  return (source.ADMIN_CHANNEL_TOKENS ?? '')
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}
