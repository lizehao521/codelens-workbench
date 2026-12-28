// 轮 99 探针：D2 记录标题面 —— 查编号式标题 vs 检查器正则
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TAGS = ['v2.88.1', 'v2.88.2', 'v2.88.3', 'v2.88.4', 'v2.88.5', 'v2.88.6', 'v2.88.7'];

for (const tag of TAGS) {
  const doc = readFileSync(path.join(ROOT, 'docs/review/d2', `${tag}.md`), 'utf8');
  const heads = doc.split('\n').filter((l) => /^#{1,4}\s/.test(l));
  console.log('== ' + tag);
  for (const h of heads) console.log('   ' + h);
}
