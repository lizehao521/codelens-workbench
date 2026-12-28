/**
 * 轮 114：把本轮 vitest 失败名单与轮 113 基线逐条比对（判「引入红 = 0」）。
 * 运行：node server/scripts/_r114_vdiff.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function failuresOf(file) {
  const report = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  const out = [];
  for (const f of report.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'failed') {
        out.push(`${path.relative(ROOT, f.name).replace(/\\/g, '/')} :: ${a.fullName ?? a.title}`);
      }
    }
  }
  return out;
}

const base = failuresOf('docs/review/round113-vitest.json');
const now = failuresOf('docs/review/round114-vitest.json');

const baseSet = new Set(base);
const nowSet = new Set(now);

const introduced = now.filter((t) => !baseSet.has(t));
const fixed = base.filter((t) => !nowSet.has(t));

const out = {
  baselineFailed: base.length,
  nowFailed: now.length,
  introducedCount: introduced.length,
  fixedCount: fixed.length,
  introduced,
  fixed,
};
writeFileSync(path.join(ROOT, 'docs/review/round114-vitest-diff.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(out, null, 1));
