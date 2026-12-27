import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const src = fs.readFileSync(path.join(ROOT, 'server/src/services/judge/phase-criteria.ts'), 'utf8');

const entries = [];
const block = /phase:\s*'([^']+)'[\s\S]*?criteria:\s*\[([\s\S]*?)\][\s\S]*?smoke:\s*\[([\s\S]*?)\]/g;
for (const m of src.matchAll(block)) {
  const pick = (b) => [...b.matchAll(/'([^']+)'/g)].map((x) => x[1]);
  entries.push({ phase: m[1], criteria: pick(m[2]), smoke: pick(m[3]) });
}

const out = [];
out.push('== H5 自检（机器可读载体：server/src/services/judge/phase-criteria.ts）==');
let ok = true;
for (const e of entries) {
  const files = [...e.criteria, ...e.smoke];
  const detail = [];
  for (const f of files) {
    const abs = path.join(ROOT, f);
    const exists = fs.existsSync(abs);
    const lines = exists ? fs.readFileSync(abs, 'utf8').split('\n').length : 0;
    const hasIt = exists && /\bit\s*\(/.test(fs.readFileSync(abs, 'utf8'));
    if (!exists || lines === 0 || !hasIt) ok = false;
    detail.push(f + ' exists=' + exists + ' lines=' + lines + ' has_it=' + hasIt);
  }
  out.push('- ' + e.phase + ' :: ' + detail.join(' ; '));
}
out.push('== 六环节齐备=' + (entries.length === 6) + ' 判据+smoke 各≥1=' +
  entries.every((e) => e.criteria.length >= 1 && e.smoke.length >= 1) + ' 文件非空壳=' + ok + ' ==');
console.log(out.join('\n'));
process.exit(ok && entries.length === 6 ? 0 : 1);
