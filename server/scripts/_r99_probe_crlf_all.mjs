// 轮 99 探针：R5 红根因面 —— CRLF 命中清单（D2 记录 × 检查器读入）
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TAGS = ['v2.88.1', 'v2.88.2', 'v2.88.3', 'v2.88.4', 'v2.88.5', 'v2.88.6', 'v2.88.7'];

for (const tag of TAGS) {
  const p = path.join(ROOT, 'docs/review/d2', `${tag}.md`);
  const text = readFileSync(p, 'utf8');
  const cr = (text.match(/\r/g) ?? []).length;
  const lf = (text.match(/\n/g) ?? []).length;
  const line = text.split('\n').find((l) => /^#{2,3}\s/.test(l));
  console.log(`${tag}: bytes=${text.length} CR=${cr} LF=${lf} crlf=${cr > 0 && cr === lf} heading=${JSON.stringify(line?.slice(0, 40))}`);
}
