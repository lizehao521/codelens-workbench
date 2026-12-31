/**
 * 判据 · `defaultSandboxRoot` 的默认值也是判据（C3 兑现）
 *
 * 缺口现场（R134-C1）：`default-sandbox-root.ts` 头注释写「C3：默认值也是判据，必须可被打红」，
 * 但仓库里没有任何测试直接引用它 —— 判据从没写过，默认值推导一直是裸奔。
 *
 * 根因链（轮 134 实测）：测试态只认 `nodeEnv === 'test'`；宿主 `NODE_ENV=development`
 * 跑 vitest 时（vitest 只在 NODE_ENV 未设置时补 'test'），函数走仓库推断 → 沙箱根 =
 * 仓库根。后果：`token-budget-adaptive` / `governance-budget-velocity-breaker` /
 * `governance-authority-passthrough` 三个测试把探针文件写进**真实工作树**（`r31/`、`r35/`），
 * 且 `workspace-context` / `project-instructions` / `memory-convention-versioning` 等
 * 7 条用例同因转红（判别实验：同 5 文件 56 用例，NODE_ENV=development → 7 failed；
 * NODE_ENV=test → 0 failed）。
 *
 * 口径（三条）：
 *  1. `NODE_ENV=test` → `<server>/workspace`（原契约不变）；
 *  2. `NODE_ENV` 非 test 但 `VITEST` 真值 → 同样 `<server>/workspace`（R134-C1 新增；
 *     与 `env.ts` `loadDotEnv` 的守卫同口径：`NODE_ENV === 'test' || process.env.VITEST`）；
 *  3. 两者都不是 → 走仓库推断（产品部署行为不变）。
 *
 * 运行方式：`cd server && npx vitest run tests/default-sandbox-root.test.ts`
 * 预期结果：全绿；回退实现（只认 NODE_ENV）下 ② 红。
 */
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defaultSandboxRoot } from '../src/config/default-sandbox-root.js';

const SERVER = fileURLToPath(new URL('..', import.meta.url));

describe('defaultSandboxRoot · 默认值也是判据', () => {
  it('① NODE_ENV=test → <server>/workspace（原契约不变）', () => {
    expect(defaultSandboxRoot(SERVER, 'test')).toBe(path.join(SERVER, 'workspace'));
  });

  it('② 宿主 NODE_ENV≠test 但 VITEST 真值 → 仍是 workspace，不得推导成仓库根（R134-C1）', () => {
    const prev = process.env.VITEST;
    process.env.VITEST = 'true';
    try {
      expect(defaultSandboxRoot(SERVER, 'development')).toBe(path.join(SERVER, 'workspace'));
      expect(defaultSandboxRoot(SERVER, 'production')).toBe(path.join(SERVER, 'workspace'));
    } finally {
      if (prev === undefined) delete process.env.VITEST;
      else process.env.VITEST = prev;
    }
  });

  it('③ 非测试环境（无 VITEST）→ 走仓库推断：仓库根（本仓 .git/package.json/client 齐全）', () => {
    const prev = process.env.VITEST;
    delete process.env.VITEST;
    try {
      const repoRoot = path.resolve(SERVER, '..');
      expect(defaultSandboxRoot(SERVER, 'development')).toBe(repoRoot);
    } finally {
      if (prev !== undefined) process.env.VITEST = prev;
    }
  });
});
