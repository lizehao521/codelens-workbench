// 轮 87 对账脚本：把 vitest JSON 报告汇总成「总数 / failed / passed / pending」+ 失败用例名单。
// 用途：红→绿读数 + 本轮引入红对账（同名同序比对）。
// 运行：node docs/review/_r87_sum.mjs docs/review/round87-before-vitest.json
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('用法：node docs/review/_r87_sum.mjs <vitest-json>');
  process.exit(2);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const failed = [];
let passed = 0;
let pending = 0;
for (const suite of report.testResults ?? []) {
  for (const t of suite.assertionResults ?? []) {
    if (t.status === 'failed') failed.push(`${suite.name.split(/[\\/]/).slice(-2).join('/')} :: ${t.fullName}`);
    else if (t.status === 'passed') passed += 1;
    else if (t.status === 'pending' || t.status === 'skipped') pending += 1;
  }
}
console.log(JSON.stringify({
  total: report.numTotalTests,
  passed: report.numPassedTests,
  failed: report.numFailedTests,
  pending: report.numPendingTests,
  suites: report.numTotalTestSuites,
  countedPassed: passed,
  countedPending: pending,
  failedNames: failed.sort(),
}, null, 2));
