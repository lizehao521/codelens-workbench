// 轮 102 · 事实取证：找 executor.service.ts 可压缩的 1 行（注释合并/空行）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const lines = readFileSync(join(repo, 'server', 'src', 'services', 'tools', 'executor.service.ts'), 'utf8').split('\n');

console.log(`总行数=${lines.length}`);

// 连续两个空行 → 可合并
let blanks = 0;
for (let i = 0; i < lines.length; i++) {
  if (lines[i] === '' && lines[i + 1] === '') { blanks++; console.log(`  连续空行 L${i + 1},L${i + 2}`); }
}
console.log(`连续空行处=${blanks}`);

// 文件尾部空行
console.log(`尾部空行数=${lines.slice(-3).map((l, i) => `${lines.length - 3 + i + 1}:${JSON.stringify(l)}`).join(' | ')}`);
