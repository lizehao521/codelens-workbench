import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const files = [];
const walk = (dir, exts) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === '.git') continue; walk(p, exts); continue; }
    if (exts.some((x) => e.name.endsWith(x))) files.push(p);
  }
};
walk(path.join(ROOT, 'server/src'), ['.ts']);
walk(path.join(ROOT, 'server/tests'), ['.ts']);
walk(path.join(ROOT, 'server/scripts'), ['.mjs', '.ts']);

const needles = [
  'collectPlanAdmissionEvidence',
  'planAdmission',
  'L0_CRITERIA',
  'plan.admission',
];
const hits = {};
for (const n of needles) hits[n] = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const n of needles) {
    if (!s.includes(n)) continue;
    const lines = s.split('\n');
    const ln = lines.findIndex((l) => l.includes(n));
    hits[n].push(path.relative(ROOT, f).replace(/\\/g, '/') + ' :' + (ln + 1) + ' ' + lines[ln].trim().slice(0, 110));
  }
}
for (const [k, v] of Object.entries(hits)) {
  console.log('=== ' + k + ' (' + v.length + ')');
  console.log(v.join('\n'));
}
