import { readFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('docs/review/round84-after-vitest.json', 'utf8'));
const failed = [];
for (const f of j.testResults ?? []) {
  for (const a of f.assertionResults ?? []) {
    if (a.status === 'failed') failed.push({ file: f.name, name: a.fullName });
  }
  if ((f.assertionResults ?? []).length === 0 && f.status === 'failed') failed.push({ file: f.name, name: '(file-level failure)' });
}
console.log('numTotalTests', j.numTotalTests, 'passed', j.numPassedTests, 'failed', j.numFailedTests, 'pending', j.numPendingTests);
console.log('numTotalTestSuites', j.numTotalTestSuites, 'failedSuites', j.numFailedTestSuites);
console.log('--- failed list ---');
for (const x of failed) console.log(x.file.replace(/.*[\\/]/, ''), '::', x.name);
