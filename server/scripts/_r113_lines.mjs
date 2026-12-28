/** 轮 113：读数采集（行数 / 变更行数 / backlog 统计）。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const files = [
  'server/src/services/rsi/defect-registrar.ts',
  'server/src/services/rsi/backlog-promote-lock.test.ts',
  'server/src/services/rsi/backlog-store.ts',
];
for (const f of files) {
  const s = readFileSync(resolve(ROOT, f), 'utf8');
  console.log(f, s.split('\n').length, 'lines');
}
const b = JSON.parse(readFileSync(resolve(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
for (const f of files) {
  const e = (b.entries || []).find((x) => x.file === f);
  console.log('  ratchet', f, e ? `ceiling ${e.ceiling}` : '(not listed)');
}
