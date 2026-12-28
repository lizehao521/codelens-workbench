import fs from 'node:fs';

const del = [
  'docs/review/_r124_peek_dogfood.mjs',
  'docs/review/_r124_peek_gateroot.mjs',
  'docs/review/_r124_peek_m2.mjs',
  'docs/review/_r124_scan_baseline.mjs',
  'docs/review/_r124_scan_cwdall.mjs',
  'docs/review/_r124_scan_gate.mjs',
  'docs/review/_r124_scan_repot.mjs',
  'docs/review/_r124_scan_root.mjs',
  'docs/review/_r124_scan_root2.mjs',
  'docs/review/_r124_scan_root3.mjs',
  'docs/review/_r124_scan_rootusage.mjs',
  'docs/review/_r124_scan_tests.mjs',
  'docs/review/_r124_probe_rootgap.mjs',
  'docs/review/_r124_mine.mjs',
  'docs/review/_r124_move.mjs',
  'docs/review/_r124_fails.mjs',
];
for (const f of del) {
  if (fs.existsSync(f)) {
    fs.unlinkSync(f);
    console.log('deleted ' + f);
  }
}
console.log('剩余 _r124_*:');
for (const n of fs.readdirSync('docs/review')) {
  if (n.includes('r124')) console.log('  ' + n);
}
