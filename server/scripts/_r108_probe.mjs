// R108 探针：docs/review/repro 目录的读者（readdir / 目录枚举）+ 目录盘上份数
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.argv[2] || '.');
const DIR = join(ROOT, 'docs', 'review', 'repro');
const files = readdirSync(DIR).filter((f) => f.endsWith('.repro.mjs')).sort();
console.log('ON_DISK_REPRO=' + files.length);
for (const f of files) console.log('  ' + f + ' ' + statSync(join(DIR, f)).size);

const candidates = [
  'scripts/review/repro-test.mjs',
  'scripts/review/lib/repro-spec.mjs',
  'scripts/review/lib/repro-verify.mjs',
  'scripts/review/cross-review.mjs',
  'scripts/review/gate-debt.mjs',
  'scripts/review/lib/gate-debt.mjs',
  'scripts/review/lib/gate-debt-cli.mjs',
  'scripts/review/lib/repro-spec.mjs',
  'scripts/rsi-tick.mjs',
];
for (const rel of candidates) {
  let src;
  try {
    src = readFileSync(join(ROOT, rel), 'utf8');
  } catch {
    console.log('MISSING ' + rel);
    continue;
  }
  const lines = src.split('\n');
  const hits = [];
  lines.forEach((l, i) => {
    if (l.includes('readdirSync') || l.includes('repro') && l.includes('readdir')) hits.push(`${i + 1}: ${l.trim()}`);
  });
  console.log('READDIR_SCAN ' + rel + ' hits=' + hits.length);
  for (const h of hits) console.log('    ' + h);
}
