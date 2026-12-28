/** R119：把 vitest JSON 证据复制到 docs/review/（记录落盘用）。 */
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const pairs = [
  ['server/tmp/r119-full.json', 'docs/review/round119-vitest.json'],
  ['server/tmp/r119-scoped.json', 'docs/review/round119-scoped-vitest.json'],
];
for (const [from, to] of pairs) {
  const src = join(ROOT, from);
  if (!existsSync(src)) { console.log(`SKIP（不存在）: ${from}`); continue; }
  copyFileSync(src, join(ROOT, to));
  console.log(`COPIED ${from} → ${to}`);
}
