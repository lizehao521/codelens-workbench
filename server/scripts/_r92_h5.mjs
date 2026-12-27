import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const tests = path.join(ROOT, 'server/tests');
const all = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (/\.test\.ts$/.test(e.name)) all.push(p);
  }
};
walk(tests);
console.log('total test files', all.length);

const KEYWORDS = ['smoke', 'dispatch', 'criterion', 'criteria', 'gate', 'ledger', 'schedul', 'tool-registry', 'toolCall', 'tool_call'];
const rows = [];
for (const f of all) {
  const rel = path.relative(ROOT, f);
  const name = path.basename(f).toLowerCase();
  const hit = KEYWORDS.filter((k) => name.includes(k.toLowerCase()));
  if (hit.length) rows.push(rel + '  <= ' + hit.join(','));
}
console.log('name-keyword matches: ' + rows.length);
console.log(rows.join('\n'));
