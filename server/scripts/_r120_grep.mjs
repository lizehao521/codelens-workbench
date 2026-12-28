import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const needle = process.argv[2] ?? 'process-death';
const out = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; walk(p); continue; }
    if (!/\.(ts|mjs|js|json|yml|md)$/.test(e.name)) continue;
    const s = fs.readFileSync(p, 'utf8');
    if (!s.includes(needle)) continue;
    const rel = path.relative(ROOT, p).replace(/\\/g, '/');
    s.split('\n').forEach((l, i) => { if (l.includes(needle)) out.push(`${rel}:${i + 1} ${l.trim().slice(0, 120)}`); });
  }
};
for (const d of ['server/tests', 'server/src', 'server/scripts', 'scripts', 'docs', '.github']) {
  const p = path.join(ROOT, d);
  if (fs.existsSync(p)) walk(p);
}
console.log(out.join('\n'));
