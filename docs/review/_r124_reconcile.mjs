import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const out = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const mine = out.filter((l) => /gate-root-resolve|gate-root\.mjs|check-file-size\.mjs|file-size-baseline\.json|round124|_r124/.test(l));
console.log('MINE:');
for (const m of mine) console.log('  ' + m);

console.log('\n文件行数：');
for (const f of [
  'scripts/lib/gate-root.mjs',
  'scripts/check-file-size.mjs',
  'server/tests/gate-root-resolve.test.ts',
  'docs/review/_r124_mutation_probe.mjs',
  'docs/review/_r124_dogfood.mjs',
]) {
  console.log('  ' + f + ': ' + (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').length : 'MISSING') + ' 行');
}

console.log('\n真实 baseline 是否干净：');
const d = execFileSync('git', ['diff', '--name-only', '--', 'scripts/file-size-baseline.json'], { encoding: 'utf8' }).trim();
console.log('  ' + (d === '' ? 'clean（未被本轮改动）' : 'DIRTY: ' + d));
