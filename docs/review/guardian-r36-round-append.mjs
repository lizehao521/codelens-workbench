import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
const root = 'C:/Users/Admin/Desktop/codelens-workbench';
const src = readFileSync(join(root, 'docs/review/round36-token-governance.md'), 'utf8').split('\n');
const title = '## 轮 36 · token + 治理主题：硬限瘦身计入 tools schema + partialUsage 熔断采样 + 执行抛错退款 · v4 第 16 轮（32-36 五轮收官）';
const body = src.filter((l) => !l.startsWith('# 轮 36 完整收口总结')).join('\n').trim();
const seg = `\n${title}\n\n${body}\n`;
const log = join(root, 'RSI-REVIEW-LOG-NEW.md');
const bak = join(root, 'codelens-run/backups', '2026-12-23T10-15-00__RSI-REVIEW-LOG-NEW.md.guardian-r36-round.bak');
copyFileSync(log, bak);
const before = readFileSync(log, 'utf8');
if (before.includes('## 轮 36 · token + 治理主题')) {
  console.log('ALREADY_APPENDED');
  process.exit(0);
}
writeFileSync(log, before + seg, 'utf8');
console.log('appended round36 section chars', seg.length, 'backup=' + bak);
console.log('new total lines=', readFileSync(log, 'utf8').split('\n').length);
