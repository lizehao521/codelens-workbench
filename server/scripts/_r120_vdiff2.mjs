import fs from 'node:fs';

const [before, after] = process.argv.slice(2);
const load = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const collect = (j) => {
  const m = new Map();
  for (const f of j.testResults ?? []) {
    const rel = f.name.replace(/\\/g, '/').replace(/^.*\/server\//, '');
    for (const a of f.assertionResults ?? []) {
      if (a.status === 'failed') m.set(rel + ' :: ' + a.fullName, a.failureMessages?.[0]?.slice(0, 160) ?? '');
    }
  }
  return m;
};
const b = collect(load(before));
const a = collect(load(after));
const introduced = [...a.keys()].filter((k) => !b.has(k));
const fixed = [...b.keys()].filter((k) => !a.has(k));
console.log('=== introduced ' + introduced.length);
for (const k of introduced) console.log('  + ' + k + '\n      ' + a.get(k).split('\n')[0]);
console.log('=== fixed ' + fixed.length);
for (const k of fixed) console.log('  - ' + k);
console.log('=== 基线 failed 清单（before）');
for (const k of b.keys()) console.log('  ' + k);
