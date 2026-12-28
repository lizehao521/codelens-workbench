/** 轮 113 诊断探针：.self-upgrade/backlog.json 结构与可读性（只读）· R113-C1 立项取证。 */
import { statSync, readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const P = resolve(ROOT, '.self-upgrade', 'backlog.json');
const st = statSync(P);
console.log('size', st.size, 'bytes', '(', (st.size / 1024).toFixed(1), 'KB )');
const fd = openSync(P, 'r');
const buf = Buffer.alloc(600);
readSync(fd, buf, 0, 600, 0);
closeSync(fd);
console.log('--- head 600 ---');
console.log(buf.toString('utf8'));
let json = null;
try {
  json = JSON.parse(readFileSync(P, 'utf8'));
  console.log('--- parsed ---');
  console.log('top-level type', Array.isArray(json) ? 'array' : typeof json);
  if (Array.isArray(json)) {
    console.log('length', json.length);
    console.log('item[0] keys', json[0] && typeof json[0] === 'object' ? Object.keys(json[0]) : json[0]);
    console.log('item[0]', JSON.stringify(json[0]).slice(0, 700));
  } else {
    console.log('keys', Object.keys(json).slice(0, 40));
    for (const k of Object.keys(json).slice(0, 12)) {
      const v = json[k];
      const d = Array.isArray(v) ? `array(${v.length})` : typeof v;
      console.log(' ', k, '=', d, JSON.stringify(v).slice(0, 200));
    }
  }
} catch (e) {
  console.log('parse failed:', e instanceof Error ? e.message : String(e));
}
