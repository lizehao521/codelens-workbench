// 轮 89 · 全量回归汇总 + 与轮 88 基线逐条对账
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const R = (p) => JSON.parse(fs.readFileSync(path.join(repo, p), 'utf8'));

const after = R('docs/review/round89-after-vitest.json');
const before = R('docs/review/round88-after-vitest.json');

const failedNames = (j) => {
  const out = [];
  for (const tr of j.testResults ?? []) {
    for (const a of tr.assertionResults ?? []) {
      if (a.status === 'failed') out.push((tr.name ?? '').replace(repo.replace(/\\/g, '/'), '') + ' :: ' + a.fullName);
    }
  }
  return out;
};

const a = failedNames(after);
const b = failedNames(before);

const setB = new Set(b);
const added = a.filter((x) => !setB.has(x));
const setA = new Set(a);
const fixed = b.filter((x) => !setA.has(x));

console.log('轮 88 基线：total=' + before.numTotalTests + ' passed=' + before.numPassedTests +
  ' failed=' + before.numFailedTests + ' pending=' + before.numPendingTests);
console.log('轮 89 读数：total=' + after.numTotalTests + ' passed=' + after.numPassedTests +
  ' failed=' + after.numFailedTests + ' pending=' + after.numPendingTests);
console.log('');
console.log('新增失败（本轮引入红）=' + added.length);
for (const x of added) console.log('  + ' + x);
console.log('已修复 =' + fixed.length);
for (const x of fixed) console.log('  - ' + x);
console.log('');
console.log('既有红名单条数 =' + a.length + '（与基线同名同序：' + (added.length === 0 ? '是' : '否') + '）');
console.log('用例净变化 = ' + (after.numTotalTests - before.numTotalTests));
