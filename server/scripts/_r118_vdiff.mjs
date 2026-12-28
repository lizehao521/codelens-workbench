/**
 * R118 vitest 差异：本轮（round118）vs 基线（round117）失败清单。
 * 用法：node scripts/_r118_vdiff.mjs <baseline-summary.json> <current-summary.json>
 * 输出：introducedCount（本轮新红）/ fixedCount（本轮修好）/ deltaFailed
 */
import { readFileSync } from 'node:fs';

const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const cur = JSON.parse(readFileSync(process.argv[3], 'utf8'));

const key = (f) => `${f.file}::${f.name}`;
const baseKeys = new Set((base.failed ?? []).map(key));
const curKeys = new Set((cur.failed ?? []).map(key));

const introduced = [...curKeys].filter((k) => !baseKeys.has(k));
const fixed = [...baseKeys].filter((k) => !curKeys.has(k));

console.log(
  JSON.stringify(
    {
      baselineFailed: base.numFailedTests ?? (base.failed ?? []).length,
      currentFailed: cur.numFailedTests ?? (cur.failed ?? []).length,
      introducedCount: introduced.length,
      fixedCount: fixed.length,
      deltaFailed: (cur.numFailedTests ?? 0) - (base.numFailedTests ?? 0),
      introduced,
      fixed,
    },
    null,
    2,
  ),
);
