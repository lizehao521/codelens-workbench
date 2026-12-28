/** R119：对比两轮测试全名集合，列出新增 / 删除的用例。只读。 */
import { readFileSync } from 'node:fs';

const load = (p) => {
  const j = JSON.parse(readFileSync(p, 'utf8'));
  const all = new Set();
  for (const r of j.testResults ?? []) for (const a of r.assertionResults ?? []) all.add(a.fullName);
  return all;
};
const b = load(process.argv[2]);
const n = load(process.argv[3]);
const added = [...n].filter((x) => !b.has(x));
const removed = [...b].filter((x) => !n.has(x));
console.log(`新增 ${added.length} 条 / 删除 ${removed.length} 条`);
for (const x of added) console.log(`  + ${x}`);
for (const x of removed) console.log(`  - ${x}`);
