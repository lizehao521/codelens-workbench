// 轮 99 探针：闸本体行数（改动后是否在棘轮上限内）
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const baseline = JSON.parse(readFileSync(path.join(ROOT, 'scripts/file-size-baseline.json'), 'utf8'));
const files = baseline.files ?? baseline;
const key = 'scripts/check-review-independence.mjs';
const text = readFileSync(path.join(ROOT, key), 'utf8');
const lines = text.split('\n').length;
const cap = files[key];
console.log('file=' + key);
console.log('lines=' + lines);
console.log('cap=' + (cap === undefined ? 'NOT_IN_BASELINE(300 default)' : cap));
console.log('over=' + (cap === undefined ? lines > 300 : lines > cap));
