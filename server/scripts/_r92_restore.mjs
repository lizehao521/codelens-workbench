import fs from 'node:fs';
import path from 'node:path';

const src = path.join(process.cwd(), 'src/services/judge/phase-criteria.ts');
const hold = src + '.hold';
if (fs.existsSync(hold)) fs.renameSync(hold, src);
console.log('restored', fs.existsSync(src), 'hold exists', fs.existsSync(hold));
