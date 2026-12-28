#!/usr/bin/env node
/** _r109_vsum.mjs —— 汇总 vitest JSON 报告（只读）：总数 / 失败用例名清单。 */
import { readFileSync } from 'node:fs';

const p = process.argv[2];
const j = JSON.parse(readFileSync(p, 'utf8'));
const fails = [];
for (const tr of j.testResults || []) {
  for (const a of tr.assertionResults || []) {
    if (a.status === 'failed') fails.push(`${tr.name.split(/[\\/]/).pop()} :: ${a.fullName}`);
  }
}
console.log(JSON.stringify({
  files: (j.testResults || []).length,
  numTotal: j.numTotalTests,
  numPassed: j.numPassedTests,
  numFailed: j.numFailedTests,
  numPending: j.numPendingTests,
  failedFiles: (j.testResults || []).filter((t) => t.status === 'failed').map((t) => t.name.split(/[\\/]/).pop()),
  fails,
}, null, 2));
