#!/usr/bin/env node
/**
 * 轮 95 · 对账：before / after 两份 vitest JSON 逐条比对，判「本轮引入红」。
 *
 * 基线豁免（§5）：既有红名单不阻塞，只判「本轮是否引入新红」。
 * 口径：按 failed 用例的 `文件 > 用例名` 取集合差；同名同序 = 既有红。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const OUT = join(ROOT, 'docs/review');

const read = (name) => JSON.parse(readFileSync(join(OUT, name), 'utf8'));

const summarize = (rep) => {
  let total = 0;
  let passed = 0;
  let failed = 0;
  let pending = 0;
  const failedNames = [];
  for (const f of rep.testResults ?? []) {
    for (const a of f.assertionResults ?? []) {
      total += 1;
      if (a.status === 'passed') passed += 1;
      else if (a.status === 'failed') {
        failed += 1;
        failedNames.push(`${f.name} > ${a.fullName}`);
      } else if (a.status === 'pending' || a.status === 'skipped') pending += 1;
    }
  }
  return { total, passed, failed, pending, failedNames };
};

const before = summarize(read('round94-after-vitest.json'));
const after = summarize(read('round95-after-vitest.json'));

const bset = new Set(before.failedNames);
const aset = new Set(after.failedNames);
const introduced = after.failedNames.filter((n) => !bset.has(n));
const fixed = before.failedNames.filter((n) => !aset.has(n));

const out = {
  before: { total: before.total, passed: before.passed, failed: before.failed, pending: before.pending },
  after: { total: after.total, passed: after.passed, failed: after.failed, pending: after.pending },
  delta: {
    total: after.total - before.total,
    passed: after.passed - before.passed,
    failed: after.failed - before.failed,
    pending: after.pending - before.pending,
  },
  introducedRed: introduced,
  fixedRed: fixed,
  baselineSameNamesSameOrder: introduced.length === 0,
  verdict: introduced.length === 0 ? '引入红 = 0（基线豁免生效）' : `引入红 ${introduced.length} 条 —— 必须修`,
};

writeFileSync(join(OUT, 'round95-reconcile.json'), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(out, null, 2));
