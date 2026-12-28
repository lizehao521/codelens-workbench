/** R119：清理本轮临时产物（server/tmp 下的 vitest JSON），并核对 docs/review 证据齐备。 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const tmp = ['server/tmp/r119-full.json', 'server/tmp/r119-scoped.json'];
for (const f of tmp) {
  const p = join(ROOT, f);
  if (existsSync(p)) { rmSync(p); console.log(`RM ${f}`); }
}
const need = [
  'docs/review/round119-vitest.json',
  'docs/review/round119-scoped-vitest.json',
  'docs/review/round119-vitest-summary.json',
  'docs/review/round119-dogfood.txt',
];
for (const f of need) console.log(`${existsSync(join(ROOT, f)) ? 'OK  ' : 'MISS'} ${f}`);
