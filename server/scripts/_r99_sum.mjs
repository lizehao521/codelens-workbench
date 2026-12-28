// 轮 99 · vitest JSON 汇总（读数：总数 / passed / failed / pending + 红名单）
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const rep = JSON.parse(readFileSync(file, 'utf8'));
const failed = [];
for (const suite of rep.testResults ?? []) {
  for (const t of suite.assertionResults ?? []) {
    if (t.status === 'failed') failed.push(`${suite.name.split('codelens-workbench')[1] ?? suite.name} :: ${t.fullName}`);
  }
}
console.log('total=' + rep.numTotalTests, 'passed=' + rep.numPassedTests, 'failed=' + rep.numFailedTests, 'pending=' + rep.numPendingTests, 'suites=' + rep.numTotalTestSuites);
console.log('redCount=' + failed.length);
console.log(failed.slice(0, 40).join('\n'));
