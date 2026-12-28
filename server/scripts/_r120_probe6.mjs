import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const ci = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const nightly = fs.readFileSync(path.join(ROOT, '.github/workflows/nightly.yml'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/package.json'), 'utf8'));
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const allScripts = { ...rootPkg.scripts, ...pkg.scripts };
const ciLines = ci.split('\n').filter((l) => /npm run|node |tsx /.test(l)).map((l) => l.trim());
const nightlyLines = nightly.split('\n').filter((l) => /npm run|node |tsx /.test(l)).map((l) => l.trim());
const body = [...ciLines, ...nightlyLines].join('\n');

const gates = fs.readdirSync(path.join(ROOT, 'scripts')).filter((f) => /^check-.*\.mjs$/.test(f));
for (const g of gates) {
  const stem = g.replace(/\.mjs$/, '');
  // 正确的口径：闸是否被某个「CI 里真跑的 npm script」间接带进来
  const direct = body.includes(stem);
  const viaScripts = Object.entries(allScripts)
    .filter(([, v]) => v.includes(stem)).map(([k]) => k)
    .filter((k) => body.includes('run ' + k) || body.includes('run --silent ' + k) || body.includes('--silent ' + k));
  console.log(`${g}  ci直呼=${direct}  经npm脚本进CI=${viaScripts.join(',') || '-'}`);
}
console.log('=== ci 里的 npm run 行');
console.log(ciLines.filter((l) => l.includes('npm run')).join('\n'));
console.log('=== nightly npm run 行');
console.log(nightlyLines.filter((l) => l.includes('npm run')).join('\n'));
