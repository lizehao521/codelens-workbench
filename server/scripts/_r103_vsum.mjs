import fs from 'node:fs';
const p = process.argv[2];
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
const failed = [];
let passed = 0, total = 0;
for (const f of j.testResults ?? []) {
  total++;
  for (const a of f.assertionResults ?? []) {
    if (a.status === 'passed') passed++;
    if (a.status === 'failed') failed.push(`${f.name.replace(/.*[\\/]server[\\/]/, '')} :: ${a.fullName || a.title}`);
  }
}
console.log(`files=${total} passed=${passed} failed=${failed.length}`);
for (const x of failed) console.log('FAIL:', x);
