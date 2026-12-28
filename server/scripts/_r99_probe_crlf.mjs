// 轮 99 探针：CRLF 假说 —— D2 记录 / 判据脚本的换行面
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const p = path.join(ROOT, 'docs/review/d2/v2.88.4.md');
const buf = readFileSync(p);
const text = buf.toString('utf8');
console.log('bytes=' + buf.length + ' CR=' + (text.match(/\r/g) ?? []).length + ' LF=' + (text.match(/\n/g) ?? []).length);
const lines = text.split('\n');
console.log('line1=' + JSON.stringify(lines[0].slice(0, 80)));
console.log('heading line=' + JSON.stringify(lines.find((l) => l.includes('红队身份'))));
console.log('regex on that line: ' + /^#{2,3}\s*(?:\d+[.、]\s*)?(.+)$/.test(lines.find((l) => l.includes('红队身份'))));
