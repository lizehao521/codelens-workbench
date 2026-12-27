import fs from 'node:fs';
import path from 'node:path';
import { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';

const ROOT = path.resolve(process.cwd(), '..');
const missing = [];
for (const e of PHASE_CRITERIA) {
  for (const p of [...e.criteria, ...e.smoke]) {
    if (!fs.existsSync(path.join(ROOT, p))) missing.push(p);
  }
}
console.log('entries', PHASE_CRITERIA.length, 'missing', missing.length, JSON.stringify(missing));
