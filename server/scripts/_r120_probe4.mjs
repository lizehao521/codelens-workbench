import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ci = fs.existsSync(path.join(ROOT, '.github/workflows/ci.yml'))
  ? fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8') : '';
const nightly = fs.existsSync(path.join(ROOT, '.github/workflows/nightly.yml'))
  ? fs.readFileSync(path.join(ROOT, '.github/workflows/nightly.yml'), 'utf8') : '';
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/package.json'), 'utf8'));
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

console.log('=== ci.yml scripts 调用');
console.log((ci.match(/run:\s*(.+)/g) ?? []).join('\n'));
console.log('=== nightly.yml scripts 调用');
console.log((nightly.match(/run:\s*(.+)/g) ?? []).join('\n'));
console.log('=== server/package.json scripts');
for (const [k, v] of Object.entries(pkg.scripts ?? {})) console.log('  ' + k + ' = ' + v);
console.log('=== root package.json scripts');
for (const [k, v] of Object.entries(rootPkg.scripts ?? {})) console.log('  ' + k + ' = ' + v);

const gates = fs.readdirSync(path.join(ROOT, 'scripts')).filter((f) => /^check-.*\.mjs$/.test(f));
const allText = [ci, nightly, JSON.stringify(pkg.scripts ?? {}), JSON.stringify(rootPkg.scripts ?? {})].join('\n');
console.log('=== 闸 → 自动化通道命中');
for (const g of gates) {
  const stem = g.replace(/\.mjs$/, '');
  const viaNpm = Object.entries({ ...pkg.scripts, ...rootPkg.scripts })
    .filter(([, v]) => v.includes(stem)).map(([k]) => k);
  console.log(`${g}  ci=${ci.includes(stem)} nightly=${nightly.includes(stem)} npm=${viaNpm.join(',') || '-'}`);
}
