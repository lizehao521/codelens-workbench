// 轮 98 对账：基线 vs 改后 全量 vitest 失败名单 diff（引入红 / 消失红）
import { readFileSync, writeFileSync } from 'node:fs';

const base = JSON.parse(readFileSync('../docs/review/round98-base-vitest.json', 'utf8'));
const after = JSON.parse(readFileSync('../docs/review/round98-after-vitest.json', 'utf8'));

const list = (j) => {
  const out = [];
  for (const f of j.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'failed') out.push(`${f.name} :: ${a.fullName}`);
    }
  }
  return out;
};

const b = list(base);
const a = list(after);
const newRed = a.filter((x) => !b.includes(x));
const goneRed = b.filter((x) => !a.includes(x));

const summary = {
  base: { total: base.numTotalTests, passed: base.numPassedTests, failed: base.numFailedTests, pending: base.numPendingTests },
  after: { total: after.numTotalTests, passed: after.numPassedTests, failed: after.numFailedTests, pending: after.numPendingTests },
  newRed,
  goneRed,
  sameOrder: JSON.stringify(a) === JSON.stringify(b),
};
writeFileSync('../docs/review/round98-reconcile.json', JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(summary, null, 2));
