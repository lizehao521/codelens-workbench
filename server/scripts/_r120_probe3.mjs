import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const walk = (dir, out) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; walk(p, out); continue; }
    if (e.name.endsWith('.ts') || e.name.endsWith('.mjs')) out.push(p);
  }
  return out;
};
const src = walk(path.join(ROOT, 'server/src'), []);
const scripts = walk(path.join(ROOT, 'server/scripts'), []);
const rootScripts = walk(path.join(ROOT, 'scripts'), []);
const tests = walk(path.join(ROOT, 'server/tests'), []);

const isProbe = (p) => /\/_\w+\.mjs$/.test(p.replace(/\\/g, '/'));
const nonTest = [...src, ...scripts, ...rootScripts].filter((p) => !isProbe(p));

const files = [...src, ...scripts, ...rootScripts, ...tests].map((p) => ({
  p,
  s: fs.readFileSync(p, 'utf8'),
}));

const rows = [];
for (const f of src) {
  const stem = path.basename(f).replace(/\.ts$/, '');
  if (stem.endsWith('.test')) continue;
  const rel = path.relative(ROOT, f).replace(/\\/g, '/');
  let prodCallers = 0, testCallers = 0, probeCallers = 0;
  for (const g of files) {
    if (g.p === f) continue;
    if (!g.s.includes(stem)) continue;
    const r = g.p.replace(/\\/g, '/');
    if (r.includes('/server/tests/')) testCallers++;
    else if (isProbe(g.p)) probeCallers++;
    else if (r.includes('/server/scripts/') || r.includes('/scripts/')) prodCallers++;
    else if (r.includes('/server/src/')) prodCallers++;
  }
  rows.push({ rel, prodCallers, testCallers, probeCallers });
}
const dead = rows.filter((r) => r.prodCallers === 0);
console.log('=== server/src 中零生产调用者的模块 (' + dead.length + '/' + rows.length + ')');
console.log(dead.map((r) => `${r.rel}  test=${r.testCallers} probe=${r.probeCallers}`).join('\n'));
