import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const GATES = [
  'check-change-forms', 'check-defects', 'check-doc-figures', 'check-doc-refs',
  'check-ledger', 'check-manual-drift', 'check-review-independence',
  'check-self-upgrade-staged', 'check-service-writes', 'check-task-metadata', 'check-value',
];
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; walk(p); continue; }
    if (/\.(ts|mjs|js)$/.test(e.name)) files.push(p);
  }
};
walk(path.join(ROOT, 'server/tests'));
walk(path.join(ROOT, 'server/candidates'));
walk(path.join(ROOT, 'server/src'));
walk(path.join(ROOT, 'client'));
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

for (const g of GATES) {
  const hits = files.filter((f) => fs.readFileSync(f, 'utf8').includes(g)).map(rel);
  const spawnLike = hits.filter((r) => !/^docs\//.test(r));
  console.log(`${g}  hits=${hits.length}  ${hits.slice(0, 6).join(' , ')}`);
}
