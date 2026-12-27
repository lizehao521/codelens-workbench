/**
 * R94-C1 自用验用（内部增强类 = 基线对照 + 调用方回归）。
 *
 * 判据落在 `tests/file-size-ratchet-exempt-shrink.test.ts`，验用走真实入口：
 *   1. 干净树：新判据 6 例绿（判据正跑）；
 *   2. 坏状态（删条）：新判据必须红（判据有判别力）；
 *   3. 还原：新判据回绿；
 *   4. 闸本体：干净树 exit 0（闸正跑）。
 *
 * 判据是「尺子的守卫」——它自己也要能被坏状态打红，否则是装饰。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const TEST = 'tests/file-size-ratchet-exempt-shrink.test.ts';
const original = readFileSync(BASELINE, 'utf8');

function runTest(outName) {
  try {
    execFileSync('node', [
      'node_modules/vitest/vitest.mjs', 'run', TEST,
      '--reporter=json', `--outputFile=../docs/review/${outName}`,
    ], { cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch (e) {
    // 失败也继续读 JSON
  }
  const j = JSON.parse(readFileSync(join(ROOT, 'docs', 'review', outName), 'utf8'));
  const failed = [];
  for (const r of j.testResults ?? []) {
    for (const a of r.assertionResults ?? []) if (a.status === 'failed') failed.push(a.title);
  }
  return { total: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, failedNames: failed };
}

function runGate() {
  try {
    const out = execFileSync('node', ['../scripts/check-file-size.mjs'], {
      cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    });
    return { code: 0, tail: out.split('\n').slice(0, 2) };
  } catch (e) {
    return { code: e.status ?? 1, tail: String(e.stdout ?? '').split('\n').slice(0, 2) };
  }
}

const log = [];
const push = (step, data) => {
  log.push({ step, ...data });
  console.log(`[${step}] ${JSON.stringify(data)}`);
};

// 1. 干净树
push('① 干净树 · 新判据', runTest('round94-dogfood-clean.json'));
push('② 干净树 · 闸本体', runGate());

// 2. 坏状态（删一条）
{
  const forged = JSON.parse(original);
  forged.entries.shift();
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  push('③ 坏状态（删条）· 新判据必须红', runTest('round94-dogfood-bad.json'));
  push('④ 坏状态（删条）· 闸本体必须红', runGate());
}

// 3. 还原
writeFileSync(BASELINE, original, 'utf8');
push('⑤ 还原 · 新判据回绿', runTest('round94-dogfood-restored.json'));

const ok = log[2].failed > 0 && log[3].code === 1 && log[4].failed === 0;
writeFileSync(
  join(ROOT, 'docs', 'review', 'round94-dogfood.json'),
  `${JSON.stringify({ ok, log }, null, 2)}\n`,
  'utf8',
);
console.log(ok ? 'DOGFOOD PASS' : 'DOGFOOD FAIL');
process.exit(ok ? 0 : 1);
