import { readFileSync, existsSync } from 'node:fs';
const f = process.argv[2];
const j = JSON.parse(readFileSync(f, 'utf8'));
const failed = [];
for (const t of j.testResults || []) {
  for (const a of t.assertionResults || []) {
    if (a.status === 'failed') failed.push(`${a.fullName || a.title}`);
  }
}
console.log('files', j.numTotalTestSuites, 'tests', j.numTotalTests, 'passed', j.numPassedTests, 'failed', j.numFailedTests, 'pending', j.numPendingTests);
console.log('failed names:');
for (const n of failed) console.log('  -', n);
// write compact summary
const out = f.replace('.json', '-summary.json');
import { writeFileSync } from 'node:fs';
writeFileSync(out, JSON.stringify({ files: j.numTotalTestSuites, tests: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, failedNames: failed }, null, 2));
console.log('summary ->', out);
