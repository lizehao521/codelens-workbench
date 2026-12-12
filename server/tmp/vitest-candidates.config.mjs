// 仅用于本轮核验候选判据：把 candidates/**/*.candidate.ts 纳入 include（不改仓库配置）
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: {
    include: ['candidates/**/*.candidate.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'node',
  },
});