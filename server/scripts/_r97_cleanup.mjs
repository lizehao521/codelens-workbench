// 轮 97 清理：删除本轮一次性探针脚本（保留交付用脚本）
import { unlinkSync, existsSync } from 'node:fs';

const drop = [
  'scripts/_r97_scan.mjs',
  'scripts/_r97_scan2.mjs',
  'scripts/_r97_scan_whitelist.mjs',
  'scripts/_r97_dirty.mjs',
  'scripts/_r97_wl.mjs',
  'scripts/_r97_studio.mjs',
  'scripts/_r97_perm.mjs',
  'scripts/_r97_loopwl.mjs',
  'scripts/_r97_drift.mjs',
  'scripts/_r97_gates.mjs',
  'scripts/_r97_size.mjs',
  'scripts/_r97_ratchet.mjs',
  'scripts/_r97_dist.mjs',
  'scripts/_r97_exports.mjs',
  'scripts/_r97_deadexp.mjs',
];

for (const p of drop) {
  if (existsSync(p)) {
    unlinkSync(p);
    console.log('deleted ' + p);
  }
}
console.log('---清理完成---');
