/**
 * 轮 96 自用验用（§5.5 第 3 步 · 增强类 → 基线对照 + 调用方回归）
 *
 * 走**真实入口**五步（不只是在测试里 import）：
 *   1. 判据正跑（新判据 4 例）→ 必须绿；
 *   2. 被修的判据正跑（7 例）→ 必须绿；
 *   3. 造坏状态（判据 import 本体）→ 新判据必须红；
 *   4. 还原 → 必须回绿；
 *   5. 打印结论 + 痕迹位置。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OTHER = path.join(ROOT, 'server/tests/file-size-ratchet-exempt-growth.test.ts');
const orig = readFileSync(OTHER, 'utf8');

const out = [];
out.push('== R96-C1 自用验用（真实入口 · 五步）==');

const run = (args, label) => {
  try {
    const stdout = execFileSync('node', args, {
      cwd: path.join(ROOT, 'server'),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    out.push(`  [${label}] exit 0 · ${stdout.split('\n').filter(Boolean).slice(-1)[0] ?? ''}`);
    return 0;
  } catch (e) {
    out.push(`  [${label}] exit ${e.status ?? 1}`);
    return e.status ?? 1;
  }
};

const vitestArgs = (file, outFile) => [
  'node_modules/vitest/vitest.mjs',
  'run',
  file,
  '--reporter=json',
  `--outputFile=${outFile}`,
];

out.push('步骤 1 判据正跑（新判据 4 例）');
const s1 = run(vitestArgs('tests/criteria-text-read-convention.test.ts', '../docs/review/_r96_dogfood_s1.json'), '新判据');

out.push('步骤 2 被修判据正跑（7 例）');
const s2 = run(vitestArgs('tests/file-size-ratchet-exempt-shrink.test.ts', '../docs/review/_r96_dogfood_s2.json'), '被修判据');

out.push('步骤 3 造坏状态（判据 import 本体）');
const withImport = orig.replace(
  "import { existsSync, readFileSync } from 'node:fs';",
  "import { existsSync, readFileSync } from 'node:fs';\nimport { PHASE_CRITERIA } from '../src/services/judge/phase-criteria.ts';\nvoid PHASE_CRITERIA;",
);
writeFileSync(OTHER, withImport, 'utf8');
const s3 = run(vitestArgs('tests/criteria-text-read-convention.test.ts', '../docs/review/_r96_dogfood_s3.json'), '坏状态判据');

out.push('步骤 4 还原');
writeFileSync(OTHER, orig, 'utf8');
const s4 = run(vitestArgs('tests/criteria-text-read-convention.test.ts', '../docs/review/_r96_dogfood_s4.json'), '还原后判据');

const verdict = {
  step1: s1,
  step2: s2,
  step3: s3,
  step4: s4,
  restoredOk: readFileSync(OTHER, 'utf8') === orig,
  conclusion:
    s1 === 0 && s2 === 0 && s3 !== 0 && s4 === 0
      ? 'PASS · 判据能绿也能红（非永真），还原后回绿'
      : 'FAIL · 四步判决不符预期',
};
out.push(`结论：${verdict.conclusion}`);
out.push(`痕迹：docs/review/_r96_dogfood_s{1,2,3,4}.json`);

writeFileSync(path.join(ROOT, 'docs/review/round96-dogfood.txt'), `${out.join('\n')}\n`, 'utf8');
writeFileSync(
  path.join(ROOT, 'docs/review/round96-dogfood.json'),
  `${JSON.stringify(verdict, null, 2)}\n`,
  'utf8',
);
console.log(out.join('\n'));
console.log(JSON.stringify(verdict, null, 2));
