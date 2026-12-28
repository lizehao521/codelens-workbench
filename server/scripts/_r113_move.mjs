/** 轮 113：把 vitest json 与汇总从 server/docs/review/ 归位到仓库根 docs/review/（精确路径）。 */
import { existsSync, renameSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const moves = [
  ['server/docs/review/round113-vitest.json', 'docs/review/round113-vitest.json'],
  ['docs/review/round113-vitest-summary.json', 'docs/review/round113-vitest-summary.json'],
];
for (const [from, to] of moves) {
  const a = resolve(ROOT, from);
  const b = resolve(ROOT, to);
  if (!existsSync(a)) { console.log('skip (missing)', from); continue; }
  mkdirSync(dirname(b), { recursive: true });
  renameSync(a, b);
  console.log('moved', from, '->', to);
}
// 只清理本轮误建的 server/docs/review 空目录（server/docs 本身有 judge-criteria.md，绝不能删）
for (const d of ['server/docs/review']) {
  const p = resolve(ROOT, d);
  try { if (existsSync(p)) rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
}
console.log('done');
