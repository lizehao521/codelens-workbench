// 轮 99 探针：check:defects D6 失败面 —— fixed_in 指针 vs 本地 tag 集合
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tags = execFileSync('git', ['tag', '-l', 'v*'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter(Boolean).sort();
console.log('localTags=' + tags.length + ' -> ' + tags.join(','));

const lines = readFileSync(path.join(ROOT, 'docs/review/defects.jsonl'), 'utf8').split('\n').filter(Boolean);
const rows = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
console.log('rows=' + rows.length);

const missing = [];
for (const r of rows) {
  if (r.status !== 'fixed') continue;
  const fx = r.fixed_in;
  if (!fx) { missing.push(`${r.id} fixed_in=MISSING`); continue; }
  const clean = String(fx).replace(/^v/, 'v');
  if (!tags.includes(clean)) missing.push(`${r.id} fixed_in=${fx}`);
}
console.log('fixedTotal=' + rows.filter((r) => r.status === 'fixed').length);
console.log('missingTag=' + missing.length);
console.log(missing.slice(0, 40).join('\n'));
