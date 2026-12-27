// 轮 89 · 探针：从轮次记录里抽取 backlog 各条原文（grep 等价，避免 exec 元字符限制）
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const files = [
  'docs/review/round85-rsi-round.md',
  'docs/review/round87-rsi-round.md',
  'docs/review/round88-rsi-round.md',
];
const needles = ['R85-C2', 'R87-C2', 'R87-C3', 'R88-C1', 'R82-C3', 'R83-C2', 'R83-C5', 'R84-C1'];
for (const f of files) {
  const p = path.join(repo, f);
  if (!fs.existsSync(p)) {
    console.log('MISSING ' + f);
    continue;
  }
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const n of needles) {
      if (lines[i].includes(n)) {
        console.log(f + ':' + (i + 1) + ' :: ' + lines[i].slice(0, 400));
        break;
      }
    }
  }
}
