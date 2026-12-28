import fs from 'node:fs';
for (const r of [83, 84, 98, 99, 100, 101]) {
  const t = fs.readFileSync(`docs/review/round${r}-rsi-round.md`, 'utf8');
  const i = t.indexOf('⑦');
  console.log(`=== round ${r} ===`);
  console.log(i >= 0 ? t.slice(i - 10, i + 2500) : 'no ⑦');
}
