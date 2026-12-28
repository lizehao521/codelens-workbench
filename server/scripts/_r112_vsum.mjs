/** 轮 112 汇总：当前 vitest JSON 与上一轮基线比对（同名同序 = 基线豁免）。 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cur = JSON.parse(readFileSync(resolve(ROOT, 'docs/review/round112-scripts-vitest.json'), 'utf8'));
const base = JSON.parse(readFileSync(resolve(ROOT, 'docs/review/round111-scripts-vitest.json'), 'utf8'));

const failedNames = (rep) => {
  const out = [];
  for (const tr of rep.testResults || []) {
    for (const a of tr.assertionResults || []) {
      if (a.status === 'failed') out.push(`${a.fullName}`);
    }
  }
  return out.sort();
};
const curFailed = failedNames(cur);
const baseFailed = failedNames(base);
const added = curFailed.filter((x) => !baseFailed.includes(x));
const removed = baseFailed.filter((x) => !curFailed.includes(x));

const sum = {
  report: 'docs/review/round112-scripts-vitest.json',
  baseline: 'docs/review/round111-scripts-vitest.json',
  tests: { total: cur.numTotalTests, passed: cur.numPassedTests, failed: cur.numFailedTests, pending: cur.numPendingTests },
  baseTests: { total: base.numTotalTests, passed: base.numPassedTests, failed: base.numFailedTests, pending: base.numPendingTests },
  failedNames: curFailed,
  newFailed: added,
  clearedFailed: removed,
  verdict: added.length === 0 ? 'no-new-red' : 'NEW-RED',
};
writeFileSync(resolve(ROOT, 'docs/review/round112-scripts-vitest-summary.json'), JSON.stringify(sum, null, 2) + '\n');
console.log(JSON.stringify(sum, null, 2));
