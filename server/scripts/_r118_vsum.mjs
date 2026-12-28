/**
 * R118 vitest 读数汇总：从 --reporter=json 产出里提取计数与失败清单。
 * 用法：node scripts/_r118_vsum.mjs <json> <out-summary>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
const outPath = process.argv[3];
const data = JSON.parse(readFileSync(src, 'utf8'));

const summary = {
  numTotalTests: data.numTotalTests ?? 0,
  numPassedTests: data.numPassedTests ?? 0,
  numFailedTests: data.numFailedTests ?? 0,
  numPendingTests: data.numPendingTests ?? 0,
  numTotalTestSuites: data.numTotalTestSuites ?? 0,
  numPassedTestSuites: data.numPassedTestSuites ?? 0,
  numFailedTestSuites: data.numFailedTestSuites ?? 0,
  failed: [],
};

for (const suite of data.testResults ?? []) {
  for (const t of suite.assertionResults ?? []) {
    if (t.status === 'failed') {
      summary.failed.push({
        file: String(suite.name ?? '').replace(/\\/g, '/').split('/server/').pop() ?? '',
        name: t.fullName ?? t.title ?? '',
      });
    }
  }
}

writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(
  JSON.stringify(
    {
      total: summary.numTotalTests,
      passed: summary.numPassedTests,
      failed: summary.numFailedTests,
      pending: summary.numPendingTests,
      failedFiles: [...new Set(summary.failed.map((f) => f.file))].sort(),
    },
    null,
    2,
  ),
);
