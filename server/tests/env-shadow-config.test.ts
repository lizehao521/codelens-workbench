/**
 * R25-C2 · AppConfig 影子配置清理判据（fullstack-adapt / post-sync-verify 段）
 *
 * 诊断（轮 25 · 写-only 影子配置）：
 *   env.ts 的 AppConfig 有 8 个只写不读的字段（fullstackAdapt* ×6、postSyncVerify* ×2）：
 *   服务层实际走 loadAdaptConfig(process.env) / loadVerifyConfig(process.env)，这 8 个字段全仓 0 读取；
 *   且 mapFullstackAdaptConfig 在 buildConfig 里对 FULLSTACK_ADAPT_DIMENSIONS 做无保护 JSON.parse，
 *   非法 JSON 直接让进程启动崩（而服务层 loadAdaptConfig 对同一键是容错回落默认维度）。
 *
 * 判据：
 *   1) FULLSTACK_ADAPT_DIMENSIONS 非法 JSON 不再阻断 config 加载（容错回落归 loadAdaptConfig）；
 *   2) AppConfig 不再有这 8 个影子字段（env.ts 无映射 / 无 extends / 无 map 引用）；
 *   3) env 校验仍覆盖 FULLSTACK_ADAPT_* / POST_SYNC_VERIFY_*（schema 合并不动，默认值可被打红）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAdaptConfig } from '../src/services/fullstack-adapt/config.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import { envSchema } from '../src/config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, '..');

const SHADOW_FIELDS = [
  'fullstackAdaptDimensions',
  'fullstackAdaptAdversaryRounds',
  'fullstackAdaptDisputeThreshold',
  'fullstackAdaptConfirmTimeoutMs',
  'fullstackAdaptDesignLanguage',
  'fullstackAdaptMaxFileBytes',
  'postSyncVerifyReportPath',
  'postSyncVerifyTimeoutMs',
];

afterEach(() => {
  delete process.env.FULLSTACK_ADAPT_DIMENSIONS;
  vi.resetModules();
});

describe('R25-C2 · AppConfig 影子配置清理（fullstack-adapt / post-sync-verify）', () => {
  it('FULLSTACK_ADAPT_DIMENSIONS 非法 JSON 不再阻断 config 加载（服务层容错回落）', async () => {
    vi.resetModules();
    process.env.FULLSTACK_ADAPT_DIMENSIONS = '{bad';
    const mod = await import('../src/config/env.js');
    expect(mod.config).toBeDefined();
    expect(loadAdaptConfig(process.env).dimensions['目录结构']).toBe(true);
  });

  it('env.ts 不再含 8 个写-only 影子字段与其映射（AppConfig 不再 extends 两段）', () => {
    const env = readFileSync(path.join(serverRoot, 'src/config/env.ts'), 'utf8');
    for (const f of SHADOW_FIELDS) {
      expect(env, `env.ts 仍有写-only 影子字段 ${f}`).not.toContain(f);
    }
    expect(env).not.toContain('mapFullstackAdaptConfig');
    expect(env).not.toContain('mapPostSyncVerifyConfig');
  });

  it('env 校验仍覆盖 FULLSTACK_ADAPT_* / POST_SYNC_VERIFY_*（schema 合并不动）', () => {
    const parsed = envSchema.parse({});
    expect(parsed.FULLSTACK_ADAPT_ADVERSARY_ROUNDS).toBe(3);
    expect(parsed.POST_SYNC_VERIFY_TIMEOUT_MS).toBe(60000);
    expect(loadVerifyConfig({}).timeoutMs).toBe(60000);
  });
});
