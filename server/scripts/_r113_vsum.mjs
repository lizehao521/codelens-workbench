/** 轮 113：读 vitest json 汇总读数（总数/通过/失败/挂起 + 失败清单）。 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const src = resolve(ROOT, 'server', 'docs', 'review', 'round113-vitest.json');
const j = JSON.parse(readFileSync(src, 'utf8'));
const failed = [];
let total = 0, passed = 0, failedN = 0, pending = 0;
for (const f of j.testResults || []) {
  for (const a of f.assertionResults || []) {
    total += 1;
    if (a.status === 'passed') passed += 1;
    else if (a.status === 'failed') { failedN += 1; failed.push(`${a.fullName}`); }
    else pending += 1;
  }
}
console.log('files', (j.testResults || []).length, 'total', total, 'passed', passed, 'failed', failedN, 'pending', pending);
console.log('failures:');
for (const f of failed) console.log('  -', f);
const out = { files: (j.testResults || []).length, total, passed, failed: failedN, pending, failures: failed };
writeFileSync(resolve(ROOT, 'docs', 'review', 'round113-vitest-summary.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');
