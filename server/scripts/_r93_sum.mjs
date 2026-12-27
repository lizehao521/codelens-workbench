import { readFileSync } from 'node:fs';

const file = process.argv[2];
const j = JSON.parse(readFileSync(file, 'utf8'));
const failed = [];
for (const r of j.testResults ?? []) {
  for (const a of r.assertionResults ?? []) {
    if (a.status === 'failed') failed.push(`${r.name.replace(/\\/g, '/').split('/server/').pop()} :: ${a.fullName}`);
  }
}
const pending = (j.testResults ?? []).reduce(
  (n, r) => n + (r.assertionResults ?? []).filter((a) => a.status === 'pending').length,
  0,
);
console.log(JSON.stringify({
  file,
  total: j.numTotalTests,
  passed: j.numPassedTests,
  failed: j.numFailedTests,
  pending,
  failedList: failed.sort(),
}, null, 1));
