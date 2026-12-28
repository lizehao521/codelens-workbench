import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cur = JSON.parse(readFileSync(path.join(ROOT, 'docs/review/round111-full-vitest.json'), 'utf8'));
const base = JSON.parse(readFileSync(path.join(ROOT, 'docs/review/round110-full-vitest.json'), 'utf8'));
const failedOf = (r) =>
  (r.testResults || []).flatMap((f) =>
    (f.assertionResults || []).filter((a) => a.status === 'failed').map((a) => `${path.basename(f.name)} > ${a.fullName || a.title}`),
  );
const curF = failedOf(cur);
const baseF = failedOf(base);
const newRed = curF.filter((x) => !baseF.includes(x));
const summary = {
  round: 111,
  report: 'docs/review/round111-full-vitest.json',
  baseline: 'docs/review/round110-full-vitest.json',
  files: cur.testResults?.length ?? null,
  numTotalTests: cur.numTotalTests,
  numPassedTests: cur.numPassedTests,
  numFailedTests: cur.numFailedTests,
  numPendingTests: cur.numPendingTests,
  baselineCounts: {
    files: base.testResults?.length ?? null,
    numTotalTests: base.numTotalTests,
    numPassedTests: base.numPassedTests,
    numFailedTests: base.numFailedTests,
    numPendingTests: base.numPendingTests,
  },
  delta: {
    tests: cur.numTotalTests - base.numTotalTests,
    passed: cur.numPassedTests - base.numPassedTests,
    failed: cur.numFailedTests - base.numFailedTests,
    pending: cur.numPendingTests - base.numPendingTests,
  },
  introducedRed: newRed.length,
  newRedList: newRed,
  failedIdenticalToBaseline: newRed.length === 0,
  note: `本轮 failed ${curF.length} 条，与轮 110 基线比对新增红 ${newRed.length} 条`,
};
writeFileSync(path.join(ROOT, 'docs/review/round111-full-vitest-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
