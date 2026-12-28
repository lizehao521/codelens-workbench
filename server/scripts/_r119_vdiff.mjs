/**
 * R119：全量 vitest 结果 vs 上轮基线 的失败差异（引入红 / 已修）。
 *
 * 用法：node scripts/_r119_vdiff.mjs <基线 json> <本轮 json>
 * 口径：按「测试全名」比对失败集合；introduced = 本轮有、基线没有（= 本轮引入的红）。
 */
import { readFileSync } from 'node:fs';

const [, , basePath, nowPath] = process.argv;
if (!basePath || !nowPath) {
  console.error('用法: node scripts/_r119_vdiff.mjs <base.json> <now.json>');
  process.exit(2);
}

const load = (p) => {
  const j = JSON.parse(readFileSync(p, 'utf8'));
  const failed = new Set();
  for (const r of j.testResults ?? []) {
    for (const a of r.assertionResults ?? []) {
      if (a.status === 'failed') failed.add(a.fullName);
    }
  }
  return { failed, total: j.numTotalTests, passed: j.numPassedTests, failedCount: j.numFailedTests, pending: j.numPendingTests };
};

const b = load(basePath);
const n = load(nowPath);

const introduced = [...n.failed].filter((x) => !b.failed.has(x));
const fixed = [...b.failed].filter((x) => !n.failed.has(x));

console.log(`基线：总 ${b.total} / 通过 ${b.passed} / 失败 ${b.failedCount} / 跳过 ${b.pending}`);
console.log(`本轮：总 ${n.total} / 通过 ${n.passed} / 失败 ${n.failedCount} / 跳过 ${n.pending}`);
console.log(`测试数差：${n.total - b.total}（+ = 本轮新增判据）`);
console.log(`introducedCount=${introduced.length} / fixedCount=${fixed.length} / deltaFailed=${n.failedCount - b.failedCount}`);
if (introduced.length) {
  console.log('\n== 本轮引入的红（必须处理）==');
  for (const x of introduced) console.log(`  + ${x}`);
}
if (fixed.length) {
  console.log('\n== 本轮修好的红 ==');
  for (const x of fixed) console.log(`  - ${x}`);
}
process.exit(introduced.length > 0 ? 1 : 0);
