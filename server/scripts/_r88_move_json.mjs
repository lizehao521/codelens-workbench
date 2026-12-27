/**
 * 轮 88：把 vitest JSON 报告从白名单外的 server/docs/review/ 搬到 docs/review/。
 * 只做文件搬移 + 目录清理，不改内容。
 */
import { readFileSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd(); // cwd = server
const srcDir = path.join(root, 'docs', 'review');
const dstDir = path.join(root, '..', 'docs', 'review');
if (!existsSync(dstDir)) mkdirSync(dstDir, { recursive: true });

const names = ['round88-before-vitest.json', 'round88-after-vitest.json'];
for (const n of names) {
  const s = path.join(srcDir, n);
  const d = path.join(dstDir, n);
  if (!existsSync(s)) {
    console.log('跳过（源不存在）:', s);
    continue;
  }
  const buf = readFileSync(s);
  writeFileSync(d, buf);
  console.log('已搬移:', n, '→', d, '(', buf.length, '字节 )');
  rmSync(s, { force: true });
}

// 清掉 server/docs/review 目录（本轮新建的空目录）
try {
  const rest = readFileSync(path.join(srcDir, 'round88-before-vitest.json'));
  console.log('残余:', rest.length);
} catch {
  console.log('server/docs/review 已无本轮产物');
}
