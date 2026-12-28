// 轮 102 · 事实取证：cross-review.mjs 中 R101-C1 引入的冗余行（找可压缩点）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const lines = readFileSync(join(repo, 'scripts', 'review', 'cross-review.mjs'), 'utf8').split('\n');

const needles = ['silencedFindings', 'const active', 'allFindings', 'findingsSortedPlaceholder', 'findings.length = 0', 'findings.push(...active)'];
for (const n of needles) {
  const idx = [];
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(n)) idx.push(i + 1);
  console.log(`${n}: L${idx.join(',L')}`);
}

console.log('\n--- L236-L250 ---');
for (let i = 235; i < 251; i++) console.log(`${i + 1} ${lines[i]}`);
console.log('\n--- L305-L325 ---');
for (let i = 304; i < 326; i++) console.log(`${i + 1} ${lines[i]}`);
