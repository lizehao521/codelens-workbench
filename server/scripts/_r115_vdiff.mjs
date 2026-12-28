/**
 * 轮 115 · 失败名单 diff（基线 vs 本轮）：逐条比对，判「引入红」。
 * 用法：node scripts/_r115_vdiff.mjs（cwd=server）
 *   → 读 docs/review/round115-baseline-vitest-summary.json 与 round115-vitest-summary.json
 *   → 打印 introducedCount / fixedCount，并写 round115-vitest-diff.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const basePath = path.join(ROOT, 'docs', 'review', 'round115-baseline-vitest-summary.json');
const curPath = path.join(ROOT, 'docs', 'review', 'round115-vitest-summary.json');

const key = (f) => `${f.file}::${f.name}`;

const base = JSON.parse(readFileSync(basePath, 'utf8'));
const cur = JSON.parse(readFileSync(curPath, 'utf8'));

const baseSet = new Set((base.failed ?? []).map(key));
const curSet = new Set((cur.failed ?? []).map(key));

const introduced = [...curSet].filter((k) => !baseSet.has(k));
const fixed = [...baseSet].filter((k) => !curSet.has(k));

const out = {
  baseline: { total: base.counts.total, passed: base.counts.passed, failed: base.counts.failed, pending: base.counts.pending },
  current: { total: cur.counts.total, passed: cur.counts.passed, failed: cur.counts.failed, pending: cur.counts.pending },
  introducedCount: introduced.length,
  fixedCount: fixed.length,
  introduced,
  fixed,
  verdict: introduced.length === 0 ? 'PASS（引入红 0，基线豁免）' : 'FAIL（本轮引入红）',
};

const outPath = path.join(ROOT, 'docs', 'review', 'round115-vitest-diff.json');
writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(out, null, 2));
console.log('diff →', outPath);
process.exit(introduced.length === 0 ? 0 : 1);
