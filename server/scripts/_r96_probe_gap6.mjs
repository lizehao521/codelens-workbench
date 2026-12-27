/**
 * 轮 96 事实探针 6 · 违反约定（判据 import 本体）的**全部**闸读数
 *
 * 坏状态 A 只证明「判据自己 exit 0」。这里再确认**别的闸**（typecheck /
 * 死导出巡检）也拦不住它 —— 否则 R92-C2 的「无闸」结论不成立。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TEST = path.join(ROOT, 'server/tests/phase-criteria-h5.test.ts');
const orig = readFileSync(TEST, 'utf8');

const withImport = orig.replace(
  "import { describe, expect, it } from 'vitest';",
  "import { describe, expect, it } from 'vitest';\nimport { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';",
);
const mutated = withImport !== orig;
if (mutated) writeFileSync(TEST, withImport, 'utf8');

const runNode = (args, cwd) => {
  try {
    const out = execFileSync('node', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return { exit: 0, tail: out.slice(-300) };
  } catch (e) {
    return { exit: e.status ?? 1, tail: String(e.stdout ?? '').slice(-300) };
  }
};

// 闸 1：typecheck（server 包）
const typecheck = runNode(['node_modules/typescript/bin/tsc', '--noEmit'], path.join(ROOT, 'server'));
// 闸 2：死导出巡检（如果存在）
const scan = runNode(['../scripts/review/scan-capabilities.mjs', '--root', '..'], path.join(ROOT, 'server'));
// 闸 3：判据自己
const judge = runNode(
  [
    'node_modules/vitest/vitest.mjs',
    'run',
    'tests/phase-criteria-h5.test.ts',
    '--reporter=json',
    '--outputFile=../docs/review/_r96_gap_probe6.json',
  ],
  path.join(ROOT, 'server'),
);

writeFileSync(TEST, orig, 'utf8');

const facts = {
  mutated,
  typecheck,
  scan,
  judge,
  restoredOk: readFileSync(TEST, 'utf8') === orig,
  conclusion: {
    typecheckBlocks: typecheck.exit !== 0,
    scanBlocks: scan.exit !== 0,
    judgeBlocks: judge.exit !== 0,
  },
};
writeFileSync(
  path.join(ROOT, 'docs/review/round96-gap-probe6.json'),
  `${JSON.stringify(facts, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(facts.conclusion, null, 2));
console.log('restoredOk:', facts.restoredOk);
