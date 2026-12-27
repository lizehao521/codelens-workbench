// R94 · 复现「删了再建可继承旧上限」的完整绕过链
// 场景：删掉一条豁免 + 在磁盘上删掉那个文件 → 闸应判红（孤儿），现在是否判红？
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const original = readFileSync(BASELINE, 'utf8');
const doc = JSON.parse(original);
const dropped = doc.entries[0];

// 1) 删掉一条豁免（文件仍在磁盘上）→ 该文件现在按 limit=300 判：648 > 300 → 应该红
const forged = JSON.parse(original);
forged.entries.shift();
writeFileSync(BASELINE, JSON.stringify(forged, null, 2) + '\n', 'utf8');

let gateExit = 0;
let gateOut = '';
try {
  gateOut = execFileSync('node', ['../scripts/check-file-size.mjs'], {
    cwd: join(ROOT, 'server'),
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
} catch (e) {
  gateExit = e.status ?? 1;
  gateOut = String(e.stdout ?? '') + String(e.stderr ?? '');
}

// 2) 还原
writeFileSync(BASELINE, original, 'utf8');

const tail = gateOut.split('\n').filter((l) => l.includes(dropped.file) || l.includes('FAIL') || l.includes('PASS')).slice(0, 12);

console.log(JSON.stringify({
  droppedEntry: dropped,
  fileExists: existsSync(join(ROOT, dropped.file)),
  gateExitOnDeleteOne: gateExit,
  gateTail: tail,
  verdict: gateExit === 1
    ? 'GATE_RED_ON_DELETE: 闸本身在「删掉一条豁免」时判红（该文件的 ceiling 消失 → 按 limit 300 判 → 648 行越线）'
    : 'GATE_STILL_GREEN: 删掉一条豁免，闸仍判绿 —— 绕过链成立',
}, null, 2));
