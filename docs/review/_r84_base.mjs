import { readFileSync, existsSync } from 'node:fs';
const files = ['docs/review/round83-after-vitest.json', 'docs/review/round83-baseline-vitest.json'];
for (const p of files) {
  if (!existsSync(p)) { console.log(p, 'MISSING'); continue; }
  const j = JSON.parse(readFileSync(p, 'utf8'));
  const failed = [];
  for (const f of j.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'failed') failed.push(f.name.replace(/.*[\\/]/, '') + ' :: ' + a.fullName);
    }
  }
  console.log('==', p, 'total', j.numTotalTests, 'passed', j.numPassedTests, 'failed', j.numFailedTests);
  for (const x of failed) console.log('  ', x);
}
