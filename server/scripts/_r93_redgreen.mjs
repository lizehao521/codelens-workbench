/**
 * R93-C1 红→绿读数：把尺子改大，判据必须红；改回去，判据必须绿。
 *
 * 为什么要独立跑一遍：判据 ①–⑦ 在干净树上全绿——这是「绿」，不是「红→绿」。
 * 判据先行要求的是**红先于绿**，即同一判据在「尺子被改大」这个真实坏状态下
 * 必须红。本脚本构造三种坏状态（加条目 / 抬 ceiling / 删条目），各跑一次判据，
 * 记录红读数，最后还原。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASELINE = join(ROOT, 'scripts', 'file-size-baseline.json');
const TEST = 'tests/file-size-ratchet-exempt-growth.test.ts';

const original = readFileSync(BASELINE, 'utf8');

const runTest = () => {
  try {
    const out = execFileSync(
      'node',
      ['node_modules/vitest/vitest.mjs', 'run', TEST, '--reporter=json', '--outputFile=../docs/review/round93-redgreen.json'],
      { cwd: join(ROOT, 'server'), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') };
  }
};

const parse = () => {
  const j = JSON.parse(readFileSync(join(ROOT, 'docs/review/round93-redgreen.json'), 'utf8'));
  const failed = [];
  for (const r of j.testResults ?? []) {
    for (const a of r.assertionResults ?? []) if (a.status === 'failed') failed.push(a.title);
  }
  return { total: j.numTotalTests, passed: j.numPassedTests, failed: j.numFailedTests, failed };
};

const scenarios = [];
const doc = JSON.parse(original);

// 场景 1：加一条豁免（把新文件洗成存量）
{
  const forged = JSON.parse(original);
  forged.entries.push({ file: 'server/src/services/agent/agent-loop.service.ts', ceiling: 2000 });
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  runTest();
  const r = parse();
  scenarios.push({ name: '加一条豁免（2000 行上限）', ...r });
}

// 场景 2：抬某条 ceiling
{
  const forged = JSON.parse(original);
  forged.entries[0].ceiling = 900;
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  runTest();
  const r = parse();
  scenarios.push({ name: `抬 ceiling ${doc.entries[0].file}: ${doc.entries[0].ceiling} → 900`, ...r });
}

// 场景 3：删掉一条（删了再建可继承旧上限）
{
  const forged = JSON.parse(original);
  forged.entries.shift();
  writeFileSync(BASELINE, `${JSON.stringify(forged, null, 2)}\n`, 'utf8');
  runTest();
  const r = parse();
  scenarios.push({ name: '删掉一条豁免', ...r });
}

// 还原 + 绿
writeFileSync(BASELINE, original, 'utf8');
runTest();
const green = parse();

console.log(JSON.stringify({ scenarios, green }, null, 1));
