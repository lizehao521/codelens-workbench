/** 轮 113 探针 3：defect-registrar.ts 行数 + 棘轮上限 + promote 锁现状（只读）。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..', '..');
const f = resolve(ROOT, 'server/src/services/rsi/defect-registrar.ts');
const src = readFileSync(f, 'utf8');
console.log('lines', src.split('\n').length);
const b = JSON.parse(readFileSync(resolve(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
const e = (b.entries || []).find((x) => x.file === 'server/src/services/rsi/defect-registrar.ts');
console.log('ratchet entry', JSON.stringify(e));
console.log('-- promote 段是否在锁内 --');
const i = src.indexOf('export function promoteAgentActionable');
console.log(src.slice(i, i + 500));
