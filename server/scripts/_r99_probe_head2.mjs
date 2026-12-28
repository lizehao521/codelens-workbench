// 轮 99 探针：精确复现检查器的 headings() 与 scoreOf() 在 v2.88.4 上的行为
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const doc = readFileSync(path.join(ROOT, 'docs/review/d2/v2.88.4.md'), 'utf8');
console.log('--- first 1200 chars ---');
console.log(doc.slice(0, 1200));
console.log('--- headings map ---');
const headings = (d) => {
  const out = new Map();
  const lines = d.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.exec(lines[i]);
    if (!m) continue;
    const body = [];
    for (let j = i + 1; j < lines.length && !/^#{2,3}\s/.test(lines[j]); j += 1) body.push(lines[j]);
    out.set(m[1].trim(), body.join('\n'));
  }
  return out;
};
for (const [k, v] of headings(doc)) console.log(`[${k}] len=${v.length} :: ${v.slice(0, 120).replace(/\n/g, ' / ')}`);
