import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const bl = JSON.parse(readFileSync(resolve(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
console.log('limit =', bl.limit, ' entries =', bl.entries.length);
for (const f of ['scripts/review/lib/gate-debt.mjs', 'scripts/review/gate-debt.mjs', 'scripts/review/lib/gate-debt-cli.mjs', 'server/tests/scripts/debt-check-coverage-probe.test.ts']) {
  const e = bl.entries.find((x) => x.file === f);
  let lines = 0;
  try { lines = readFileSync(resolve(ROOT, f), 'utf8').split('\n').length; } catch {}
  console.log(`${f}: ${lines} 行, 基线上限=${e ? e.ceiling : '(无 → 默认 limit)'}`);
}
