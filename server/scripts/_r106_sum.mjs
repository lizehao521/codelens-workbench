/** _r106_sum.mjs — 汇总本轮全量 vitest JSON 读数（只读）。 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const f = path.join(root, 'docs', 'review', 'round106-full-vitest-summary.json');
const j = JSON.parse(readFileSync(f, 'utf8'));
const failed = [];
for (const s of j.testResults || []) {
  for (const a of s.assertionResults || []) {
    if (a.status === 'failed') failed.push(`${path.basename(s.name)} :: ${a.fullName}`);
  }
}
console.log(
  JSON.stringify(
    { numTotalTests: j.numTotalTests, numPassedTests: j.numPassedTests, numFailedTests: j.numFailedTests, numPendingTests: j.numPendingTests, numTotalTestSuites: j.numTotalTestSuites, numFailedTestSuites: j.numFailedTestSuites },
    null,
    2,
  ),
);
console.log(`failed(${failed.length}):`);
for (const x of failed) console.log(`  ${x}`);
