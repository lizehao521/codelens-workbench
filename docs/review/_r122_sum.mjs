import fs from 'node:fs';
const p = 'server/docs/review/_r122_full_vitest.json';
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
console.log('numTotalTestSuites', j.numTotalTestSuites);
console.log('numFailedTestSuites', j.numFailedTestSuites);
console.log('numTotalTests', j.numTotalTests);
console.log('numPassedTests', j.numPassedTests);
console.log('numFailedTests', j.numFailedTests);
console.log('numPendingTests', j.numPendingTests);
console.log('success', j.success);
const failedFiles = (j.testResults || []).filter(r => r.status === 'failed').map(r => r.name.replace(/.*codelens-workbench./, ''));
console.log('failedFiles', failedFiles.length);
for (const f of failedFiles) console.log('  F', f);
const failedTests = [];
for (const r of j.testResults || []) {
  for (const a of r.assertionResults || []) {
    if (a.status === 'failed') failedTests.push((r.name.replace(/.*codelens-workbench./, '')) + ' > ' + a.fullName);
  }
}
console.log('failedTests', failedTests.length);
for (const t of failedTests.slice(0, 60)) console.log('  T', t);
