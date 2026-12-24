/**
 * post-sync-verify 组件类型安全配置。
 *
 * VerifyConfig 消费 env 单例字段（process.env 或等价记录），
 * 所有字段有默认值，测试环境可被打红（C3：默认值也是判据）。
 *
 * 遵循 fullstack-adapt/config.ts 模式：
 *  - POST_SYNC_VERIFY_SCHEMA 是 env.ts 的 POST_SYNC_VERIFY_* zod 字段的唯一定义来源，
 *    供 env.ts 以展开方式合并（启动期校验：范围 / 默认值）。
 *  - loadVerifyConfig 是服务层直接消费原始 env 记录的纯函数（解析失败保留默认值不抛错）。
 *  - 轮 25 R25-C2：AppConfig 里写-only 的 postSyncVerify* 影子字段与 mapPostSyncVerifyConfig 已删除。
 */

import { z } from 'zod';

/** 类型安全配置对象：全部 readonly，所有字段有默认值。 */
export interface VerifyConfig {
  readonly reportPath: string;
  readonly timeoutMs: number;
}

/**
 * POST_SYNC_VERIFY_* 的 zod schema 片段（2 字段；R6-C3 已摘除零消费的 OUTPUT_DIR）。
 * env.ts 以 `z.object({ ...base, ...POST_SYNC_VERIFY_SCHEMA })` 合并。
 */
export const POST_SYNC_VERIFY_SCHEMA = {
  POST_SYNC_VERIFY_REPORT_PATH: z.string().default('codelens-sync-and-status-report.md'),
  POST_SYNC_VERIFY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
} as const;

/** 解析超时毫秒数；非法或缺失回落默认值（范围 1000-120000）。 */
function parseTimeoutMs(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1000 && n <= 120000 ? n : fallback;
}

/**
 * 从环境变量记录构建 VerifyConfig。所有字段有默认值。
 * 消费 env 单例字段（POST_SYNC_VERIFY_*），解析失败保留默认值，不抛错（配置容错）。
 *
 * 完成标准判据：
 *  - loadVerifyConfig({}) 返回 { reportPath: 'codelens-sync-and-status-report.md', timeoutMs: 60000 }
 *  - loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: 'not-a-number' }) 回落默认值 60000
 * R6-C3：原 outputDir 字段全仓零消费（仅赋值无读取），已连同 env 键一并摘除。
 */
export function loadVerifyConfig(env: Readonly<Record<string, string | undefined>>): VerifyConfig {
  return {
    reportPath: env.POST_SYNC_VERIFY_REPORT_PATH ?? 'codelens-sync-and-status-report.md',
    timeoutMs: parseTimeoutMs(env.POST_SYNC_VERIFY_TIMEOUT_MS, 60000),
  };
}