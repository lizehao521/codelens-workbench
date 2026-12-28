/** _r108_sum.mjs — 汇总本轮 vitest JSON 读数（只读）。用法：node server/scripts/_r108_sum.mjs <json 路径相对仓库根> */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const rel = process.argv[2] || 'docs/review/round108-full-vitest.json';
const j = JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const failed = [];
for (const s of j.testResults || []) {
  for (const a of s.assertionResults || []) {
    if (a.status === 'failed') failed.push(`${path.basename(s.name)} :: ${a.fullName}`);
  }
}
console.log(
  JSON.stringify(
    {
      numTotalTests: j.numTotalTests,
      numPassedTests: j.numPassedTests,
      numFailedTests: j.numFailedTests,
      numPendingTests: j.numPendingTests,
      numTotalTestSuites: j.numTotalTestSuites,
      numFailedTestSuites: j.numFailedTestSuites,
    },
    null,
    2,
  ),
);
console.log(`failed(${failed.length}):`);
for (const x of failed) console.log(`  ${x}`);
