/**
 * R90 轮 · 全量 vitest JSON 汇总器。
 * 用法（cwd=server）：node scripts/_r90_sum.mjs ../docs/review/round90-before-vitest.json
 * 作用：读 vitest --reporter=json 的产出，打出「总数 / 失败 / 通过 / pending / 失败用例名单」。
 * 为什么需要：全量 vitest 本轮有既有红（基线豁免），需要逐条同名同序比对「本轮引入红 = 0」。
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/_r90_sum.mjs <vitest-json>');
  process.exit(2);
}
const raw = JSON.parse(readFileSync(file, 'utf8'));
const failed = [];
for (const suite of raw.testResults ?? []) {
  for (const t of suite.assertionResults ?? []) {
    if (t.status === 'failed') failed.push(`${suite.name.replace(/\\/g, '/').split('server/').pop()}::${t.fullName}`);
  }
}
console.log(
  `numTotalTestSuites=${raw.numTotalTestSuites} numFailedTestSuites=${raw.numFailedTestSuites} ` +
    `numTotalTests=${raw.numTotalTests} numFailedTests=${raw.numFailedTests} ` +
    `numPassedTests=${raw.numPassedTests} numPendingTests=${raw.numPendingTests}`,
);
console.log('--- FAILED ---');
for (const f of failed) console.log(f);
