// R94 · 复现 R93-C2 缺口：删掉一条豁免后，判据 7 例是否全绿（= 缺口还在）
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const TEST = 'tests/file-size-ratchet-exempt-growth.test.ts';
const original = readFileSync(BASELINE, 'utf8');
const doc = JSON.parse(original);
const dropped = doc.entries[0];

function runTest() {
  try {
    execFileSync('node', [
      'node_modules/vitest/vitest.mjs',
      'run',
      TEST,
      '--reporter=json',
      '--outputFile=../docs/review/round94-probe.json',
    ], { cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch (e) {
    // 失败也在下面从 JSON 读
  }
  const j = JSON.parse(readFileSync(join(ROOT, 'docs/review/round94-probe.json'), 'utf8'));
  const failed = [];
  for (const r of j.testResults ?? []) {
    for (const a of r.assertionResults ?? []) if (a.status === 'failed') failed.push(a.title);
  }
  return { total: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, failedNames: failed };
}

// 场景：删掉一条豁免
const forged = JSON.parse(original);
forged.entries.shift();
writeFileSync(BASELINE, JSON.stringify(forged, null, 2) + '\n', 'utf8');
const droppedResult = runTest();

// 还原
writeFileSync(BASELINE, original, 'utf8');
const green = runTest();

console.log(JSON.stringify({
  droppedEntry: dropped,
  scenarioDeleteOne: droppedResult,
  restored: green,
  verdict: droppedResult.failed === 0
    ? 'GAP_CONFIRMED: 删掉一条豁免，判据 7 例全绿（R93-C2 缺口仍在）'
    : 'GAP_CLOSED',
}, null, 2));
