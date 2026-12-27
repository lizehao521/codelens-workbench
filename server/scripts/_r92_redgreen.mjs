import fs from 'node:fs';
import path from 'node:path';

const src = path.join(process.cwd(), 'src/services/judge/phase-criteria.ts');
const hold = src + '.hold';
if (fs.existsSync(src)) fs.renameSync(src, hold);
console.log('hold exists', fs.existsSync(hold), 'src exists', fs.existsSync(src));
