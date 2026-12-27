import fs from 'node:fs';
import path from 'node:path';
const p = path.resolve(import.meta.dirname, '_r89_facts.mjs');
const lines = fs.readFileSync(p, 'utf8').split('\n');
for (let i = 60; i < 72; i++) {
  const l = lines[i];
  if (l === undefined) continue;
  console.log(i + 1 + ': ' + JSON.stringify(l));
}
