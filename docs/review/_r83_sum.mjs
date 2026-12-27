import { readFileSync } from 'node:fs';

const path = process.argv[2];
const report = JSON.parse(readFileSync(path, 'utf8'));
const failed = report.testResults.filter((s) => s.status !== 'passed');
console.log('numTotalTestSuites', report.numTotalTestSuites);
console.log('numFailedTestSuites', report.numFailedTestSuites);
console.log('numTotalTests', report.numTotalTests);
console.log('numFailedTests', report.numFailedTests);
console.log('numPassedTests', report.numPassedTests);
console.log('numPendingTests', report.numPendingTests);
console.log('--- failed files ---');
for (const s of failed) {
  console.log(s.name.replace(/\\/g, '/'));
  for (const a of s.assertionResults || []) {
    if (a.status !== 'passed') {
      console.log('  [' + a.status + '] ' + a.fullName);
      const m = (a.failureMessages || []).join(' ').replace(/\s+/g, ' ');
      console.log('    ' + m.slice(0, 400));
    }
  }
  if (s.message) console.log('  suite-message: ' + String(s.message).replace(/\s+/g, ' ').slice(0, 400));
}
