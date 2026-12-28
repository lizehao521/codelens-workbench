// 轮 102 · 事实取证：executeBatch 交叉热点的 B 侧根因（Q2L-long-line）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const file = join(repo, 'server', 'src', 'services', 'tools', 'executor.service.ts');
const lines = readFileSync(file, 'utf8').split('\n');

console.log(`总行数=${lines.length}`);
console.log('\n--- executeBatch 函数区（L182-L215）---');
for (let i = 181; i < 216 && i < lines.length; i++) {
  const len = lines[i].length;
  const mark = len > 220 ? ' <<< 超长行' : '';
  console.log(`${i + 1} [${len}]${mark} ${lines[i]}`);
}

console.log('\n--- 该文件所有 >220 字符行 ---');
for (let i = 0; i < lines.length; i++) {
  if (lines[i].length > 220) console.log(`  L${i + 1} len=${lines[i].length}`);
}
