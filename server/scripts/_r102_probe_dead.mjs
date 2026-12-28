// 轮 102 · 事实取证：cross-review.mjs 里 allFindings 是否被引用（死变量判定）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const src = readFileSync(join(repo, 'scripts', 'review', 'cross-review.mjs'), 'utf8');
const lines = src.split('\n');

for (const name of ['allFindings', 'findingsSortedPlaceholder']) {
  const hits = [];
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(name)) hits.push(i + 1);
  console.log(`${name}: ${hits.length} 处 → L${hits.join(',L')}`);
  for (const h of hits) console.log(`   ${h}: ${lines[h - 1].trim()}`);
}
