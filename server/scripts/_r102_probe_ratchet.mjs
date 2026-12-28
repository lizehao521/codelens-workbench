// 轮 102 · 事实取证：行数棘轮基线对照（cross-review.mjs 改前行数）。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const files = ['scripts/review/cross-review.mjs', 'scripts/review/rules/logic-to-quality.mjs'];

const baseline = JSON.parse(
  readFileSync(join(repo, 'scripts', 'file-size-baseline.json'), 'utf8')
);

for (const f of files) {
  const head = execFileSync('git', ['-C', repo, 'show', `HEAD:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const headLines = head.split('\n').length;
  const cur = readFileSync(join(repo, f), 'utf8');
  const curLines = cur.split('\n').length;
  const entry = (baseline.entries || []).find((e) => e.file === f);
  console.log(`${f}: HEAD=${headLines} 现在=${curLines} 上限=${entry?.ceiling ?? '(未豁免)'}`);
}

const limit = baseline.limit ?? 300;
console.log(`limit=${limit}`);
const bs = join(repo, 'docs', 'review', 'round102-ratchet-baseline.json');
writeFileSync(bs, JSON.stringify({ files, limit }, null, 2) + '\n');
