// 轮 99 对账：改前基线 vs 改后全量，判「本轮引入红」
import { readFileSync } from 'node:fs';

const load = (f) => {
  const rep = JSON.parse(readFileSync(f, 'utf8'));
  const failed = [];
  for (const suite of rep.testResults ?? []) {
    for (const t of suite.assertionResults ?? []) {
      if (t.status === 'failed') failed.push(`${suite.name.split('codelens-workbench')[1] ?? suite.name} :: ${t.fullName}`);
    }
  }
  return { total: rep.numTotalTests, passed: rep.numPassedTests, failed: rep.numFailedTests, pending: rep.numPendingTests, failed };
};

const before = load(process.argv[2]);
const after = load(process.argv[3]);
const newRed = after.failed.filter((f) => !before.failed.includes(f));
const goneRed = before.failed.filter((f) => !after.failed.includes(f));
const sameOrder = JSON.stringify(before.failed) === JSON.stringify(after.failed);

console.log(JSON.stringify({
  before: { total: before.total, passed: before.passed, failed: before.failed, pending: before.pending },
  after: { total: after.total, passed: after.passed, failed: after.failed, pending: after.pending },
  newRed, goneRed, sameOrder,
  delta: { total: after.total - before.total, passed: after.passed - before.passed, failed: after.failed - before.failed },
}, null, 2));
