/**
 * R94-C1 红→绿读数：删掉一条豁免，新判据必须红；还原后必须绿。
 *
 * 为什么要独立跑：判据 6 例在干净树上全绿 —— 那是「绿」，不是「红→绿」。
 * §18.4 判据先行要求红先于绿：同一判据在「尺子被改小」这个真实坏状态下
 * 必须红。本脚本构造三种坏状态（删条 / 删条再建 / 清空），各跑一次判据，
 * 记录红读数，最后还原。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const NEW_TEST = 'tests/file-size-ratchet-exempt-shrink.test.ts';
const OLD_TEST = 'tests/file-size-ratchet-exempt-growth.test.ts';

const original = readFileSync(BASELINE, 'utf8');
const doc = JSON.parse(original);

function runTest(testPath, outName) {
  try {
    execFileSync('node', [
      'node_modules/vitest/vitest.mjs', 'run', testPath,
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

const scenarios = [];

// 坏状态 A：删掉一条豁免
{
  const forged = JSON.parse(original);
  forged.entries.shift();
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  scenarios.push({
    name: 'A 删掉一条豁免（judge panel 648）',
    newTest: runTest(NEW_TEST, 'round94-red-A-new.json'),
    oldTest: runTest(OLD_TEST, 'round94-red-A-old.json'),
  });
}

// 坏状态 B：删掉两条（含 ceiling 最大那条）
{
  const forged = JSON.parse(original);
  forged.entries = forged.entries.slice(2);
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  scenarios.push({
    name: 'B 删掉两条豁免',
    newTest: runTest(NEW_TEST, 'round94-red-B-new.json'),
    oldTest: runTest(OLD_TEST, 'round94-red-B-old.json'),
  });
}

// 坏状态 C：清空豁免（极端形态）
{
  const forged = JSON.parse(original);
  forged.entries = [];
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  scenarios.push({
    name: 'C 清空全部豁免（97 → 0）',
    newTest: runTest(NEW_TEST, 'round94-red-C-new.json'),
    oldTest: runTest(OLD_TEST, 'round94-red-C-old.json'),
  });
}

// 还原 + 绿
writeFileSync(BASELINE, original, 'utf8');
const green = {
  newTest: runTest(NEW_TEST, 'round94-green-new.json'),
  oldTest: runTest(OLD_TEST, 'round94-green-old.json'),
};

const report = {
  scenarios,
  green,
  verdict: {
    newCriterionCatchesDelete: scenarios.every((s) => s.newTest.failed > 0),
    oldCriterionBlindToDelete: scenarios.every((s) => s.oldTest.failed === 0),
  },
};

writeFileSync(
  join(ROOT, 'docs', 'review', 'round94-redgreen.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(report, null, 2));
