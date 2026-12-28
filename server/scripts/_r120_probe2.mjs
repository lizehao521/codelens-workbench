import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; walk(p); continue; }
    if (e.name.endsWith('.mjs') || e.name.endsWith('.ts') || e.name.endsWith('.yml') || e.name.endsWith('.json')) files.push(p);
  }
};
walk(path.join(ROOT, 'scripts'));
walk(path.join(ROOT, 'server/scripts'));
walk(path.join(ROOT, '.github'));
if (fs.existsSync(path.join(ROOT, '.github'))) walk(path.join(ROOT, '.github'));

const gates = fs.readdirSync(path.join(ROOT, 'scripts')).filter((f) => /^check-.*\.mjs$/.test(f));
console.log('=== 闸脚本 ' + gates.length);
const wired = [];
for (const g of gates) {
  const stem = g.replace(/\.mjs$/, '');
  const hits = [];
  for (const f of files) {
    if (f.endsWith(g)) continue;
    const s = fs.readFileSync(f, 'utf8');
    if (s.includes(stem)) hits.push(path.relative(ROOT, f).replace(/\\/g, '/'));
  }
  const inPkg = fs.readFileSync(path.join(ROOT, 'server/package.json'), 'utf8').includes(stem)
    || fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8').includes(stem);
  if (hits.length === 0 && !inPkg) wired.push(g + '  <-- 零调用者');
  else wired.push(g + '  -> ' + (inPkg ? 'package.json; ' : '') + hits.slice(0, 4).join(', '));
}
console.log(wired.join('\n'));
