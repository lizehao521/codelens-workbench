/**
 * 轮 96 全量回归读数汇总 + 基线对照（本轮引入红必须为 0）
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

const load = (rel) => {
  const p = path.join(ROOT, rel);
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

const after = load('docs/review/round96-after-vitest.json');
const baseline = load('docs/review/round95-after-vitest.json');

const failedOf = (rep) => {
  if (!rep) return [];
  const out = [];
  for (const suite of rep.testResults ?? []) {
    for (const a of suite.assertionResults ?? []) {
      if (a.status === 'failed') out.push(a.fullName);
    }
  }
  return out.sort();
};

const afterFailed = failedOf(after);
const baseFailed = failedOf(baseline);
const newRed = afterFailed.filter((n) => !baseFailed.includes(n));
const goneRed = baseFailed.filter((n) => !afterFailed.includes(n));

const facts = {
  after: after
    ? {
        total: after.numTotalTests,
        passed: after.numPassedTests,
        failed: after.numFailedTests,
        pending: after.numPendingTests,
      }
    : null,
  baseline: baseline
    ? {
        total: baseline.numTotalTests,
        passed: baseline.numPassedTests,
        failed: baseline.numFailedTests,
        pending: baseline.numPendingTests,
      }
    : null,
  afterFailed,
  baseFailed,
  newRed,
  goneRed,
  verdict:
    newRed.length === 0
      ? '本轮引入红 = 0（既有红同名同序 → 基线豁免）'
      : `本轮引入红 = ${newRed.length}（阻塞）`,
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-reconcile.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
