// 轮 86 全量回归汇总：对账 before/after 的既有红名单，判「本轮引入红」
import { readFileSync } from 'node:fs';

const [afterPath, beforePath] = process.argv.slice(2);
const load = (p) => JSON.parse(readFileSync(p, 'utf8'));

const after = load(afterPath);
const failed = [];
for (const suite of after.testResults ?? []) {
  for (const a of suite.assertionResults ?? []) {
    if (a.status === 'failed') failed.push(`${suite.name.replace(/\\/g, '/')} :: ${a.fullName}`);
  }
}

const num = after.numTotalTests ?? 0;
const pass = after.numPassedTests ?? 0;
const fail = after.numFailedTests ?? 0;
const pending = after.numPendingTests ?? 0;

console.log(`total=${num} passed=${pass} failed=${fail} pending=${pending} files=${(after.testResults ?? []).length}`);
console.log(`-- 失败名单（${failed.length} 条）`);
for (const f of failed) console.log(`  ${f}`);

if (beforePath) {
  const before = load(beforePath);
  const beforeFailed = new Set();
  for (const suite of before.testResults ?? []) {
    for (const a of suite.assertionResults ?? []) {
      if (a.status === 'failed') beforeFailed.add(`${suite.name.replace(/\\/g, '/')} :: ${a.fullName}`);
    }
  }
  const introduced = failed.filter((f) => !beforeFailed.has(f));
  const fixed = [...beforeFailed].filter((f) => !failed.includes(f));
  console.log(`-- 轮前既有红: ${beforeFailed.size} 条`);
  console.log(`-- 本轮引入红: ${introduced.length} 条`);
  for (const f of introduced) console.log(`  NEW: ${f}`);
  console.log(`-- 本轮消除红: ${fixed.length} 条`);
  for (const f of fixed) console.log(`  FIXED: ${f}`);
}
