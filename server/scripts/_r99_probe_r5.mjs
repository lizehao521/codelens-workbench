// 轮 99 探针：check:review-independence R5 失败面 —— D2 记录四件套缺项
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TAGS = ['v2.88.1', 'v2.88.2', 'v2.88.3', 'v2.88.4', 'v2.88.5', 'v2.88.6', 'v2.88.7'];

const headings = (doc) => {
  const out = new Map();
  const lines = doc.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.exec(lines[i]);
    if (!m) continue;
    const body = [];
    for (let j = i + 1; j < lines.length && !/^#{2,3}\s/.test(lines[j]); j += 1) body.push(lines[j]);
    out.set(m[1].trim(), body.join('\n'));
  }
  return out;
};
const scoreOf = (body) => {
  const num = /分数\s*[:：]\s*(\d+(?:\.\d+)?)/.exec(body ?? '');
  if (num) return { kind: 'num', value: Number(num[1]) };
  const none = /未评分\s*[（(]\s*([^）)]{10,})\s*[）)]/.exec(body ?? '');
  if (none) return { kind: 'none', value: none[1].trim() };
  return null;
};

for (const tag of TAGS) {
  const rel = path.join('docs/review/d2', `${tag}.md`);
  const abs = path.join(ROOT, rel);
  if (!existsSync(abs)) { console.log(`${tag}: MISSING ${rel}`); continue; }
  const doc = readFileSync(abs, 'utf8');
  const sec = headings(doc);
  const find = (re) => [...sec.entries()].find(([h]) => re.test(h))?.[1] ?? '';
  const redId = find(/红队身份/);
  const redConcl = find(/红队结论/);
  const blueConcl = find(/蓝军结论/);
  const verdict = find(/裁决/);
  const problems = [];
  if (!/独立实例/.test(redId) || !/非生产者/.test(redId)) problems.push('红队身份');
  if (!scoreOf(redConcl)) problems.push('红队分数');
  if (!scoreOf(blueConcl)) problems.push('蓝军分数');
  if (!/[修改]|不改/.test(verdict)) problems.push('裁决处置');
  if (!/理由/.test(verdict)) problems.push('裁决理由');
  console.log(`${tag}: ${problems.length ? 'FAIL ' + problems.join(',') : 'OK'}`);
  if (problems.includes('红队分数')) console.log('   红队结论 head: ' + redConcl.slice(0, 160).replace(/\n/g, ' / '));
  if (problems.includes('蓝军分数')) console.log('   蓝军结论 head: ' + blueConcl.slice(0, 160).replace(/\n/g, ' / '));
  if (problems.includes('红队身份')) console.log('   红队身份 head: ' + redId.slice(0, 160).replace(/\n/g, ' / '));
  if (problems.includes('裁决处置') || problems.includes('裁决理由')) console.log('   裁决 head: ' + verdict.slice(0, 200).replace(/\n/g, ' / '));
}
