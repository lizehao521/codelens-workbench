/**
 * 轮 96 红→绿取证 · 新判据在**真实坏状态**下必须红
 *
 * 用例 ① 首跑就红（1 条违规：`file-size-ratchet-exempt-shrink.test.ts` 只 import
 * 了 existsSync 却没用 → 该判据没做存在性核验）。按 §18.4，「立刻绿」不算交付，
 * 但「立刻红」要证明**红得对**（不是假红）。
 *
 * 这里做两件事：
 *   A 把新判据的违规清单打出来（红得对：确实是那一份、确实是那条子句）；
 *   B 在**真实坏状态**下（把 `file-size-ratchet-exempt-shrink.test.ts` 补上 existsSync
 *     调用 / 反向地给一份判据塞进 import 本体）看新判据的判决翻转。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TARGET = path.join(ROOT, 'server/tests/file-size-ratchet-exempt-shrink.test.ts');
const orig = readFileSync(TARGET, 'utf8');

const runJudge = (label) => {
  try {
    execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/criteria-text-read-convention.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_redgreen.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

// A 当前态（红）
const asIs = runJudge('当前态 · 判据未做存在性核验');

// B1 把那份判据补上 existsSync 调用（真实修复形态）→ 应转绿
const fixed = orig.replace(
  "import { existsSync, readFileSync } from 'node:fs';",
  "import { existsSync, readFileSync } from 'node:fs';\n\n/** 存在性核验：判据读的对象必须在盘上（R96-C1 约定 ②）。 */\nconst assertOnDisk = (abs: string): void => {\n  expect(existsSync(abs)).toBe(true);\n};\nvoid assertOnDisk;",
);
const mutatedFix = fixed !== orig;
if (mutatedFix) writeFileSync(TARGET, fixed, 'utf8');
const afterFix = runJudge('修复态 · 补上 existsSync 调用');
writeFileSync(TARGET, orig, 'utf8');

// B2 反向：给另一份判据塞进 import 本体 → 应转红
const OTHER = path.join(ROOT, 'server/tests/file-size-ratchet-exempt-growth.test.ts');
const otherOrig = readFileSync(OTHER, 'utf8');
const withImport = otherOrig.replace(
  "import { existsSync, readFileSync } from 'node:fs';",
  "import { existsSync, readFileSync } from 'node:fs';\nimport { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';\nvoid PHASE_CRITERIA;",
);
const mutatedImport = withImport !== otherOrig;
if (mutatedImport) writeFileSync(OTHER, withImport, 'utf8');
const afterImport = runJudge('坏状态 · 判据 import 被测本体');
writeFileSync(OTHER, otherOrig, 'utf8');

const restored = runJudge('还原后 · 干净树');

const facts = {
  asIs,
  afterFix,
  afterImport,
  restored,
  mutatedFix,
  mutatedImport,
  restoredOk:
    readFileSync(TARGET, 'utf8') === orig && readFileSync(OTHER, 'utf8') === otherOrig,
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-redgreen.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
