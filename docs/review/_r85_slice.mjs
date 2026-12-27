// R85 · 读切片：打印文件指定行区间（cwd=仓库根）。用法：node docs/review/_r85_slice.mjs <path> <from> <to>
import { readFileSync } from 'node:fs';
const [, , p, a, b] = process.argv;
const lines = readFileSync(p, 'utf8').split('\n');
const from = Number(a) || 1;
const to = Number(b) || lines.length;
lines.slice(from - 1, to).forEach((l, i) => console.log(`${from + i}: ${l}`));
console.log(`[total lines=${lines.length}]`);
