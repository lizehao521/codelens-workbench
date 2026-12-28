// _r108_mksummary.mjs — 从全量 vitest JSON 生成精简摘要（只读入参 + 写摘要小文件）
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const from = 'docs/review/round108-full-vitest.json';
const to = 'docs/review/round108-full-vitest-summary.json';
const j = JSON.parse(readFileSync(from, 'utf8'));
const failed = [];
for (const s of j.testResults || []) {
  for (const a of s.assertionResults || []) {
    if (a.status === 'failed') failed.push(`${path.basename(s.name)} :: ${a.fullName}`);
  }
}
const out = {
  schema: 'codelens-vitest-summary/v1',
  numTotalTests: j.numTotalTests,
  numPassedTests: j.numPassedTests,
  numFailedTests: j.numFailedTests,
  numPendingTests: j.numPendingTests,
  numTotalTestSuites: j.numTotalTestSuites,
  numFailedTestSuites: j.numFailedTestSuites,
  failed,
};
writeFileSync(to, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ to, numTotalTests: out.numTotalTests, numFailedTests: out.numFailedTests, failed: failed.length }));
