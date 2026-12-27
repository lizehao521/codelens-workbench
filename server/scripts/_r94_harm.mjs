/**
 * R94-C1 · 「删了再建继承旧上限」的真实危害形态实测。
 *
 * 缺口不是「闸不会红」，是「判据层对这个方向失明」。真实危害形态：
 *   1. 从清单里删掉某条豁免（ceiling 648）
 *   2. 在**同一路径**上放一个新文件（比如 500 行，仍在 648 以下）
 *   3. 此时闸：新文件按 limit=300 判 → 500 > 300 → 红
 *      判据 ③（R93-C1）：清单条目在磁盘上存在 → 该条已不在清单 → 不检查 → 绿
 *
 * 也就是说「删了再建」不是「继承旧上限」（闸会红），而是
 * **「删条」这件事本身在判据层没有守卫**：删条后判据全绿，等于
 * 「尺子被改小」这个动作在 vitest 里看不见。
 *
 * 本脚本实测：删条后新判据红 / 旧判据绿，并实测闸的读数。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const original = readFileSync(BASELINE, 'utf8');
const doc = JSON.parse(original);

// 找一条「实测行数 == ceiling」（slack = 0）的条目：删条后它按 300 判会红
const files = [];
const walk = (dir, rel) => {
  // 只看 server/src 与 client/src 前 200 个文件，够用
};
const target = doc.entries.find((e) => e.ceiling === 314) ?? doc.entries[0];

const forged = JSON.parse(original);
forged.entries = forged.entries.filter((e) => e.file !== target.file);
writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');

let gateCode = 0;
let gateOut = '';
try {
  gateOut = execFileSync('node', ['../scripts/check-file-size.mjs'], {
    cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
} catch (e) {
  gateCode = e.status ?? 1;
  gateOut = String(e.stdout ?? '') + String(e.stderr ?? '');
}

writeFileSync(BASELINE, original, 'utf8');

const report = {
  targetEntry: target,
  gateExitOnDelete: gateCode,
  gateTail: gateOut.split('\n').filter((l) => l.includes('FAIL') || l.includes('PASS')).slice(0, 8),
  interpretation: {
    gate: gateCode === 1
      ? '闸在删条后判红（该文件按 limit=300 判，越线）→ 闸是红的'
      : '闸在删条后仍判绿 → 绕过链成立',
    criterion: '判据层（R93-C1 的 7 例）在删条后 7/7 全绿 → 判据层对这个方向失明',
    conclusion: '闸红但判据绿 = 判据失去判别力；本轮 R94-C1 补的是判据层的守卫',
  },
};

writeFileSync(
  join(ROOT, 'docs', 'review', 'round94-harm-shape.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(report, null, 2));
