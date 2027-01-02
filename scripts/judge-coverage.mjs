#!/usr/bin/env node
// R149-C2：H5 判据塔覆盖率实测脚本。
//   node scripts/judge-coverage.mjs          实跑 judge 相关测试集（v8 coverage）并生成 docs/review/judge-coverage.md
//   node scripts/judge-coverage.mjs --check  用覆盖率原始产物复算读数并逐字节校验报告
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_THRESHOLD,
  buildReadings,
  canonicalJson,
  computeH5Stats,
  evaluateThreshold,
  renderReport,
} from './lib/judge-coverage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server');
const REPORT = path.join(ROOT, 'docs', 'review', 'judge-coverage.md');
const COV_DIR = path.join(SERVER, 'coverage', 'judge');
const SUMMARY_PATH = path.join(COV_DIR, 'coverage-summary.json');
const FINAL_PATH = path.join(COV_DIR, 'coverage-final.json');

export const TEST_FILES = [
  'tests/judge-api.test.ts',
  'tests/judge-baseline-verdict.test.ts',
  'tests/judge-canary.test.ts',
  'tests/judge-criteria.test.ts',
  'tests/judge-deep-api.test.ts',
  'tests/judge-deep-target.test.ts',
  'tests/judge-deep.test.ts',
  'tests/judge-evidence-run-scope.test.ts',
  'tests/judge-insight.test.ts',
  'tests/judge-layer-coverage.test.ts',
  'tests/judge-lint.test.ts',
  'tests/judge-policy-loop.test.ts',
  'tests/judge-red-team.test.ts',
  'tests/judge-replay.test.ts',
  'tests/judge-semantic.test.ts',
  'tests/judge-service.test.ts',
  'tests/judge-stats.test.ts',
  'tests/phase-criteria-h5.test.ts',
  'tests/plan-admission-criterion.test.ts',
  'tests/plan-admission-evidence.test.ts',
  'tests/probe-rubric.test.ts',
  'tests/red-team.test.ts',
  'tests/rsi-suite-floor.test.ts',
  'tests/tool-discipline-mutation.test.ts',
  'tests/tool-discipline.test.ts',
];

function pkgVersion(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8')).version;
}

function extractBlock(text, name) {
  const re = new RegExp(`<!-- judge-coverage:${name}:start -->\\n\`\`\`json\\n([\\s\\S]*?)\\n\`\`\`\\n<!-- judge-coverage:${name}:end -->`);
  const m = text.match(re);
  if (!m) throw new Error(`报告缺少 ${name} 读数块`);
  return JSON.parse(m[1]);
}

function parseTestSummary(stdout) {
  const plain = stdout.replace(/\x1b\[[0-9;]*m/g, '');
  const files = plain.match(/Test Files\s+(\d+ passed[^\n]*)/);
  const tests = plain.match(/\n\s*Tests\s+(\d+ passed[^\n]*)/);
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  return `${files ? 'Test Files ' + norm(files[1]) : 'Test Files ?'} · ${tests ? 'Tests ' + norm(tests[1]) : 'Tests ?'}`;
}

function readArtifacts() {
  if (!fs.existsSync(SUMMARY_PATH) || !fs.existsSync(FINAL_PATH)) {
    throw new Error(`缺少覆盖率原始产物 ${path.relative(ROOT, COV_DIR)}/{coverage-summary.json,coverage-final.json}；请先运行 node scripts/judge-coverage.mjs`);
  }
  return {
    summary: JSON.parse(fs.readFileSync(SUMMARY_PATH, 'utf8')),
    finalJson: JSON.parse(fs.readFileSync(FINAL_PATH, 'utf8')),
  };
}

function generate() {
  const vitest = path.join(SERVER, 'node_modules', 'vitest', 'vitest.mjs');
  const args = [
    vitest, 'run', ...TEST_FILES, '--coverage', '--coverage.provider=v8',
    '--coverage.include=src/services/judge/**', '--coverage.reporter=json-summary',
    '--coverage.reporter=json', '--coverage.reportsDirectory=coverage/judge',
  ];
  const t0 = performance.now();
  const res = spawnSync(process.execPath, args, { cwd: SERVER, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const durationSec = Math.round((performance.now() - t0) / 100) / 10;
  if (res.status !== 0) {
    console.error('vitest 覆盖率实跑失败：exit=' + res.status);
    console.error((res.stdout || '').split('\n').slice(-40).join('\n'));
    console.error((res.stderr || '').split('\n').slice(-20).join('\n'));
    process.exit(1);
  }
  const { summary, finalJson } = readArtifacts();
  const h5 = computeH5Stats(ROOT);
  const readings = buildReadings({ summary, finalJson, root: ROOT, threshold: DEFAULT_THRESHOLD, h5 });
  const meta = {
    generatedAt: new Date().toISOString(),
    durationSec,
    nodeVersion: process.version,
    vitestVersion: pkgVersion(path.join(SERVER, 'node_modules', 'vitest', 'package.json')),
    coverageVersion: pkgVersion(path.join(SERVER, 'node_modules', '@vitest', 'coverage-v8', 'package.json')),
    testSummary: parseTestSummary(res.stdout || ''),
    command: 'node scripts/judge-coverage.mjs',
    testFiles: TEST_FILES.slice(),
  };
  const text = renderReport({ readings, meta });
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, text, 'utf8');
  console.log(`[OK] 已生成 docs/review/judge-coverage.md：${readings.fileCount} 文件 · 行覆盖 ${readings.verdict.pct}%（${readings.totals.lines.covered}/${readings.totals.lines.total}）· 阈值 ${readings.threshold}% ${readings.verdict.pass ? '达标' : '未达标'} · 缺口 ${readings.gaps.length} 文件 · 耗时 ${durationSec}s`);
  console.log(`[INFO] 测试范围：${meta.testSummary}（${TEST_FILES.length} 文件）；H5 环节：判据 ${h5.criterionOkCount}/6 · smoke ${h5.smokeOkCount}/6`);
}

function check() {
  let failures = 0;
  let reportText;
  let meta;
  let stored;
  try {
    reportText = fs.readFileSync(REPORT, 'utf8');
    meta = extractBlock(reportText, 'meta');
    stored = extractBlock(reportText, 'readings');
  } catch (e) {
    console.error('[FAIL] ' + e.message);
    process.exit(1);
  }
  let fresh;
  try {
    const { summary, finalJson } = readArtifacts();
    const h5 = computeH5Stats(ROOT);
    fresh = buildReadings({ summary, finalJson, root: ROOT, threshold: DEFAULT_THRESHOLD, h5 });
  } catch (e) {
    console.error('[FAIL] ' + e.message);
    process.exit(1);
  }
  if (canonicalJson(fresh) === canonicalJson(stored)) {
    console.log(`[PASS] 覆盖率读数一致：${fresh.fileCount} 文件 · 行覆盖 ${fresh.verdict.pct}%（${fresh.totals.lines.covered}/${fresh.totals.lines.total}）· 阈值 ${fresh.threshold}% 判定 ${fresh.verdict.pass ? '达标' : '未达标'}`);
  } else {
    failures += 1;
    console.error('[FAIL] 覆盖率读数与报告读数块不一致（重跑 node scripts/judge-coverage.mjs 校准）');
  }
  const thresholdCheck = evaluateThreshold(fresh.totals.lines.pct, fresh.threshold);
  if (canonicalJson(thresholdCheck) === canonicalJson(fresh.verdict)) {
    console.log(`[PASS] 阈值判定一致：${thresholdCheck.pct}% vs ${thresholdCheck.threshold}% → ${thresholdCheck.pass ? '达标' : '未达标(差 ' + thresholdCheck.gapPp + 'pp)'}`);
  } else {
    failures += 1;
    console.error('[FAIL] 阈值判定不一致');
  }
  const rendered = renderReport({ readings: fresh, meta });
  if (rendered === reportText) {
    console.log('[PASS] 报告逐字节一致（同输入复算 == 落盘文件）');
  } else {
    failures += 1;
    console.error('[FAIL] 报告逐字节不一致（重跑 node scripts/judge-coverage.mjs 校准）');
  }
  if (failures) process.exit(1);
}

if (process.argv.includes('--check')) check();
else generate();
