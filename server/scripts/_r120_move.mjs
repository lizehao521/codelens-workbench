import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), '..');
const SRC = path.join(ROOT, 'server', 'docs', 'review');
const DST = path.join(ROOT, 'docs', 'review');
const moved = [];
for (const f of fs.readdirSync(SRC)) {
  fs.copyFileSync(path.join(SRC, f), path.join(DST, f));
  fs.rmSync(path.join(SRC, f));
  moved.push(f);
}
fs.rmdirSync(SRC);
fs.rmdirSync(path.join(ROOT, 'server', 'docs'));
console.log('moved: ' + moved.join(', '));
