/**
 * R119 探针 3：ci.yml 里实际跑到的 npm 脚本 / node 脚本清单。
 * 只读。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
const lines = ci.split('\n');

const runs = lines
  .map((l, i) => ({ i: i + 1, l }))
  .filter(({ l }) => /run:|npm run |node scripts/.test(l));

console.log('== ci.yml 中 run 行（含 npm/node 调用）==');
for (const r of runs) console.log(`${r.i}: ${r.l.trim()}`);

const npmRefs = [...ci.matchAll(/npm run ([a-zA-Z0-9:_-]+)/g)].map((m) => m[1]);
const nodeRefs = [...ci.matchAll(/node (scripts\/[a-zA-Z0-9_./-]+)/g)].map((m) => m[1]);
console.log('\nnpm 脚本被引用:', [...new Set(npmRefs)].sort().join(', '));
console.log('node 脚本被引用:', [...new Set(nodeRefs)].sort().join(', '));
