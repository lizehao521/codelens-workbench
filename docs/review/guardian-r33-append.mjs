import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const root = 'C:/Users/Admin/Desktop/codelens-workbench';
const seg = readFileSync(join(root, 'docs/review/guardian-round33-segment.md'), 'utf8');
const log = join(root, 'RSI-REVIEW-LOG-NEW.md');
const bak = join(root, 'codelens-run/backups', `2026-12-23T07-5x-${Date.now()}__RSI-REVIEW-LOG-NEW.md.guardian-r33.bak`);
copyFileSync(log, bak);
const before = readFileSync(log, 'utf8');
if (before.includes('轮 33 守护者独立复验确认段')) {
  console.log('ALREADY_APPENDED');
  process.exit(0);
}
writeFileSync(log, before + seg, 'utf8');
console.log('appended', seg.length, 'chars; backup=' + bak);
console.log('new total lines=', readFileSync(log, 'utf8').split('\n').length);
