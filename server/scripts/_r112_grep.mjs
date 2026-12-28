/** 轮 112 探针：grep（只读）——参数=搜索串数组 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const terms = process.argv.slice(2);
const roots = ['scripts', 'server/tests/scripts', 'server/scripts', 'package.json', 'server/package.json', '.github/workflows'];
function walk(dir, acc = []) {
  if (!existsSync(resolve(ROOT, dir))) return acc;
  for (const e of readdirSync(resolve(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (!['node_modules', '.git', 'dist'].includes(e.name)) walk(rel, acc); continue; }
    if (/\.(ts|tsx|mjs|js|json|yml)$/.test(e.name)) acc.push(rel);
  }
  return acc;
}
const files = [];
for (const r of roots) {
  if (r.endsWith('.json') || r.endsWith('.yml') || r.endsWith('workflows')) {
    if (r === '.github/workflows') walk(r, files); else files.push(r);
  } else walk(r, files);
}
for (const t of terms) {
  console.log(`\n=== ${t} ===`);
  for (const f of files) {
    const txt = readFileSync(resolve(ROOT, f), 'utf8');
    const lines = txt.split('\n');
    lines.forEach((l, i) => { if (l.includes(t)) console.log(`  ${f}:${i + 1}: ${l.trim().slice(0, 160)}`); });
  }
}
