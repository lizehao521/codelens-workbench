/**
 * R94 · 对账：基线 vs 本轮的全量回归读数逐条比对，判「引入红」。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (name) => JSON.parse(readFileSync(join(ROOT, 'docs', 'review', name), 'utf8'));

const before = read('round94-before-summary.json');
const after = read('round94-after-summary.json');

const key = (f) => `${f.file}::${f.name}`;
const beforeSet = new Set(before.failed.map(key));
const afterSet = new Set(after.failed.map(key));

const introduced = after.failed.filter((f) => !beforeSet.has(key(f)));
const fixed = before.failed.filter((f) => !afterSet.has(key(f)));

const report = {
  before: {
    total: before.numTotalTests,
    passed: before.numPassedTests,
    failed: before.numFailedTests,
    pending: before.numPendingTests,
  },
  after: {
    total: after.numTotalTests,
    passed: after.numPassedTests,
    failed: after.numFailedTests,
    pending: after.numPendingTests,
  },
  delta: {
    total: after.numTotalTests - before.numTotalTests,
    passed: after.numPassedTests - before.numPassedTests,
    failed: after.numFailedTests - before.numFailedTests,
    pending: after.numPendingTests - before.numPendingTests,
  },
  introducedRed: introduced.map(key),
  fixedRed: fixed.map(key),
  baselineSameNamesSameOrder:
    before.failed.length === after.failed.length &&
    before.failed.every((f, i) => key(f) === key(after.failed[i])),
  verdict: introduced.length === 0 ? '引入红 = 0（基线豁免生效）' : `引入红 = ${introduced.length}（阻塞）`,
};

import { writeFileSync as writeOut } from 'node:fs';
writeOut(join(ROOT, 'docs', 'review', 'round94-reconcile.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));
