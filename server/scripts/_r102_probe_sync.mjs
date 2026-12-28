// 轮 102 · 事实取证：L244 之后到 L308 之前，findings 是否被读取（判定第一次同步是否冗余）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const lines = readFileSync(join(repo, 'scripts', 'review', 'cross-review.mjs'), 'utf8').split('\n');

for (let i = 244; i < 308; i++) {
  if (lines[i].includes('findings')) console.log(`${i + 1} ${lines[i].trim()}`);
}
