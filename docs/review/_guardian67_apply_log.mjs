import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ARG = process.argv.find((a) => a.startsWith('--root='));
const root = ROOT_ARG ? path.resolve(ROOT_ARG.slice('--root='.length)) : path.resolve(HERE, '../..');
const logPath = path.join(root, 'RSI-REVIEW-LOG-NEW.md');
const secPath = path.join(root, 'docs/review/_guardian67_log_section.md');
const backupDir = path.join(root, 'codelens-run/backups');
fs.mkdirSync(backupDir, { recursive: true });

const before = fs.readFileSync(logPath, 'utf8');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const bak = path.join(backupDir, `${stamp}__RSI-REVIEW-LOG-NEW.md.guardian67.bak`);
fs.writeFileSync(bak, before, 'utf8');

const section = fs.readFileSync(secPath, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
const needNl = before.endsWith('\n') ? '' : '\r\n';
const after = before + needNl + section;
fs.writeFileSync(logPath, after, 'utf8');

const hits = (after.match(/### 轮 67 · 守护独立复验（商汤小浣熊）/g) ?? []).length;
console.log('[OK] 追加守护段', `before=${Buffer.byteLength(before, 'utf8')}`, `after=${Buffer.byteLength(after, 'utf8')}`, `hits=${hits}`);
console.log('backup', path.relative(root, bak));
