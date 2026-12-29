/** R127 清理：删掉一次性 stdout 排查脚本与中间读数，保留正式交付物。 */
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const ROOT = process.cwd();
const DEL = [
  '_r127_io_probe.mjs',
  '_r127_io_probe2.mjs',
  '_r127_inspect.mjs',
  '_r127_vitest_probe.mjs',
  '_r127_p126.mjs',
  '_r127_direct.mjs',
  '_r127_red.json',
  '_r127_red2.json',
  '_r127_green.json',
  '_r127_green2.json',
  '_r127_mut.json',
];
const done = [];
for (const f of DEL) {
  const p = path.join(ROOT, 'docs', 'review', f);
  try {
    rmSync(p, { force: true });
    done.push(f);
  } catch (e) {
    done.push(f + ' ERROR:' + e.message);
  }
}
writeFileSync(path.join(ROOT, 'docs', 'review', '_r127_cleanup_result.txt'), done.join('\n') + '\n', 'utf8');
