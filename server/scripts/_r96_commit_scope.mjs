/**
 * 轮 96 提交前自检 · 精确列出本轮产物（提交时只 add 这些，避免被动携带）
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

const status = execFileSync('git', ['status', '--porcelain'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});

const MINE = [
  'server/tests/criteria-text-read-convention.test.ts',
  'server/tests/file-size-ratchet-exempt-shrink.test.ts',
  'server/scripts/_r96_facts.mjs',
  'server/scripts/_r96_facts2.mjs',
  'server/scripts/_r96_probe_b.mjs',
  'server/scripts/_r96_probe_gap.mjs',
  'server/scripts/_r96_probe_gap4.mjs',
  'server/scripts/_r96_probe_gap5.mjs',
  'server/scripts/_r96_probe_gap6.mjs',
  'server/scripts/_r96_redgreen.mjs',
  'server/scripts/_r96_redgreen2.mjs',
  'server/scripts/_r96_dogfood.mjs',
  'server/scripts/_r96_facts_summary.mjs',
  'server/scripts/_r96_reconcile.mjs',
];

const lines = status.split('\n').filter(Boolean);
const present = lines.filter((l) => MINE.some((m) => l.includes(m)));
const missing = MINE.filter((m) => !lines.some((l) => l.includes(m)));

console.log('本轮产物（git status 中命中）:');
for (const l of present) console.log('  ', l);
console.log('缺失（尚未落盘）:', missing.length ? missing.join(', ') : '无');
console.log('总命中:', present.length, '/', MINE.length);

writeFileSync(
  path.join(ROOT, 'docs/review/round96-commit-scope.txt'),
  `${present.join('\n')}\n`,
  'utf8',
);
