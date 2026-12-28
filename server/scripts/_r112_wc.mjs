/** 轮 112：统计本轮新增/改动文件行数（供记录核对）。 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const f of [
  'scripts/review/lib/gate-debt-selfcheck.mjs',
  'scripts/review/gate-debt.mjs',
  'server/tests/scripts/gate-debt-selfcheck-probe.test.ts',
]) {
  const t = readFileSync(resolve(ROOT, f), 'utf8');
  console.log(`${f}: ${t.split('\n').length - 1} 行`);
}
