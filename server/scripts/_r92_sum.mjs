import fs from 'node:fs';

const f = process.argv[2];
const j = JSON.parse(fs.readFileSync(f, 'utf8'));
const fails = [];
for (const r of j.testResults ?? []) {
  for (const a of r.assertionResults ?? []) {
    if (a.status === 'failed') fails.push((a.ancestorTitles ?? []).concat(a.title).join(' > '));
  }
}
console.log('files', j.numTotalTestSuites, 'tests', j.numTotalTests, 'passed', j.numPassedTests,
  'failed', j.numFailedTests, 'pending', j.numPendingTests, 'success', j.success);
console.log('FAILS ' + fails.length);
for (const t of fails) console.log(' - ' + t);
