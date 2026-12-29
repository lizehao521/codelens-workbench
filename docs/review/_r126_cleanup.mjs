/** R126 清理：删掉本轮漂移进来的冗余判据文件（保留 r124-probe-tighten-reason.test.ts 一套）。 */
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// R127-C1（来源 R126-C4）：锚定脚本位置 + --root= 覆盖，不再依赖 cwd。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const ROOT = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const REDUNDANT = path.join(ROOT, 'server', 'tests', 'dogfood-probe-tighten-contract.test.ts');
const KEPT = path.join(ROOT, 'server', 'tests', 'r124-probe-tighten-reason.test.ts');

if (existsSync(REDUNDANT)) {
  rmSync(REDUNDANT);
  console.log(`已删除冗余判据：${REDUNDANT}`);
} else {
  console.log('冗余判据不存在（已清理）');
}
console.log(`保留判据存在：${existsSync(KEPT)}`);
