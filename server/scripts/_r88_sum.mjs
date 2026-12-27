/**
 * 轮 88 全量 vitest 读数汇总：读 JSON 报告，输出总数 / 通过 / 失败 / 待定 + 失败用例名。
 * 用法：node scripts/_r88_sum.mjs <json 路径>
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.log('用法：node scripts/_r88_sum.mjs <json 路径>');
  process.exit(2);
}
const r = JSON.parse(readFileSync(file, 'utf8'));
const total = r.numTotalTests ?? 0;
const passed = r.numPassedTests ?? 0;
const failed = r.numFailedTests ?? 0;
const pending = r.numPendingTests ?? 0;
console.log('文件数:', r.numTotalTestSuites ?? 0, '| 用例总数:', total, '| 通过:', passed, '| 失败:', failed, '| 待定:', pending);
console.log('success:', r.success);

const names = [];
for (const suite of r.testResults ?? []) {
  for (const t of suite.assertionResults ?? []) {
    if (t.status === 'failed') names.push(`${suite.name} :: ${t.fullName}`);
  }
}
names.sort();
console.log('--- 失败用例（' + names.length + '）---');
for (const n of names) console.log(n);
