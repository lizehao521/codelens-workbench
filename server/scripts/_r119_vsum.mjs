/** R119：把 vitest JSON 报告压成摘要（总数 / 失败文件清单）。只读。 */
import { readFileSync } from 'node:fs';

const f = process.argv[2] ?? 'tmp/r119-scoped.json';
const j = JSON.parse(readFileSync(f, 'utf8'));
console.log(`总文件 ${j.numTotalTestSuites} / 通过 ${j.numPassedTestSuites} / 失败 ${j.numFailedTestSuites}`);
console.log(`总用例 ${j.numTotalTests} / 通过 ${j.numPassedTests} / 失败 ${j.numFailedTests} / 跳过 ${j.numPendingTests}`);
const failed = (j.testResults ?? []).filter((r) => r.status === 'failed');
for (const r of failed) {
  const name = r.name.replace(/^.*[\\/]server[\\/]/, '');
  const bad = (r.assertionResults ?? []).filter((a) => a.status === 'failed');
  console.log(`\nFAIL ${name} (${bad.length} 条失败)`);
  for (const a of bad.slice(0, 3)) console.log(`  - ${a.fullName}`);
}
