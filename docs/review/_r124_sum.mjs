import fs from 'node:fs';

const p = 'server/docs/review/_r124_full_after.json';
if (!fs.existsSync(p)) {
  console.log('NO FILE ' + p);
  process.exit(0);
}
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
console.log('total=' + j.numTotalTests + ' passed=' + j.numPassedTests + ' failed=' + j.numFailedTests + ' pending=' + j.numPendingTests);
console.log('suites=' + j.numTotalTestSuites + ' failedSuites=' + j.numFailedTestSuites);
const bad = [];
for (const r of j.testResults ?? []) {
  const failed = (r.assertionResults ?? []).filter((a) => a.status === 'failed');
  if (failed.length > 0 || r.status === 'failed') {
    bad.push({ file: r.name.split(/[\\/]/).slice(-2).join('/'), n: failed.length, names: failed.map((a) => a.title).slice(0, 3) });
  }
}
for (const b of bad) console.log('FAILFILE ' + b.file + ' (' + b.n + ') :: ' + b.names.join(' | '));
