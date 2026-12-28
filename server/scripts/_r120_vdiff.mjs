import fs from 'node:fs';

const [before, after] = process.argv.slice(2);
const load = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const fails = (j) => {
  const s = new Set();
  for (const f of j.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'failed') s.add(a.fullName);
    }
  }
  return s;
};
const b = fails(load(before));
const a = fails(load(after));
const introduced = [...a].filter((x) => !b.has(x));
const fixed = [...b].filter((x) => !a.has(x));
const jb = load(before);
const ja = load(after);
console.log(JSON.stringify({
  before: { total: jb.numTotalTests, passed: jb.numPassedTests, failed: jb.numFailedTests, pending: jb.numPendingTests },
  after: { total: ja.numTotalTests, passed: ja.numPassedTests, failed: ja.numFailedTests, pending: ja.numPendingTests },
  introducedCount: introduced.length,
  fixedCount: fixed.length,
  deltaFailed: ja.numFailedTests - jb.numFailedTests,
  deltaTotal: ja.numTotalTests - jb.numTotalTests,
  introduced,
  fixed,
}, null, 1));
