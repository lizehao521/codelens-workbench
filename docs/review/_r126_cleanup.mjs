/** R126 清理：删掉本轮漂移进来的冗余判据文件（保留 r124-probe-tighten-reason.test.ts 一套）。 */
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const REDUNDANT = path.join(ROOT, 'server', 'tests', 'dogfood-probe-tighten-contract.test.ts');
const KEPT = path.join(ROOT, 'server', 'tests', 'r124-probe-tighten-reason.test.ts');

if (existsSync(REDUNDANT)) {
  rmSync(REDUNDANT);
  console.log(`已删除冗余判据：${REDUNDANT}`);
} else {
  console.log('冗余判据不存在（已清理）');
}
console.log(`保留判据存在：${existsSync(KEPT)}`);
