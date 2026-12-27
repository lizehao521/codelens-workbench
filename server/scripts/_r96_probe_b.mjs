/**
 * 轮 96 坏状态 B 修正探针 · 删掉「派单」环节整段（含结尾逗号）后判据是否红
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SRC = path.join(ROOT, 'server/src/services/judge/phase-criteria.ts');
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
        '--outputFile=../docs/review/_r96_h5_probe3.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

const idx = src0.indexOf("phase: '派单'");
const start = src0.lastIndexOf('{', idx);
const endMarker = src0.indexOf('},', idx);
const noDispatch = src0.slice(0, start) + src0.slice(endMarker + 3);
const mutated = noDispatch !== src0 && !noDispatch.includes("phase: '派单'");
writeFileSync(SRC, noDispatch, 'utf8');
const red = run('坏状态B · 删掉派单环节整段');
writeFileSync(SRC, src0, 'utf8');
const green = run('还原后 · 干净树');

const facts = {
  mutated,
  red,
  green,
  restoredOk: readFileSync(SRC, 'utf8') === src0,
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-facts3.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
