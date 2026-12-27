// 轮 86 扫描助手：按行号区间 / 纯文本子串检索（exec 只许 node/git，args 禁元字符 → 用 find 不用正则）
import { readFileSync } from 'node:fs';

const [file, mode, a, b] = process.argv.slice(2);
const text = readFileSync(file, 'utf8');
const lines = text.split(/\r?\n/);

if (mode === 'range') {
  const from = Number(a);
  const to = Number(b);
  for (let i = from; i <= to && i <= lines.length; i += 1) console.log(`${i}: ${lines[i - 1]}`);
} else if (mode === 'find') {
  let n = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes(a)) {
      n += 1;
      console.log(`${i + 1}: ${lines[i]}`);
    }
  }
  console.log(`-- matches: ${n} / lines: ${lines.length}`);
} else if (mode === 'count') {
  console.log(`lines: ${lines.length} / chars: ${text.length}`);
} else {
  console.log(`unknown mode: ${mode}`);
}
