/**
 * 判据 · 测试态判定在 config 求值处单点归一（R134-C3）
 *
 * 缺口现场（轮 134 实测）：`server/src` 里以 `config.nodeEnv === 'test'` 判测试态的共 9 处
 * （app.ts ×4 / runtime.ts ×2 / agent-loop.service.ts / system-prompt.ts:135 / request-log.ts:132），
 * 全部读 `env.ts:395` 的 `nodeEnv: env.NODE_ENV`。宿主带着 `NODE_ENV=development` 跑 vitest
 * （vitest 只在 NODE_ENV 未设置时补 'test'），这 9 处全部判成「非测试态」：
 *   - `system-prompt.ts:135` 去读真实 `.self-upgrade/exemplars.jsonl`，`buildRuntimeSections` 多出
 *     exemplar 块 → `project-instructions` ×3、`memory-convention-versioning` ×1 红；
 *   - `request-log.ts:132` 不再静默 → `observability-request-logging` ×1 红。
 * 同一批用例在 `NODE_ENV=test` 下全绿（判别实验 7 failed → 0）。
 *
 * 仓库里已有一处写对了口径：`defect-ledger-guard.ts:30`
 * `env.NODE_ENV === 'test' || env.VITEST !== undefined`。本判据把这条口径钉到 config 出口，
 * 9 处消费点零改动自动对齐。
 *
 * 口径：
 *  1. `VITEST` 真值（非空字符串）→ `nodeEnv` 归一为 `'test'`，不论 `NODE_ENV` 是什么；
 *  2. 无 `VITEST` → `nodeEnv` 保持 `NODE_ENV` 原值（产品部署行为不变）；
 *  3. 非测试态用例仍能显式 mutate `config.nodeEnv = 'development'` 测非测试路径
 *     （`observability-request-logging.test.ts:224-260` 的既有契约不被破坏）。
 *
 * 运行方式：`cd server && npx vitest run tests/test-runtime-node-env.test.ts`
 * 预期结果：全绿；回退实现（nodeEnv 直取 env.NODE_ENV）下 ① 红。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const ENV_KEYS = ['NODE_ENV', 'VITEST'] as const;
const snapshot = (): Record<string, string | undefined> => Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

/** 以指定 env 重新加载 config 模块（config 是模块级单例，只能 resetModules 后重 import）。 */
async function loadNodeEnv(env: Record<string, string | undefined>): Promise<string> {
  for (const k of ENV_KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  vi.resetModules();
  const mod = await import('../src/config/env.js');
  return mod.config.nodeEnv;
}

describe('config.nodeEnv · 测试态判定单点归一（R134-C3）', () => {
  const prev = snapshot();
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
    vi.resetModules();
  });

  it('① NODE_ENV=development + VITEST 真值 → nodeEnv 必须是 test（宿主开发态跑 vitest 不得判成非测试态）', async () => {
    expect(await loadNodeEnv({ NODE_ENV: 'development', VITEST: 'true' })).toBe('test');
  });

  it('② NODE_ENV=production + VITEST 真值 → 同样 test（与 NODE_ENV 取值无关）', async () => {
    expect(await loadNodeEnv({ NODE_ENV: 'production', VITEST: 'true' })).toBe('test');
  });

  it('③ 无 VITEST → nodeEnv 保持 NODE_ENV 原值（产品部署行为不变）', async () => {
    expect(await loadNodeEnv({ NODE_ENV: 'development', VITEST: undefined })).toBe('development');
    expect(await loadNodeEnv({ NODE_ENV: 'production', VITEST: undefined })).toBe('production');
  });

  it('④ NODE_ENV=test 无 VITEST → test（原契约不变）', async () => {
    expect(await loadNodeEnv({ NODE_ENV: 'test', VITEST: undefined })).toBe('test');
  });
});
