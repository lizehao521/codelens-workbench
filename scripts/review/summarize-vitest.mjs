#!/usr/bin/env node
/**
 * vitest JSON 报告计数汇总（只读）。
 * 用法：node scripts/review/summarize-vitest.mjs <report.json>
 * 输出一行机器可读 JSON：{ files, suites{...}, tests{...} }
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/review/summarize-vitest.mjs <vitest-report.json>');
  process.exit(2);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const files = Array.isArray(report.testResults) ? report.testResults.length : 0;
let total = 0;
let passed = 0;
let failed = 0;
let pending = 0;
for (const r of report.testResults ?? []) {
  for (const a of r.assertionResults ?? []) {
    total += 1;
    if (a.status === 'passed') passed += 1;
    else if (a.status === 'failed') failed += 1;
    else if (a.status === 'pending' || a.status === 'skipped' || a.status === 'todo') pending += 1;
  }
}
// 顶层汇总字段（vitest JSON reporter 提供；缺省时退化为按文件计数）
const suites = {
  total: report.numTotalTestSuites ?? files,
  passed: report.numPassedTestSuites ?? files,
  failed: report.numFailedTestSuites ?? 0,
};
console.log(
  JSON.stringify({
    files,
    suites,
    tests: {
      total: report.numTotalTests ?? total,
      passed: report.numPassedTests ?? passed,
      failed: report.numFailedTests ?? failed,
      pending: report.numPendingTests ?? pending,
    },
    success: report.success === true,
  }),
);
