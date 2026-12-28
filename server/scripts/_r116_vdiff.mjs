/**
 * 轮 116 · vitest 基线 ↔ 本轮 失败名单逐条比对（只读）。
 * 用法：node scripts/_r116_vdiff.mjs <基线 summary> <本轮 summary> <输出 json>
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [, , basePath, curPath, outPath] = process.argv;
if (!basePath || !curPath || !outPath) {
  console.error('用法: node scripts/_r116_vdiff.mjs <base-summary> <cur-summary> <out.json>');
  process.exit(2);
}
const base = JSON.parse(readFileSync(basePath, 'utf8'));
const cur = JSON.parse(readFileSync(curPath, 'utf8'));
const key = (t) => `${t.file} :: ${t.title}`;
const baseSet = new Set((base.failedTests || []).map(key));
const curSet = new Set((cur.failedTests || []).map(key));

const introduced = [...curSet].filter((k) => !baseSet.has(k));
const fixed = [...baseSet].filter((k) => !curSet.has(k));

const out = {
  base: { total: base.numTotalTests, passed: base.numPassedTests, failed: base.numFailedTests, pending: base.numPendingTests },
  cur: { total: cur.numTotalTests, passed: cur.numPassedTests, failed: cur.numFailedTests, pending: cur.numPendingTests },
  baseFailed: baseSet.size,
  curFailed: curSet.size,
  introduced,
  introducedCount: introduced.length,
  fixed,
  fixedCount: fixed.length,
};
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  baseTotal: out.base.total, curTotal: out.cur.total,
  baseFailed: out.base.failed, curFailed: out.cur.failed,
  introducedCount: out.introducedCount, fixedCount: out.fixedCount,
  introduced,
}, null, 1));
