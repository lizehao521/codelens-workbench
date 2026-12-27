/**
 * 轮 96 事实探针 4 · 破坏约定的**后果**：模块改名后判据仍绿
 *
 * 坏状态 A（`_r96_probe_gap.mjs`）：判据 import 被测本体 → exit 0（约定无闸）。
 * 这里再证一步：**后果**——若把清单模块整体改名（或删掉），
 * 那份**文本读**的判据会不会红？会。所以「文本读」这一约定本身是**有后果**的，
 * 只是**没有被闸住**（没人拦住你改回去）。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SRC = path.join(ROOT, 'server/src/services/judge/phase-criteria.ts');
const MOVED = path.join(ROOT, 'codelens-run/backups/r96-phase-criteria.moved.ts');
const src0 = readFileSync(SRC, 'utf8');

const run = (label) => {
  try {
    execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/phase-criteria-h5.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_gap_probe4.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

renameSync(SRC, MOVED);
const red = run('模块改名（文本读的对象不在盘上）');
renameSync(MOVED, SRC);
const green = run('还原后 · 干净树');

const facts = { red, green, restoredOk: readFileSync(SRC, 'utf8') === src0 };
writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-probe4.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
