import fs from 'node:fs';
import path from 'node:path';
const targets = ['scripts/check-value.mjs', 'scripts/lib/value-metrics.mjs', 'scripts/lib/value-recompute.mjs', 'server/tests/scripts/check-value-metrics.test.ts', 'server/tests/scripts/check-value.test.ts', 'server/tests/scripts/check-value-metrics-ci.test.ts'];
for (const t of targets) {
  const s = fs.readFileSync(path.join('C:/Users/Admin/Desktop/codelens-workbench', t), 'utf8');
  console.log(t, s.split('\n').length - 1, 'lines', s.length, 'chars');
}
