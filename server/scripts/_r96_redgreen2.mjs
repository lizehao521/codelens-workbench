/**
 * 轮 96 红→绿复核 · 在**修复后的仓库状态**下重跑四态
 *
 * 之前的 `_r96_redgreen.mjs` 是在修复前的状态跑的四态。修复后必须复核：
 *   当前态（已修复）→ 绿
 *   坏状态 import 本体 → 红
 *   坏状态 缺 existsSync → 红
 *   还原 → 绿
 * 四态判决翻转成立 = 新判据不是永真（§18.1「每条判据必须能被破坏夹具打红」）。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OTHER = path.join(ROOT, 'server/tests/file-size-ratchet-exempt-growth.test.ts');
const orig = readFileSync(OTHER, 'utf8');

const runJudge = (label) => {
  try {
    execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/criteria-text-read-convention.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_redgreen2.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

const clean = runJudge('修复后 · 干净树');

const withImport = orig.replace(
  "import { existsSync, readFileSync } from 'node:fs';",
  "import { existsSync, readFileSync } from 'node:fs';\nimport { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';\nvoid PHASE_CRITERIA;",
);
writeFileSync(OTHER, withImport, 'utf8');
const badImport = runJudge('坏状态 · 判据 import 本体');

const noExists = orig.replace(/existsSync\(/g, 'existsSync_noop(');
writeFileSync(OTHER, noExists, 'utf8');
const badNoExists = runJudge('坏状态 · 判据没有 existsSync');

writeFileSync(OTHER, orig, 'utf8');
const restored = runJudge('还原后 · 干净树');

const facts = {
  clean,
  badImport,
  badNoExists,
  restored,
  restoredOk: readFileSync(OTHER, 'utf8') === orig,
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-redgreen2.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
