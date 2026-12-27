// R85 · 全量回归对账：读本轮 vitest json + 轮 84 json，逐条比对失败名单。
// 用法：node docs/review/_r85_sum.mjs
import { readFileSync } from 'node:fs';

const load = (p) => {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
};
const summarize = (j) => {
  if (!j) return null;
  const out = { total: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, pending: j.numPendingTests, files: j.numTotalTestSuites };
  const fails = [];
  for (const t of j.testResults ?? []) {
    for (const a of t.assertionResults ?? []) {
      if (a.status === 'failed') fails.push(`${t.name.replace(/.*[\\/]tests[\\/]/, 'tests/')} :: ${a.fullName}`);
    }
  }
  out.fails = fails.sort();
  return out;
};

const after = summarize(load('docs/review/round85-after-vitest.json'));
const before = summarize(load('docs/review/round84-after-vitest.json'));
if (!after) { console.log('NO ROUND85 JSON'); process.exit(1); }
console.log('本轮读数：', JSON.stringify({ ...after, fails: undefined }, null, 0));
console.log('失败条数：', after.fails.length);
console.log('轮 84 失败条数：', before ? before.fails.length : 'n/a');
const bset = new Set(before?.fails ?? []);
const newFails = after.fails.filter((f) => !bset.has(f));
console.log('本轮新增红：', newFails.length);
for (const f of newFails) console.log('  NEW:', f);
console.log('--- 本轮失败名单 ---');
for (const f of after.fails) console.log('  ', f);
