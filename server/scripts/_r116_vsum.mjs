/**
 * 轮 116 · vitest JSON 汇总（只读）：把 vitest --reporter=json 的产出压成读数。
 * 用法：node scripts/_r116_vsum.mjs <json 路径>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('用法: node scripts/_r116_vsum.mjs <vitest-json>');
  process.exit(2);
}
const j = JSON.parse(readFileSync(target, 'utf8'));
const files = j.testResults || [];
const failedTests = [];
for (const f of files) {
  for (const a of f.assertionResults || []) {
    if (a.status === 'failed') {
      failedTests.push({ file: path.basename(f.name || ''), title: a.fullName || a.title });
    }
  }
}
const summary = {
  numTotalTests: j.numTotalTests,
  numPassedTests: j.numPassedTests,
  numFailedTests: j.numFailedTests,
  numPendingTests: j.numPendingTests,
  numTotalTestSuites: j.numTotalTestSuites,
  failedTests,
};
const out = target.replace(/\.json$/, '-summary.json');
writeFileSync(out, JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  total: summary.numTotalTests,
  passed: summary.numPassedTests,
  failed: summary.numFailedTests,
  pending: summary.numPendingTests,
  suites: summary.numTotalTestSuites,
  failedTitles: failedTests.map((t) => `${t.file} :: ${t.title}`),
}, null, 1));
console.log(`摘要已写: ${out}`);
