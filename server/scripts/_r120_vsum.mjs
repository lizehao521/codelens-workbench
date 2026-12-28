import fs from 'node:fs';

const p = process.argv[2];
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
const failed = [];
for (const f of j.testResults ?? []) {
  for (const a of f.assertionResults ?? []) {
    if (a.status === 'failed') failed.push({ file: f.name, title: a.fullName });
  }
}
const byFile = {};
for (const x of failed) {
  const rel = x.file.replace(/\\/g, '/').replace(/^.*\/server\//, '');
  byFile[rel] = (byFile[rel] ?? 0) + 1;
}
console.log(JSON.stringify({
  numTotalTests: j.numTotalTests,
  numPassedTests: j.numPassedTests,
  numFailedTests: j.numFailedTests,
  numPendingTests: j.numPendingTests,
  numTotalTestSuites: j.numTotalTestSuites,
  numFailedTestSuites: j.numFailedTestSuites,
  failedByFile: byFile,
}, null, 1));
