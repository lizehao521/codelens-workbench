/**
 * 轮 96 缺口探针 · R92-C2「判据只读文本不 import 本体」的约定**没有闸**
 *
 * 三个坏状态（都在临时副本 / 还原路径里造，不污染仓库）：
 *   A 判据里 `import { PHASE_CRITERIA } from '../src/services/judge/phase-criteria'`
 *     —— 违反约定（import 本体），闸会不会红？
 *   B 判据改成读一个**不存在的文本路径** —— 约定（只读文本）成立但判据失明，
 *     闸会不会红？
 *   C 判据里出现「readFileSync + 正则」以外的断言（existsSync 缺失）——
 *     文本读口径拦得住「import 本体」，拦不住「读错对象」。
 *
 * 结论（跑出来的，不是猜的）：**三者全绿 → 约定无闸**。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TEST = path.join(ROOT, 'server/tests/phase-criteria-h5.test.ts');
const orig = readFileSync(TEST, 'utf8');

const run = (label) => {
  try {
    execFileSync(
      'node',
      [
        'node_modules/vitest/vitest.mjs',
        'run',
        'tests/phase-criteria-h5.test.ts',
        '--reporter=json',
        '--outputFile=../docs/review/_r96_gap_probe.json',
      ],
      { cwd: path.join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    return { label, exit: 0 };
  } catch (e) {
    return { label, exit: e.status ?? 1 };
  }
};

const results = [];

// 坏状态 A：判据 import 被测本体（约定禁止）
const withImport = orig.replace(
  "import { describe, expect, it } from 'vitest';",
  "import { describe, expect, it } from 'vitest';\nimport { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';",
);
const mutatedA = withImport !== orig;
if (mutatedA) writeFileSync(TEST, withImport, 'utf8');
results.push({ ...run('坏状态A · 判据 import 被测本体（违反约定）'), mutated: mutatedA });
writeFileSync(TEST, orig, 'utf8');

// 坏状态 B：判据读的清单路径写错（文本读口径仍成立，但对象错了）
const wrongPath = orig.replace(
  /const CHECKLIST = path\.join\(\s*ROOT,[\s\S]*?'phase-criteria\.ts',\s*\);/,
  "const CHECKLIST = path.join(ROOT, 'server/src/services/judge/__r96_missing__.ts');",
);
const mutatedB = wrongPath !== orig;
if (mutatedB) writeFileSync(TEST, wrongPath, 'utf8');
results.push({ ...run('坏状态B · 判据读的文本路径写错'), mutated: mutatedB });
writeFileSync(TEST, orig, 'utf8');

// 坏状态 C：把 existsSync 检查整条删掉（只留正则解析）
const noExists = orig.replace(/existsSync\(CHECKLIST\)/g, 'true');
const mutatedC = noExists !== orig;
if (mutatedC) writeFileSync(TEST, noExists, 'utf8');
results.push({ ...run('坏状态C · 判据里 existsSync 被删（只留正则）'), mutated: mutatedC });
writeFileSync(TEST, orig, 'utf8');

const restored = run('还原后 · 干净树');

const facts = {
  results,
  restored,
  restoredOk: readFileSync(TEST, 'utf8') === orig,
  conclusion:
    results.every((r) => r.exit === 0)
      ? '约定无闸：三种违反约定的形态全部 exit 0（判据绿）'
      : '至少一种形态被判据拦下',
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-probe.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts, null, 2));
