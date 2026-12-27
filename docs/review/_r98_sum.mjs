// 轮 98 汇总：读 vitest JSON，打印总数 / 失败名单（可带标签）
import { readFileSync } from 'node:fs';

const p = process.argv[2];
const label = process.argv[3] ?? '';
const j = JSON.parse(readFileSync(p, 'utf8'));
const failed = [];
for (const f of j.testResults ?? []) {
  for (const a of f.assertionResults ?? []) {
    if (a.status === 'failed') failed.push(`${f.name} :: ${a.fullName}`);
  }
}
console.log(`[${label}] total=${j.numTotalTests} passed=${j.numPassedTests} failed=${j.numFailedTests} pending=${j.numPendingTests}`);
console.log(`--- failed list (${failed.length}) ---`);
for (const f of failed) console.log(f);
