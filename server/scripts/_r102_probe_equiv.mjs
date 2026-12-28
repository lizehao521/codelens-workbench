// 轮 102 · 等价性对照：压缩 cross-review.mjs（删死代码/冗余同步）前后闸门读数必须一致。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');

const a = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-after.json'), 'utf8'));
const b = JSON.parse(readFileSync(join(repo, 'docs', 'review', 'round102-gate-after2.json'), 'utf8'));

const strip = (r) => ({
  total: r.summary.total,
  silenced: r.summary.silenced,
  bySeverity: r.summary.bySeverity,
  byDirection: r.summary.byDirection,
  byRule: Object.fromEntries(Object.entries(r.summary.byRule).map(([k, v]) => [k, v.count])),
  clusters: r.summary.clusters,
  mergedDuplicates: r.summary.mergedDuplicates,
  multiRuleClusters: r.summary.multiRuleClusters,
  filesScanned: r.filesScanned,
  gatePassed: r.gate.passed,
  gateBlocking: r.gate.blockingCount,
  gateRegressions: r.gate.regressions.length,
  silencedCount: r.silencedFindings.length,
});

const sa = strip(a);
const sb = strip(b);
const same = JSON.stringify(sa) === JSON.stringify(sb);

console.log('压缩前:', JSON.stringify(sa));
console.log('压缩后:', JSON.stringify(sb));
console.log(`\n读数一致 = ${same}`);
if (!same) {
  for (const k of Object.keys(sa)) {
    if (JSON.stringify(sa[k]) !== JSON.stringify(sb[k])) console.log(`  差异 ${k}: ${JSON.stringify(sa[k])} → ${JSON.stringify(sb[k])}`);
  }
}
process.exit(same ? 0 : 1);
