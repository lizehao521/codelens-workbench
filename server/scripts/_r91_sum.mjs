/** R91 对账脚本：统计 vitest JSON 报告的总数 / 失败清单 / 与基线逐条对比。 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const raw = JSON.parse(readFileSync(file, 'utf8'));
const total = raw.numTotalTests ?? 0;
const passed = raw.numPassedTests ?? 0;
const failed = raw.numFailedTests ?? 0;
const pending = raw.numPendingTests ?? 0;

const failedNames = [];
for (const suite of raw.testResults ?? []) {
  for (const a of suite.assertionResults ?? []) {
    if (a.status === 'failed') {
      failedNames.push(`${suite.name.split(/[\\/]/).pop()} :: ${a.fullName}`);
    }
  }
}

console.log(JSON.stringify({ total, passed, failed, pending }, null, 0));
console.log('--- failed list ---');
for (const n of failedNames) console.log(n);

const baselineFile = process.argv[3];
if (baselineFile) {
  const base = JSON.parse(readFileSync(baselineFile, 'utf8'));
  const baseFailed = new Set();
  for (const suite of base.testResults ?? []) {
    for (const a of suite.assertionResults ?? []) {
      if (a.status === 'failed') baseFailed.add(`${suite.name.split(/[\\/]/).pop()} :: ${a.fullName}`);
    }
  }
  const nowFailed = new Set(failedNames);
  const introduced = [...nowFailed].filter((n) => !baseFailed.has(n));
  const fixed = [...baseFailed].filter((n) => !nowFailed.has(n));
  console.log('--- diff ---');
  console.log('baseline failed:', baseFailed.size, 'now failed:', nowFailed.size);
  console.log('introduced (NEW RED):', introduced.length);
  for (const n of introduced) console.log('  +', n);
  console.log('fixed:', fixed.length);
  for (const n of fixed) console.log('  -', n);
}
