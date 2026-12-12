import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 候选池自检专用配置（G5：让「只存不验」的池子可定期自检）。
 *
 * 与 `vitest.config.ts` 的关系：**完全并存，互不影响**。
 * 主配置把 `candidates/**` 排除在 include 之外（未采纳的判据草案跑进全量回归必然红）；
 * 本配置只跑候选，且：
 *  - `pool: 'forks'` + `maxWorkers: 1`：池里有真实 spawn（sys.exec）与网络用例，
 *    并发会互相污染，串行才能得到可复现的红/绿；
 *  - `testTimeout: 30s`：与主配置同口径（含 spawn 的用例单条就要 15s+）；
 *  - 退出码**不作产品门槛**：红了只代表「池内有不自洽条目」，由 promote 流程消费。
 *
 * 用法：
 *   cd server && npm run test:candidates            # 人读
 *   cd server && npm run test:candidates:json       # 落 tmp/cand-report.json（红名单机械化）
 * 预期：报告里 `asserts>0` 才算「可执行判据」；`No test suite found` 一律视为形态错（草案混入）。
 */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: ['candidates/**/*.candidate.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'node',
    pool: 'forks',
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});