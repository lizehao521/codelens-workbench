// 轮 97 对账：全量 vitest 与基线逐条对账（本轮引入红 = 0 才允许收口）
import { readFileSync } from 'node:fs';

const after = JSON.parse(readFileSync('../docs/review/round97-vitest.json', 'utf8'));
console.log(`after: total=${after.numTotalTests} passed=${after.numPassedTests} failed=${after.numFailedTests} pending=${after.numPendingTests}`);

let before = null;
try {
  before = JSON.parse(readFileSync('../docs/review/round96-after-vitest.json', 'utf8'));
} catch (e) {
  console.log('基线 round96-after-vitest.json 读不到: ' + e.message);
}
if (before) {
  console.log(`before(r96): total=${before.numTotalTests} passed=${before.numPassedTests} failed=${before.numFailedTests} pending=${before.numPendingTests}`);
}

function failedNames(report) {
  const names = [];
  for (const suite of report.testResults || []) {
    for (const t of suite.assertionResults || []) {
      if (t.status === 'failed') names.push(`${suite.name.split('\\').pop()} > ${t.fullName || t.title}`);
    }
  }
  return names.sort();
}

const afterFail = failedNames(after);
console.log('after failed 条数 = ' + afterFail.length);
for (const n of afterFail) console.log('  FAIL ' + n);

if (before) {
  const beforeFail = failedNames(before);
  console.log('before failed 条数 = ' + beforeFail.length);
  const beforeSet = new Set(beforeFail);
  const afterSet = new Set(afterFail);
  const newRed = afterFail.filter((n) => !beforeSet.has(n));
  const goneRed = beforeFail.filter((n) => !afterSet.has(n));
  console.log('本轮引入红 (newRed) = ' + newRed.length);
  for (const n of newRed) console.log('  NEW ' + n);
  console.log('本轮修复红 (goneRed) = ' + goneRed.length);
  for (const n of goneRed) console.log('  GONE ' + n);
}
